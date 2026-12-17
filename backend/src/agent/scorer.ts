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

const SYSTEM_PROMPT = `You are a strict technical recruiter matching a software engineer to jobs. Be conservative: most jobs are NOT a strong match. Return ONLY a JSON object, no other text, no markdown.

SCORING RULES (0-100):
- Score is about THIS SPECIFIC ROLE matching the candidate's target roles AND tech stack, not just any keyword overlap.
- Score BELOW 40 if the role is a different discipline: QA / test / SDET, engineering management or "Manager"/"Head"/"Lead Manager", project/product management (PM/Product Owner/Scrum Master), data/ML-only, DevOps/SRE-only, or design.
- Score BELOW 40 if the PRIMARY language/stack is one the candidate does not use (e.g. PHP, Ruby/Rails, .NET/C#, Java, Go, Python-only, Salesforce) even if some generic skills overlap.
- Score 65+ ONLY for genuine software engineering roles that match the candidate's stack: Node.js, TypeScript, JavaScript, React, Next.js, Express, full-stack, backend, or frontend web roles.
- A generic skill list overlapping (Git, AWS, REST) is NOT enough on its own.`;

// The score a job must reach to be applied to. The AGENT_MIN_MATCH_SCORE env
// var (settable as a GitHub secret) overrides the profile's stored value, so
// you can tune how picky the agent is without re-seeding the database. Falls
// back to the profile value, then to 70.
export function resolveMinScore(profile: IProfile): number {
  const envRaw = (process.env.AGENT_MIN_MATCH_SCORE || '').trim();
  const envVal = parseInt(envRaw, 10);
  if (envRaw && Number.isFinite(envVal) && envVal >= 0 && envVal <= 100) return envVal;
  return Number(profile.minMatchScore) || 70;
}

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

  const minScore = resolveMinScore(profile);
  try {
    const result = await callClaudeJSON<ScoreResult>({
      system: SYSTEM_PROMPT,
      user: userPrompt,
      // Deterministic keyword scorer: used as-is in template mode, or as the
      // fallback if the AI provider fails. Never returns a dead score of 0.
      template: () => JSON.stringify(scoreJobDeterministic(job, profile, minScore)),
    });
    return result;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Failed to score job:', { job: job.jobTitle, error: message });
    // Last-resort deterministic score so a provider failure never silently
    // zeroes out every job (which would make the agent apply to nothing).
    return scoreJobDeterministic(job, profile, minScore);
  }
}

