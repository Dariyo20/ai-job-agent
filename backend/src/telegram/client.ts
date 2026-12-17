import { logger } from '../utils/logger';

// Low-level Telegram Bot API client built on native fetch (Node 18+). Every
// function is a safe no-op when TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID are unset,
// so the agent runs normally without Telegram configured. Nothing here ever
// throws into the agent: a Telegram outage must not break a job run.

const API = 'https://api.telegram.org';
const TG_MAX = 4096; // Telegram hard limit on message length

function token(): string | undefined {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim() || undefined;
}
function chatId(): string | undefined {
  return (process.env.TELEGRAM_CHAT_ID || '').trim() || undefined;
}

export function telegramConfigured(): boolean {
  return Boolean(token() && chatId());
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function apiCall(method: string, body: Record<string, unknown>, retry = 0): Promise<any> {
  const t = token();
  if (!t) return null;
  try {
    const res = await fetch(`${API}/bot${t}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      // 429 Too Many Requests: honour retry_after and try again a couple of times.
      const retryAfter = data?.parameters?.retry_after;
      if ((res.status === 429 || res.status >= 500) && retry < 2) {
        const wait = (retryAfter ? retryAfter * 1000 : 2000 * (retry + 1));
        logger.warn(`Telegram ${method} ${res.status}; retrying in ${wait}ms`);
        await sleep(wait);
        return apiCall(method, body, retry + 1);
      }
      logger.warn(`Telegram ${method} failed: ${data?.description || res.status}`);
      return null;
    }
    return data.result;
  } catch (err: any) {
    if (retry < 2) {
      await sleep(1500 * (retry + 1));
      return apiCall(method, body, retry + 1);
    }
    logger.warn(`Telegram ${method} network error: ${err.message}`);
    return null;
  }
}

// Send a message, splitting anything over Telegram's 4096-char limit into parts.
export async function tgSendMessage(
  text: string,
  opts: { parseMode?: 'HTML' | 'Markdown'; disablePreview?: boolean; to?: string } = {}
): Promise<void> {
  if (!telegramConfigured()) return;
  const to = opts.to || chatId();
  const chunks = splitMessage(text, TG_MAX);
  for (const chunk of chunks) {
    await apiCall('sendMessage', {
      chat_id: to,
      text: chunk,
      parse_mode: opts.parseMode || 'HTML',
      disable_web_page_preview: opts.disablePreview ?? true,
    });
  }
}

// Send a file (e.g. the Excel report) as a document attachment.
export async function tgSendDocument(filename: string, content: Buffer, caption = ''): Promise<void> {
  const t = token();
  if (!t || !telegramConfigured()) return;
  try {
    const form = new FormData();
    form.append('chat_id', chatId() as string);
    if (caption) {
      form.append('caption', caption.slice(0, 1024));
      form.append('parse_mode', 'HTML');
    }
    form.append('document', new Blob([new Uint8Array(content)]), filename);
    const res = await fetch(`${API}/bot${t}/sendDocument`, { method: 'POST', body: form });
    if (!res.ok) logger.warn(`Telegram sendDocument failed: ${res.status}`);
  } catch (err: any) {
    logger.warn(`Telegram sendDocument error: ${err.message}`);
  }
}

// Read pending commands. Short poll (timeout 0) because GitHub Actions is cron-
// driven, not a long-lived daemon.
export async function tgGetUpdates(offset: number): Promise<any[]> {
  if (!telegramConfigured()) return [];
  const result = await apiCall('getUpdates', { offset, timeout: 0, allowed_updates: ['message'] });
  return Array.isArray(result) ? result : [];
}

// Split long text on newlines where possible, hard-splitting only if a single
// line exceeds the limit.
function splitMessage(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let buf = '';
  for (const line of text.split('\n')) {
    if (line.length > max) {
      if (buf) { parts.push(buf); buf = ''; }
      for (let i = 0; i < line.length; i += max) parts.push(line.slice(i, i + max));
      continue;
    }
    if ((buf + '\n' + line).length > max) { parts.push(buf); buf = line; }
    else { buf = buf ? buf + '\n' + line : line; }
  }
  if (buf) parts.push(buf);
  return parts;
}

// Escape the five characters that matter for Telegram HTML parse mode.
export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
