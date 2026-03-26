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
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('GET /api/settings error:', message);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// PUT /api/settings
router.put('/', async (req: Request, res: Response) => {
  try {
    const { minMatchScore } = req.body;

    let savedScore = minMatchScore;
    if (minMatchScore !== undefined) {
      const score = Number(minMatchScore);
      if (isNaN(score) || score < 0 || score > 100) {
        return res.status(400).json({ error: 'minMatchScore must be between 0 and 100' });
      }
      await Profile.updateMany({ isActive: true }, { $set: { minMatchScore: score } });
      savedScore = score;
    }

    logger.info('Settings updated:', { minMatchScore: savedScore });
    res.json({ message: 'Settings updated', minMatchScore: savedScore });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('PUT /api/settings error:', message);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

export default router;
