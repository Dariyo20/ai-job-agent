/**
 * Sends a single test email using the configured SMTP secrets, to verify that
 * email delivery works end to end. Proves SMTP_USER / SMTP_PASS are valid and
 * that reports will reach REPORT_TO_EMAIL.
 *
 * Usage:
 *   npx ts-node src/scripts/sendTestEmail.ts
 */
import 'dotenv/config';
import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';

async function main() {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const to = (process.env.REPORT_TO_EMAIL || user).trim();

  if (!user || !pass) {
    logger.error('SMTP_USER and SMTP_PASS must be set. Add them as GitHub secrets, then re-run.');
    process.exit(1);
  }

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT || '465', 10);

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  logger.info(`Verifying SMTP login (${host}:${port})...`);
  await transporter.verify(); // fails clearly if the login / app password is wrong
  logger.info('✅ SMTP login OK. Sending test email...');

  await transporter.sendMail({
    from: `AI Job Agent <${user}>`,
    to,
    subject: '✅ AI Job Agent — test email',
    text:
      'This is a test email from your AI Job Agent setup.\n\n' +
      'If you can read this, your email (SMTP) is configured correctly, so daily reports and alerts will reach you.',
    html:
      '<div style="font-family:Arial,sans-serif;color:#111827;">' +
      '<h2>✅ Email is working</h2>' +
      '<p>This is a test from your <b>AI Job Agent</b> setup.</p>' +
      '<p>Since you got this, your SMTP email is configured correctly, and daily reports and alerts will reach you.</p>' +
      '</div>',
  });

  logger.info(`✅ Test email sent to ${to}. Check that inbox (and the spam folder, just in case).`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error('Test email failed:', err?.message || String(err));
    logger.error('Common causes: wrong Gmail App Password, or 2-Step Verification not enabled on the Gmail account.');
    process.exit(1);
  });
