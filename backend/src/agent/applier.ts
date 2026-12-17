import { chromium, Browser, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { IProfile } from '../models/Profile';
import { WrittenContent } from './writer';
import { RawJob } from './deduplicator';
import { logger } from '../utils/logger';
import { callClaudeJSON } from '../services/claude';

export interface ApplicationResult {
  success: boolean;
  status: 'applied' | 'failed' | 'skipped' | 'draft';
  failReason?: string;
  screenshotPath?: string;
}

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SCREENSHOTS_DIR = process.env.SCREENSHOTS_DIR || './screenshots';
const HEADLESS = process.env.PLAYWRIGHT_HEADLESS !== 'false';

let browser: Browser | null = null;
let browserContext: BrowserContext | null = null;

async function getBrowser(): Promise<BrowserContext> {
  if (!browserContext) {
    const profileDir = path.join(process.cwd(), '.browser-profile');
    if (!fs.existsSync(profileDir)) fs.mkdirSync(profileDir, { recursive: true });

    browser = await chromium.launch({
      headless: HEADLESS,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
    });
    browserContext = await browser.newContext({
      userAgent: USER_AGENT,
      viewport: { width: 1280, height: 800 },
      storageState: fs.existsSync(path.join(profileDir, 'state.json'))
        ? path.join(profileDir, 'state.json')
        : undefined,
    });
  }
  return browserContext;
}

export async function applyToJob(
  job: RawJob,
  content: WrittenContent,
  profile: IProfile,
  jobId: string,
  previewOnly = false
): Promise<ApplicationResult> {
  if (!fs.existsSync(SCREENSHOTS_DIR)) {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }

  const screenshotBase = path.join(SCREENSHOTS_DIR, `${jobId.substring(0, 16)}`);
  let page: Page | null = null;

  try {
    const context = await getBrowser();
    page = await context.newPage();

    // Block unnecessary resources for speed
    await page.route('**/*.{png,jpg,jpeg,gif,svg,woff,woff2,ttf}', (route) => route.abort());

    // Navigate with longer timeout; fall back to 'load' if domcontentloaded fails
    try {
      await page.goto(job.jobUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } catch {
      // If domcontentloaded times out, try a basic commit wait
      await page.goto(job.jobUrl, { waitUntil: 'commit', timeout: 30000 });
    }
    await randomDelay(1500, 3000);

    // Step-by-step preview screenshots (only in preview mode)
    const step = async (n: string) => { if (previewOnly && page) { try { await page.screenshot({ path: `${screenshotBase}-step-${n}.png`, fullPage: true }); logger.info(`👁️ preview step: ${n}`); } catch {} } };
    await step('1-page-loaded');

    // For job-board listing pages (remotive, himalayas, etc.) — find the real apply link
    const listingHosts = ['remotive.com', 'himalayas.app', 'weworkremotely.com', 'jobspresso.co'];
    const isListingPage = listingHosts.some((h) => job.jobUrl.includes(h));
    if (isListingPage) {
      const applyLinkSelectors = [
        'a[href*="apply"]',
        'a[href*="greenhouse"]',
        'a[href*="lever.co"]',
        'a[href*="ashbyhq"]',
        'a[href*="workable"]',
        'a[href*="jobs."]',
      ];
      let applyUrl: string | null = null;
      for (const sel of applyLinkSelectors) {
        try {
          const el = await page.$(sel);
          if (el) { applyUrl = await el.getAttribute('href'); break; }
        } catch {}
      }
      if (!applyUrl) {
        // Try text-based apply button
        try {
          const btn = page.getByRole('link', { name: /apply/i });
          applyUrl = await btn.getAttribute('href', { timeout: 3000 });
        } catch {}
      }
      if (applyUrl) {
        const fullUrl = applyUrl.startsWith('http') ? applyUrl : new URL(applyUrl, page.url()).href;
        logger.info(`Redirecting from listing page to apply URL: ${fullUrl}`);
        try {
          await page.goto(fullUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await randomDelay(1500, 3000);
        } catch {
          logger.warn(`Could not navigate to apply URL: ${fullUrl}`);
        }
      } else {
        logger.warn(`No direct apply link found on listing page: ${job.jobUrl}`);
      }
    }

    // CAPTCHA detection
    const captchaDetected = await detectCaptcha(page);
    if (captchaDetected) {
      logger.warn(`CAPTCHA detected on ${job.jobBoard} for ${job.company}`);
      await page.screenshot({ path: `${screenshotBase}-captcha.png`, fullPage: true });
      await page.close();
      return {
        success: false,
        status: 'skipped',
        failReason: 'CAPTCHA detected',
        screenshotPath: `${screenshotBase}-captcha.png`,
      };
    }

    // Detect apply form type
    const formType = await detectFormType(page);
    logger.info(`Detected form type: ${formType} for ${job.company}`);

    let filled = false;
    if (formType === 'greenhouse') {
      filled = await fillGreenhouseForm(page, profile, content);
    } else if (formType === 'lever') {
      filled = await fillLeverForm(page, profile, content);
    } else if (formType === 'workable') {
      filled = await fillWorkableForm(page, profile, content);
    } else if (formType === 'ashby') {
      filled = await fillAshbyForm(page, profile, content);
    } else {
      filled = await fillGenericForm(page, profile, content);
    }

    await step('2-standard-fields-filled');

    if (!filled) {
      await page.screenshot({ path: `${screenshotBase}-failed.png`, fullPage: true });
      await page.close();
      return {
        success: false,
        status: 'failed',
        failReason: 'Could not fill form fields',
        screenshotPath: `${screenshotBase}-failed.png`,
      };
    }

    // Attempt to upload resume PDF if available
    await tryUploadResume(page, profile);
    await step('3-cv-attached');

    // Answer any extra / custom screening questions (dropdowns, EEO, etc.)
    await answerCustomQuestions(page, profile, content);
    await step('4-custom-questions-answered');

    // Screenshot before submit
    await page.screenshot({ path: `${screenshotBase}-before-submit.png`, fullPage: true });

    // PREVIEW MODE: stop here without submitting anything.
    if (previewOnly) {
      await page.close();
      logger.info(`👁️ PREVIEW: form filled for ${job.jobTitle} at ${job.company} — NOT submitted`);
      return {
        success: true,
        status: 'skipped',
        failReason: 'preview only (not submitted)',
        screenshotPath: `${screenshotBase}-before-submit.png`,
      };
    }

    // Submit form
    const submitted = await submitForm(page);
    await randomDelay(2000, 4000);

    // Verify the submission actually went through (guards against incomplete
    // forms where validation blocks submit). Nothing is sent if it didn't.
    const outcome = await verifySubmission(page);

    // Final screenshot
    await page.screenshot({ path: `${screenshotBase}-submitted.png`, fullPage: true });
    await page.close();

    if (!submitted) {
      return { success: false, status: 'failed', failReason: 'Submit button not found or click failed', screenshotPath: `${screenshotBase}-submitted.png` };
    }

    if (outcome === 'incomplete') {
      logger.warn(`📝 ${job.company}: form has unfilled required fields — saved as draft for manual finish (NOT submitted)`);
      return { success: false, status: 'draft', failReason: 'Form has required fields the agent could not fill — finish and submit manually', screenshotPath: `${screenshotBase}-submitted.png` };
    }
    if (outcome === 'unconfirmed') {
      logger.warn(`⚠️ ${job.company}: could not confirm submission succeeded — saved as draft to be safe`);
      return { success: false, status: 'draft', failReason: 'Submission could not be confirmed — review and submit manually', screenshotPath: `${screenshotBase}-submitted.png` };
    }

    logger.info(`✅ Applied successfully to ${job.jobTitle} at ${job.company}`);
    return { success: true, status: 'applied', screenshotPath: `${screenshotBase}-submitted.png` };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`Application failed for ${job.company}:`, { error: message });
    if (page) {
      try {
        await page.screenshot({ path: `${screenshotBase}-error.png`, fullPage: true });
        await page.close();
      } catch (screenshotErr: unknown) {
        logger.warn(`Failed to capture error screenshot for ${job.company}:`, String(screenshotErr));
      }
    }
    return {
      success: false,
      status: 'failed',
      failReason: message,
      screenshotPath: `${screenshotBase}-error.png`,
    };
  }
}

async function detectFormType(page: Page): Promise<string> {
  const url = page.url();
  if (url.includes('greenhouse.io') || url.includes('boards.greenhouse')) return 'greenhouse';
  if (url.includes('lever.co') || url.includes('jobs.lever')) return 'lever';
  if (url.includes('workable.com')) return 'workable';
  if (url.includes('ashbyhq.com')) return 'ashby';
  if (url.includes('breezy.hr')) return 'breezy';

  const html = await page.content();
  if (html.includes('gh-btn') || html.includes('greenhouse')) return 'greenhouse';
  if (html.includes('lever-')) return 'lever';
  if (html.includes('whr-form') || html.includes('workable')) return 'workable';
  return 'generic';
}

async function detectCaptcha(page: Page): Promise<boolean> {
  // Only treat as blocking if there's a VISIBLE, interactive captcha widget.
  // Greenhouse/Lever embed invisible reCAPTCHA v3 (data-sitekey / hidden badge)
  // on every form; it scores in the background and does NOT block submission, so
  // bailing on its mere presence made us skip almost every real form.
  try {
    // Only the actual challenge popup (bframe) or hcaptcha counts as blocking.
    // The reCAPTCHA badge/anchor is present on every ATS form but is invisible
    // v3 (passes in the background). If a real challenge does block submission,
    // verifySubmission() catches it afterward and saves a draft.
    const interactive = [
      'iframe[src*="recaptcha/api2/bframe"]',        // v2/v3 image challenge popup
      'iframe[src*="recaptcha/enterprise/bframe"]',
      'iframe[src*="hcaptcha.com/captcha"]',
      '.h-captcha iframe',
    ];
    for (const sel of interactive) {
      try {
        const el = await page.$(sel);
        if (el && (await el.isVisible())) {
          const box = await el.boundingBox();
          if (box && box.width > 20 && box.height > 20) return true;
        }
      } catch { /* ignore this selector */ }
    }
    return false;
  } catch {
    return false;
  }
}

async function fillGreenhouseForm(page: Page, profile: IProfile, content: WrittenContent): Promise<boolean> {
  try {
    await tryFill(page, '#first_name', profile.fullName.split(' ')[0]);
    await tryFill(page, '#last_name', profile.fullName.split(' ').slice(1).join(' ') || profile.fullName);
    await tryFill(page, '#email', profile.email);
    await tryFill(page, '#phone', profile.phone);
    await tryFill(page, 'input[name*="linkedin"]', profile.linkedinUrl);
    await tryFill(page, 'textarea[name*="cover"]', content.coverLetter);
    await tryFill(page, 'input[id*="location"]', profile.location);
    return true;
  } catch (error: unknown) {
    logger.warn('Greenhouse form fill error:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

async function fillLeverForm(page: Page, profile: IProfile, content: WrittenContent): Promise<boolean> {
  try {
    await tryFill(page, 'input[name="name"]', profile.fullName);
    await tryFill(page, 'input[name="email"]', profile.email);
    await tryFill(page, 'input[name="phone"]', profile.phone);
    await tryFill(page, 'input[name="org"]', '');
    await tryFill(page, 'textarea[name="comments"]', content.coverLetter);
    await tryFill(page, 'input[name*="linkedin"]', profile.linkedinUrl);
    return true;
  } catch (error: unknown) {
    logger.warn('Lever form fill error:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

async function fillWorkableForm(page: Page, profile: IProfile, content: WrittenContent): Promise<boolean> {
  try {
    await tryFill(page, 'input[name="firstname"]', profile.fullName.split(' ')[0]);
    await tryFill(page, 'input[name="lastname"]', profile.fullName.split(' ').slice(1).join(' ') || '');
    await tryFill(page, 'input[name="email"]', profile.email);
    await tryFill(page, 'input[name="phone"]', profile.phone);
    await tryFill(page, 'textarea[name*="cover"]', content.coverLetter);
    return true;
  } catch (error: unknown) {
    logger.warn('Workable form fill error:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

async function fillAshbyForm(page: Page, profile: IProfile, content: WrittenContent): Promise<boolean> {
  try {
    await tryFill(page, 'input[placeholder*="First"]', profile.fullName.split(' ')[0]);
    await tryFill(page, 'input[placeholder*="Last"]', profile.fullName.split(' ').slice(1).join(' ') || '');
    await tryFill(page, 'input[type="email"]', profile.email);
    await tryFill(page, 'input[type="tel"]', profile.phone);
    await tryFill(page, 'textarea', content.coverLetter);
    return true;
  } catch (error: unknown) {
    logger.warn('Ashby form fill error:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

async function fillGenericForm(page: Page, profile: IProfile, content: WrittenContent): Promise<boolean> {
  try {
    const [firstName, ...lastParts] = profile.fullName.split(' ');
    const lastName = lastParts.join(' ') || firstName;

    const firstNameSelectors = ['input[name*="first"]', 'input[id*="first"]', 'input[placeholder*="First"]'];
    const lastNameSelectors = ['input[name*="last"]', 'input[id*="last"]', 'input[placeholder*="Last"]'];
    const emailSelectors = ['input[type="email"]', 'input[name*="email"]', 'input[id*="email"]'];
    const phoneSelectors = ['input[type="tel"]', 'input[name*="phone"]', 'input[id*="phone"]'];
    const coverSelectors = ['textarea[name*="cover"]', 'textarea[id*="cover"]', 'textarea[name*="letter"]', 'textarea'];

    await tryFillAny(page, firstNameSelectors, firstName);
    await tryFillAny(page, lastNameSelectors, lastName);
    await tryFillAny(page, emailSelectors, profile.email);
    await tryFillAny(page, phoneSelectors, profile.phone);
    await tryFillAny(page, coverSelectors, content.coverLetter);
    return true;
  } catch (error: unknown) {
    logger.warn('Generic form fill error:', error instanceof Error ? error.message : String(error));
    return false;
  }
}

const DECLINE_RE = /decline|don'?t wish|do not wish|prefer not|i don'?t want|not to (answer|disclose|identify)/i;
const DEMOGRAPHIC_RE = /gender|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|self.?identif|transgender/i;

interface CustomQ { kind: 'native' | 'react'; handleIdx: number; label: string; options: string[] }

// Deterministic, honest answers to screening questions (used in template mode,
// or as the fallback if the AI provider fails). Only answers questions it can
// infer truthfully from the profile; leaves genuinely ambiguous ones unanswered
// so the submit safety gate can route them to manual review rather than guess.
function answerQuestionsDeterministic(
  questions: CustomQ[],
  profile: { experienceYears?: number }
): { answers: { index: number; answer: string }[] } {
  const years = Number(profile.experienceYears) || 0;
  const answers: { index: number; answer: string }[] = [];

  const yesOpt = (opts: string[]) => opts.find((o) => /^\s*yes\b/i.test(o)) || 'Yes';
  const noOpt = (opts: string[]) => opts.find((o) => /^\s*no\b/i.test(o)) || 'No';

  questions.forEach((q, index) => {
    const l = (q.label || '').toLowerCase();
    let answer = '';

    if (DEMOGRAPHIC_RE.test(l)) {
      answer = q.options.find((o) => DECLINE_RE.test(o)) || "I don't wish to answer";
    } else if (/legally authori[sz]ed|authori[sz]ed to work in (the )?(us|u\.s\.|united states|uk|eu|europe)|work authori[sz]ation/.test(l)) {
      answer = noOpt(q.options); // based in Nigeria, not authorized in those regions
    } else if (/sponsorship|require.*visa|need.*visa/.test(l)) {
      answer = yesOpt(q.options); // would need sponsorship for on-site roles abroad
    } else if (/work remotely|remote work|comfortable.*remote|able to work remote/.test(l)) {
      answer = yesOpt(q.options);
    } else if (/relocat/.test(l)) {
      answer = noOpt(q.options);
    } else if (/years.*experience|experience.*years/.test(l)) {
      const req = (l.match(/(\d{1,2})\s*\+?\s*years?/) || [])[1];
      if (req) answer = years >= Number(req) ? yesOpt(q.options) : noOpt(q.options);
    } else if (/start|notice period|available|when can you/.test(l)) {
      answer = q.options.find((o) => /immediate|2 week|two week|now/i.test(o)) || 'Immediately';
    } else if (/18 years|over 18|at least 18|age/.test(l)) {
      answer = yesOpt(q.options);
    }

    if (answer) answers.push({ index, answer });
  });

  return { answers };
}

// Fills extra/custom screening questions the standard fillers miss: both native
// <select> menus AND Greenhouse-style React comboboxes (click to open, click the
// option). Voluntary demographic/EEO questions are auto-declined; everything
// else is answered HONESTLY from the candidate profile by the AI. Never throws.
async function answerCustomQuestions(page: Page, profile: IProfile, content: WrittenContent): Promise<void> {
  try {
    const selects = await page.$$('select');
    const controls = await page.$$('div[class*="select__control"]');
    const questions: CustomQ[] = [];

    // --- Native <select> ---
    for (let i = 0; i < selects.length; i++) {
      try {
        const info = await selects[i].evaluate((el: any) => {
          const c = el.closest('div, li, fieldset') || el.parentElement;
          const label = (c?.querySelector('label, legend')?.textContent || el.getAttribute('aria-label') || el.name || '').replace(/\s+/g, ' ').trim();
          const options = Array.from(el.options).map((o: any) => o.text.trim()).filter(Boolean);
          return { label, options, value: el.value, sel: el.options[el.selectedIndex]?.text || '' };
        });
        if (info.value && !/^(please|select|--|choose|)$/i.test(info.sel.trim())) continue;
        if (!info.options.length) continue;
        questions.push({ kind: 'native', handleIdx: i, label: info.label || `Q${i + 1}`, options: info.options });
      } catch { /* skip */ }
    }

    // --- React comboboxes (Greenhouse new forms) ---
    for (let i = 0; i < controls.length; i++) {
      try {
        const info = await controls[i].evaluate((el: any) => {
          let n: any = el, label = '';
          for (let k = 0; k < 6 && n; k++) { n = n.parentElement; const l = n?.querySelector('label, legend'); if (l && l.textContent.trim()) { label = l.textContent.replace(/\s+/g, ' ').trim(); break; } }
          const ph = el.querySelector('[id*="placeholder"]')?.id || '';
          return { label, text: (el.innerText || '').trim(), ph };
        });
        // Country / phone / location are standard fields, not screening questions
        if (/country|candidate-location|phone/i.test(info.ph + ' ' + info.label)) continue;
        if (info.text && !/select|choose|\.\.\.|^$/i.test(info.text)) continue; // already answered
        questions.push({ kind: 'react', handleIdx: i, label: info.label || `Q${i + 1}`, options: [] });
      } catch { /* skip */ }
    }

    if (!questions.length) return;
    const capped = questions.slice(0, 15);

    // --- Ask the AI to answer honestly ---
    const summary = `${profile.fullName}, ${profile.experienceYears} years experience, individual contributor (not a manager). ` +
      `Skills: ${(profile.skills || []).join(', ')}. Based in Nigeria, seeking REMOTE roles; would need visa sponsorship for on-site roles abroad.`;
    const qText = capped.map((t, n) => `${n}. "${t.label}"${t.options.length ? ` options: [${t.options.map((o) => `"${o}"`).join(', ')}]` : ' (free choice)'}`).join('\n');
    let answers: { index: number; answer: string }[] = [];
    try {
      const r = await callClaudeJSON<{ answers: { index: number; answer: string }[] }>({
        system: 'You answer job-application screening questions truthfully for a candidate. Answer yes/no gates honestly from the profile (e.g. if it asks for 10+ years and they have 3, answer No). For voluntary gender/race/veteran/disability questions, answer with a decline option like "I don\'t wish to answer" / "Decline to self identify". Keep each answer to the exact option text or a very short phrase. Return ONLY JSON.',
        user: `CANDIDATE: ${summary}\n\nQUESTIONS:\n${qText}\n\nReturn: {"answers":[{"index":0,"answer":"<short answer>"}, ...]}`,
        template: () => JSON.stringify(answerQuestionsDeterministic(capped, profile)),
      });
      answers = r.answers || [];
    } catch (e: any) {
      logger.warn(`Custom-question AI failed: ${e.message}`);
    }

    let filled = 0;
    for (const a of answers) {
      const q = capped[a.index];
      if (!q || !a.answer) continue;
      const want = a.answer.trim();
      try {
        if (q.kind === 'native') {
          const match = q.options.find((o) => o.toLowerCase() === want.toLowerCase())
            || q.options.find((o) => o.toLowerCase().includes(want.toLowerCase()))
            || (DEMOGRAPHIC_RE.test(q.label) ? q.options.find((o) => DECLINE_RE.test(o)) : undefined);
          if (match) { await selects[q.handleIdx].selectOption({ label: match }).catch(() => {}); filled++; }
        } else {
          // React-select: focus the input, type the answer (menu filters), then
          // click the first filtered option. Far more reliable than click-matching.
          const ctrl = controls[q.handleIdx];
          await ctrl.scrollIntoViewIfNeeded().catch(() => {});
          const input = await ctrl.$('input');
          if (!input) continue;
          const wanted = DEMOGRAPHIC_RE.test(q.label) ? 'wish' : want;
          await input.click().catch(() => {});
          await page.waitForTimeout(200);
          await input.type(wanted.substring(0, 25), { delay: 15 }).catch(() => {});
          await page.waitForTimeout(500);
          const opt = page.locator('.select__menu [class*="select__option"], [class*="select__option"]').first();
          if (await opt.count()) { await opt.click().catch(() => {}); filled++; }
          else { await page.keyboard.press('Enter').catch(() => {}); filled++; }
          await page.waitForTimeout(150);
        }
      } catch { /* skip this one */ }
    }
    logger.info(`Custom questions: answered ${filled}/${capped.length}`);

    // Free-text custom questions -> short blurb from the cover letter
    for (const ta of await page.$$('textarea')) {
      try {
        const empty = await ta.evaluate((el: any) => !el.value && !/cover/i.test((el.name || '') + (el.id || '')));
        if (empty) await ta.fill(content.coverLetter.substring(0, 400)).catch(() => {});
      } catch { /* skip */ }
    }
  } catch (e: any) {
    logger.warn(`answerCustomQuestions error: ${e.message}`);
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// After clicking submit, decide what actually happened:
//  'success'    - application confirmed submitted
//  'incomplete' - form still shows required-field validation errors (nothing sent)
//  'unconfirmed'- can't tell (be safe, treat as not submitted)
async function verifySubmission(page: Page): Promise<'success' | 'incomplete' | 'unconfirmed'> {
  try {
    const body = (await page.innerText('body', { timeout: 3000 }).catch(() => '')) || '';
    if (/this field is required|please (complete|fill|answer)|is required|fix the errors|invalid/i.test(body)) {
      return 'incomplete';
    }
    if (/thank you|application (has been )?(received|submitted|sent)|we('| wi)ll be in touch|successfully (applied|submitted)|your application|thanks for applying/i.test(body)) {
      return 'success';
    }
    // Greenhouse/Lever confirmation pages usually drop the form entirely
    const stillHasForm = await page.$('input[type="file"], button[type="submit"]');
    return stillHasForm ? 'unconfirmed' : 'success';
  } catch {
    return 'unconfirmed';
  }
}

async function tryUploadResume(page: Page, profile: IProfile): Promise<boolean> {
  // profile.cvFilePath is set when user uploads a PDF via the UI
  const cvPath = (profile as any).cvFilePath as string | undefined;
  if (!cvPath || !fs.existsSync(cvPath)) {
    logger.warn('No CV file found on disk, resume will not be attached');
    return false;
  }

  const resumeSelectors = [
    'input[type="file"][name*="resume"]',
    'input[type="file"][name*="cv"]',
    'input[type="file"][id*="resume"]',
    'input[type="file"][id*="cv"]',
    'input[type="file"][accept*="pdf"]',
    'input[type="file"]',
  ];

  for (const sel of resumeSelectors) {
    try {
      const el = await page.$(sel);
      if (el) {
        await el.setInputFiles(cvPath);
        await randomDelay(800, 1500);
        logger.info(`Resume uploaded via selector: ${sel}`);
        return true;
      }
    } catch (err: unknown) {
      logger.warn(`Resume upload failed with selector ${sel}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  logger.warn('No file input found on page, resume was not uploaded');
  return false;
}

async function tryFill(page: Page, selector: string, value: string): Promise<void> {
  if (!value) return;
  try {
    const el = await page.$(selector);
    if (el) {
      await el.click();
      await randomDelay(200, 500);
      await el.fill(value);
      await randomDelay(300, 800);
    }
  } catch (err: unknown) {
    logger.debug(`tryFill failed for selector "${selector}":`, String(err));
  }
}

async function tryFillAny(page: Page, selectors: string[], value: string): Promise<void> {
  if (!value) return;
  for (const sel of selectors) {
    try {
      const el = await page.$(sel);
      if (el) {
        await el.click();
        await randomDelay(200, 500);
        await el.fill(value);
        await randomDelay(300, 800);
        return;
      }
    } catch (err: unknown) {
      logger.debug(`tryFillAny failed for selector "${sel}":`, String(err));
    }
  }
}

async function submitForm(page: Page): Promise<boolean> {
  // First try standard typed selectors quickly
  const typedSelectors = [
    'button[type="submit"]',
    'input[type="submit"]',
  ];
  for (const sel of typedSelectors) {
    try {
      const btn = await page.$(sel);
      if (btn && await btn.isVisible()) {
        await randomDelay(500, 1500);
        await btn.click();
        await page.waitForTimeout(3000);
        return true;
      }
    } catch {}
  }

  // Then try text-based selectors
  const textPatterns = [
    'Submit', 'Apply', 'Apply Now', 'Submit Application',
    'Send Application', 'Apply for this job', 'Apply for this role',
    'Continue', 'Next', 'Complete Application',
  ];
  for (const text of textPatterns) {
    try {
      const btn = page.getByRole('button', { name: new RegExp(text, 'i') });
      if (await btn.isVisible({ timeout: 3000 })) {
        await randomDelay(500, 1500);
        await btn.click();
        await page.waitForTimeout(3000);
        return true;
      }
    } catch {}
  }

  // Fallback: any visible button with submit-like attributes
  const fallbackSelectors = [
    '[data-testid*="submit"]',
    '[data-qa*="submit"]',
    '[class*="submit"]',
    '.submit-btn',
    '#submit-app',
    'button[class*="apply"]',
  ];
  for (const sel of fallbackSelectors) {
    try {
      const btn = await page.$(sel);
      if (btn && await btn.isVisible()) {
        await randomDelay(500, 1500);
        await btn.click();
        await page.waitForTimeout(3000);
        return true;
      }
    } catch {}
  }

  return false;
}

export function randomDelay(min: number, max: number): Promise<void> {
  const ms = Math.floor(Math.random() * (max - min)) + min;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function closeBrowser(): Promise<void> {
  if (browserContext) {
    try { await browserContext.close(); } catch {}
    browserContext = null;
  }
  if (browser) {
    try { await browser.close(); } catch {}
    browser = null;
  }
}
