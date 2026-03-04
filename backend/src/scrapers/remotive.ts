import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  category: string;
  tags: string[];
  job_type: string;
  publication_date: string;
  candidate_required_location: string;
  description: string;
}

interface RemotiveResponse {
  jobs: RemotiveJob[];
}

export async function scrapeRemotive(): Promise<RawJob[]> {
  try {
    const data = await getJSON<RemotiveResponse>(
      'https://remotive.com/api/remote-jobs?category=software-dev&limit=50'
    );

    const devKeywords = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript/i;

    return deduplicateJobs(
      data.jobs
        .filter((j) => devKeywords.test(j.title))
        .map((j) => ({
          company: j.company_name,
          jobTitle: j.title,
          jobUrl: j.url,
          jobBoard: 'remotive',
          jobDescription: `${j.title} at ${j.company_name}. ${j.description.replace(/<[^>]+>/g, '').substring(0, 500)}`,
          location: j.candidate_required_location || 'Remote',
        }))
    );
  } catch (e: any) {
    logger.warn('Remotive scrape failed:', e.message);
    return [];
  }
}
