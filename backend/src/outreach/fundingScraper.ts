// Pulls recent African/Nigerian startup funding news from reliable RSS feeds.
// Funding = the outreach signal (they just raised, so they'll be scaling the team).
import { get, load } from '../scrapers/base';
import { logger } from '../utils/logger';

export interface FundingArticle {
  title: string;
  link: string;
  snippet: string;
  source: string;
}

const FEEDS: { source: string; url: string }[] = [
  // African / Nigerian
  { source: 'The Big Deal', url: 'https://thebigdeal.substack.com/feed' },
  { source: 'TechCabal', url: 'https://techcabal.com/feed/' },
  { source: 'Technext', url: 'https://technext24.com/feed/' },
  { source: 'Disrupt Africa', url: 'https://disrupt-africa.com/feed/' },
  { source: 'Benjamindada', url: 'https://www.benjamindada.com/rss/' },
  { source: 'Techpoint Africa', url: 'https://techpoint.africa/feed/' },
  { source: 'Launch Base Africa', url: 'https://launchbaseafrica.com/feed/' },
  // Global / US / EU (remote-friendly funded startups)
  { source: 'TechCrunch Startups', url: 'https://techcrunch.com/category/startups/feed/' },
  { source: 'TechCrunch Fundraising', url: 'https://techcrunch.com/category/fundraising/feed/' },
  { source: 'EU-Startups', url: 'https://www.eu-startups.com/feed/' },
  { source: 'Tech.eu', url: 'https://tech.eu/feed/' },
  { source: 'FinSMEs', url: 'https://www.finsmes.com/feed' },
];

// Only keep posts that look like a funding announcement.
const FUNDING_RE = /rais(e|ed|es)|secur(e|ed|es)|\bseed\b|series\s+[a-d]\b|pre-?seed|funding|investment|backed by|closes?\s+\$|\$\s?\d/i;

export async function fetchFundingArticles(): Promise<FundingArticle[]> {
  const out: FundingArticle[] = [];

  for (const feed of FEEDS) {
    try {
      const xml = await get(feed.url, { timeout: 20000 });
      const $ = load(xml as string); // cheerio parses RSS/XML fine
      $('item').each((_, el) => {
        const title = $(el).find('title').first().text().trim();
        const link = $(el).find('link').first().text().trim() || $(el).find('guid').first().text().trim();
        const desc = $(el).find('description').first().text().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!title) return;
        if (!FUNDING_RE.test(`${title} ${desc}`)) return;
        out.push({ title, link, snippet: desc.substring(0, 400), source: feed.source });
      });
      logger.info(`Funding feed ${feed.source}: parsed ok`);
    } catch (e: any) {
      logger.warn(`Funding feed failed [${feed.source}]: ${e.message}`);
    }
  }

  // De-dup by title
  const seen = new Set<string>();
  const unique = out.filter((a) => {
    const k = a.title.toLowerCase().slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  logger.info(`Funding articles found: ${unique.length}`);
  return unique;
}
