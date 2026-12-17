// The Muse — free public API, no key required, no anti-bot
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface MuseJob {
  id: number;
  name: string;
  short_name: string;
  company: { name: string };
  locations: { name: string }[];
  levels: { name: string }[];
  refs: { landing_page: string };
  contents: string;
}

interface MuseResponse {
  results: MuseJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeTheMuse(): Promise<RawJob[]> {
  try {
    const allJobs: RawJob[] = [];
    const categories = ['Software Engineer', 'Data Science', 'IT & Systems'];

    for (const cat of categories) {
      try {
        const data = await getJSON<MuseResponse>(
          `https://www.themuse.com/api/public/jobs?category=${encodeURIComponent(cat)}&level=Mid%20Level&level=Senior%20Level&page=1&descending=true`
        );

        const jobs = (data.results || [])
          .filter((j) => DEV_KEYWORDS.test(j.name))
          .map((j) => ({
            company: j.company?.name || 'Unknown',
            jobTitle: j.name,
            jobUrl: j.refs?.landing_page || '',
            jobBoard: 'themuse',
            jobDescription: `${j.name} at ${j.company?.name}. ${(j.contents || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
            location: j.locations?.[0]?.name || 'Remote',
          }))
          .filter((j) => j.jobUrl);

        allJobs.push(...jobs);
      } catch {}
    }

    return deduplicateJobs(allJobs);
  } catch (e: any) {
    logger.warn('TheMuse scrape failed:', e.message);
    return [];
  }
}
