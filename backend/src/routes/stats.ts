import { Router, Request, Response } from 'express';
import { Application } from '../models/Application';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/stats
router.get('/', async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [
      appliedToday,
      appliedThisWeek,
      totalApplied,
      totalFailed,
      totalSkipped,
      totalEmailPending,
      avgScoreResult,
      topBoardResult,
      recentApplications,
    ] = await Promise.all([
      Application.countDocuments({ appliedAt: { $gte: todayStart }, status: 'applied' }),
      Application.countDocuments({ appliedAt: { $gte: weekStart }, status: 'applied' }),
      Application.countDocuments({ status: 'applied' }),
      Application.countDocuments({ status: 'failed' }),
      Application.countDocuments({ status: 'skipped' }),
      Application.countDocuments({ status: 'email-pending' }),
      Application.aggregate([
        { $match: { status: 'applied' } },
        { $group: { _id: null, avg: { $avg: '$matchScore' } } },
      ]),
      Application.aggregate([
        { $match: { status: 'applied' } },
        { $group: { _id: '$jobBoard', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 1 },
      ]),
      Application.find({ status: 'applied' })
        .sort({ appliedAt: -1 })
        .limit(5)
        .select('company jobTitle jobBoard matchScore appliedAt')
        .lean(),
    ]);

    const totalAttempted = totalApplied + totalFailed;
    const successRate = totalAttempted > 0 ? Math.round((totalApplied / totalAttempted) * 100) : 0;

    res.json({
      appliedToday,
      appliedThisWeek,
      totalApplied,
      totalFailed,
      totalSkipped,
      totalEmailPending,
      successRate,
      avgMatchScore: Math.round(avgScoreResult[0]?.avg || 0),
      topJobBoard: topBoardResult[0]?._id || 'N/A',
      recentApplications,
    });
  } catch (err: any) {
    const msg = err?.message || String(err) || 'Unknown error';
    logger.error('GET /api/stats error:', msg);
    res.status(500).json({ error: msg });
  }
});

export default router;
