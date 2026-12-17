// Jobicy — free public JSON API, no key, no anti-bot
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface JobicyJob {
  id: number;
  url: string;
  jobTitle: string;
  companyName: string;
  jobIndustry: string[];
  jobType: string[];
  jobGeo: string;
  jobLevel: string;
  jobExcerpt: string;
  jobDescription: string;
  pubDate: string;
}

interface JobicyResponse {
  jobs: JobicyJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeJobicy(): Promise<RawJob[]> {
  try {
    const data = await getJSON<JobicyResponse>(
      'https://jobicy.com/api/v2/remote-jobs?count=50&industry=engineering'
    );

    const jobs = (data.jobs || [])
      .filter((j) => DEV_KEYWORDS.test(j.jobTitle))
      .map((j) => ({
        company: j.companyName,
        jobTitle: j.jobTitle,
        jobUrl: j.url,
        jobBoard: 'jobicy',
        jobDescription: `${j.jobTitle} at ${j.companyName}. ${(j.jobExcerpt || j.jobDescription || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
        location: j.jobGeo || 'Remote',
      }));

    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('Jobicy scrape failed:', e.message);
    return [];
  }
}
