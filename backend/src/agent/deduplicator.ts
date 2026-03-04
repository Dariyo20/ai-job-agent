import crypto from 'crypto';
import { Application } from '../models/Application';
import { logger } from '../utils/logger';

export interface RawJob {
  company: string;
  jobTitle: string;
  jobUrl: string;
  jobBoard: string;
  jobDescription: string;
  location?: string;
}

export function generateJobFingerprint(job: RawJob): string {
  const company = (job.company || '').toLowerCase().trim();
  const title = (job.jobTitle || '').toLowerCase().trim();
  // Normalize URL: remove query params and trailing slash
  let url = '';
  try {
    const parsed = new URL(job.jobUrl);
    url = parsed.hostname + parsed.pathname.replace(/\/$/, '');
  } catch {
    url = (job.jobUrl || '').toLowerCase().trim();
  }
  const raw = `${company}::${title}::${url}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function filterNewJobs(jobs: RawJob[]): Promise<{ job: RawJob; jobId: string }[]> {
  const fingerprints = jobs.map((job) => ({
    job,
    jobId: generateJobFingerprint(job),
  }));

  const ids = fingerprints.map((f) => f.jobId);
  const existing = await Application.find({ jobId: { $in: ids } }).select('jobId').lean();
  const existingSet = new Set(existing.map((e) => e.jobId));

  const newJobs = fingerprints.filter((f) => !existingSet.has(f.jobId));
  logger.info(`Deduplication: ${jobs.length} total → ${newJobs.length} new (${existingSet.size} already applied)`);
  return newJobs;
}

export async function hasApplied(jobId: string): Promise<boolean> {
  const exists = await Application.findOne({ jobId }).lean();
  return !!exists;
}
