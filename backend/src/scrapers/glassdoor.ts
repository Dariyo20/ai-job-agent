import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';
import { randomDelay } from '../agent/applier';

export async function scrapeGlassdoor(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    // Use slow mode for Glassdoor — it has bot detection
    await randomDelay(3000, 6000);
    const html = await get(
      'https://www.glassdoor.com/Job/remote-full-stack-developer-jobs-SRCH_IL.0,6_IS11047_KO7,27.htm',
      { timeout: 20000 }
    );
    const $ = load(html);

    $('li.react-job-listing, [data-test="JobListing"]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('[data-test="job-link"], .job-title').first().text().trim();
      const company = $el.find('[data-test="employer-name"], .employer-name').first().text().trim();
      const href = $el.find('[data-test="job-link"]').attr('href') || '';
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://www.glassdoor.com${href}`,
        jobBoard: 'glassdoor',
        jobDescription: `${jobTitle} at ${company}. Remote role on Glassdoor.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('Glassdoor scrape failed (expected — bot detection):', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeZipRecruiter(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get(
      'https://www.ziprecruiter.com/jobs-search?search=full+stack+developer&location=Remote&days=1'
    );
    const $ = load(html);

    $('article.job_result, [data-testid="job-card"]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('h2 a, .job_title').first().text().trim();
      const company = $el.find('.hiring_company_text, .company').first().text().trim();
      const href = $el.find('h2 a, a.job_link').first().attr('href') || '';
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://www.ziprecruiter.com${href}`,
        jobBoard: 'ziprecruiter',
        jobDescription: `${jobTitle} at ${company}. Remote position on ZipRecruiter.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('ZipRecruiter scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeSimplyHired(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get(
      'https://www.simplyhired.com/search?q=full+stack+developer&l=remote&fdb=1'
    );
    const $ = load(html);

    $('[data-testid="searchSerpJob"]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('[data-testid="searchSerpJobTitle"]').text().trim();
      const company = $el.find('[data-testid="companyName"]').first().text().trim();
      const href = $el.find('a').first().attr('href') || '';
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: `https://www.simplyhired.com${href}`,
        jobBoard: 'simplyhired',
        jobDescription: `${jobTitle} at ${company}. Remote role on SimplyHired.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('SimplyHired scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeOtta(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://app.otta.com/jobs/search?query=developer&remote=true');
    const $ = load(html);

    $('[class*="JobCard"], [data-testid*="job"]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('h3, h2, [class*="title"]').first().text().trim();
      const company = $el.find('[class*="company"]').first().text().trim();
      const href = $el.find('a').first().attr('href') || '';
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://app.otta.com${href}`,
        jobBoard: 'otta',
        jobDescription: `${jobTitle} at ${company}. Tech role on Otta.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('Otta scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}
