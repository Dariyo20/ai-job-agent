import { callClaudeJSON } from '../services/claude';
import { IProfile } from '../models/Profile';
import { RawJob } from './deduplicator';
import { ScoreResult } from './scorer';
import { logger } from '../utils/logger';

export interface WrittenContent {
  cvSummary: string;
  coverLetter: string;
}

const SYSTEM_PROMPT = `You are an expert CV writer and career consultant. Write in first person. Mirror the language in the job description.

WRITING STYLE — make it read like a real person wrote it, not AI:
- NEVER use em dashes (—) or en dashes (–). Use commas, periods, or "and" instead.
- Use natural contractions (I'm, I've, I'd) where they fit.
- Vary sentence length. Mix short, punchy sentences with longer ones.
- Avoid corporate clichés and AI tells: "I am excited to", "passionate about", "leverage", "synergy", "dynamic team", "fast-paced environment", "cutting-edge", "delve", "tapestry", "in today's world", "I am confident that".
- Be specific and concrete. Reference real details from the job and the candidate's actual experience instead of generic filler.
- Sound warm and direct, like a thoughtful professional writing to a person, not a template.

Return ONLY valid JSON, no markdown, no extra text.`;

// Strip any dashes the model slips in and tidy spacing, so output never looks AI-generated.
function humanize(text: string): string {
  if (!text) return text;
  return text
    .replace(/\s*[—–]\s*/g, ', ') // em/en dash -> comma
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

Return this exact JSON:
{
  "cvSummary": "3-4 sentence tailored professional summary that mirrors job description language...",
  "coverLetter": "Full cover letter 3-4 paragraphs. Dear Hiring Manager, [compelling opening that references the company and role]... [relevant experience paragraph]... [skills and value paragraph]... [closing and CTA]. Best regards, ${profile.fullName}"
}`;

  try {
    const result = await callClaudeJSON<WrittenContent>({ system: SYSTEM_PROMPT, user: userPrompt });
    if (!result.cvSummary || !result.coverLetter) {
      throw new Error('Incomplete content from Claude writer');
    }
    return {
      cvSummary: humanize(result.cvSummary),
      coverLetter: humanize(result.coverLetter),
    };
  } catch (error: any) {
    logger.error('Failed to generate application content:', { job: job.jobTitle, error: error.message });
    // Fallback to generic content
    return {
      cvSummary: `Experienced ${profile.targetRoles[0] || 'developer'} with ${profile.experienceYears} years building scalable applications. Proficient in ${profile.skills.slice(0, 5).join(', ')}. Passionate about delivering high-quality software solutions and contributing to innovative teams.`,
      coverLetter: `Dear Hiring Manager,\n\nI am writing to express my strong interest in the ${job.jobTitle} position at ${job.company}. With ${profile.experienceYears} years of experience in ${profile.skills.slice(0, 3).join(', ')}, I am confident I can make a meaningful contribution to your team.\n\nMy experience includes building production-grade applications and working with modern web technologies. I am particularly excited about this opportunity because it aligns perfectly with my background and career goals.\n\nI would welcome the opportunity to discuss how my skills and experience can benefit ${job.company}.\n\nBest regards,\n${profile.fullName}`,
    };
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
LINKEDIN: ${profile.linkedinUrl}
PORTFOLIO: ${profile.portfolioUrl}

Write a 3-paragraph cold email. Subject line on first line prefixed with "Subject: ". Keep it under 200 words. Be direct and confident.`;

  try {
    const email = await (require('../services/claude').callClaude)({ system: SYSTEM_PROMPT, user: userPrompt });
    return humanize(email);
  } catch (error: any) {
    logger.error('Failed to generate cold email:', error.message);
    return `Subject: Application for ${job.jobTitle} Position\n\nDear Hiring Manager,\n\nI came across your job posting for a ${job.jobTitle} and I'm very interested in joining your team. I have ${profile.experienceYears} years of experience with ${scoreResult.matchedSkills.slice(0, 3).join(', ')}.\n\nYou can view my portfolio at ${profile.portfolioUrl} and my LinkedIn at ${profile.linkedinUrl}.\n\nI'd love to discuss how I can contribute. Looking forward to hearing from you.\n\nBest,\n${profile.fullName}\n${profile.email}`;
  }
}
