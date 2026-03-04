import axios from 'axios';
import * as cheerio from 'cheerio';
import { RawJob } from '../agent/deduplicator';
import { logger } from '../utils/logger';

const SEARCH_TERMS = ['full stack developer', 'react developer', 'node.js developer', 'mern developer'];
const BASE_URL = 'https://www.indeed.com';

export async function scrapeIndeed(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];

  for (const term of SEARCH_TERMS.slice(0, 2)) {
    try {
      const url = `${BASE_URL}/jobs?q=${encodeURIComponent(term)}&l=remote&sort=date&limit=20`;
      const { data } = await axios.get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
        },
        timeout: 15000,
      });

      const $ = cheerio.load(data);
      $('div.job_seen_beacon, .resultContent, [data-testid="job-result"]').each((_, el) => {
        try {
          const titleEl = $(el).find('h2.jobTitle a, a[data-jk]');
          const jobTitle = titleEl.text().trim();
          const jobKey = titleEl.attr('data-jk') || titleEl.attr('href')?.match(/jk=([^&]+)/)?.[1];
          if (!jobTitle || !jobKey) return;

          const company =
            $(el).find('.companyName, [data-testid="company-name"]').first().text().trim() || 'Unknown';
          const location =
            $(el).find('.companyLocation, [data-testid="text-location"]').first().text().trim() || 'Remote';
          const snippet = $(el).find('.summary, .job-snippet').text().trim();
          const jobUrl = `${BASE_URL}/viewjob?jk=${jobKey}`;

          jobs.push({
            company,
            jobTitle,
            jobUrl,
            jobBoard: 'indeed',
            jobDescription: `${jobTitle} at ${company}. Location: ${location}. ${snippet}`,
            location,
          });
        } catch {}
      });
    } catch (error: any) {
      logger.warn(`Indeed scrape error for "${term}":`, error.message);
    }
  }

  return deduplicate(jobs);
}

function deduplicate(jobs: RawJob[]): RawJob[] {
  const seen = new Set<string>();
  return jobs.filter((j) => {
    const key = `${j.company}::${j.jobTitle}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
