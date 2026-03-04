import { v4 as uuidv4 } from 'uuid';
import { Profile } from '../models/Profile';
import { Application } from '../models/Application';
import { AgentLog, IAgentLog } from '../models/AgentLog';
import { filterNewJobs, RawJob } from './deduplicator';
import { scoreJobsBatch } from './scorer';
import { generateApplicationContent, generateColdEmail } from './writer';
import { applyToJob, randomDelay } from './applier';
import { logger } from '../utils/logger';
import { runAllScrapers } from '../scrapers';

const DAILY_LIMIT = parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10);

let isRunning = false;
let currentRunId: string | null = null;

// Track boards that have been blocked
const blockedBoards: Map<string, { count: number; pausedUntil: Date }> = new Map();

export function getAgentStatus(): { running: boolean; runId: string | null } {
  return { running: isRunning, runId: currentRunId };
}

export function stopAgent(): void {
  isRunning = false;
  logger.info('Agent stop signal received');
}

export async function getTodayApplicationCount(): Promise<number> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Application.countDocuments({ appliedAt: { $gte: today }, status: 'applied' });
}

export async function runAgent(): Promise<void> {
  if (isRunning) {
    logger.warn('Agent is already running. Skipping this cycle.');
    return;
  }

  isRunning = true;
  const runId = uuidv4();
  currentRunId = runId;

  const log = await AgentLog.create({
    runId,
    startedAt: new Date(),
    status: 'running',
  });

  logger.info(`🚀 Agent started — Run ID: ${runId}`);

  let jobsFound = 0;
  let jobsScored = 0;
  let jobsApplied = 0;
  let jobsSkipped = 0;
  let jobsFailed = 0;
  const runErrors: string[] = [];

  try {
    // Step 1 — Load Profile
    const profile = await Profile.findOne({ isActive: true });
    if (!profile) {
      throw new Error('No active profile found. Please create a profile first.');
    }
    logger.info(`Profile loaded: ${profile.fullName}`);

    // Step 2 — Check daily limit
    const todayCount = await getTodayApplicationCount();
    if (todayCount >= DAILY_LIMIT) {
      logger.info(`Daily limit (${DAILY_LIMIT}) already reached today. Stopping.`);
      await finalizeLog(log, { jobsFound, jobsScored, jobsApplied, jobsSkipped, jobsFailed, runErrors, status: 'completed' });
      isRunning = false;
      currentRunId = null;
      return;
    }
    const remainingSlots = DAILY_LIMIT - todayCount;
    logger.info(`Applications today: ${todayCount}/${DAILY_LIMIT}. Slots remaining: ${remainingSlots}`);

    // Step 3 — Scrape Jobs
    logger.info('Scraping job boards...');
    const pausedBoards = getPausedBoards(); // boards temporarily blocked due to repeated failures
    const rawJobs: RawJob[] = await runAllScrapers(pausedBoards);
    jobsFound = rawJobs.length;
    log.jobsFound = jobsFound;
    await log.save();
    logger.info(`Scraped ${jobsFound} total job listings`);

    // Step 4 — Deduplicate
    const newJobs = await filterNewJobs(rawJobs);
    jobsSkipped = rawJobs.length - newJobs.length;
    logger.info(`After deduplication: ${newJobs.length} new jobs to evaluate`);

    if (newJobs.length === 0) {
      logger.info('No new jobs found this cycle.');
      await finalizeLog(log, { jobsFound, jobsScored, jobsApplied, jobsSkipped, jobsFailed, runErrors, status: 'completed' });
      isRunning = false;
      currentRunId = null;
      return;
    }

    // Step 5 — Score Jobs
    logger.info('Scoring jobs with Claude AI...');
    const scoredJobs = await scoreJobsBatch(newJobs, profile);
    jobsScored = scoredJobs.length;
    log.jobsScored = jobsScored;
    await log.save();
    logger.info(`${jobsScored} jobs passed scoring threshold`);

    // Step 6 — Apply Loop
    const toApply = scoredJobs.slice(0, remainingSlots);
    logger.info(`Starting application loop for ${toApply.length} jobs...`);

    for (const { job, jobId, score } of toApply) {
      if (!isRunning) {
        logger.info('Agent stopped by user signal.');
        break;
      }

      const currentCount = await getTodayApplicationCount();
      if (currentCount >= DAILY_LIMIT) {
        logger.info(`Daily limit reached (${DAILY_LIMIT}). Stopping application loop.`);
        break;
      }

      // Check if board is paused
      const boardStatus = blockedBoards.get(job.jobBoard);
      if (boardStatus && new Date() < boardStatus.pausedUntil) {
        logger.warn(`Board ${job.jobBoard} is paused until ${boardStatus.pausedUntil.toISOString()}`);
        jobsSkipped++;
        continue;
      }

      logger.info(`Applying to: ${job.jobTitle} at ${job.company} (${job.jobBoard}) — Score: ${score.score}`);

      try {
        // Generate tailored content
        const content = await generateApplicationContent(job, profile, score);

        let applicationResult;

        // Handle Reddit email-only applications
        if (job.jobBoard === 'reddit' && job.jobUrl.startsWith('mailto:')) {
          const emailContent = await generateColdEmail(job, job.jobUrl.replace('mailto:', ''), profile, score);
          await Application.create({
            jobId,
            company: job.company,
            jobTitle: job.jobTitle,
            jobUrl: job.jobUrl,
            jobBoard: job.jobBoard,
            jobDescription: job.jobDescription,
            matchScore: score.score,
            matchedSkills: score.matchedSkills,
            missingSkills: score.missingSkills,
            recommendation: score.recommendation,
            cvSummaryUsed: content.cvSummary,
            coverLetterUsed: emailContent,
            status: 'email-pending',
            appliedAt: new Date(),
          });
          logger.info(`📧 Email draft saved for ${job.company} — awaiting manual send`);
          jobsApplied++;
        } else {
          // Normal Playwright application
          applicationResult = await applyToJob(job, content, profile, jobId);

          await Application.create({
            jobId,
            company: job.company,
            jobTitle: job.jobTitle,
            jobUrl: job.jobUrl,
            jobBoard: job.jobBoard,
            jobDescription: job.jobDescription,
            matchScore: score.score,
            matchedSkills: score.matchedSkills,
            missingSkills: score.missingSkills,
            recommendation: score.recommendation,
            cvSummaryUsed: content.cvSummary,
            coverLetterUsed: content.coverLetter,
            status: applicationResult.status,
            failReason: applicationResult.failReason || '',
            appliedAt: new Date(),
            screenshotPath: applicationResult.screenshotPath || '',
          });

          if (applicationResult.status === 'applied') {
            jobsApplied++;
            // Reset block count on success
            blockedBoards.delete(job.jobBoard);
          } else if (applicationResult.status === 'failed') {
            jobsFailed++;
            runErrors.push(`${job.company} (${job.jobBoard}): ${applicationResult.failReason}`);
            // Track board blocking
            trackBoardFailure(job.jobBoard);
          } else if (applicationResult.status === 'skipped') {
            jobsSkipped++;
          }
        }

        // Human-like delay between applications
        const delaySeconds = Math.floor(Math.random() * 60) + 30; // 30–90 seconds
        logger.info(`Waiting ${delaySeconds}s before next application...`);
        await randomDelay(delaySeconds * 1000, delaySeconds * 1000);

      } catch (error: any) {
        logger.error(`Unexpected error applying to ${job.company}:`, { error: error.message });
        runErrors.push(`${job.company}: ${error.message}`);
        jobsFailed++;

        // Save failed application
        try {
          await Application.findOneAndUpdate(
            { jobId },
            {
              $setOnInsert: {
                jobId, company: job.company, jobTitle: job.jobTitle,
                jobUrl: job.jobUrl, jobBoard: job.jobBoard,
                jobDescription: job.jobDescription, matchScore: score.score,
                status: 'failed', failReason: error.message, appliedAt: new Date(),
              }
            },
            { upsert: true }
          );
        } catch {}
      }

      // Update log every iteration
      log.jobsApplied = jobsApplied;
      log.jobsFailed = jobsFailed;
      log.jobsSkipped = jobsSkipped;
      log.runErrors = runErrors.slice(-20); // Keep last 20 errors
      await log.save();
    }

    await finalizeLog(log, { jobsFound, jobsScored, jobsApplied, jobsSkipped, jobsFailed, runErrors, status: 'completed' });
    logger.info(`✅ Agent run complete — Applied: ${jobsApplied}, Failed: ${jobsFailed}, Skipped: ${jobsSkipped}`);

  } catch (error: any) {
    logger.error('Agent crashed:', { error: error.message });
    runErrors.push(`CRASH: ${error.message}`);
    await finalizeLog(log, { jobsFound, jobsScored, jobsApplied, jobsSkipped, jobsFailed, runErrors, status: 'crashed' });
  } finally {
    isRunning = false;
    currentRunId = null;
  }
}

