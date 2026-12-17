import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

const router = Router();

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || './uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    // Always save as cv.pdf so the agent always knows the path
    cb(null, `cv${path.extname(file.originalname).toLowerCase() || '.pdf'}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are accepted'));
    }
  },
});

// GET /api/profile
router.get('/', async (_req: Request, res: Response) => {
  try {
    const profile = await Profile.findOne({ isActive: true }).lean();
    if (!profile) return res.status(404).json({ error: 'No profile found' });
    res.json(profile);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('GET /api/profile error:', message);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// PUT /api/profile
const ALLOWED_PROFILE_FIELDS = new Set([
  'fullName', 'email', 'phone', 'location',
  'linkedinUrl', 'githubUrl', 'portfolioUrl',
  'cvText', // cvFilePath is only set via the upload endpoint
  'skills', 'targetRoles', 'targetLocations',
  'experienceYears', 'salaryMin',
  'blacklistedCompanies', 'preferRemote', 'minMatchScore',
]);

router.put('/', async (req: Request, res: Response) => {
  try {
    const sanitized: Record<string, unknown> = {};
    for (const key of Object.keys(req.body)) {
      if (ALLOWED_PROFILE_FIELDS.has(key)) {
        sanitized[key] = req.body[key];
      }
    }

    const profile = await Profile.findOneAndUpdate(
      { isActive: true },
      { $set: sanitized },
      { new: true, upsert: true, runValidators: true }
    );
    res.json(profile);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('PUT /api/profile error:', message);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// POST /api/profile/upload-cv  — upload PDF resume
router.post('/upload-cv', upload.single('cv'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    const cvFilePath = req.file.path;
    // Also store the PDF as base64 in the DB so the GitHub Actions agent
    // (which has no access to local disk) can restore and attach it.
    const cvBase64 = fs.readFileSync(cvFilePath).toString('base64');
    await Profile.findOneAndUpdate(
      { isActive: true },
      { $set: { cvFilePath, cvBase64 } },
      { new: true, upsert: true }
    );
    logger.info(`CV uploaded: ${cvFilePath} (${cvBase64.length} b64 chars stored in DB)`);
    res.json({ success: true, cvFilePath, filename: req.file.filename });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('POST /api/profile/upload-cv error:', message);
    res.status(500).json({ error: 'Failed to upload CV' });
  }
});

export default router;
