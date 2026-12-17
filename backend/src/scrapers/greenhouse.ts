import { RawJob } from '../agent/deduplicator';
import { get, load, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

const GREENHOUSE_COMPANIES = [
  // Top tech / startups
  'stripe', 'notion', 'figma', 'linear', 'vercel', 'planetscale',
  'supabase', 'railway', 'fly', 'render', 'clerk', 'neon',
  'retool', 'brex', 'rippling', 'ramp', 'deel', 'remote',
  'gusto', 'lattice', 'carta', 'pipe', 'scale', 'cohere',
  'anthropic', 'openai', 'mistral', 'perplexity', 'cognition',
  'modal', 'replicate', 'stability', 'midjourney', 'runway',
  'descript', 'loom', 'miro', 'airtable', 'coda',
  'mercury', 'plaid', 'finix', 'modern-treasury', 'increase',
  'tailscale', 'fly-io', 'deno', 'temporal', 'turso',
  'langchain', 'pinecone', 'weaviate', 'chroma', 'qdrant',
  'cloudflare', 'fastly', 'netlify', 'prisma', 'fauna',
  'stytch', 'auth0', 'okta', 'snyk', 'sonatype',
  'hex', 'evidence', 'metabase', 'preset', 'lightdash',
  'incident', 'rootly', 'pagerduty', 'opsgenie', 'statuspage',
  // Nigerian / African tech companies (auto-applyable Greenhouse forms; 404s are skipped)
  'andela', 'flutterwave', 'paystack', 'kuda', 'chippercash',
  'moniepoint', 'interswitch', 'paga', 'cowrywise', 'piggyvest',
  'mono', 'okra', 'termii', 'edenlife', 'reliancehealth',
  'fairmoney', 'palmpay', 'opay', 'carbon', 'brass',
  'bamboo', 'risevest', 'grey', 'raenest', 'nomba',
  'vendease', 'sabi', 'autochek', 'moove', 'heliumhealth',
  'smileidentity', 'wave', 'mkopa', 'jumia', 'sunking',
];

export async function scrapeGreenhouse(): Promise<RawJob[]> {
  const jobs: RawJob[] = [];

  // Process in batches to avoid hammering the server
  const BATCH_SIZE = 8;
  for (let i = 0; i < GREENHOUSE_COMPANIES.length; i += BATCH_SIZE) {
    const batch = GREENHOUSE_COMPANIES.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (company) => {
        try {
          const html = await get(`https://boards.greenhouse.io/${company}`);
          const $ = load(html);

          $('div.opening a').each((_, el) => {
            const jobTitle = $(el).text().trim();
            const href = $(el).attr('href') || '';
            const jobUrl = href.startsWith('http') ? href : `https://boards.greenhouse.io${href}`;
            const dept = $(el).closest('section').find('h3').text().trim();

            if (!jobTitle || !jobUrl) return;

            const isDev = /developer|engineer|full.?stack|frontend|backend|software|react|node|javascript|typescript|data|ML|AI|platform|infrastructure|devops|SRE/i.test(jobTitle);
            if (!isDev) return;

            jobs.push({
              company: capitalize(company),
              jobTitle,
              jobUrl,
              jobBoard: 'greenhouse',
              jobDescription: `${jobTitle} at ${capitalize(company)}. Department: ${dept}. Apply via Greenhouse.`,
              location: 'Remote',
            });
          });
        } catch (e: any) {
          logger.debug(`Greenhouse failed for ${company}: ${e.message}`);
        }
      })
    );
  }

  return deduplicateJobs(jobs);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
