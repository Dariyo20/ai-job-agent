import { Router, Request, Response } from 'express';
import { Application } from '../models/Application';
import { logger } from '../utils/logger';

const router = Router();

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
    if (status) query.status = status;
    if (jobBoard) query.jobBoard = jobBoard;
    if (minScore || maxScore) {
      query.matchScore = {};
      if (minScore) query.matchScore.$gte = Number(minScore);
      if (maxScore) query.matchScore.$lte = Number(maxScore);
    }
    if (search) {
      query.$or = [
        { company: { $regex: search as string, $options: 'i' } },
        { jobTitle: { $regex: search as string, $options: 'i' } },
      ];
    }
    if (dateFrom || dateTo) {
      query.appliedAt = {};
      if (dateFrom) query.appliedAt.$gte = new Date(dateFrom as string);
      if (dateTo) query.appliedAt.$lte = new Date(dateTo as string);
    }

    const pageNum = Math.max(1, parseInt(page as string, 10));
    const limitNum = Math.min(100, parseInt(limit as string, 10));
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
  } catch (err: any) {
    logger.error('GET /api/applications error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/applications/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const application = await Application.findById(req.params.id).lean();
    if (!application) return res.status(404).json({ error: 'Application not found' });
    res.json(application);
  } catch (err: any) {
    logger.error('GET /api/applications/:id error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
