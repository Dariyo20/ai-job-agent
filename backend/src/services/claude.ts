import Anthropic from '@anthropic-ai/sdk';
import axios from 'axios';
import { logger } from '../utils/logger';

// -------------------------------------------------------------------------
// AI MODE
//
// The agent runs with NO paid API key by default. Modes:
//   template  -> deterministic keyword-matching + template rendering (no key)
//   gemini    -> Google Gemini free tier (GEMINI_API_KEY[S])
//   groq      -> Groq free tier (GROQ_API_KEY[S])
//   claude    -> Anthropic Claude (paid, ANTHROPIC_API_KEY)
//
// Resolution:
//   - AI_MODE (or legacy AI_PROVIDER) names a mode explicitly. If the named
//     provider has no key, we warn and fall back to 'template' (never crash).
//   - If unset, we auto-detect: gemini key -> gemini, else groq key -> groq,
//     else 'template'. So providing a free key opts you in automatically, and
//     a clone with no secrets at all still runs end-to-end in template mode.
// -------------------------------------------------------------------------

export type AiMode = 'template' | 'gemini' | 'groq' | 'claude';

// Multiple Gemini keys (from different Google accounts) multiply the free-tier
// quota. Provide as comma-separated GEMINI_API_KEYS, or GEMINI_API_KEY[_2][_3].
function getGeminiKeys(): string[] {
  const multi = (process.env.GEMINI_API_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const singles = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(multi.length ? multi : singles));
}

// Groq free tier. Same multi-key idea (GROQ_API_KEYS comma-separated, or
// GROQ_API_KEY[_2][_3]) so quota can be spread across accounts.
function getGroqKeys(): string[] {
  const multi = (process.env.GROQ_API_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const singles = [
    process.env.GROQ_API_KEY,
    process.env.GROQ_API_KEY_2,
    process.env.GROQ_API_KEY_3,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(multi.length ? multi : singles));
}

const GEMINI_KEYS = getGeminiKeys();
const GROQ_KEYS = getGroqKeys();
let keyIdx = 0;
let groqKeyIdx = 0;

function resolveMode(): AiMode {
  const raw = (process.env.AI_MODE || process.env.AI_PROVIDER || '').trim().toLowerCase();
  const hasAnthropic = !!(process.env.ANTHROPIC_API_KEY || '').trim();

  const demote = (wanted: string): AiMode => {
    logger.warn(`AI_MODE='${wanted}' requested but no ${wanted} API key is set; falling back to deterministic template mode.`);
    return 'template';
  };

  switch (raw) {
    case 'template':
      return 'template';
    case 'gemini':
      return GEMINI_KEYS.length ? 'gemini' : demote('gemini');
    case 'groq':
      return GROQ_KEYS.length ? 'groq' : demote('groq');
    case 'claude':
    case 'anthropic':
      return hasAnthropic ? 'claude' : demote('claude');
    case '':
      // Auto-detect: use a free provider if a key is present, else template.
      if (GEMINI_KEYS.length) return 'gemini';
      if (GROQ_KEYS.length) return 'groq';
      return 'template';
    default:
      logger.warn(`Unknown AI_MODE='${raw}'; using deterministic template mode.`);
      return 'template';
  }
}

const MODE: AiMode = resolveMode();

export function getAiMode(): AiMode {
  return MODE;
}

export function isTemplateMode(): boolean {
  return MODE === 'template';
}

logger.info(`AI engine mode: ${MODE}${MODE === 'gemini' ? ` (${GEMINI_KEYS.length} key(s))` : ''}${MODE === 'groq' ? ` (${GROQ_KEYS.length} key(s))` : ''}`);

const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const MAX_RETRIES = 2;

// Anthropic client is only constructed lazily when Claude mode is actually used,
// so the agent never needs ANTHROPIC_API_KEY to be set in the other modes.
let anthropic: Anthropic | null = null;
function getAnthropic(): Anthropic {
  if (!anthropic) anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return anthropic;
}

// Global throttle so we respect Gemini's free-tier rate limit. With N keys we
// round-robin, so the global interval can be N times shorter (each key still
// gets one call per PER_KEY_INTERVAL).
const PER_KEY_INTERVAL_MS = parseInt(process.env.GEMINI_MIN_INTERVAL_MS || '20000', 10);
const GEMINI_MIN_INTERVAL_MS = Math.max(1500, Math.floor(PER_KEY_INTERVAL_MS / Math.max(1, GEMINI_KEYS.length)));
let lastGeminiCall = 0;
let geminiQueue: Promise<void> = Promise.resolve();
function geminiGate(): Promise<void> {
  geminiQueue = geminiQueue.then(async () => {
    const wait = Math.max(0, lastGeminiCall + GEMINI_MIN_INTERVAL_MS - Date.now());
    if (wait) await sleep(wait);
    lastGeminiCall = Date.now();
  });
  return geminiQueue;
}

export interface ClaudeMessage {
  system?: string;
  user: string;
  json?: boolean; // request structured JSON output (Gemini responseMimeType)
  // Deterministic fallback producer. In 'template' mode this IS the output; in
  // provider modes it is used only if the provider ultimately fails. It must
  // return a plain string, or (when json:true) a JSON string. Supplying it also
  // means callClaude never throws for that call — it degrades gracefully.
  template?: () => string;
}

// Kept name callClaude for backward compatibility; routes to the active mode.
export async function callClaude(message: ClaudeMessage, retryCount = 0): Promise<string> {
  // Template mode: no network at all.
  if (MODE === 'template') {
    if (message.template) return message.template();
    throw new Error('AI is in template mode but no deterministic template was supplied for this call.');
  }

  try {
    if (MODE === 'gemini') return await callGemini(message);
    if (MODE === 'groq') return await callGroq(message);
    return await callAnthropic(message);
  } catch (error: any) {
    const status = error?.response?.status || error?.status;
    const isRateLimit = status === 429 || status === 503 || /429|503|rate limit|quota|overloaded/i.test(error?.message || '');
    if (retryCount < MAX_RETRIES) {
      // Back off much longer on rate limits (free-tier), short otherwise.
      const backoff = isRateLimit ? 8000 * (retryCount + 1) : 2000 * (retryCount + 1);
      logger.warn(`AI API error (${MODE})${isRateLimit ? ' [rate-limited]' : ''}, retrying (${retryCount + 1}/${MAX_RETRIES}) in ${backoff}ms...`, { error: error.message });
      await sleep(backoff);
      return callClaude(message, retryCount + 1);
    }
    // Final failure: degrade to the deterministic template if one was supplied.
    if (message.template) {
      logger.warn(`AI API failed after retries (${MODE}); using deterministic template fallback.`, { error: error.message });
      return message.template();
    }
    logger.error(`AI API failed after retries (${MODE}):`, { error: error.message });
    throw error;
  }
}

async function callAnthropic(message: ClaudeMessage): Promise<string> {
  const response = await getAnthropic().messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 2048,
    system: message.system,
    messages: [{ role: 'user', content: message.user }],
  });
  const content = response.content[0];
  if (content.type === 'text') return content.text;
  throw new Error('Unexpected response type from Claude');
}

