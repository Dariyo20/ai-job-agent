/**
 * Standalone inbox watcher.
 * Scans the inbox for interview/assessment replies and sends Telegram alerts.
 * Run on its own schedule (e.g. every 30 min) so interview invites surface fast.
 *
 * Usage:
 *   npx ts-node src/scripts/runInboxCheckOnce.ts
 */
import 'dotenv/config';
import { connectDB, disconnectDB } from '../config/db';
import { runInboxCheck, inboxConfigured } from '../inbox/monitor';
import { telegramConfigured } from '../telegram/bot';
import { logger } from '../utils/logger';

async function main() {
  if (!inboxConfigured()) {
    logger.info('Inbox check: IMAP not configured — nothing to do.');
    return;
  }
  if (!telegramConfigured()) {
    logger.warn('Inbox check: Telegram not configured — alerts would go nowhere. Skipping.');
    return;
  }
  await connectDB();
  try {
    await runInboxCheck();
  } finally {
    await disconnectDB();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error('Inbox check crashed:', err?.message || String(err));
    process.exit(1);
  });
