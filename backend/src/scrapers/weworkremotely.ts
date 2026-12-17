import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

export async function scrapeWeWorkRemotely(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  const categories = ['remote-jobs/programming', 'remote-jobs/full-stack-programming'];

  for (const cat of categories) {
    try {
      const html = await get(`https://weworkremotely.com/${cat}`);
      const $ = load(html);

      $('section.jobs article li').each((_, el) => {
        const $el = $(el);
        const anchor = $el.find('a').last();
        const jobTitle = $el.find('.title').text().trim();
        const company = $el.find('.company').text().trim();
        const href = anchor.attr('href') || '';
        const jobUrl = `https://weworkremotely.com${href}`;

        if (!jobTitle || !company) return;

        jobs.push({
          company,
          jobTitle,
          jobUrl,
          jobBoard: 'weworkremotely',
          jobDescription: `${jobTitle} at ${company}. Remote position listed on We Work Remotely.`,
          location: 'Remote',
        });
      });
    } catch (e: any) {
      logger.debug(`WeWorkRemotely failed for ${cat}: ${e.message}`);
    }
  }

  return deduplicateJobs(jobs);
}
