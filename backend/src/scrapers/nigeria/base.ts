// Shared helper for Nigerian (Naira) job boards. These are HTML sites with no
// public APIs, so we extract job-detail links by href pattern and read the
// title from the anchor text. One config per board keeps each file tiny.
import { RawJob } from '../../agent/deduplicator';
import { get, load, deduplicateJobs } from '../base';
import { logger } from '../../utils/logger';

// Broad tech filter so we keep roles relevant to a software candidate while
// dropping the (mostly non-tech) bulk of Nigerian listings.
export const NG_TECH =
  /developer|engineer|full.?stack|frontend|back.?end|react|node|javascript|typescript|software|web|data|devops|\bIT\b|ICT|programmer|python|php|laravel|database|cloud|qa|tester|technical|sysadmin|system admin|network|cyber|security|mobile|android|ios|ui\/ux|frontend|product manager/i;

export interface NgBoardConfig {
  board: string;
  urls: string[];
  match: RegExp;       // href must match this to count as a job-detail link
  base?: string;       // prefix for relative hrefs
  techOnly?: boolean;  // keep only titles matching NG_TECH
}

export async function scrapeNgBoard(cfg: NgBoardConfig): Promise<RawJob[]> {
  const jobs: RawJob[] = [];
  for (const url of cfg.urls) {
    try {
      const html = await get(url, { timeout: 20000 });
      const $ = load(html);
      const seen = new Set<string>();

      $('a[href]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const text = $(el).text().trim().replace(/\s+/g, ' ');
        if (!cfg.match.test(href)) return;
        if (text.length < 10 || text.length > 110) return;
        if (cfg.techOnly && !NG_TECH.test(text)) return;

        const jobUrl = href.startsWith('http') ? href : `${cfg.base || ''}${href}`;
        if (seen.has(jobUrl)) return;
        seen.add(jobUrl);

        // Nigerian titles are usually "Role at Company"
        let company = 'Nigerian Employer';
        const parts = text.split(/\s+\bat\b\s+/i);
        if (parts.length > 1) company = parts[parts.length - 1].trim().substring(0, 80);
        const jobTitle = (parts[0] || text).substring(0, 100);

        jobs.push({
          company,
          jobTitle,
          jobUrl,
          jobBoard: cfg.board,
          jobDescription: `${text}. Nigeria-based role listed on ${cfg.board}.`,
          location: 'Nigeria',
        });
      });
    } catch (e: any) {
      logger.debug(`${cfg.board} failed for ${url}: ${e.message}`);
    }
  }
  return deduplicateJobs(jobs);
}