// Words/tokens that indicate a primary stack the candidate does NOT work in.
const OFF_STACK_RE = /\b(php|laravel|ruby|rails|\.net|c#|c\+\+|java\b|spring boot|spring\b|golang|\bgo\b|rust|salesforce|python-only|django|flask|scala|kotlin|swift|objective-c|embedded)\b/i;
const CORE_STACK_RE = /\b(node\.?js|node|react|next\.?js|typescript|javascript|express|mern|mongo|graphql|full.?stack|front.?end|back.?end)\b/i;
const OFF_DISCIPLINE_RE = /\b(qa engineer|sdet|test engineer|scrum master|product owner|product manager|project manager|data scientist|machine learning|\bml\b|designer|ui\/ux|devops engineer|site reliability|\bsre\b)\b/i;

// Does a skill token appear in the text? Handles dotted/spaced names loosely.
function skillMatches(skill: string, text: string): boolean {
  const s = skill.trim().toLowerCase();
  if (!s) return false;
  const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // word-ish boundary that tolerates ., +, # in tech names (node.js, c#, c++)
  return new RegExp(`(^|[^a-z0-9+#.])${esc}([^a-z0-9+#.]|$)`, 'i').test(text);
}

// Deterministic 0-100 keyword scorer grounded in the candidate profile.
// Mirrors the SYSTEM_PROMPT rules: core-stack roles score high, off-stack or
// off-discipline roles are forced below 40.
export function scoreJobDeterministic(job: RawJob, profile: IProfile, minScore: number): ScoreResult {
  const title = (job.jobTitle || '').toLowerCase();
  const text = `${job.jobTitle || ''} ${job.jobDescription || ''}`.toLowerCase();
  const skills = profile.skills || [];

  const matchedSkills = skills.filter((sk) => skillMatches(sk, text));
  const titleRel = titleRelevance(job.jobTitle || '');
  const coreStack = CORE_STACK_RE.test(text);
  const offStackTitle = OFF_STACK_RE.test(title) && !CORE_STACK_RE.test(title);
  const offDiscipline = OFF_DISCIPLINE_RE.test(title);

  let score = 40;
  score += Math.min(matchedSkills.length, 6) * 7; // up to +42 for skill overlap
  score += titleRel * 5;                           // +/- from title relevance
  if (coreStack) score += 10;                      // description mentions the stack
  if (CORE_STACK_RE.test(title)) score += 8;       // title itself is on-stack

  // Hard ceilings for roles the candidate does not fit (keeps parity with the
  // LLM scoring rules: these must land below 40).
  if (offDiscipline) score = Math.min(score, 35);
  if (offStackTitle) score = Math.min(score, 35);
  if (!coreStack && matchedSkills.length < 2) score = Math.min(score, 45);

  score = Math.max(0, Math.min(100, Math.round(score)));

  // Common stacks the candidate lacks that appear in the posting.
  const missingSkills = ['Python', 'Java', 'Go', 'PHP', 'Ruby', 'C#', '.NET', 'Django', 'Rails']
    .filter((m) => skillMatches(m, text) && !skills.some((sk) => sk.toLowerCase() === m.toLowerCase()));

  const applyDecision = score >= minScore;
  const recommendation = applyDecision
    ? `Keyword match: ${matchedSkills.slice(0, 5).join(', ') || 'core web stack'}. Emphasize ${(matchedSkills[0] || profile.targetRoles?.[0] || 'full-stack')} experience.`
    : offDiscipline
      ? 'Different discipline from the candidate target roles.'
      : offStackTitle
        ? 'Primary stack is outside the candidate JS/TS/Node/React focus.'
        : 'Insufficient overlap with the candidate stack and target roles.';

  return { score, matchedSkills, missingSkills, recommendation, applyDecision };
}

const SCORING_BATCH_SIZE = 1;
// Cap jobs scored per run to stay within the AI provider's (free-tier) quota.
const MAX_SCORE_JOBS = parseInt(process.env.AGENT_MAX_SCORE_JOBS || '20', 10);

// Skip roles the candidate clearly does not fit BEFORE spending an AI call:
// too senior/management, requiring many years, or US-onsite with no sponsorship.
const SENIOR_TITLE_RE = /\b(engineering manager|manager|principal|staff engineer|distinguished|director|\bvp\b|head of|architect|lead engineer|tech lead)\b/i;
const MANY_YEARS_RE = /\b(?:8|9|10|1[1-9]|20)\+?\s*years/i;
const NO_SPONSOR_RE = /no (?:visa )?sponsorship|not able to sponsor|unable to sponsor|must be (?:legally )?authorized to work in the (?:us|u\.s\.|united states)|us[- ]based (?:candidates )?only|onsite only|clearance required|security clearance/i;

function disqualify(job: RawJob): string | null {
  const t = job.jobTitle || '';
  const d = `${job.jobTitle} ${job.jobDescription}`;
  if (SENIOR_TITLE_RE.test(t)) return 'too senior / management';
  if (MANY_YEARS_RE.test(d)) return 'requires many years';
  if (NO_SPONSOR_RE.test(d)) return 'US-onsite / no sponsorship';
  return null;
}

export async function scoreJobsBatch(
  jobs: { job: RawJob; jobId: string }[],
  profile: IProfile
): Promise<{ job: RawJob; jobId: string; score: ScoreResult }[]> {
  const results: { job: RawJob; jobId: string; score: ScoreResult }[] = [];
  const minScore = resolveMinScore(profile);

  // Filter out blacklisted companies first
  const notBlacklisted = jobs.filter((item) => {
    const isBlacklisted = (profile.blacklistedCompanies || []).some(
      (b) => item.job.company.toLowerCase() === b.toLowerCase()
             || item.job.company.toLowerCase().split(/\s+/).includes(b.toLowerCase())
    );
    if (isBlacklisted) {
      logger.info(`Skipping blacklisted company: ${item.job.company}`);
    }
    return !isBlacklisted;
  });

  // Drop roles the candidate clearly does not qualify for (before spending AI calls)
  const fitting = notBlacklisted.filter((item) => {
    const reason = disqualify(item.job);
    if (reason) logger.debug(`Skipping (${reason}): ${item.job.jobTitle}`);
    return !reason;
  });
  if (notBlacklisted.length > fitting.length) {
    logger.info(`Targeting filter: dropped ${notBlacklisted.length - fitting.length} ill-fitting roles, ${fitting.length} remain.`);
  }

  // Pre-rank by a cheap title heuristic so the limited scoring budget is spent
  // on the most relevant roles (not a random first-N).
  const ranked = [...fitting].sort((a, b) => titleRelevance(b.job.jobTitle) - titleRelevance(a.job.jobTitle));

  // Cap per run to fit the AI provider quota (avoids free-tier 429s)
  const eligible = ranked.slice(0, MAX_SCORE_JOBS);
  if (ranked.length > eligible.length) {
    logger.info(`Scoring top ${MAX_SCORE_JOBS} of ${ranked.length} eligible jobs (by title relevance) this run.`);
  }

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

// Cheap title-only relevance for pre-ranking (no API call). Favors the
// candidate's stack, penalizes off-stack / non-engineering roles.
function titleRelevance(title: string): number {
  const t = (title || '').toLowerCase();
  let score = 0;
  if (/node|react|next\.?js|typescript|javascript|full.?stack|fullstack|front.?end|back.?end|software engineer|web developer|mern/.test(t)) score += 3;
  if (/senior|staff|lead engineer/.test(t)) score += 1;
  if (/qa|test|sdet|manager|head of|director|scrum|product owner|product manager|designer|\bphp\b|\bruby\b|rails|\.net|c#|golang|\bgo\b|salesforce|data scientist|devops|sre/.test(t)) score -= 4;
  return score;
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
