import { Router, Request, Response } from 'express';
import { AgentLog } from '../models/AgentLog';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/logs
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page = '1', limit = '20', status } = req.query;

    const query: Record<string, any> = {};
    if (status) query.status = status;

    const pageNum = Math.max(1, parseInt(page as string, 10));
    const limitNum = Math.min(50, parseInt(limit as string, 10));
    const skip = (pageNum - 1) * limitNum;

    const [logs, total] = await Promise.all([
      AgentLog.find(query)
        .sort({ startedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      AgentLog.countDocuments(query),
    ]);

    res.json({
      logs,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err: any) {
    logger.error('GET /api/logs error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
