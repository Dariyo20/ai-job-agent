import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface HimalayasJob {
  id: string;
  title: string;
  company: { name: string };
  url: string;
  applyUrl: string;
  description: string;
  location: string;
  tags: string[];
}

interface HimalayasResponse {
  jobs: HimalayasJob[];
}

export async function scrapeHimalayas(): Promise<RawJob[]> {
  try {
    const data = await getJSON<HimalayasResponse>(
      'https://himalayas.app/jobs/api?q=developer&limit=30&remote=true'
    );

    const devKeywords = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript/i;

    return deduplicateJobs(
      (data.jobs || [])
        .filter((j) => devKeywords.test(j.title))
        // Only keep entries with a usable apply link and a real company name.
        .map((j) => {
          const url = j.applyUrl || j.url || (j.id ? `https://himalayas.app/jobs/${j.id}` : '');
          const company = j.company?.name || '';
          return { j, url, company };
        })
        .filter(({ url, company }) => /^https?:\/\//.test(url) && !url.includes('undefined') && company)
        .map(({ j, url, company }) => ({
          company,
          jobTitle: j.title,
          jobUrl: url,
          jobBoard: 'himalayas',
          jobDescription: `${j.title} at ${company}. Tags: ${(j.tags || []).join(', ')}. ${j.description?.substring(0, 400) || ''}`,
          location: j.location || 'Remote',
        }))
    );
  } catch (e: any) {
    logger.debug('Himalayas scrape failed:', e.message);
    return [];
  }
}
