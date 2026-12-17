import { v4 as uuidv4 } from 'uuid';
import { Profile } from '../models/Profile';
import { Application } from '../models/Application';
import { AgentLog, IAgentLog } from '../models/AgentLog';
import { BoardBlock } from '../models/BoardBlock';
import { filterNewJobs, isApplicableJob, RawJob } from './deduplicator';
import { scoreJobsBatch } from './scorer';
import { generateApplicationContent, generateColdEmail } from './writer';
import { applyToJob, randomDelay, closeBrowser } from './applier';
import { logger } from '../utils/logger';
import { runAllScrapers } from '../scrapers';
import { sendDailyReport, ReportRow, LeadRow } from '../services/mailer';
import { processTelegramCommands } from '../telegram/commands';
import { notifyApplied, notifyColdEmail, notifyManualReview, notifyRunDigest, notifyStartup } from '../telegram/bot';
import { getAiMode } from '../services/claude';
import { runInboxCheck } from '../inbox/monitor';

const DAILY_LIMIT = parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10);
// Draft/review mode: do everything (scrape, score, write cover letters) but do
// NOT submit anything. Saves drafts and emails the report so you can review.
const DRY_RUN = process.env.AGENT_DRY_RUN === 'true';

let isRunning = false;
let currentRunId: string | null = null;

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
  const runStart = new Date();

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
  let jobsDrafted = 0;
  let coldEmails = 0;
  let manualReviews = 0;
  let leadRows: LeadRow[] = [];
  const runErrors: string[] = [];

  // Submissions are held back in draft mode. That can come from the env flag or
  // from a /pause command sent to the Telegram bot.
  let draftMode = DRY_RUN;
  try {
    const { paused } = await processTelegramCommands();
    if (paused) {
      draftMode = true;
      logger.info('⏸ Telegram pause active — preparing drafts only, NOT submitting.');
    }
  } catch (err: unknown) {
    logger.warn('Telegram command check skipped:', err instanceof Error ? err.message : String(err));
  }

  if (draftMode) {
    logger.info('🟡 DRAFT MODE active — applications will be prepared and reported for review, NOT submitted.');
  }
  await notifyStartup(getAiMode(), draftMode);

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
    const pausedBoards = await getPausedBoards(); // boards temporarily blocked due to repeated failures
    const scrapedJobs: RawJob[] = await runAllScrapers(pausedBoards);
    // Drop low-quality entries (no real company / broken link) before anything else
    const rawJobs = scrapedJobs.filter(isApplicableJob);
    const droppedInvalid = scrapedJobs.length - rawJobs.length;
    if (droppedInvalid > 0) logger.info(`Filtered out ${droppedInvalid} low-quality listings (no company / bad link).`);
    jobsFound = rawJobs.length;
    log.jobsFound = jobsFound;
    await log.save();
    logger.info(`Scraped ${scrapedJobs.length} listings, ${rawJobs.length} usable`);

    // Build the "Job Leads" list for the report: relevant scraped jobs (deduped
    // by URL), so the daily email always has plenty of jobs even beyond the
    // AI-scored matches. No API cost.
    const seenLeadUrls = new Set<string>();
    leadRows = rawJobs
      .filter((j) => {
        if (seenLeadUrls.has(j.jobUrl)) return false;
        seenLeadUrls.add(j.jobUrl);
        return true;
      })
      .slice(0, 120)
      .map((j) => ({ jobTitle: j.jobTitle, company: j.company, jobBoard: j.jobBoard, jobUrl: j.jobUrl, location: j.location }));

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

      // Check if board is paused (DB-backed)
      const boardBlock = await BoardBlock.findOne({ board: job.jobBoard });
      if (boardBlock && new Date() < boardBlock.pausedUntil) {
        logger.warn(`Board ${job.jobBoard} is paused until ${boardBlock.pausedUntil.toISOString()}`);
        jobsSkipped++;
        continue;
      }

      logger.info(`Applying to: ${job.jobTitle} at ${job.company} (${job.jobBoard}) — Score: ${score.score}`);

      try {
        // Generate tailored content
        const content = await generateApplicationContent(job, profile, score);

        // DRAFT MODE — prepare and save, but do not submit anything
        if (draftMode) {
          const isEmail = job.jobUrl.startsWith('mailto:');
          const letter = isEmail
            ? await generateColdEmail(job, job.jobUrl.replace('mailto:', ''), profile, score)
            : content.coverLetter;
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
            coverLetterUsed: letter,
            status: 'draft',
            appliedAt: new Date(),
          });
          jobsDrafted++;
          logger.info(`📝 [DRAFT] ${job.jobTitle} at ${job.company} (score ${score.score}) prepared, not submitted`);
          log.jobsApplied = jobsDrafted;
          await log.save();
          await randomDelay(500, 1200);
          continue;
        }

        let applicationResult;

        // Handle email-only applications (Reddit, HN "who is hiring", etc.)
        if (job.jobUrl.startsWith('mailto:')) {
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
          coldEmails++;
          const subjectLine = (emailContent.match(/^Subject:\s*(.+)$/im)?.[1] || `Application for ${job.jobTitle}`).trim();
          await notifyColdEmail({
            email: job.jobUrl.replace('mailto:', ''),
            company: job.company,
            subject: subjectLine,
            preview: emailContent.replace(/^Subject:.*$/im, '').trim(),
          });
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
            await BoardBlock.deleteOne({ board: job.jobBoard });
            await notifyApplied({
              company: job.company,
              role: job.jobTitle,
              source: job.jobBoard,
              score: score.score,
              pitch: score.recommendation || content.cvSummary,
              url: job.jobUrl,
            });
          } else if (applicationResult.status === 'failed') {
            jobsFailed++;
            runErrors.push(`${job.company} (${job.jobBoard}): ${applicationResult.failReason}`);
            await trackBoardFailure(job.jobBoard);
          } else if (applicationResult.status === 'draft') {
            // Form had required fields the agent could not complete — saved for manual finish
            jobsDrafted++;
            manualReviews++;
            await notifyManualReview({
              company: job.company,
              role: job.jobTitle,
              url: job.jobUrl,
              reason: applicationResult.failReason || 'Form needs manual completion',
              coverLetter: content.coverLetter,
            });
          } else if (applicationResult.status === 'skipped') {
            jobsSkipped++;
            // A CAPTCHA / login wall means the human must finish it manually.
            if (/captcha|login|wall|unsupported/i.test(applicationResult.failReason || '')) {
              manualReviews++;
              await notifyManualReview({
                company: job.company,
                role: job.jobTitle,
                url: job.jobUrl,
                reason: applicationResult.failReason || 'Blocked (CAPTCHA / login wall)',
                coverLetter: content.coverLetter,
              });
            }
          }
        }

        // Human-like delay between applications (30–90 seconds)
        const delayMin = 30 * 1000;
        const delayMax = 90 * 1000;
        const delaySec = Math.round(delayMin / 1000 + Math.random() * ((delayMax - delayMin) / 1000));
        logger.info(`Waiting ${delaySec}s before next application...`);
        await randomDelay(delayMin, delayMax);

      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`Unexpected error applying to ${job.company}:`, { error: message });
        runErrors.push(`${job.company}: ${message}`);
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
                status: 'failed', failReason: message, appliedAt: new Date(),
              }
            },
            { upsert: true }
          );
        } catch (upsertErr: unknown) {
          const upsertMsg = upsertErr instanceof Error ? upsertErr.message : String(upsertErr);
          logger.error(`Failed to save failed application for ${job.company}:`, upsertMsg);
        }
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

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Agent crashed:', { error: message });
    runErrors.push(`CRASH: ${message}`);
    await finalizeLog(log, { jobsFound, jobsScored, jobsApplied, jobsSkipped, jobsFailed, runErrors, status: 'crashed' });
  } finally {
    await closeBrowser();

    // Email the daily report (all applications attempted in this run)
    try {
      const apps = await Application.find({ appliedAt: { $gte: runStart } }).lean();
      const rows: ReportRow[] = apps.map((a: any) => ({
        jobTitle: a.jobTitle,
        company: a.company,
        jobBoard: a.jobBoard,
        matchScore: a.matchScore,
        status: a.status,
        jobUrl: a.jobUrl,
        coverLetter: a.coverLetterUsed || '',
        failReason: a.failReason || '',
      }));
      await sendDailyReport(rows, { runId, jobsFound, jobsScored, jobsApplied, jobsFailed, jobsSkipped, jobsDrafted, dryRun: draftMode }, leadRows);
    } catch (err: unknown) {
      logger.warn('Could not send daily report:', err instanceof Error ? err.message : String(err));
    }

    // Telegram end-of-run digest
    try {
      await notifyRunDigest({
        runId,
        mode: getAiMode(),
        draftMode,
        jobsFound, jobsScored, jobsApplied, jobsDrafted, jobsFailed, jobsSkipped,
        coldEmails, manualReviews,
      });
    } catch (err: unknown) {
      logger.warn('Could not send Telegram digest:', err instanceof Error ? err.message : String(err));
    }

    // Scan the inbox for interview/assessment replies (fires 🚨 alerts).
    try {
      await runInboxCheck();
    } catch (err: unknown) {
      logger.warn('Inbox check failed:', err instanceof Error ? err.message : String(err));
    }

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
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Failed to save agent log:', message);
  }
}

async function getPausedBoards(): Promise<string[]> {
  const blocks = await BoardBlock.find({ pausedUntil: { $gt: new Date() } });
  const paused = blocks.map((b) => b.board);

  if (paused.length > 0) {
    logger.warn(`Paused boards (will be skipped): ${paused.join(', ')}`);
  }
  return paused;
}

async function trackBoardFailure(board: string): Promise<void> {
  const block = await BoardBlock.findOneAndUpdate(
    { board },
    { $inc: { failCount: 1 } },
    { upsert: true, new: true }
  );

  if (block.failCount >= 3) {
    block.pausedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
    await block.save();
    logger.warn(`Board ${board} blocked ${block.failCount} times — paused for 24 hours`);
  }
}
