import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

export async function scrapeJobberman(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  const searches = ['software developer', 'react developer', 'full stack developer'];

  for (const term of searches.slice(0, 2)) {
    try {
      const html = await get(
        `https://www.jobberman.com/jobs?q=${encodeURIComponent(term)}&location=lagos-state`
      );
      const $ = load(html);

      $('article.mx-job-item, [class*="job-item"]').each((_, el) => {
        const $el = $(el);
        const jobTitle = $el.find('h3.mx-job-title, .job-title').first().text().trim();
        const company = $el.find('.company, .employer').first().text().trim();
        const href = $el.find('a').first().attr('href') || '';
        const location = $el.find('.location, .job-location').first().text().trim() || 'Lagos';
        if (!jobTitle) return;

        jobs.push({
          company: company || 'Unknown',
          jobTitle,
          jobUrl: href.startsWith('http') ? href : `https://www.jobberman.com${href}`,
          jobBoard: 'jobberman',
          jobDescription: `${jobTitle} at ${company}. ${location}.`,
          location,
        });
      });
    } catch (e: any) {
      logger.debug(`Jobberman scrape error: ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}

export async function scrapeMyJobMag(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get(
      'https://www.myjobmag.com/jobs-in-nigeria/it-software-internet'
    );
    const $ = load(html);

    $('li.job-item, .job_listing').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('h3 a, .job-title a').first().text().trim();
      const company = $el.find('.company, .company-title').first().text().trim();
      const href = $el.find('h3 a, .job-title a').first().attr('href') || '';
      const location = $el.find('.location, .job-info').first().text().trim() || 'Nigeria';
      if (!jobTitle || !href) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://www.myjobmag.com${href}`,
        jobBoard: 'myjobmag',
        jobDescription: `${jobTitle} at ${company}. ${location}.`,
        location,
      });
    });
  } catch (e: any) {
    logger.debug('MyJobMag scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}
