// Working Nomads — free public JSON feed, no key, no anti-bot
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface WorkingNomadsJob {
  url: string;
  title: string;
  description: string;
  company_name: string;
  category_name: string;
  tags: string;
  location: string;
  pub_date: string;
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|back.?end|react|node|javascript|typescript|software|web/i;

export async function scrapeWorkingNomads(): Promise<RawJob[]> {
  try {
    const data = await getJSON<WorkingNomadsJob[]>(
      'https://www.workingnomads.com/api/exposed_jobs/'
    );

    const jobs = (data || [])
      .filter((j) => j.category_name === 'Development' || DEV_KEYWORDS.test(j.title))
      .filter((j) => DEV_KEYWORDS.test(j.title))
      .map((j) => ({
        company: j.company_name || 'Unknown',
        jobTitle: j.title,
        jobUrl: j.url.startsWith('http') ? j.url : `https://www.workingnomads.com${j.url}`,
        jobBoard: 'workingnomads',
        jobDescription: `${j.title} at ${j.company_name}. ${(j.description || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
        location: j.location || 'Remote',
      }));

    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('Working Nomads scrape failed:', e.message);
    return [];
  }
}
