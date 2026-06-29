import { RawJob } from '../agent/deduplicator';
import { logger } from '../utils/logger';

import { scrapeIndeed } from './indeed';
import { scrapeGreenhouse } from './greenhouse';
import { scrapeLever } from './lever';
import { scrapeWorkable } from './workable';
import { scrapeAshby } from './ashby';
import { scrapeBreezy } from './breezy';
import { scrapeRemotive } from './remotive';
import { scrapeWeWorkRemotely } from './weworkremotely';
import { scrapeHimalayas } from './himalayas';
import { scrapeRemoteco } from './remoteco';
import { scrapeJobspresso } from './jobspresso';
import { scrapeAuthenticJobs } from './authenticjobs';
import { scrapeDice } from './dice';
import { scrapeStackOverflow } from './stackoverflow';
import { scrapeWellfound } from './wellfound';
import { scrapeGlassdoor } from './glassdoor';
import { scrapeZipRecruiter } from './ziprecruiter';
import { scrapeSimplyHired } from './simplyhired';
import { scrapeOtta } from './otta';
import { scrapeJobberman } from './jobberman';
import { scrapeMyJobMag } from './myjobmag';
import { scrapeReddit } from './reddit';
// New high-volume, API-first scrapers (no CAPTCHA, no anti-bot)
import { scrapeArbeitnow } from './arbeitnow';
import { scrapeRemoteOK } from './remoteok';
import { scrapeJobicy } from './jobicy';
import { scrapeTheMuse } from './themuse';
// Additional API-first boards (some require a free API key — skipped if unset)
import { scrapeFindwork } from './findwork';
import { scrapeAdzuna } from './adzuna';
import { scrapeJooble } from './jooble';
import { scrapeUSAJobs } from './usajobs';
import { scrapeRecruitee } from './recruitee';
import { scrapeHNHiring } from './hnhiring';
import { scrapeWorkingNomads } from './workingnomads';

type ScraperFn = () => Promise<RawJob[]>;

interface Scraper {
  name: string;
  fn: ScraperFn;
}

const ALL_SCRAPERS: Scraper[] = [
  { name: 'indeed', fn: scrapeIndeed },
  { name: 'greenhouse', fn: scrapeGreenhouse },
  { name: 'lever', fn: scrapeLever },
  { name: 'workable', fn: scrapeWorkable },
  { name: 'ashby', fn: scrapeAshby },
  { name: 'breezy', fn: scrapeBreezy },
  { name: 'remotive', fn: scrapeRemotive },
  { name: 'weworkremotely', fn: scrapeWeWorkRemotely },
  { name: 'himalayas', fn: scrapeHimalayas },
  { name: 'remoteco', fn: scrapeRemoteco },
  { name: 'jobspresso', fn: scrapeJobspresso },
  { name: 'authenticjobs', fn: scrapeAuthenticJobs },
  { name: 'dice', fn: scrapeDice },
  { name: 'stackoverflow', fn: scrapeStackOverflow },
  { name: 'wellfound', fn: scrapeWellfound },
  { name: 'glassdoor', fn: scrapeGlassdoor },
  { name: 'ziprecruiter', fn: scrapeZipRecruiter },
  { name: 'simplyhired', fn: scrapeSimplyHired },
  { name: 'otta', fn: scrapeOtta },
  { name: 'jobberman', fn: scrapeJobberman },
  { name: 'myjobmag', fn: scrapeMyJobMag },
  { name: 'reddit', fn: scrapeReddit },
  // API-first boards — fastest, most reliable, no CAPTCHA
  { name: 'arbeitnow', fn: scrapeArbeitnow },
  { name: 'remoteok', fn: scrapeRemoteOK },
  { name: 'jobicy', fn: scrapeJobicy },
  { name: 'themuse', fn: scrapeTheMuse },
  // API-first boards requiring a free API key (skipped automatically if key unset)
  { name: 'findwork', fn: scrapeFindwork },
  { name: 'adzuna', fn: scrapeAdzuna },
  { name: 'jooble', fn: scrapeJooble },
  { name: 'usajobs', fn: scrapeUSAJobs },
  // Public ATS, no key needed
  { name: 'recruitee', fn: scrapeRecruitee },
  // Hacker News "Who is hiring?" via free Algolia API, no key needed
  { name: 'hnhiring', fn: scrapeHNHiring },
  // Working Nomads public JSON feed, no key needed
  { name: 'workingnomads', fn: scrapeWorkingNomads },
];

export async function runAllScrapers(pausedBoards: string[] = []): Promise<RawJob[]> {
  const activeScrpers = ALL_SCRAPERS.filter((s) => !pausedBoards.includes(s.name));
  logger.info(`Running ${activeScrpers.length} scrapers in parallel...`);

  const results = await Promise.allSettled(
    activeScrpers.map(async (scraper) => {
      try {
        logger.debug(`Starting scraper: ${scraper.name}`);
        const jobs = await scraper.fn();
        logger.info(`${scraper.name}: found ${jobs.length} jobs`);
        return jobs;
      } catch (error: any) {
        logger.error(`Scraper failed [${scraper.name}]: ${error.message}`);
        return [] as RawJob[];
      }
    })
  );

  const allJobs: RawJob[] = [];
  for (const result of results) {
    if (result.status === 'fulfilled') {
      allJobs.push(...result.value);
    }
  }

  logger.info(`Total jobs scraped: ${allJobs.length} from ${activeScrpers.length} boards`);
  return allJobs;
}

export function getScraperNames(): string[] {
  return ALL_SCRAPERS.map((s) => s.name);
}
