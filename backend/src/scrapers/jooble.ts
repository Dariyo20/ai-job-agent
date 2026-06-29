// Jooble — aggregator REST API (POST), requires free API key
// Request a key at https://jooble.org/api/about
import axios from 'axios';
import { RawJob } from '../agent/deduplicator';
import { deduplicateJobs, DEFAULT_HEADERS } from './base';
import { logger } from '../utils/logger';

interface JoobleJob {
  title: string;
  location: string;
  snippet: string;
  link: string;
  company: string;
}

interface JoobleResponse {
  jobs: JoobleJob[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeJooble(): Promise<RawJob[]> {
  const apiKey = process.env.JOOBLE_API_KEY;
  if (!apiKey) {
    logger.warn('Jooble skipped: JOOBLE_API_KEY not set');
    return [];
  }

  try {
    const { data } = await axios.post<JoobleResponse>(
      `https://jooble.org/api/${apiKey}`,
      { keywords: 'software developer', location: 'remote' },
      {
        headers: { ...DEFAULT_HEADERS, 'Content-Type': 'application/json', Accept: 'application/json' },
        timeout: 15000,
      }
    );

    const jobs = (data.jobs || [])
      .filter((j) => DEV_KEYWORDS.test(j.title))
      .map((j) => ({
        company: j.company || 'Unknown',
        jobTitle: j.title,
        jobUrl: j.link,
        jobBoard: 'jooble',
        jobDescription: `${j.title} at ${j.company || 'Unknown'}. ${(j.snippet || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
        location: j.location || 'Remote',
      }));

    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('Jooble scrape failed:', e.message);
    return [];
  }
}
