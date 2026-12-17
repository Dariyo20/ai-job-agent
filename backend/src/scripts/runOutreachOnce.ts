/**
 * Weekly cold-outreach pipeline (funding signal).
 * Scrapes recent African/Nigerian funding news -> extracts the funded company
 * with the AI -> writes a Day 0/4/9/15 sequence tailored to your CV -> emails
 * you an Excel sheet. De-dupes so you never get the same company twice.
 *
 * Usage: npx ts-node src/scripts/runOutreachOnce.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import { connectDB, disconnectDB } from '../config/db';
import { Profile } from '../models/Profile';
import { fetchFundingArticles } from '../outreach/fundingScraper';
import { callClaudeJSON } from '../services/claude';
import { logger } from '../utils/logger';

const MAX_TARGETS = parseInt(process.env.OUTREACH_MAX_TARGETS || '30', 10);
const PREFER_COUNTRY = process.env.OUTREACH_COUNTRY || 'Nigeria';
// Bound AI calls per run so a wide feed set can't blow the free-tier quota.
const MAX_EXAMINE = parseInt(process.env.OUTREACH_MAX_EXAMINE || '25', 10);

interface Extracted {
  isFunding: boolean;
  company: string;
  country: string;
  amount: string;
  stage: string;
  sector: string;
  fit: string;
  day0Subject: string;
  day0Body: string;
}

async function extract(article: { title: string; snippet: string }, profile: any): Promise<Extracted | null> {
  const system = `You extract startup funding news and write a short, human cold email opener for a job seeker. No em dashes. Return ONLY JSON.`;
  const user = `FUNDING ARTICLE:
Title: ${article.title}
Summary: ${article.snippet}

CANDIDATE: ${profile.fullName}. ${(profile.cvText || '').substring(0, 700)}
Portfolio: ${profile.portfolioUrl} | GitHub: ${profile.githubUrl} | LinkedIn: ${profile.linkedinUrl}

Return this exact JSON:
{
  "isFunding": true,
  "company": "the startup that raised",
  "country": "country of the startup or Unknown",
  "amount": "e.g. $2.5M or Unknown",
  "stage": "e.g. Seed / Series A / Unknown",
  "sector": "what they do in 3-5 words",
  "fit": "one sentence on why this candidate fits this company",
  "day0Subject": "Congrats on the raise, <Company>",
  "day0Body": "3 short paragraphs. Congrats on the specific raise; one line on why the candidate fits (reference real CV facts); soft ask for 15 minutes. Start with 'Hi [First name],' and sign 'Best, ${profile.fullName}'. No em dashes."
}
isFunding must be false if this is not clearly a company raising money.`;
  try {
    const r = await callClaudeJSON<Extracted>({
      system,
      user,
      template: () => JSON.stringify(extractFundingDeterministic(article, profile)),
    });
    return r;
  } catch (e: any) {
    logger.warn(`Outreach extract failed for "${article.title}": ${e.message}`);
    return null;
  }
}

// Deterministic funding extraction + templated opener (template mode / fallback).
function extractFundingDeterministic(article: { title: string; snippet: string }, profile: any): Extracted {
  const text = `${article.title} ${article.snippet}`;
  const isFunding = /\b(raised|raises|raising|secures?|secured|closes?|closed|funding|round|series\s+[a-e]\b|seed|backed)\b/i.test(text)
    && /\$\s?\d|\d+\s*(?:m|million|bn|billion)\b/i.test(text);

  const amount = (text.match(/\$\s?\d[\d.,]*\s?(?:m|million|bn|billion|k)?/i) || [])[0]?.replace(/\s+/g, '') || 'Unknown';
  const stage = (text.match(/pre-?seed|seed round|seed|series\s+[a-e]\b|angel/i) || [])[0] || 'Unknown';

  // Company: text in the title before the funding verb, else the first few words.
  const company = (article.title.split(/\b(?:raises?|raised|secures?|secured|closes?|closed|lands?|gets?|nets?|bags?)\b/i)[0] || article.title)
    .replace(/[|:–—-].*$/, '')
    .trim()
    .split(/\s+/).slice(0, 4).join(' ') || 'the company';

  const country = (text.match(/\b(Nigeria|Kenya|Egypt|South Africa|USA?|United States|UK|United Kingdom|Germany|France|India|Canada|Singapore)\b/i) || [])[0] || 'Unknown';
  const stack = (profile.skills || ['Node.js', 'React', 'TypeScript']).slice(0, 3).join(', ');

  return {
    isFunding,
    company,
    country,
    amount,
    stage,
    sector: 'tech startup',
    fit: `${profile.fullName} is a full-stack engineer (${stack}) who can help ${company} ship product fast after the raise.`,
    day0Subject: `Congrats on the raise, ${company}`,
    day0Body: `Hi [First name],\n\nCongrats on ${amount !== 'Unknown' ? `the ${amount} ${stage !== 'Unknown' ? stage + ' ' : ''}raise` : 'the recent raise'}, exciting milestone for ${company}. I'm a full-stack engineer who works mainly with ${stack}, and post-raise is usually when teams need to ship fast without breaking things, which is exactly what I'm good at.\n\nI've built and shipped production apps end to end. Portfolio: ${profile.portfolioUrl} | GitHub: ${profile.githubUrl}.\n\nWould you be open to a quick 15-minute chat about where an extra pair of senior hands could help? No pressure either way.\n\nBest,\n${profile.fullName}`,
  };
}

function followUps(company: string, profile: any) {
  const links = `Portfolio: ${profile.portfolioUrl} | GitHub: ${profile.githubUrl} | LinkedIn: ${profile.linkedinUrl}`;
  return [
    { step: 'Day 4 (follow-up 1)', subject: `Re: Congrats on the raise, ${company}`,
      body: `Hi [First name],\n\nQuick nudge on my earlier note, I know inboxes get buried after a raise. I move fast and can own backend/full-stack work end to end. Worth a short chat?\n\nBest,\n${profile.fullName}` },
    { step: 'Day 9 (follow-up 2)', subject: `An idea for ${company}`,
      body: `Hi [First name],\n\nNot chasing, just adding value. I have a couple of concrete ideas on the engineering side for ${company} I'd happily share on a quick call, no strings. Open to a short contract to prove value first if that's easier.\n\nBest,\n${profile.fullName}` },
    { step: 'Day 15 (breakup)', subject: `Closing the loop, ${company}`,
      body: `Hi [First name],\n\nI'll stop here so I'm not cluttering your inbox. If the timing isn't right, no problem, the door's open anytime. Wishing ${company} a great scale-up.\n\nBest,\n${profile.fullName}\n${links}` },
  ];
}

async function main() {
  await connectDB();
  const profile = await Profile.findOne({ isActive: true }).lean() as any;
  if (!profile) { logger.error('No active profile'); await disconnectDB(); return; }

  const db = mongoose.connection.db;
  if (!db) { logger.error('No DB connection'); await disconnectDB(); return; }
  const seenCol = db.collection('outreach_seen');
  const articles = await fetchFundingArticles();

  const targets: any[] = [];
  let examined = 0;
  for (const a of articles) {
    if (targets.length >= MAX_TARGETS || examined >= MAX_EXAMINE) break;
    // Skip articles we've already processed (no AI call spent on repeats)
    const artKey = 'art:' + (a.link || a.title).toLowerCase().slice(0, 120);
    if (await seenCol.findOne({ key: artKey })) continue;
    await seenCol.insertOne({ key: artKey, date: new Date() });

    examined++;
    const ex = await extract(a, profile);
    if (!ex || !ex.isFunding || !ex.company || ex.company.length < 2) continue;
    const key = ex.company.toLowerCase().trim();
    if (await seenCol.findOne({ key })) continue; // company already sent before
    targets.push({ ...ex, link: a.link, source: (a as any).source });
    await seenCol.insertOne({ key, company: ex.company, date: new Date() });
  }

  // Prefer the target country first
  targets.sort((x, y) => (y.country?.includes(PREFER_COUNTRY) ? 1 : 0) - (x.country?.includes(PREFER_COUNTRY) ? 1 : 0));

  if (!targets.length) {
    logger.info('No new funded companies this run. Nothing to email.');
    await disconnectDB();
    return;
  }

  // Build workbook
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet('Targets');
  s1.columns = [
    { header: 'Company', key: 'company', width: 24 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Stage', key: 'stage', width: 14 },
    { header: 'Country', key: 'country', width: 14 },
    { header: 'Sector', key: 'sector', width: 26 },
    { header: 'Why you fit', key: 'fit', width: 55 },
    { header: 'Source link', key: 'link', width: 40 },
  ];
  s1.getRow(1).font = { bold: true };
  targets.forEach((t) => s1.addRow(t));

  const s2 = wb.addWorksheet('Email Sequences');
  s2.columns = [
    { header: 'Company', key: 'company', width: 22 },
    { header: 'Step', key: 'step', width: 18 },
    { header: 'Subject', key: 'subject', width: 34 },
    { header: 'Email body', key: 'body', width: 90 },
  ];
  s2.getRow(1).font = { bold: true };
  targets.forEach((t) => {
    s2.addRow({ company: t.company, step: 'Day 0 (initial)', subject: t.day0Subject, body: t.day0Body });
    followUps(t.company, profile).forEach((f) => s2.addRow({ company: t.company, ...f }));
    s2.addRow({});
  });
  s2.eachRow((row) => (row.getCell(4).alignment = { wrapText: true, vertical: 'top' }));

  const buffer = (await wb.xlsx.writeBuffer()) as unknown as Buffer;

  const to = process.env.REPORT_TO_EMAIL || process.env.SMTP_USER;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: (process.env.SMTP_PORT || '465') === '465',
    auth: { user: process.env.SMTP_USER as string, pass: process.env.SMTP_PASS as string },
  });
  const dateStr = new Date().toISOString().split('T')[0];
  const list = targets.map((t) => `<li><b>${t.company}</b> (${t.country}) — ${t.amount} ${t.stage}, ${t.sector}</li>`).join('');
  await transporter.sendMail({
    from: `AI Job Agent <${process.env.SMTP_USER}>`,
    to,
    subject: `Weekly Outreach — ${targets.length} newly funded companies + 0/4/9/15 sequences (${dateStr})`,
    html: `<div style="font-family:Arial,sans-serif"><h2>Weekly Cold-Outreach List</h2>
      <p>${targets.length} companies that just raised (new since last week). Full Day 0/4/9/15 sequences in the attached Excel.</p>
      <ul>${list}</ul>
      <p style="color:#6b7280">Verify website + contact, replace [First name], then send on the 0/4/9/15 cadence.</p></div>`,
    attachments: [{ filename: `outreach-${dateStr}.xlsx`, content: buffer, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }],
  });

  logger.info(`Outreach: emailed ${targets.length} new funded companies to ${to}`);
  await disconnectDB();
}

main().then(() => process.exit(0)).catch((e) => { logger.error('Outreach run crashed:', e.message); process.exit(1); });
