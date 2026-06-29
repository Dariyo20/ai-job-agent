// Adzuna — aggregator JSON API, requires free app_id + app_key
// Register at https://developer.adzuna.com/ (free tier: 250 requests/day)
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface AdzunaJob {
  title: string;
  company: { display_name: string };
  location: { display_name: string };
  redirect_url: string;
  description: string;
}

interface AdzunaResponse {
  results: AdzunaJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;
// Adzuna is country-scoped; these cover most English-language remote listings
const COUNTRIES = ['gb', 'us'];

export async function scrapeAdzuna(): Promise<RawJob[]> {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) {
    logger.warn('Adzuna skipped: ADZUNA_APP_ID / ADZUNA_APP_KEY not set');
    return [];
  }

  try {
    const allJobs: RawJob[] = [];
    for (const country of COUNTRIES) {
      try {
        const data = await getJSON<AdzunaResponse>(
          `https://api.adzuna.com/v1/api/jobs/${country}/search/1` +
            `?app_id=${appId}&app_key=${appKey}` +
            `&results_per_page=50&what=software%20developer&what_or=remote&content-type=application/json`
        );
        const jobs = (data.results || [])
          .filter((j) => DEV_KEYWORDS.test(j.title))
          .map((j) => ({
            company: j.company?.display_name || 'Unknown',
            jobTitle: j.title,
            jobUrl: j.redirect_url,
            jobBoard: 'adzuna',
            jobDescription: `${j.title} at ${j.company?.display_name || 'Unknown'}. ${(j.description || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
            location: j.location?.display_name || 'Remote',
          }));
        allJobs.push(...jobs);
      } catch {}
    }

    return deduplicateJobs(allJobs);
  } catch (e: any) {
    logger.warn('Adzuna scrape failed:', e.message);
    return [];
  }
}
