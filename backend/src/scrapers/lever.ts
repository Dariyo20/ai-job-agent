import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

const LEVER_COMPANIES = [
  // Established tech
  'netflix', 'dropbox', 'airtable', 'segment', 'hubspot',
  'intercom', 'zendesk', 'atlassian', 'postman', 'hashicorp',
  'twilio', 'sendgrid', 'amplitude', 'mixpanel', 'heap',
  'contentful', 'sanity', 'storyblok', 'prismic', 'hygraph',
  'datadog', 'newrelic', 'grafana', 'sentry', 'rollbar',
  'gitlab', 'circleci', 'semaphore', 'buildkite', 'harness',
  'dbt-labs', 'airbyte', 'meltano', 'hightouch', 'census',
  'fivetran', 'stitch', 'matillion', 'talend', 'informatica',
  'cockroachlabs', 'yugabyte', 'singlestore', 'citus', 'timescale',
  'elastic', 'algolia', 'typesense', 'meilisearch', 'solr',
  'discord', 'slack', 'loom', 'miro', 'figma',
  'webflow', 'framer', 'bubble', 'glide', 'draftbit',
  'prefect', 'dagster', 'airflow-astronomer', 'whylabs', 'arize',
  'weights-biases', 'clearml', 'neptune', 'comet', 'bentoml',
  // Nigerian / African tech companies (auto-applyable Lever forms; 404s are skipped)
  'andela', 'flutterwave', 'paystack', 'kuda', 'chippercash',
  'moniepoint', 'interswitch', 'paga', 'cowrywise', 'piggyvest',
  'mono', 'okra', 'termii', 'edenlife', 'reliancehealth',
  'fairmoney', 'palmpay', 'opay', 'carbon', 'brass',
  'bamboo', 'risevest', 'grey', 'raenest', 'nomba',
  'vendease', 'sabi', 'autochek', 'moove', 'heliumhealth',
  'smileidentity', 'wave', 'mkopa', 'jumia', 'sunking',
];

export async function scrapeLever(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];

  const BATCH_SIZE = 8;
  for (let i = 0; i < LEVER_COMPANIES.length; i += BATCH_SIZE) {
    const batch = LEVER_COMPANIES.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (company) => {
        try {
          const html = await get(`https://jobs.lever.co/${company}`);
          const $ = load(html);

          $('div.posting').each((_, el) => {
            const jobTitle = $(el).find('h5').text().trim();
            const href = $(el).find('a.posting-btn-submit').attr('href') || $(el).find('a').first().attr('href') || '';
            const jobUrl = href.startsWith('http') ? href : `https://jobs.lever.co${href}`;
            const location = $(el).find('.sort-by-location, .posting-categories .location').text().trim() || 'Remote';
            const team = $(el).find('.sort-by-team, .posting-categories .team').text().trim();

            if (!jobTitle) return;
            const isDev = /developer|engineer|full.?stack|frontend|backend|software|react|node|javascript|typescript|data|ML|AI|platform|infrastructure|devops|SRE/i.test(jobTitle);
            if (!isDev) return;

            jobs.push({
              company: capitalize(company),
              jobTitle,
              jobUrl,
              jobBoard: 'lever',
              jobDescription: `${jobTitle} at ${capitalize(company)}. Team: ${team}. Location: ${location}.`,
              location,
            });
          });
        } catch (e: any) {
          logger.debug(`Lever failed for ${company}: ${e.message}`);
        }
      })
    );
  }

  return deduplicateJobs(jobs);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
