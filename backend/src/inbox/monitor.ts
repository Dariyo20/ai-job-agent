import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { getBotState } from '../models/BotState';
import { notifyInterview } from '../telegram/bot';
import { logger } from '../utils/logger';

// Watches the candidate's inbox for recruiter replies that look like an
// interview or assessment invite, and fires a high-priority Telegram alert.
//
// Uses IMAP with a Gmail App Password (the same credential used for SMTP). It is
// a safe no-op if IMAP is not configured. De-duplicates on message-id so the
// same email never alerts twice across runs.

// Phrases that strongly indicate a positive recruiter reply.
const INTERVIEW_RE = new RegExp(
  [
    'interview',
    'assessment',
    'coding challenge',
    'technical (screen|test|interview)',
    'take[- ]?home',
    'schedule (a )?(call|time|chat)',
    'book a (call|time|slot)',
    'next steps?',
    'move forward',
    'hackerrank',
    'codility',
    'codesignal',
    'availability (this|next) week',
    'hop on a call',
    'would love to (chat|talk|speak)',
    'set up a (call|meeting)',
  ].join('|'),
  'i'
);

// Phrases that usually mean a rejection — used to avoid false "interview" alerts
// when the word "interview" appears only in a polite "no".
const REJECTION_RE = /unfortunately|not moving forward|decided to proceed with other|won['’]t be moving|regret to inform|not be progressing|other candidates/i;

function imapConfig(): { host: string; user: string; pass: string } | null {
  const user = (process.env.IMAP_USER || process.env.SMTP_USER || '').trim();
  const pass = (process.env.IMAP_PASS || process.env.SMTP_PASS || '').trim();
  const host = (process.env.IMAP_HOST || 'imap.gmail.com').trim();
  if (!user || !pass) return null;
  return { host, user, pass };
}

export function inboxConfigured(): boolean {
  return imapConfig() !== null;
}

export async function runInboxCheck(): Promise<number> {
  const cfg = imapConfig();
  if (!cfg) {
    logger.info('Inbox monitor skipped: IMAP_USER / IMAP_PASS (or SMTP_USER / SMTP_PASS) not set.');
    return 0;
  }

  const state = await getBotState();
  const since = state.lastInboxCheck || new Date(Date.now() - 48 * 60 * 60 * 1000);
  const alerted = new Set(state.alertedEmailIds || []);
  let alertCount = 0;

  const client = new ImapFlow({
    host: cfg.host,
    port: parseInt(process.env.IMAP_PORT || '993', 10),
    secure: true,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      // Only scan messages that arrived since the last run.
      const uids = await client.search({ since }, { uid: true });
      const list = Array.isArray(uids) ? uids : [];
      if (list.length) {
        for await (const msg of client.fetch(
          { uid: list.join(',') },
          { uid: true, envelope: true, source: true }
        )) {
          const messageId = msg.envelope?.messageId || String(msg.uid);
          if (alerted.has(messageId)) continue;

          let subject = msg.envelope?.subject || '(no subject)';
          let fromAddr =
            msg.envelope?.from?.[0]?.address ||
            msg.envelope?.from?.[0]?.name ||
            'unknown sender';
          let bodyText = '';
          try {
            const parsed = await simpleParser(msg.source as Buffer);
            subject = parsed.subject || subject;
            bodyText = (parsed.text || '').slice(0, 2000);
          } catch { /* fall back to envelope only */ }

          const haystack = `${subject}\n${bodyText}`;
          if (INTERVIEW_RE.test(haystack) && !REJECTION_RE.test(haystack)) {
            await notifyInterview({
              from: fromAddr,
              subject,
              snippet: firstMeaningfulLine(bodyText) || subject,
              receivedAt: msg.envelope?.date,
            });
            alertCount++;
          }
          alerted.add(messageId);
        }
      }
    } finally {
      lock.release();
    }
  } catch (err: any) {
    logger.warn(`Inbox monitor error: ${err.message}`);
  } finally {
    try { await client.logout(); } catch { /* ignore */ }
  }

  // Persist progress: new checkpoint + capped list of alerted ids.
  state.lastInboxCheck = new Date();
  state.alertedEmailIds = Array.from(alerted).slice(-500);
  try { await state.save(); } catch (err: any) { logger.warn(`Could not save inbox state: ${err.message}`); }

  logger.info(`Inbox monitor: ${alertCount} interview/assessment alert(s) sent.`);
  return alertCount;
}

function firstMeaningfulLine(text: string): string {
  const lines = (text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (const l of lines) {
    if (l.length > 15 && !/^>/.test(l)) return l.slice(0, 400);
  }
  return (lines[0] || '').slice(0, 400);
}
