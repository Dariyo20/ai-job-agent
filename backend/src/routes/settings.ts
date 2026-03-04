import { Router, Request, Response } from 'express';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/settings
router.get('/', async (_req: Request, res: Response) => {
  try {
    const profile = await Profile.findOne({ isActive: true })
      .select('minMatchScore')
      .lean();

    res.json({
      dailyLimit: parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10),
      cronSchedule: process.env.AGENT_CRON_SCHEDULE || '0 */3 * * *',
      minMatchScore: profile?.minMatchScore ?? 70,
      playwright: {
        headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
        screenshotsDir: process.env.SCREENSHOTS_DIR || './screenshots',
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings
router.put('/', async (req: Request, res: Response) => {
  try {
    const { minMatchScore } = req.body;

    if (minMatchScore !== undefined) {
      await Profile.updateMany({ isActive: true }, { $set: { minMatchScore } });
    }

    // Note: AGENT_DAILY_LIMIT and AGENT_CRON_SCHEDULE require restart to take effect
    // In production, these would be stored in a Settings collection
    logger.info('Settings updated:', req.body);
    res.json({ message: 'Settings updated', ...req.body });
  } catch (err: any) {
    logger.error('PUT /api/settings error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
