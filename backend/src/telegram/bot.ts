import { tgSendMessage, tgSendDocument, esc, telegramConfigured } from './client';

// High-level, human-readable Telegram alerts. Each maps to one event the agent
// produces during a run. All are safe no-ops when Telegram is not configured.

export { telegramConfigured };

export interface AppliedAlert {
  company: string;
  role: string;
  source: string;   // ATS / job board
  score: number;
  pitch: string;    // short tailored summary
  url: string;
}

export async function notifyApplied(a: AppliedAlert): Promise<void> {
  const text =
    `✅ <b>Applied</b>\n` +
    `<b>${esc(a.role)}</b> at <b>${esc(a.company)}</b>\n` +
    `Source: ${esc(a.source)}  ·  Fit: <b>${a.score}</b>/100\n\n` +
    `${esc(trim(a.pitch, 300))}\n\n` +
    `🔗 ${esc(a.url)}`;
  await tgSendMessage(text);
}

export interface ColdEmailAlert {
  email: string;
  company: string;
  subject: string;
  preview: string;
}

export async function notifyColdEmail(a: ColdEmailAlert): Promise<void> {
  const text =
    `📧 <b>Cold email prepared</b>\n` +
    `To: <b>${esc(a.email)}</b>  (${esc(a.company)})\n` +
    `Subject: ${esc(a.subject)}\n\n` +
    `${esc(trim(a.preview, 350))}`;
  await tgSendMessage(text);
}

export interface ManualReviewAlert {
  company: string;
  role: string;
  url: string;
  reason: string;
  answers?: string;   // Claude/template pre-written answers to paste
  coverLetter?: string;
}

export async function notifyManualReview(a: ManualReviewAlert): Promise<void> {
  const parts = [
    `⚠️ <b>Manual review needed</b>`,
    `<b>${esc(a.role)}</b> at <b>${esc(a.company)}</b>`,
    `Why: ${esc(a.reason)}`,
    ``,
    `🔗 <b>Apply here:</b> ${esc(a.url)}`,
  ];
  if (a.answers) parts.push('', '<b>Pre-written answers:</b>', `<pre>${esc(trim(a.answers, 1500))}</pre>`);
  if (a.coverLetter) parts.push('', '<b>Cover letter:</b>', `<pre>${esc(trim(a.coverLetter, 1500))}</pre>`);
  await tgSendMessage(parts.join('\n'));
}

export interface InterviewAlert {
  from: string;
  subject: string;
  snippet: string;
  receivedAt?: Date;
}

export async function notifyInterview(a: InterviewAlert): Promise<void> {
  const text =
    `🚨 <b>INTERVIEW / ASSESSMENT ALERT</b> 🚨\n` +
    `From: <b>${esc(a.from)}</b>\n` +
    `Subject: <b>${esc(a.subject)}</b>\n` +
    (a.receivedAt ? `When: ${esc(a.receivedAt.toISOString())}\n` : '') +
    `\n${esc(trim(a.snippet, 500))}\n\n` +
    `👉 Check your inbox and reply quickly.`;
  await tgSendMessage(text);
}

export interface RunDigest {
  runId: string;
  mode: string;          // AI mode (template / gemini / groq / claude)
  draftMode: boolean;    // review/pause mode — nothing submitted
  jobsFound: number;
  jobsScored: number;
  jobsApplied: number;
  jobsDrafted: number;
  jobsFailed: number;
  jobsSkipped: number;
  coldEmails?: number;
  manualReviews?: number;
}

export async function notifyRunDigest(d: RunDigest): Promise<void> {
  const text =
    `📊 <b>Run digest</b>${d.draftMode ? ' <i>(review mode — nothing submitted)</i>' : ''}\n` +
    `AI mode: <b>${esc(d.mode)}</b>  ·  Est. cost: <b>${costEstimate(d.mode)}</b>\n\n` +
    `Found: <b>${d.jobsFound}</b>\n` +
    `Qualified: <b>${d.jobsScored}</b>\n` +
    `${d.draftMode ? 'Drafted' : 'Applied'}: <b>${d.draftMode ? d.jobsDrafted : d.jobsApplied}</b>\n` +
    (d.coldEmails ? `Cold emails: <b>${d.coldEmails}</b>\n` : '') +
    (d.manualReviews ? `Manual review: <b>${d.manualReviews}</b>\n` : '') +
    `Failed: <b>${d.jobsFailed}</b>  ·  Skipped: <b>${d.jobsSkipped}</b>\n\n` +
    `Run ID: <code>${esc(d.runId)}</code>`;
  await tgSendMessage(text);
}

export async function notifyStartup(mode: string, draftMode: boolean): Promise<void> {
  await tgSendMessage(
    `🚀 <b>Job agent started</b>\nAI mode: <b>${esc(mode)}</b>${draftMode ? '  ·  <i>review mode</i>' : ''}`
  );
}

export async function notifyError(message: string): Promise<void> {
  await tgSendMessage(`❗️ <b>Agent error</b>\n${esc(trim(message, 500))}`);
}

// Attach a file (e.g. the daily Excel report) to the chat.
export async function sendReportDocument(filename: string, content: Buffer, caption = ''): Promise<void> {
  await tgSendDocument(filename, content, caption);
}

// 0 for free modes; a rough note for the paid provider.
function costEstimate(mode: string): string {
  return mode === 'claude' ? '~ paid (see Anthropic usage)' : '$0.00 (free)';
}

function trim(s: string, n: number): string {
  if (!s) return '';
  return s.length > n ? s.slice(0, n).trimEnd() + '…' : s;
}
