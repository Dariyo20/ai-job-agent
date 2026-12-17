// Arbeitnow — free public REST API, no key needed, no anti-bot
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface ArbeitnowJob {
  slug: string;
  company_name: string;
  title: string;
  description: string;
  remote: boolean;
  url: string;
  location: string;
  tags: string[];
  job_types: string[];
  created_at: string;
}

interface ArbeitnowResponse {
  data: ArbeitnowJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeArbeitnow(): Promise<RawJob[]> {
  try {
    const pages = [1, 2, 3]; // fetch 3 pages = ~75 jobs
    const allJobs: RawJob[] = [];

    for (const page of pages) {
      try {
        const data = await getJSON<ArbeitnowResponse>(
          `https://arbeitnow.com/api/job-board-api?page=${page}`
        );
        const jobs = data.data
          .filter((j) => DEV_KEYWORDS.test(j.title))
          .map((j) => ({
            company: j.company_name,
            jobTitle: j.title,
            jobUrl: j.url,
            jobBoard: 'arbeitnow',
            jobDescription: `${j.title} at ${j.company_name}. ${j.description.replace(/<[^>]+>/g, '').substring(0, 600)}`,
            location: j.remote ? 'Remote' : (j.location || 'Remote'),
          }));
        allJobs.push(...jobs);
      } catch {}
    }

    return deduplicateJobs(allJobs);
  } catch (e: any) {
    logger.warn('Arbeitnow scrape failed:', e.message);
    return [];
  }
}
