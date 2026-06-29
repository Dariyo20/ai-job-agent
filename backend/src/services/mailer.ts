import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';

export interface ReportRow {
  jobTitle: string;
  company: string;
  jobBoard: string;
  matchScore: number;
  status: string;
  jobUrl: string;
  coverLetter: string;
  failReason?: string;
}

export interface ReportSummary {
  runId: string;
  jobsFound: number;
  jobsScored: number;
  jobsApplied: number;
  jobsFailed: number;
  jobsSkipped: number;
}

function isConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function buildTransport() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT || '465', 10);
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465, // 465 = SSL, 587 = STARTTLS
    auth: {
      user: process.env.SMTP_USER as string,
      pass: process.env.SMTP_PASS as string,
    },
  });
}

function escapeCsv(value: string): string {
  const v = (value ?? '').toString().replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(v)) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function buildCsv(rows: ReportRow[]): string {
  const header = ['Job Title', 'Company', 'Board', 'Match Score', 'Status', 'Job URL', 'Fail Reason', 'Cover Letter'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      escapeCsv(r.jobTitle),
      escapeCsv(r.company),
      escapeCsv(r.jobBoard),
      escapeCsv(String(r.matchScore)),
      escapeCsv(r.status),
      escapeCsv(r.jobUrl),
      escapeCsv(r.failReason || ''),
      escapeCsv(r.coverLetter),
    ].join(','));
  }
  return lines.join('\n');
}

function escapeHtml(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function statusColor(status: string): string {
  if (status === 'applied') return '#16a34a';
  if (status === 'failed') return '#dc2626';
  if (status === 'email-pending') return '#2563eb';
  return '#6b7280';
}

function buildHtml(rows: ReportRow[], summary: ReportSummary, dateStr: string): string {
  const tableRows = rows
    .map((r) => {
      const cover = escapeHtml((r.coverLetter || '').substring(0, 300)) + ((r.coverLetter || '').length > 300 ? '…' : '');
      return `<tr>
        <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.jobTitle)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.company)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;">${escapeHtml(r.jobBoard)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;text-align:center;">${r.matchScore}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;color:${statusColor(r.status)};font-weight:600;">${escapeHtml(r.status)}</td>
        <td style="padding:8px;border:1px solid #e5e7eb;"><a href="${escapeHtml(r.jobUrl)}">link</a></td>
        <td style="padding:8px;border:1px solid #e5e7eb;font-size:12px;color:#374151;">${cover}</td>
      </tr>`;
    })
    .join('');

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <h2>AI Job Agent, Daily Report</h2>
    <p style="color:#6b7280;">${dateStr} &middot; Run ID: ${summary.runId}</p>
    <table style="border-collapse:collapse;margin:16px 0;">
      <tr>
        <td style="padding:8px 16px;background:#f3f4f6;border:1px solid #e5e7eb;">Found<br><b>${summary.jobsFound}</b></td>
        <td style="padding:8px 16px;background:#f3f4f6;border:1px solid #e5e7eb;">Qualified<br><b>${summary.jobsScored}</b></td>
        <td style="padding:8px 16px;background:#dcfce7;border:1px solid #e5e7eb;">Applied<br><b>${summary.jobsApplied}</b></td>
        <td style="padding:8px 16px;background:#fee2e2;border:1px solid #e5e7eb;">Failed<br><b>${summary.jobsFailed}</b></td>
        <td style="padding:8px 16px;background:#f3f4f6;border:1px solid #e5e7eb;">Skipped<br><b>${summary.jobsSkipped}</b></td>
      </tr>
    </table>
    ${rows.length === 0
      ? '<p>No applications were submitted in this run.</p>'
      : `<table style="border-collapse:collapse;width:100%;font-size:14px;">
          <thead>
            <tr style="background:#111827;color:#fff;">
              <th style="padding:8px;border:1px solid #e5e7eb;text-align:left;">Job Title</th>
              <th style="padding:8px;border:1px solid #e5e7eb;text-align:left;">Company</th>
              <th style="padding:8px;border:1px solid #e5e7eb;text-align:left;">Board</th>
              <th style="padding:8px;border:1px solid #e5e7eb;">Score</th>
              <th style="padding:8px;border:1px solid #e5e7eb;text-align:left;">Status</th>
              <th style="padding:8px;border:1px solid #e5e7eb;">Link</th>
              <th style="padding:8px;border:1px solid #e5e7eb;text-align:left;">Cover Letter (preview)</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
        <p style="color:#6b7280;font-size:13px;">Full cover letters and all fields are in the attached CSV.</p>`}
  </div>`;
}

export async function sendDailyReport(rows: ReportRow[], summary: ReportSummary): Promise<void> {
  const to = process.env.REPORT_TO_EMAIL || process.env.SMTP_USER;
  if (!isConfigured() || !to) {
    logger.warn('Daily report email skipped: SMTP_USER / SMTP_PASS (and REPORT_TO_EMAIL) not configured');
    return;
  }

  const dateStr = new Date().toISOString().split('T')[0];
  const csv = buildCsv(rows);
  const html = buildHtml(rows, summary, dateStr);

  try {
    const transporter = buildTransport();
    await transporter.sendMail({
      from: `AI Job Agent <${process.env.SMTP_USER}>`,
      to,
      subject: `AI Job Agent Report ${dateStr}: ${summary.jobsApplied} applied, ${summary.jobsFailed} failed`,
      html,
      attachments: [
        {
          filename: `job-applications-${dateStr}.csv`,
          content: csv,
          contentType: 'text/csv',
        },
      ],
    });
    logger.info(`📧 Daily report emailed to ${to} (${rows.length} applications)`);
  } catch (err: any) {
    logger.error('Failed to send daily report email:', err.message);
  }
}
