import { callClaudeJSON } from '../services/claude';
import { IProfile } from '../models/Profile';
import { RawJob } from './deduplicator';
import { logger } from '../utils/logger';

export interface ScoreResult {
  score: number;
  matchedSkills: string[];
  missingSkills: string[];
  recommendation: string;
  applyDecision: boolean;
}

const SYSTEM_PROMPT = `You are a job matching expert. Return ONLY a JSON object, no other text, no markdown.`;

export async function scoreJob(job: RawJob, profile: IProfile): Promise<ScoreResult> {
  const profileSummary = buildProfileSummary(profile);

  const userPrompt = `Score this job against the candidate profile.

JOB TITLE: ${job.jobTitle}
COMPANY: ${job.company}
JOB BOARD: ${job.jobBoard}
JOB DESCRIPTION: ${job.jobDescription.length > 3000 ? job.jobDescription.substring(0, 3000) + '\n[...truncated]' : job.jobDescription}

CANDIDATE PROFILE: ${profileSummary}

Return this exact JSON:
{
  "score": 85,
  "matchedSkills": ["React", "Node.js"],
  "missingSkills": ["Python"],
  "recommendation": "Strong match. Emphasize real-time experience.",
  "applyDecision": true
}

score is 0-100. applyDecision is true if score >= ${Number(profile.minMatchScore) || 70}.`;

  try {
    const result = await callClaudeJSON<ScoreResult>({ system: SYSTEM_PROMPT, user: userPrompt });
    return result;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Failed to score job:', { job: job.jobTitle, error: message });
    return {
      score: 0,
      matchedSkills: [],
      missingSkills: [],
      recommendation: 'Scoring failed',
      applyDecision: false,
    };
  }
}

const SCORING_BATCH_SIZE = 5;

export async function scoreJobsBatch(
  jobs: { job: RawJob; jobId: string }[],
  profile: IProfile
): Promise<{ job: RawJob; jobId: string; score: ScoreResult }[]> {
  const results: { job: RawJob; jobId: string; score: ScoreResult }[] = [];
  const minScore = profile.minMatchScore || 70;

  // Filter out blacklisted companies first
  const eligible = jobs.filter((item) => {
    const isBlacklisted = (profile.blacklistedCompanies || []).some(
      (b) => item.job.company.toLowerCase() === b.toLowerCase()
             || item.job.company.toLowerCase().split(/\s+/).includes(b.toLowerCase())
    );
    if (isBlacklisted) {
      logger.info(`Skipping blacklisted company: ${item.job.company}`);
    }
    return !isBlacklisted;
  });

  // Score in parallel batches
  for (let i = 0; i < eligible.length; i += SCORING_BATCH_SIZE) {
    const batch = eligible.slice(i, i + SCORING_BATCH_SIZE);
    const scored = await Promise.all(
      batch.map(async (item) => {
        const score = await scoreJob(item.job, profile);
        return { ...item, score };
      })
    );

    for (const entry of scored) {
      if (entry.score.score >= minScore) {
        results.push(entry);
      } else {
        logger.debug(`Job below threshold (${entry.score.score}/${minScore}): ${entry.job.jobTitle} at ${entry.job.company}`);
      }
    }
  }

  // Sort by score descending
  results.sort((a, b) => b.score.score - a.score.score);
  logger.info(`Scoring complete: ${results.length} jobs above threshold out of ${jobs.length} evaluated`);
  return results;
}

function buildProfileSummary(profile: IProfile): string {
  return `
Name: ${profile.fullName}
Location: ${profile.location}
Experience: ${profile.experienceYears} years
Skills: ${profile.skills.join(', ')}
Target Roles: ${profile.targetRoles.join(', ')}
Target Locations: ${profile.targetLocations.join(', ')}
Prefer Remote: ${profile.preferRemote}
CV Summary: ${profile.cvText.substring(0, 800)}
`.trim();
}
