import nodemailer from 'nodemailer';
import ExcelJS from 'exceljs';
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

// Lightweight job lead (scraped, not AI-scored) used to guarantee volume.
export interface LeadRow {
  jobTitle: string;
  company: string;
  jobBoard: string;
  jobUrl: string;
  location?: string;
}

export interface ReportSummary {
  runId: string;
  jobsFound: number;
  jobsScored: number;
  jobsApplied: number;
  jobsFailed: number;
  jobsSkipped: number;
  jobsDrafted?: number;
  dryRun?: boolean;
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

export async function buildXlsx(rows: ReportRow[], leads: LeadRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AI Job Agent';
  wb.created = new Date();

  // Sheet 1 — Matches with tailored cover letters
  const s1 = wb.addWorksheet('Matches');
  s1.columns = [
    { header: 'Job Title', key: 'jobTitle', width: 40 },
    { header: 'Company', key: 'company', width: 26 },
    { header: 'Board', key: 'jobBoard', width: 14 },
    { header: 'Score', key: 'matchScore', width: 8 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Job URL', key: 'jobUrl', width: 45 },
    { header: 'Cover Letter', key: 'coverLetter', width: 90 },
  ];
  s1.getRow(1).font = { bold: true };
  rows.forEach((r) => {
    const row = s1.addRow({
      jobTitle: r.jobTitle, company: r.company, jobBoard: r.jobBoard,
      matchScore: r.matchScore, status: r.status, jobUrl: r.jobUrl,
      coverLetter: r.coverLetter || r.failReason || '',
    });
    row.getCell('jobUrl').value = { text: 'Open', hyperlink: r.jobUrl } as any;
    row.getCell('coverLetter').alignment = { wrapText: true, vertical: 'top' };
  });

  // Sheet 2 — Job Leads (all relevant scraped jobs; guarantees daily volume)
  const s2 = wb.addWorksheet('Job Leads');
  s2.columns = [
    { header: 'Job Title', key: 'jobTitle', width: 45 },
    { header: 'Company', key: 'company', width: 28 },
    { header: 'Board', key: 'jobBoard', width: 16 },
    { header: 'Location', key: 'location', width: 20 },
    { header: 'Job URL', key: 'jobUrl', width: 55 },
  ];
  s2.getRow(1).font = { bold: true };
  leads.forEach((l) => {
    const row = s2.addRow({ jobTitle: l.jobTitle, company: l.company, jobBoard: l.jobBoard, location: l.location || 'Remote', jobUrl: l.jobUrl });
    row.getCell('jobUrl').value = { text: 'Open', hyperlink: l.jobUrl } as any;
  });

  return (await wb.xlsx.writeBuffer()) as unknown as Buffer;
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
  if (status === 'draft') return '#d97706';
  return '#6b7280';
}

export function buildHtml(rows: ReportRow[], summary: ReportSummary, dateStr: string, leadCount = 0): string {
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

  const appliedCell = summary.dryRun
    ? `<td style="padding:8px 16px;background:#fef3c7;border:1px solid #e5e7eb;">Drafted<br><b>${summary.jobsDrafted || 0}</b></td>`
    : `<td style="padding:8px 16px;background:#dcfce7;border:1px solid #e5e7eb;">Applied<br><b>${summary.jobsApplied}</b></td>`;

  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;">
    <h2>AI Job Agent, ${summary.dryRun ? 'Draft Report (review mode)' : 'Daily Report'}</h2>
    ${summary.dryRun ? '<p style="color:#d97706;font-weight:600;">Review mode: these were prepared but NOT submitted. Review them, then apply to the ones you like.</p>' : ''}
    <p style="color:#6b7280;">${dateStr} &middot; Run ID: ${summary.runId}</p>
    <table style="border-collapse:collapse;margin:16px 0;">
      <tr>
        <td style="padding:8px 16px;background:#f3f4f6;border:1px solid #e5e7eb;">Found<br><b>${summary.jobsFound}</b></td>
        <td style="padding:8px 16px;background:#f3f4f6;border:1px solid #e5e7eb;">Qualified<br><b>${summary.jobsScored}</b></td>
        ${appliedCell}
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
        <p style="color:#6b7280;font-size:13px;">Full cover letters are in the <b>Matches</b> sheet of the attached Excel file. The <b>Job Leads</b> sheet has ${leadCount} more relevant jobs to browse.</p>`}
  </div>`;
}

export async function sendDailyReport(rows: ReportRow[], summary: ReportSummary, leads: LeadRow[] = []): Promise<void> {
  const to = process.env.REPORT_TO_EMAIL || process.env.SMTP_USER;
  if (!isConfigured() || !to) {
    logger.warn('Daily report email skipped: SMTP_USER / SMTP_PASS (and REPORT_TO_EMAIL) not configured');
    return;
  }

  const dateStr = new Date().toISOString().split('T')[0];
  const xlsx = await buildXlsx(rows, leads);
  const html = buildHtml(rows, summary, dateStr, leads.length);

  try {
    const transporter = buildTransport();
    await transporter.sendMail({
      from: `AI Job Agent <${process.env.SMTP_USER}>`,
      to,
      subject: summary.dryRun
        ? `AI Job Agent ${dateStr}: ${summary.jobsDrafted || 0} matches + ${leads.length} job leads`
        : `AI Job Agent ${dateStr}: ${summary.jobsApplied} applied, ${leads.length} job leads`,
      html,
      attachments: [
        {
          filename: `job-report-${dateStr}.xlsx`,
          content: xlsx,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      ],
    });
    logger.info(`📧 Daily report emailed to ${to} (${rows.length} matches, ${leads.length} leads)`);
  } catch (err: any) {
    logger.error('Failed to send daily report email:', err.message);
  }
}
