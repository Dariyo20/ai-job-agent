// Recruitee — public ATS JSON API per company, no key needed
// Each company exposes https://{company}.recruitee.com/api/offers/
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface RecruiteeOffer {
  title: string;
  careers_url: string;
  location: string;
  city?: string;
  country_code?: string;
  remote?: boolean;
  description: string;
  department?: string;
}

interface RecruiteeResponse {
  offers: RecruiteeOffer[];
}

// Companies known to use Recruitee. Add more slugs here over time.
const RECRUITEE_COMPANIES = [
  'recruitee', 'usabilla', 'framer', 'mews', 'channable',
  'messagebird', 'catawiki', 'bunq', 'mollie', 'sendcloud',
];

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web|data|devops|platform/i;

export async function scrapeRecruitee(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];

  const BATCH_SIZE = 5;
  for (let i = 0; i < RECRUITEE_COMPANIES.length; i += BATCH_SIZE) {
    const batch = RECRUITEE_COMPANIES.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (company) => {
        try {
          const data = await getJSON<RecruiteeResponse>(
            `https://${company}.recruitee.com/api/offers/`
          );
          (data.offers || [])
            .filter((o) => DEV_KEYWORDS.test(o.title))
            .forEach((o) => {
              jobs.push({
                company: capitalize(company),
                jobTitle: o.title,
                jobUrl: o.careers_url,
                jobBoard: 'recruitee',
                jobDescription: `${o.title} at ${capitalize(company)}. ${(o.description || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
                location: o.remote ? 'Remote' : (o.location || o.city || 'Remote'),
              });
            });
        } catch (e: any) {
          logger.debug(`Recruitee failed for ${company}: ${e.message}`);
        }
      })
    );
  }

  return deduplicateJobs(jobs);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
