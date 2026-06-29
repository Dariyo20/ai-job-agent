// Hacker News "Ask HN: Who is hiring?" — via the free, keyless HN Algolia API.
// Each top-level comment in the monthly thread is one job post. We parse them
// with regex (no Claude) so this works even when API credit is low.
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface AlgoliaStory {
  objectID: string;
  title: string;
}

interface AlgoliaSearch {
  hits: AlgoliaStory[];
}

interface AlgoliaComment {
  id: number;
  text: string | null;
  author: string | null;
  children?: AlgoliaComment[];
}

interface AlgoliaItem {
  id: number;
  title: string;
  children: AlgoliaComment[];
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|back.?end|react|node|javascript|typescript|software|web|platform|backend/i;

function htmlToText(html: string): string {
  return html
    .replace(/<a\b[^>]*>/gi, ' ')
    .replace(/<\/a>/gi, ' ')
    .replace(/<p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x2F;/g, '/')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractApplyUrl(rawHtml: string, text: string): string | null {
  // Prefer real ATS / apply links found in href attributes
  const hrefs = Array.from(rawHtml.matchAll(/href="([^"]+)"/gi)).map((m) =>
    m[1].replace(/&#x2F;/g, '/').replace(/&amp;/g, '&')
  );
  const preferred = hrefs.find((h) =>
    /greenhouse|lever\.co|ashbyhq|workable|apply|jobs|careers|boards/i.test(h)
  );
  if (preferred) return preferred;
  if (hrefs.length) return hrefs[0];

  // Fall back to an email address in the body
  const email = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (email) return `mailto:${email[0]}`;

  return null;
}

export async function scrapeHNHiring(): Promise<RawJob[]> {
  try {
    // 1. Find the most recent "Who is hiring?" thread (posted monthly by user whoishiring)
    const search = await getJSON<AlgoliaSearch>(
      'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=10'
    );
    const thread = (search.hits || []).find((h) => /who is hiring/i.test(h.title || ''));
    if (!thread) {
      logger.warn('HN Hiring: no "Who is hiring?" thread found');
      return [];
    }

    // 2. Fetch the thread with all its top-level comments
    const item = await getJSON<AlgoliaItem>(`https://hn.algolia.com/api/v1/items/${thread.objectID}`);
    const comments = item.children || [];

    const jobs: RawJob[] = [];
    for (const c of comments) {
      if (!c.text) continue;
      const text = htmlToText(c.text);

      // Must look like a remote dev role
      if (!/remote/i.test(text)) continue;
      if (!DEV_KEYWORDS.test(text)) continue;
      if (text.length < 40) continue;

      // HN convention: "Company | Role | Location | REMOTE | ... "
      const firstLine = text.split('\n')[0];
      const parts = firstLine.split('|').map((p) => p.trim()).filter(Boolean);
      const company = parts[0]?.substring(0, 80) || 'HN Company';
      const titlePart = parts.find((p) => DEV_KEYWORDS.test(p)) || parts[1] || 'Software Engineer';

      const applyUrl = extractApplyUrl(c.text, text);
      if (!applyUrl) continue; // no way to apply -> skip

      jobs.push({
        company,
        jobTitle: titlePart.substring(0, 100),
        jobUrl: applyUrl,
        jobBoard: 'hnhiring',
        jobDescription: `${firstLine}\n\n${text.substring(0, 800)}`,
        location: 'Remote',
      });
    }

    logger.info(`HN Hiring: extracted ${jobs.length} remote dev posts from "${thread.title}"`);
    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('HN Hiring scrape failed:', e.message);
    return [];
  }
}
