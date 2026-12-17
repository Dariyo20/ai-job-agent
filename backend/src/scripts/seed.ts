import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { connectDB, disconnectDB } from '../config/db';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

// Personal profile data is NEVER hard-coded here, so this repo is safe to make
// public. It is loaded from, in order:
//   1. the PROFILE_JSON env var / GitHub secret (a JSON object), or
//   2. a git-ignored local file: backend/profile.local.json
// A tiny non-personal placeholder is used only if neither is present (so a fresh
// clone still runs, but with no real identity).
const PLACEHOLDER_PROFILE = {
  fullName: 'Your Name',
  email: 'you@example.com',
  phone: '',
  location: 'Remote',
  linkedinUrl: '',
  githubUrl: '',
  portfolioUrl: '',
  cvText: '',
  skills: ['TypeScript', 'JavaScript', 'Node.js', 'React', 'Next.js', 'MongoDB'],
  targetRoles: ['Full-Stack Developer', 'Software Engineer'],
  targetLocations: ['Remote', 'Worldwide'],
  experienceYears: 0,
  salaryMin: 0,
  blacklistedCompanies: [],
  preferRemote: true,
  minMatchScore: 70,
  isActive: true,
};

function loadProfile(): { data: Record<string, unknown>; source: string } {
  const fromEnv = (process.env.PROFILE_JSON || '').trim();
  if (fromEnv) {
    try {
      return { data: JSON.parse(fromEnv), source: 'PROFILE_JSON secret' };
    } catch (err: any) {
      logger.error(`PROFILE_JSON is not valid JSON: ${err.message}`);
      process.exit(1);
    }
  }

  const localPath = process.env.PROFILE_FILE
    ? path.resolve(process.env.PROFILE_FILE)
    : path.resolve(__dirname, '../../profile.local.json');
  if (fs.existsSync(localPath)) {
    try {
      return { data: JSON.parse(fs.readFileSync(localPath, 'utf8')), source: localPath };
    } catch (err: any) {
      logger.error(`Could not parse ${localPath}: ${err.message}`);
      process.exit(1);
    }
  }

  logger.warn('No PROFILE_JSON secret or profile.local.json found — seeding a placeholder profile. Set one before running the agent for real.');
  return { data: PLACEHOLDER_PROFILE, source: 'placeholder' };
}

// Load the resume PDF (from a CV_PDF_BASE64 secret, or a git-ignored local file)
// so one seed run stores both the profile and the file the agent attaches.
function loadCvBase64(): string | null {
  const fromSecret = (process.env.CV_PDF_BASE64 || '').trim();
  if (fromSecret) {
    logger.info(`Using CV from CV_PDF_BASE64 secret (${fromSecret.length} base64 chars).`);
    return fromSecret;
  }

  const candidates = [
    process.env.CV_PDF_PATH,
    path.resolve(__dirname, '../../..', 'David Ariyo CV, Full-Stack Software Engineer.pdf'),
    path.resolve(__dirname, '../../uploads/cv.pdf'),
  ].filter(Boolean) as string[];

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        logger.info(`Found CV PDF: ${p}`);
        return fs.readFileSync(p).toString('base64');
      }
    } catch { /* try next candidate */ }
  }
  return null;
}

async function seed() {
  const { data: profile, source } = loadProfile();
  if (!profile.email) {
    logger.error('Profile has no email. Add your details to backend/profile.local.json or the PROFILE_JSON secret.');
    process.exit(1);
  }
  logger.info(`Seeding profile from: ${source}`);

  await connectDB();

  const cvBase64 = loadCvBase64();
  const profileData: Record<string, unknown> = { ...profile };
  if (cvBase64) {
    profileData.cvBase64 = cvBase64;
    logger.info(`CV PDF embedded (${cvBase64.length} base64 chars) — the agent will attach it.`);
  } else {
    logger.warn('No CV PDF found. Profile text was seeded, but no PDF will be attached until you run setCV.ts or set CV_PDF_BASE64 / CV_PDF_PATH.');
  }

  try {
    const existing = await Profile.findOne({ email: profile.email });
    if (existing) {
      await Profile.findByIdAndUpdate(existing._id, profileData);
      logger.info(`✅ Profile updated for ${profile.fullName}`);
    } else {
      await Profile.create(profileData);
      logger.info(`✅ Profile created for ${profile.fullName}`);
    }
  } catch (err: any) {
    logger.error('Seed failed:', err.message);
    throw err;
  } finally {
    await disconnectDB();
  }
}

seed().catch((err) => {
  logger.error('Fatal seed error:', err);
  process.exit(1);
});
