import { callClaude, callClaudeJSON } from '../services/claude';
import { IProfile } from '../models/Profile';
import { RawJob } from './deduplicator';
import { ScoreResult } from './scorer';
import { logger } from '../utils/logger';

export interface WrittenContent {
  cvSummary: string;
  coverLetter: string;
}

const SYSTEM_PROMPT = `You are an expert CV writer and career consultant. Write in first person. Mirror the language in the job description.

WRITING STYLE, make it read like a real person wrote it, not AI:
- NEVER use em dashes or en dashes anywhere, not even where grammar would normally call for one. Always rephrase using a comma, period, parentheses, or "and" instead.
- Use natural contractions (I'm, I've, I'd) where they fit.
- Vary sentence length. Mix short, punchy sentences with longer ones.
- Avoid corporate clichés and AI tells: "I am excited to", "passionate about", "leverage", "synergy", "dynamic team", "fast-paced environment", "cutting-edge", "delve", "tapestry", "in today's world", "I am confident that".
- Be specific and concrete. Reference real details from the job and the candidate's actual experience instead of generic filler.
- Sound warm and direct, like a thoughtful professional writing to a person, not a template.
- NEVER leave placeholders or fill-in-the-blanks such as [Company], [mention something], or "as advertised on [platform]". Write a complete, ready-to-send letter. If you don't know a specific detail, stay concrete about the candidate's own experience instead of inventing or bracketing it.
- Do not reference where the job was seen or advertised.
- Keep it concise: 3 short paragraphs, under 220 words.

LINKS, very important:
- Only ever use the candidate's exact direct links provided to you (portfolio, GitHub, LinkedIn). Copy them verbatim.
- NEVER invent links, and NEVER use a Google search URL, a search-query link, "google.com/search", or any aggregator/tracking link.
- If you reference the candidate's work, point to their portfolio or GitHub directly.

Return ONLY valid JSON, no markdown, no extra text.`;

// Strip any dashes the model slips in and tidy spacing, so output never looks AI-generated.
function humanize(text: string): string {
  if (!text) return text;
  return text
    .replace(/\s*[‒–—―−]\s*/g, ', ') // any dash variant -> comma
    .replace(/ ,/g, ',')           // fix " ," artifacts
    .replace(/,\s*,/g, ',')        // collapse double commas
    .replace(/[ \t]{2,}/g, ' ')    // collapse runs of spaces
    .trim();
}

export async function generateApplicationContent(
  job: RawJob,
  profile: IProfile,
  scoreResult: ScoreResult
): Promise<WrittenContent> {
  const userPrompt = `Write a tailored CV summary and cover letter for this application.

JOB TITLE: ${job.jobTitle}
COMPANY: ${job.company}
JOB DESCRIPTION: ${job.jobDescription.substring(0, 3000)}

CANDIDATE FULL CV:
${profile.cvText.substring(0, 2000)}

CANDIDATE NAME: ${profile.fullName}
MATCHED SKILLS: ${scoreResult.matchedSkills.join(', ')}
RECOMMENDATION: ${scoreResult.recommendation}
EXPERIENCE: ${profile.experienceYears} years

CANDIDATE DIRECT LINKS (use these verbatim if you reference any link, never a search/Google URL):
Portfolio: ${profile.portfolioUrl || 'N/A'}
GitHub: ${profile.githubUrl || 'N/A'}
LinkedIn: ${profile.linkedinUrl || 'N/A'}

Return this exact JSON:
{
  "cvSummary": "3-4 sentence tailored professional summary that mirrors job description language...",
  "coverLetter": "Full cover letter 3-4 paragraphs. Dear Hiring Manager, [compelling opening that references the company and role]... [relevant experience paragraph]... [skills and value paragraph]... [closing and CTA]. Best regards, ${profile.fullName}"
}`;

  // Deterministic, profile-grounded content. Used directly in template mode, or
  // as the fallback if the AI provider fails or returns incomplete content.
  const fallback = (): WrittenContent => ({
    cvSummary: `${profile.targetRoles[0] || 'Developer'} with ${profile.experienceYears} years building and shipping production systems. I work mainly with ${(scoreResult.matchedSkills.length ? scoreResult.matchedSkills : profile.skills).slice(0, 5).join(', ')}, and I care about clean, reliable software that holds up under real usage.`,
    coverLetter: `Dear Hiring Manager,\n\nI'd like to apply for the ${job.jobTitle} role at ${job.company}. Over the past ${profile.experienceYears} years I've worked hands on with ${(scoreResult.matchedSkills.length ? scoreResult.matchedSkills : profile.skills).slice(0, 3).join(', ')}, shipping real features that people use every day.\n\nMost of my work has been building production grade applications end to end, so I'm comfortable owning a problem from design through deployment. You can see some of it on my portfolio at ${profile.portfolioUrl || 'my site'} and my code at ${profile.githubUrl || 'my GitHub'}.\n\nI'd be glad to talk through how I can help your team. Thanks for your time.\n\nBest regards,\n${profile.fullName}`,
  });

  try {
    const result = await callClaudeJSON<WrittenContent>({
      system: SYSTEM_PROMPT,
      user: userPrompt,
      template: () => JSON.stringify(fallback()),
    });
    if (!result.cvSummary || !result.coverLetter) {
      throw new Error('Incomplete content from writer');
    }
    return {
      cvSummary: humanize(result.cvSummary),
      coverLetter: humanize(result.coverLetter),
    };
  } catch (error: any) {
    logger.error('Failed to generate application content:', { job: job.jobTitle, error: error.message });
    const fb = fallback();
    return { cvSummary: humanize(fb.cvSummary), coverLetter: humanize(fb.coverLetter) };
  }
}

export async function generateColdEmail(
  job: RawJob,
  emailAddress: string,
  profile: IProfile,
  scoreResult: ScoreResult
): Promise<string> {
  const userPrompt = `Write a concise, compelling cold email applying for this job opportunity found on Reddit.

JOB POST TITLE: ${job.jobTitle}
COMPANY: ${job.company || 'the company'}
SEND TO: ${emailAddress}
JOB DETAILS: ${job.jobDescription.substring(0, 1000)}

CANDIDATE: ${profile.fullName}
SKILLS: ${scoreResult.matchedSkills.join(', ')}
EXPERIENCE: ${profile.experienceYears} years
CANDIDATE DIRECT LINKS (use verbatim, never a search/Google URL):
LINKEDIN: ${profile.linkedinUrl}
PORTFOLIO: ${profile.portfolioUrl}
GITHUB: ${profile.githubUrl}

Write a 3-paragraph cold email. Subject line on first line prefixed with "Subject: ". Keep it under 200 words. Be direct and confident.`;

  const fallback = () =>
    `Subject: Application for ${job.jobTitle} Position\n\nDear Hiring Manager,\n\nI came across your job posting for a ${job.jobTitle} and I'm very interested in joining your team. I have ${profile.experienceYears} years of experience with ${(scoreResult.matchedSkills.length ? scoreResult.matchedSkills : profile.skills).slice(0, 3).join(', ')}.\n\nYou can view my portfolio at ${profile.portfolioUrl} and my LinkedIn at ${profile.linkedinUrl}.\n\nI'd love to discuss how I can contribute. Looking forward to hearing from you.\n\nBest,\n${profile.fullName}\n${profile.email}`;

  try {
    const email = await callClaude({ system: SYSTEM_PROMPT, user: userPrompt, template: fallback });
    return humanize(email);
  } catch (error: any) {
    logger.error('Failed to generate cold email:', error.message);
    return humanize(fallback());
  }
}
