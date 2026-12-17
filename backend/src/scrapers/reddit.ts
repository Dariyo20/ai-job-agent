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
    template: () => JSON.stringify(extractRedditDeterministic(postTitle, postBody)),
  });
}

// Deterministic regex extraction (template mode / provider-failure fallback).
const TECH_KEYWORDS = [
  'React', 'Node.js', 'Node', 'TypeScript', 'JavaScript', 'Next.js', 'Express',
  'MongoDB', 'PostgreSQL', 'GraphQL', 'Redis', 'Docker', 'AWS', 'Python', 'Vue', 'Angular',
];

function extractRedditDeterministic(postTitle: string, postBody: string): ExtractedJobDetails {
  const text = `${postTitle}\n${postBody}`;
  const lower = text.toLowerCase();

  const email = (text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i) || [])[0] || '';
  const link = (text.match(/https?:\/\/[^\s)>\]]+/i) || [])[0] || '';

  const skillsRequired = TECH_KEYWORDS.filter((k) =>
    new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(text)
  );

  // Heuristic: a hiring post mentions hiring intent and a dev role or a way to apply.
  const hiringIntent = /\b(hiring|\[hiring\]|we('|’)?re looking|join our team|seeking|looking for a|job opening|position|role|contract)\b/i.test(text);
  const devRole = /\b(developer|engineer|full.?stack|frontend|front.?end|backend|back.?end|programmer|react|node|javascript|typescript)\b/i.test(lower);
  const isValidJobPost = hiringIntent && devRole && (!!email || !!link);

  // Title: first clause of the post title, stripped of [HIRING]-style tags.
  const jobTitle = (postTitle || 'Software Engineer')
    .replace(/\[[^\]]*\]/g, '')
    .split(/[-|—:]/)[0]
    .trim()
    .slice(0, 100) || 'Software Engineer';

  const location = /\bremote\b/i.test(text) ? 'Remote'
    : /\blagos\b|\bnigeria\b/i.test(text) ? 'Nigeria'
    : 'Unknown';

  return {
    jobTitle,
    company: 'Unknown',
    skillsRequired,
    applyMethod: email && !link ? 'email' : 'link',
    applyTarget: link || email || '',
    location,
    isValidJobPost,
  };
}