async function finalizeLog(
  log: IAgentLog,
  data: {
    jobsFound: number;
    jobsScored: number;
    jobsApplied: number;
    jobsSkipped: number;
    jobsFailed: number;
    runErrors: string[];
    status: 'completed' | 'partial' | 'crashed';
  }
): Promise<void> {
  log.completedAt = new Date();
  log.jobsFound = data.jobsFound;
  log.jobsScored = data.jobsScored;
  log.jobsApplied = data.jobsApplied;
  log.jobsSkipped = data.jobsSkipped;
  log.jobsFailed = data.jobsFailed;
  log.runErrors = data.runErrors.slice(-50);
  log.status = data.status;

  try {
    await log.save();
  } catch (error: any) {
    logger.error('Failed to save agent log:', error.message);
  }
}

function getPausedBoards(): string[] {
  const paused = Array.from(blockedBoards.entries())
    .filter(([, v]) => new Date() < v.pausedUntil)
    .map(([k]) => k);

  if (paused.length > 0) {
    logger.warn(`Paused boards (will be skipped): ${paused.join(', ')}`);
  }
  return paused;
}

function trackBoardFailure(board: string): void {
  const current = blockedBoards.get(board) || { count: 0, pausedUntil: new Date(0) };
  current.count++;
  if (current.count >= 3) {
    const pauseUntil = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    current.pausedUntil = pauseUntil;
    logger.warn(`Board ${board} blocked 3 times in a row — paused for 24 hours`);
  }
  blockedBoards.set(board, current);
}
