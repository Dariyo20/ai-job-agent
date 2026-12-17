/**
 * One-off: email the FULL list of every job the agent has saved, with a
 * per-company LinkedIn recruiter search link, so the user can apply manually.
 * Runs in GitHub Actions (which can reach Atlas). Usage: workflow_dispatch.
 */
import 'dotenv/config';
import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import { connectDB, disconnectDB } from '../config/db';
import { Application } from '../models/Application';
import { logger } from '../utils/logger';

function linkedinRecruiterUrl(company: string): string {
  const clean = company.replace(/\s*(inc\.?|ltd\.?|llc|gmbh|limited)\s*$/i, '').trim();
  const kw = encodeURIComponent(`${clean} recruiter OR "talent acquisition" OR "engineering manager"`);
  return `https://www.linkedin.com/search/results/people/?keywords=${kw}`;
}

async function main() {
  await connectDB();
  const apps: any[] = await Application.find({}).sort({ matchScore: -1, appliedAt: -1 }).lean();
  const byStatus: Record<string, number> = {};
  apps.forEach((a) => { byStatus[a.status] = (byStatus[a.status] || 0) + 1; });
  logger.info(`Total jobs: ${apps.length}. By status: ${JSON.stringify(byStatus)}`);

  const wb = new ExcelJS.Workbook();
  const s = wb.addWorksheet('All Jobs');
  s.columns = [
    { header: '#', key: 'n', width: 5 },
    { header: 'Job Title', key: 'title', width: 40 },
    { header: 'Company', key: 'company', width: 26 },
    { header: 'Board', key: 'board', width: 14 },
    { header: 'Match', key: 'score', width: 8 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Apply Link', key: 'url', width: 45 },
    { header: 'Find recruiter on LinkedIn', key: 'li', width: 50 },
    { header: 'Cover Letter', key: 'cover', width: 90 },
  ];
  s.getRow(1).font = { bold: true };
  apps.forEach((a, i) => s.addRow({
    n: i + 1, title: a.jobTitle, company: a.company, board: a.jobBoard, score: a.matchScore,
    status: a.status, url: (a.jobUrl || '').replace(/^mailto:/, 'email: '),
    li: linkedinRecruiterUrl(a.company || ''), cover: a.coverLetterUsed || '',
  }));
  s.eachRow((row) => (row.getCell(9).alignment = { wrapText: true, vertical: 'top' }));
  const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;

  const to = process.env.REPORT_TO_EMAIL || process.env.SMTP_USER;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: (process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER as string, pass: process.env.SMTP_PASS as string },
  });
  const dateStr = new Date().toISOString().split('T')[0];
  await transporter.sendMail({
    from: `AI Job Agent <${process.env.SMTP_USER}>`,
    to,
    subject: `ALL your jobs (${apps.length}) — apply manually + LinkedIn recruiter links (${dateStr})`,
    html: `<div style="font-family:Arial,sans-serif"><h2>Every job the agent found for you: ${apps.length} total</h2>
      <p>Attached Excel has title, company, apply link, match score, the cover letter written, and a <b>one-click LinkedIn search per company</b> to find the recruiter / hiring manager to message.</p>
      <p style="color:#6b7280">By status: ${JSON.stringify(byStatus)}</p></div>`,
    attachments: [{ filename: `all-jobs-${dateStr}.xlsx`, content: buffer, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }],
  });
  logger.info(`Emailed ${apps.length} jobs to ${to}`);
  await disconnectDB();
}
main().then(() => process.exit(0)).catch((e) => { logger.error('sendAllJobs crashed:', e.message); process.exit(1); });
