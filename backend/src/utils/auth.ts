import { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'crypto';
import { logger } from './logger';

/**
 * Simple API-key authentication middleware.
 *
 * If API_SECRET is set in the environment the middleware requires every
 * request to carry the same value in one of:
 *   - `Authorization: Bearer <key>`
 *   - `x-api-key: <key>`
 *
 * When API_SECRET is **not** set (e.g. local dev) the middleware is a
 * no-op so existing workflows aren't broken, but a warning is logged
 * on first request.
 */

let warnedNoSecret = false;

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const secret = process.env.API_SECRET;

  // When no secret is configured, skip auth (local dev) but warn once
  if (!secret) {
    if (!warnedNoSecret) {
      logger.warn('API_SECRET is not set — authentication is disabled. Set API_SECRET in production!');
      warnedNoSecret = true;
    }
    next();
    return;
  }

  const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  const apiKey = req.headers['x-api-key'] as string | undefined;
  const token = bearer || apiKey;

  if (!token || !safeEqual(token, secret)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  next();
}

/** Constant-time string comparison to prevent timing attacks. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
