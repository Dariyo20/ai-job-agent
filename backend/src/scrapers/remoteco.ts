import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

export async function scrapeRemoteco(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://remote.co/remote-jobs/developer/');
    const $ = load(html);

    $('a.card').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('.card-title').text().trim();
      const company = $el.find('.card-subtitle').text().trim();
      const href = $el.attr('href') || '';
      const jobUrl = href.startsWith('http') ? href : `https://remote.co${href}`;
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl,
        jobBoard: 'remoteco',
        jobDescription: `${jobTitle} at ${company}. Remote position on remote.co`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('Remote.co scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeJobspresso(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://jobspresso.co/remote-work/');
    const $ = load(html);

    $('article.job_listing').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('h3 a').text().trim();
      const company = $el.find('.company strong').text().trim();
      const href = $el.find('a').first().attr('href') || '';
      const location = $el.find('.job-type').text().trim() || 'Remote';
      if (!jobTitle || !href) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href,
        jobBoard: 'jobspresso',
        jobDescription: `${jobTitle} at ${company}. ${location}.`,
        location,
      });
    });
  } catch (e: any) {
    logger.debug('Jobspresso scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeAuthenticJobs(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://authenticjobs.com/?search=developer&type=1&category=4');
    const $ = load(html);

    $('li.job').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('a.job-title').text().trim();
      const company = $el.find('span.company').text().trim();
      const href = $el.find('a.job-title').attr('href') || '';
      if (!jobTitle || !href) return;

      jobs.push({
        company,
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://authenticjobs.com${href}`,
        jobBoard: 'authenticjobs',
        jobDescription: `${jobTitle} at ${company}.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('AuthenticJobs scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}
