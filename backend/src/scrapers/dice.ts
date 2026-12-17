import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

export async function scrapeDice(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  const terms = ['full stack developer', 'react developer'];
  for (const term of terms) {
    try {
      const url = `https://job-search-api.svc.dhigroupinc.com/v1/dice/jobs/search?q=${encodeURIComponent(term)}&countryCode2=US&pageSize=20&facets=employmentType|postedDate|workFromHomeAvailability&filters.workFromHomeAvailability=Remote&language=en`;
      const res = await require('axios').get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'x-api-key': 'search-service',
        },
        timeout: 15000,
      });
      const data = res.data;
      const jobsList = data.data || [];

      for (const j of jobsList) {
        if (!j.title) continue;
        jobs.push({
          company: j.employerInfo?.name || j.companyPageUrl?.split('/').pop() || 'Unknown',
          jobTitle: j.title,
          jobUrl: j.applyLink || `https://dice.com/jobs/detail/${j.id}`,
          jobBoard: 'dice',
          jobDescription: `${j.title}. ${j.summary || ''}`.substring(0, 500),
          location: j.locationDescription || 'Remote',
        });
      }
    } catch (e: any) {
      logger.debug(`Dice scrape error for "${term}": ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}

export async function scrapeStackOverflow(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://stackoverflow.com/jobs?r=true&q=javascript+developer');
    const $ = load(html);

    $('div[data-jobid]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('a.s-link').first().text().trim();
      const company = $el.find('.fc-black-700').first().text().trim();
      const href = $el.find('a.s-link').first().attr('href') || '';
      const jobUrl = href.startsWith('http') ? href : `https://stackoverflow.com${href}`;
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl,
        jobBoard: 'stackoverflow',
        jobDescription: `${jobTitle} at ${company}. Remote developer role on Stack Overflow Jobs.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('StackOverflow scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}

export async function scrapeWellfound(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  try {
    const html = await get('https://wellfound.com/jobs?role=engineer&jobType=full-time&remote=true');
    const $ = load(html);

    $('div[class*="JobListing"]').each((_, el) => {
      const $el = $(el);
      const jobTitle = $el.find('[class*="title"], h3, h2').first().text().trim();
      const company = $el.find('[class*="company"], [class*="startup"]').first().text().trim();
      const href = $el.find('a').first().attr('href') || '';
      if (!jobTitle) return;

      jobs.push({
        company: company || 'Unknown',
        jobTitle,
        jobUrl: href.startsWith('http') ? href : `https://wellfound.com${href}`,
        jobBoard: 'wellfound',
        jobDescription: `${jobTitle} at ${company}. Startup role on Wellfound.`,
        location: 'Remote',
      });
    });
  } catch (e: any) {
    logger.debug('Wellfound scrape failed:', e.message);
  }
  return deduplicateJobs(jobs);
}
