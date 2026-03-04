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
JOB DESCRIPTION: ${job.jobDescription.substring(0, 3000)}

CANDIDATE PROFILE: ${profileSummary}

Return this exact JSON:
{
  "score": 85,
  "matchedSkills": ["React", "Node.js"],
  "missingSkills": ["Python"],
  "recommendation": "Strong match. Emphasize real-time experience.",
  "applyDecision": true
}

score is 0-100. applyDecision is true if score >= ${profile.minMatchScore || 70}.`;

  try {
    const result = await callClaudeJSON<ScoreResult>({ system: SYSTEM_PROMPT, user: userPrompt });
    return result;
  } catch (error: any) {
    logger.error('Failed to score job:', { job: job.jobTitle, error: error.message });
    return {
      score: 0,
      matchedSkills: [],
      missingSkills: [],
      recommendation: 'Scoring failed',
      applyDecision: false,
    };
  }
}

export async function scoreJobsBatch(
  jobs: { job: RawJob; jobId: string }[],
  profile: IProfile
): Promise<{ job: RawJob; jobId: string; score: ScoreResult }[]> {
  const results: { job: RawJob; jobId: string; score: ScoreResult }[] = [];
  const minScore = profile.minMatchScore || 70;

  for (const item of jobs) {
    // Skip blacklisted companies immediately
    const isBlacklisted = (profile.blacklistedCompanies || []).some(
      (b) => item.job.company.toLowerCase().includes(b.toLowerCase())
    );
    if (isBlacklisted) {
      logger.info(`Skipping blacklisted company: ${item.job.company}`);
      continue;
    }

    const score = await scoreJob(item.job, profile);
    if (score.score >= minScore) {
      results.push({ ...item, score });
    } else {
      logger.debug(`Job below threshold (${score.score}/${minScore}): ${item.job.jobTitle} at ${item.job.company}`);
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
