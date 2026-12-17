/**
 * Standalone one-shot agent runner.
 * Used by GitHub Actions — connects to MongoDB, runs the agent, then exits.
 *
 * Usage:
 *   npx ts-node src/scripts/runAgentOnce.ts
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { connectDB, disconnectDB } from '../config/db';
import { runAgent } from '../agent/runner';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

async function restoreCVFromDB(): Promise<void> {
  try {
    const profile = await Profile.findOne({ isActive: true }).lean() as any;
    if (!profile?.cvBase64) return;

    const uploadsDir = path.resolve(process.env.UPLOADS_DIR || './uploads');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

    const cvPath = path.join(uploadsDir, 'cv.pdf');
    fs.writeFileSync(cvPath, Buffer.from(profile.cvBase64, 'base64'));
    logger.info(`📎 CV restored from database → ${cvPath}`);

    // Make sure the profile record points to the local path
    await Profile.updateOne({ isActive: true }, { $set: { cvFilePath: cvPath } });
  } catch (err: any) {
    logger.warn('Could not restore CV from DB:', err.message);
  }
}

async function main() {
  logger.info('=== AI Job Agent — One-Shot Run (GitHub Actions) ===');

  await connectDB();
  logger.info('Database connected');

  // Restore PDF resume from MongoDB base64 before running the agent
  await restoreCVFromDB();

  try {
    await runAgent();
    logger.info('=== Agent run finished successfully ===');
  } catch (err: any) {
    logger.error('Agent run crashed:', err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
    logger.info('Database disconnected. Exiting.');
  }
}

// Force a clean exit. Lingering handles (mongoose reconnect timers, keep-alive
// sockets, Playwright) can otherwise keep the process alive until the CI timeout.
main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    logger.error('Fatal error in one-shot run:', err?.message || String(err));
    process.exit(1);
  });

