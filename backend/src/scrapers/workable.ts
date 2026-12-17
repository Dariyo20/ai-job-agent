import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

export async function scrapeWorkable(): Promise<RawJob[]> {
  // Workable jobs are company-specific; scrape known companies
  const companies = ['shopify', 'buffer', 'doist', 'basecamp', '37signals'];
  const jobs: RawJob[] = [];

  for (const company of companies) {
    try {
      const html = await get(`https://apply.workable.com/${company}/`);
      const $ = load(html);

      $('[data-ui="job"] a, li[data-offer] h3').each((_, el) => {
        const jobTitle = $(el).text().trim();
        const href = $(el).closest('a').attr('href') || $(el).attr('href') || '';
        const jobUrl = href.startsWith('http') ? href : `https://apply.workable.com${href}`;
        if (!jobTitle || !href) return;

        const isDev = /developer|engineer|full.?stack|frontend|backend|react|node/i.test(jobTitle);
        if (!isDev) return;

        jobs.push({
          company: capitalize(company),
          jobTitle,
          jobUrl,
          jobBoard: 'workable',
          jobDescription: `${jobTitle} at ${capitalize(company)}.`,
          location: 'Remote',
        });
      });
    } catch (e: any) {
      logger.debug(`Workable ${company}: ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}

export async function scrapeAshby(): Promise<RawJob[]> {
  const companies = ['linear', 'notion', 'retool', 'mercury', 'brex', 'ramp'];
  const jobs: RawJob[] = [];

  for (const company of companies) {
    try {
      const html = await get(`https://jobs.ashbyhq.com/${company}`);
      const $ = load(html);

      $('a[href*="/jobs/"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const jobTitle = $(el).find('h3, h2, p').first().text().trim() || $(el).text().trim();
        if (!jobTitle || !href) return;

        const isDev = /developer|engineer|full.?stack|frontend|backend|react|node|software/i.test(jobTitle);
        if (!isDev) return;

        const jobUrl = href.startsWith('http') ? href : `https://jobs.ashbyhq.com${href}`;
        jobs.push({
          company: capitalize(company),
          jobTitle,
          jobUrl,
          jobBoard: 'ashby',
          jobDescription: `${jobTitle} at ${capitalize(company)}.`,
          location: 'Remote',
        });
      });
    } catch (e: any) {
      logger.debug(`Ashby ${company}: ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}

export async function scrapeBreezy(): Promise<RawJob[]> {
  const companies = ['toptal', 'x-team', 'turing', 'crossover'];
  const jobs: RawJob[] = [];

  for (const company of companies) {
    try {
      const html = await get(`https://${company}.breezy.hr/`);
      const $ = load(html);

      $('li.position a').each((_, el) => {
        const jobTitle = $(el).find('h2, h3').text().trim() || $(el).text().trim();
        const href = $(el).attr('href') || '';
        if (!jobTitle || !href) return;

        const isDev = /developer|engineer|full.?stack|frontend|backend|react|node/i.test(jobTitle);
        if (!isDev) return;

        const jobUrl = href.startsWith('http') ? href : `https://${company}.breezy.hr${href}`;
        jobs.push({
          company: capitalize(company),
          jobTitle,
          jobUrl,
          jobBoard: 'breezy',
          jobDescription: `${jobTitle} at ${capitalize(company)}.`,
          location: 'Remote',
        });
      });
    } catch (e: any) {
      logger.debug(`Breezy ${company}: ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
