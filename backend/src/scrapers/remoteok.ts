// RemoteOK — free public JSON API, no key, very low anti-bot
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface RemoteOKJob {
  slug: string;
  id: string;
  epoch: number;
  date: string;
  company: string;
  company_logo: string;
  position: string;
  tags: string[];
  description: string;
  url: string;
  location: string;
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeRemoteOK(): Promise<RawJob[]> {
  try {
    // RemoteOK includes a garbage first element (metadata), skip it
    const data = await getJSON<RemoteOKJob[]>('https://remoteok.com/api', {
      headers: { 'User-Agent': 'job-agent/1.0' },
    });
    const jobs = data
      .slice(1) // skip metadata entry
      .filter((j) => j.position && DEV_KEYWORDS.test(j.position))
      .map((j) => ({
        company: j.company,
        jobTitle: j.position,
        jobUrl: j.url || `https://remoteok.com/remote-jobs/${j.slug}`,
        jobBoard: 'remoteok',
        jobDescription: `${j.position} at ${j.company}. ${(j.description || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
        location: 'Remote',
      }));

    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('RemoteOK scrape failed:', e.message);
    return [];
  }
}
