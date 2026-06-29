/**
 * Add / update your CV in the active profile (stored in MongoDB as base64).
 * This is what the GitHub Actions agent restores and attaches to applications.
 *
 * Usage:
 *   npx ts-node src/scripts/setCV.ts ./path/to/your-cv.pdf
 *   npx ts-node src/scripts/setCV.ts ./path/to/your-cv.pdf ./path/to/cv-as-text.txt
 *
 * The optional 2nd argument is a plain-text version of your CV. If given, it is
 * stored as cvText and used by the AI to tailor cover letters (highly recommended).
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { connectDB, disconnectDB } from '../config/db';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

async function main() {
  const pdfArg = process.argv[2];
  const textArg = process.argv[3];

  if (!pdfArg) {
    console.error('Usage: npx ts-node src/scripts/setCV.ts <path-to-cv.pdf> [path-to-cv.txt]');
    process.exit(1);
  }

  const pdfPath = path.resolve(pdfArg);
  if (!fs.existsSync(pdfPath)) {
    console.error(`File not found: ${pdfPath}`);
    process.exit(1);
  }

  const cvBase64 = fs.readFileSync(pdfPath).toString('base64');
  const update: Record<string, unknown> = { cvBase64 };

  if (textArg) {
    const textPath = path.resolve(textArg);
    if (fs.existsSync(textPath)) {
      update.cvText = fs.readFileSync(textPath, 'utf8');
    } else {
      logger.warn(`Text file not found, skipping cvText: ${textPath}`);
    }
  }

  await connectDB();

  const profile = await Profile.findOneAndUpdate(
    { isActive: true },
    { $set: update },
    { new: true }
  );

  if (!profile) {
    logger.error('No active profile found. Create your profile first (via the app), then re-run this.');
  } else {
    logger.info(`✅ CV stored for ${profile.fullName} (${cvBase64.length} base64 chars).`);
    if (update.cvText) logger.info(`✅ cvText updated (${(update.cvText as string).length} chars).`);
    logger.info('The GitHub Actions agent will now attach this CV to applications.');
  }

  await disconnectDB();
}

main();