async function callGemini(message: ClaudeMessage): Promise<string> {
  if (!GEMINI_KEYS.length) throw new Error('No Gemini API key set');

  await geminiGate(); // respect free-tier rate limit (scaled by key count)

  let lastErr: any;
  // Round-robin across keys; on a 429 for one key, immediately try the next.
  for (let attempt = 0; attempt < GEMINI_KEYS.length; attempt++) {
    const idx = keyIdx % GEMINI_KEYS.length;
    const apiKey = GEMINI_KEYS[idx];
    keyIdx = (keyIdx + 1) % GEMINI_KEYS.length; // advance for next call
    try {
      return await geminiRequest(message, apiKey);
    } catch (e: any) {
      lastErr = e;
      const status = e?.response?.status;
      if (status === 429 || status === 503) {
        logger.warn(`Gemini key #${idx + 1} ${status === 429 ? 'rate-limited' : 'overloaded (503)'}, trying next key (${GEMINI_KEYS.length} total)`);
        continue; // try the next key
      }
      throw e; // other errors: bubble up
    }
  }
  throw lastErr; // all keys rate-limited
}

async function geminiRequest(message: ClaudeMessage, apiKey: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  const body: any = {
    contents: [{ role: 'user', parts: [{ text: message.user }] }],
    generationConfig: {
      maxOutputTokens: 2048,
      temperature: 0.7,
      // Disable "thinking" so Flash spends its budget on the answer, not reasoning.
      thinkingConfig: { thinkingBudget: 0 },
      // Force valid JSON when the caller needs structured output (fixes flash-lite
      // returning malformed JSON that fell back to a generic template).
      ...(message.json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (message.system) {
    body.systemInstruction = { parts: [{ text: message.system }] };
  }

  const { data } = await axios.post(url, body, {
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    timeout: 30000,
  });

  const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') || '';
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}

// Groq: OpenAI-compatible chat completions API, free tier.
async function callGroq(message: ClaudeMessage): Promise<string> {
  if (!GROQ_KEYS.length) throw new Error('No Groq API key set');

  let lastErr: any;
  for (let attempt = 0; attempt < GROQ_KEYS.length; attempt++) {
    const idx = groqKeyIdx % GROQ_KEYS.length;
    const apiKey = GROQ_KEYS[idx];
    groqKeyIdx = (groqKeyIdx + 1) % GROQ_KEYS.length;
    try {
      return await groqRequest(message, apiKey);
    } catch (e: any) {
      lastErr = e;
      const status = e?.response?.status;
      if (status === 429 || status === 503) {
        logger.warn(`Groq key #${idx + 1} ${status === 429 ? 'rate-limited' : 'overloaded (503)'}, trying next key (${GROQ_KEYS.length} total)`);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

async function groqRequest(message: ClaudeMessage, apiKey: string): Promise<string> {
  const url = 'https://api.groq.com/openai/v1/chat/completions';
  const messages: { role: string; content: string }[] = [];
  if (message.system) messages.push({ role: 'system', content: message.system });
  messages.push({ role: 'user', content: message.user });

  const body: any = {
    model: GROQ_MODEL,
    max_tokens: 2048,
    temperature: 0.7,
    messages,
    ...(message.json ? { response_format: { type: 'json_object' } } : {}),
  };

  const { data } = await axios.post(url, body, {
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    timeout: 30000,
  });

  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('Empty response from Groq');
  return text;
}

export async function callClaudeJSON<T>(message: ClaudeMessage): Promise<T> {
  const raw = await callClaude({ ...message, json: true });
  try {
    // extract JSON even if wrapped in markdown code blocks
    const jsonMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || raw.match(/(\{[\s\S]*\})/);
    const jsonStr = jsonMatch ? jsonMatch[1] : raw;
    return JSON.parse(jsonStr.trim()) as T;
  } catch {
    logger.error('Failed to parse AI JSON response:', { raw });
    // A supplied template is already valid JSON we control; parse it directly so
    // a provider returning malformed JSON still degrades to a usable result.
    if (message.template) {
      try {
        return JSON.parse(message.template().trim()) as T;
      } catch { /* fall through to throw below */ }
    }
    throw new Error('AI returned invalid JSON: ' + raw.substring(0, 200));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
