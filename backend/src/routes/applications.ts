import { Router, Request, Response } from 'express';
import { Application } from '../models/Application';
import { logger } from '../utils/logger';

const router = Router();

const VALID_STATUSES = new Set(['applied', 'failed', 'skipped', 'email-pending']);

// GET /api/applications
router.get('/', async (req: Request, res: Response) => {
  try {
    const {
      page = '1',
      limit = '20',
      status,
      jobBoard,
      minScore,
      maxScore,
      search,
      dateFrom,
      dateTo,
    } = req.query;

    const query: Record<string, any> = {};

    // Validate status against allowlist
    if (status) {
      const s = String(status);
      if (!VALID_STATUSES.has(s)) {
        return res.status(400).json({ error: 'Invalid status value' });
      }
      query.status = s;
    }

    // Validate jobBoard is a plain string (prevent operator injection)
    if (jobBoard) {
      const b = String(jobBoard);
      if (typeof jobBoard !== 'string' || b.startsWith('$')) {
        return res.status(400).json({ error: 'Invalid jobBoard value' });
      }
      query.jobBoard = b;
    }

    if (minScore || maxScore) {
      query.matchScore = {};
      if (minScore) {
        const n = Number(minScore);
        if (!isNaN(n)) query.matchScore.$gte = n;
      }
      if (maxScore) {
        const n = Number(maxScore);
        if (!isNaN(n)) query.matchScore.$lte = n;
      }
    }
    if (search) {
      const escaped = (search as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { company: { $regex: escaped, $options: 'i' } },
        { jobTitle: { $regex: escaped, $options: 'i' } },
      ];
    }
    if (dateFrom || dateTo) {
      query.appliedAt = {};
      if (dateFrom) query.appliedAt.$gte = new Date(dateFrom as string);
      if (dateTo) query.appliedAt.$lte = new Date(dateTo as string);
    }

    const pageNum = Math.max(1, parseInt(page as string, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const [applications, total] = await Promise.all([
      Application.find(query)
        .sort({ appliedAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .lean(),
      Application.countDocuments(query),
    ]);

    res.json({
      applications,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('GET /api/applications error:', message);
    res.status(500).json({ error: 'Failed to fetch applications' });
  }
});

// GET /api/applications/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const application = await Application.findById(req.params.id).lean();
    if (!application) return res.status(404).json({ error: 'Application not found' });
    res.json(application);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('GET /api/applications/:id error:', message);
    res.status(500).json({ error: 'Failed to fetch application' });
  }
});

export default router;
