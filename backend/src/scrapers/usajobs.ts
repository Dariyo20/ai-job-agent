// USAJobs — US government jobs JSON API, requires free API key + your email as User-Agent
// Register at https://developer.usajobs.gov/apirequest/
import { RawJob } from '../agent/deduplicator';
import { getJSON, deduplicateJobs } from './base';
import { logger } from '../utils/logger';

interface USAJobsItem {
  MatchedObjectDescriptor: {
    PositionTitle: string;
    PositionURI: string;
    OrganizationName: string;
    PositionLocationDisplay: string;
    UserArea?: { Details?: { JobSummary?: string } };
  };
}

interface USAJobsResponse {
  SearchResult: { SearchResultItems: USAJobsItem[] };
}

const DEV_KEYWORDS = /developer|engineer|full.?stack|frontend|backend|react|node|javascript|typescript|software|web/i;

export async function scrapeUSAJobs(): Promise<RawJob[]> {
  const apiKey = process.env.USAJOBS_API_KEY;
  // USAJobs requires a registered email address sent as User-Agent
  const userAgent = process.env.USAJOBS_EMAIL || process.env.AGENT_EMAIL;
  if (!apiKey || !userAgent) {
    logger.warn('USAJobs skipped: USAJOBS_API_KEY / USAJOBS_EMAIL not set');
    return [];
  }

  try {
    const data = await getJSON<USAJobsResponse>(
      'https://data.usajobs.gov/api/search?Keyword=software%20developer&ResultsPerPage=50',
      {
        headers: {
          Host: 'data.usajobs.gov',
          'User-Agent': userAgent,
          'Authorization-Key': apiKey,
        },
      }
    );

    const items = data.SearchResult?.SearchResultItems || [];
    const jobs = items
      .map((i) => i.MatchedObjectDescriptor)
      .filter((d) => DEV_KEYWORDS.test(d.PositionTitle))
      .map((d) => ({
        company: d.OrganizationName || 'US Government',
        jobTitle: d.PositionTitle,
        jobUrl: d.PositionURI,
        jobBoard: 'usajobs',
        jobDescription: `${d.PositionTitle} at ${d.OrganizationName}. ${(d.UserArea?.Details?.JobSummary || '').replace(/<[^>]+>/g, '').substring(0, 600)}`,
        location: d.PositionLocationDisplay || 'United States',
      }));

    return deduplicateJobs(jobs);
  } catch (e: any) {
    logger.warn('USAJobs scrape failed:', e.message);
    return [];
  }
}
