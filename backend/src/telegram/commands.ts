import { tgGetUpdates, tgSendMessage, telegramConfigured, esc } from './client';
import { getBotState } from '../models/BotState';
import { Application } from '../models/Application';
import { getAiMode } from '../services/claude';
import { logger } from '../utils/logger';

// Pre-run command check. GitHub Actions is cron-driven, so instead of a long-
// running poll we read any commands you sent since the last run, apply them,
// and reply. Returns whether the agent is currently paused.
//
// Supported commands (text them to your bot):
//   /pause   -> stop submitting applications (still scrapes + drafts + reports)
//   /resume  -> resume normal submissions
//   /status  -> reply with today's counts, AI mode and cost estimate
export async function processTelegramCommands(): Promise<{ paused: boolean }> {
  if (!telegramConfigured()) return { paused: false };

  const state = await getBotState();
  let offset = state.telegramOffset;

  try {
    const updates = await tgGetUpdates(offset ? offset + 1 : 0);
    for (const u of updates) {
      if (typeof u.update_id === 'number') offset = Math.max(offset, u.update_id);
      const msg = u.message;
      const text: string = (msg?.text || '').trim();
      if (!text) continue;

      // Only obey commands from the configured chat.
      const fromChat = String(msg?.chat?.id ?? '');
      if (process.env.TELEGRAM_CHAT_ID && fromChat && fromChat !== String(process.env.TELEGRAM_CHAT_ID).trim()) {
        continue;
      }

      const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');
      if (cmd === '/pause') {
        state.paused = true;
        await tgSendMessage('⏸ <b>Paused.</b> I will keep finding and drafting jobs but will not submit until you send /resume.');
      } else if (cmd === '/resume') {
        state.paused = false;
        await tgSendMessage('▶️ <b>Resumed.</b> Normal submissions are back on.');
      } else if (cmd === '/status') {
        await tgSendMessage(await buildStatusMessage(state.paused));
      } else if (cmd === '/start' || cmd === '/help') {
        await tgSendMessage(
          '🤖 <b>Job agent bot</b>\n\nCommands:\n/pause — stop submitting\n/resume — resume submitting\n/status — today\'s numbers'
        );
      }
    }

    if (offset !== state.telegramOffset) {
      state.telegramOffset = offset;
    }
    await state.save();
  } catch (err: any) {
    logger.warn(`Telegram command check failed: ${err.message}`);
  }

  return { paused: state.paused };
}

async function buildStatusMessage(paused: boolean): Promise<string> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  let applied = 0, drafted = 0, coldEmails = 0, failed = 0;
  try {
    const [a, d, c, f] = await Promise.all([
      Application.countDocuments({ appliedAt: { $gte: start }, status: 'applied' }),
      Application.countDocuments({ appliedAt: { $gte: start }, status: 'draft' }),
      Application.countDocuments({ appliedAt: { $gte: start }, status: 'email-pending' }),
      Application.countDocuments({ appliedAt: { $gte: start }, status: 'failed' }),
    ]);
    applied = a; drafted = d; coldEmails = c; failed = f;
  } catch (err: any) {
    logger.warn(`Status query failed: ${err.message}`);
  }

  const mode = getAiMode();
  const cost = mode === 'claude' ? '~ paid (Anthropic)' : '$0.00 (free)';

  return (
    `📊 <b>Status — today</b>\n\n` +
    `Applied: <b>${applied}</b>\n` +
    `Drafted / manual: <b>${drafted}</b>\n` +
    `Cold emails: <b>${coldEmails}</b>\n` +
    `Failed: <b>${failed}</b>\n\n` +
    `AI mode: <b>${esc(mode)}</b>  ·  Est. spend: <b>${cost}</b>\n` +
    `Submissions: <b>${paused ? '⏸ paused' : '▶️ active'}</b>`
  );
}
