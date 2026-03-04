import axios from 'axios';
import { RawJob } from '../agent/deduplicator';
import { callClaudeJSON } from '../services/claude';
import { deduplicateJobs } from './base';
import { logger } from '../utils/logger';

const REDDIT_USER_AGENT = 'JobAgentBot/1.0 (by /u/job_agent_david)';
const SUBREDDITS = [
  'forhire',
  'remotejs',
  'reactjs',
  'node',
  'webdev',
  'javascript',
  'startups',
];

interface RedditPost {
  data: {
    id: string;
    title: string;
    selftext: string;
    url: string;
    author: string;
    created_utc: number;
    is_self: boolean;
  };
}

interface RedditResponse {
  data: {
    children: RedditPost[];
  };
}

interface ExtractedJobDetails {
  jobTitle: string;
  company: string;
  skillsRequired: string[];
  applyMethod: 'link' | 'email';
  applyTarget: string;
  location: string;
  isValidJobPost: boolean;
}

const EXTRACT_SYSTEM = `Extract job details from this Reddit post. Return ONLY valid JSON.`;

export async function scrapeReddit(): Promise<RawJob[]> {
  const allJobs: RawJob[] = [];
  const oneDayAgo = Date.now() / 1000 - 86400;

  for (const subreddit of SUBREDDITS) {
    try {
      logger.debug(`Scraping r/${subreddit}...`);
      const response = await axios.get<RedditResponse>(
        `https://www.reddit.com/r/${subreddit}/new.json?limit=50`,
        {
          headers: {
            'User-Agent': REDDIT_USER_AGENT,
            'Accept': 'application/json',
          },
          timeout: 15000,
        }
      );

      const posts = response.data?.data?.children || [];

      for (const post of posts) {
        const { title, selftext, url, created_utc, is_self } = post.data;

        // Only process recent posts with hiring indicators
        if (created_utc < oneDayAgo) continue;
        const isHiringPost =
          /\[hiring\]|\[h\]|we.re hiring|hiring:|looking for|job opportunity|position available/i.test(title);
        if (!isHiringPost) continue;

        // Skip posts we can't do anything with
        const body = selftext || title;
        if (body.length < 30) continue;

        try {
          const extracted = await extractJobFromRedditPost(title, body);

          if (!extracted.isValidJobPost || !extracted.jobTitle) continue;

          // Determine the apply URL
          let applyUrl = '';
          if (extracted.applyMethod === 'link' && extracted.applyTarget?.startsWith('http')) {
            applyUrl = extracted.applyTarget;
          } else if (extracted.applyMethod === 'email' && extracted.applyTarget?.includes('@')) {
            applyUrl = `mailto:${extracted.applyTarget}`;
          } else if (!is_self && url.startsWith('http') && !url.includes('reddit.com')) {
            applyUrl = url;
          } else {
            continue; // No valid apply mechanism
          }

          allJobs.push({
            company: extracted.company || 'Reddit Post',
            jobTitle: extracted.jobTitle,
            jobUrl: applyUrl,
            jobBoard: 'reddit',
            jobDescription: `${title}\n\n${body.substring(0, 800)}\n\nRequired skills: ${extracted.skillsRequired.join(', ')}`,
            location: extracted.location || 'Remote',
          });
        } catch (e: any) {
          logger.debug(`Reddit extraction failed for "${title}": ${e.message}`);
        }
      }

      // Polite delay between subreddits
      await new Promise((r) => setTimeout(r, 1500));
    } catch (e: any) {
      logger.debug(`Reddit r/${subreddit} failed: ${e.message}`);
    }
  }

  logger.info(`Reddit: extracted ${allJobs.length} job posts from ${SUBREDDITS.length} subreddits`);
  return deduplicateJobs(allJobs);
}

async function extractJobFromRedditPost(
  postTitle: string,
  postBody: string
): Promise<ExtractedJobDetails> {
  const userPrompt = `Extract job details from this Reddit post. Return ONLY valid JSON.

${postTitle}
${postBody.substring(0, 1500)}

Return this exact JSON:
{
  "jobTitle": "Full Stack Developer",
  "company": "Acme Inc or Unknown",
  "skillsRequired": ["React", "Node.js"],
  "applyMethod": "link",
  "applyTarget": "https://example.com/jobs/123 or email@company.com",
  "location": "Remote or Lagos or Unknown",
  "isValidJobPost": true
}

isValidJobPost must be false if this is not clearly a job listing.`;

  return callClaudeJSON<ExtractedJobDetails>({
    system: EXTRACT_SYSTEM,
    user: userPrompt,
  });
}
