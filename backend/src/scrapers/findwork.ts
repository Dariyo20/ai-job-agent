// Findwork.dev — free JSON API, requires API key (header: Authorization: Token <key>)
// Get a free key at https://findwork.dev/developers/
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface FindworkJob {
  id: number;
  role: string;
  company_name: string;
  location: string;
  remote: boolean;
  url: string;
  text: string;
  keywords: string[];
  date_posted: string;
}

interface FindworkResponse {
  results: FindworkJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeFindwork(): Promise<RawJob[]> {
  const apiKey = process.env.FINDWORK_API_KEY;
  if (!apiKey) {
    logger.warn('Findwork skipped: FINDWORK_API_KEY not set');
    return [];
  }

  try {
    const allJobs: RawJob[] = [];
    // Findwork supports search + remote filtering and is paginated
    for (const page of [1, 2]) {
      try {
        const data = await getJSON<FindworkResponse>(
          `https://findwork.dev/api/jobs/?search=developer&remote=true&page=${page}`,
          { headers: { Authorization: `Token ${apiKey}` } }
        );
        const jobs = (data.results || [])
          .filter((j) => DEV_KEYWORDS.test(j.role))
          .map((j) => ({
            company: j.company_name,
            jobTitle: j.role,
            jobUrl: j.url,
            jobBoard: 'findwork',
            jobDescription: `${j.role} at ${j.company_name}. ${(j.text || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
            location: j.remote ? 'Remote' : (j.location || 'Remote'),
          }));
        allJobs.push(...jobs);
      } catch {}
    }

    return deduplicateJobs(allJobs);
  } catch (e: any) {
    logger.warn('Findwork scrape failed:', e.message);
    return [];
  }
}
