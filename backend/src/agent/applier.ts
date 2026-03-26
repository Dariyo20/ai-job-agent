import { chromium, Browser, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { IProfile } from '../models/Profile';
import { WrittenContent } from './writer';
import { RawJob } from './deduplicator';
import { logger } from '../utils/logger';

export interface ApplicationResult {
  success: boolean;
  status: 'applied' | 'failed' | 'skipped';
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
  jobId: string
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

    // Screenshot before submit
    await page.screenshot({ path: `${screenshotBase}-before-submit.png`, fullPage: true });

    // Submit form
    const submitted = await submitForm(page);
    await randomDelay(2000, 4000);

    // Final screenshot
    await page.screenshot({ path: `${screenshotBase}-submitted.png`, fullPage: true });
    await page.close();

    if (!submitted) {
      return {
        success: false,
        status: 'failed',
        failReason: 'Submit button not found or click failed',
        screenshotPath: `${screenshotBase}-submitted.png`,
      };
    }

    logger.info(`✅ Applied successfully to ${job.jobTitle} at ${job.company}`);
    return {
      success: true,
      status: 'applied',
      screenshotPath: `${screenshotBase}-submitted.png`,
    };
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
  try {
    const captchaSelectors = [
      'iframe[src*="recaptcha"]',
      'iframe[src*="hcaptcha"]',
      '.g-recaptcha',
      '.h-captcha',
      '#captcha',
      '[data-sitekey]',
    ];
    for (const sel of captchaSelectors) {
      const el = await page.$(sel);
      if (el) return true;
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
