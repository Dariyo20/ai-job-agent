import { NextRequest, NextResponse } from 'next/server';

/**
 * Protect all /api routes with API_SECRET when configured.
 *
 * Accepts the secret via:
 *   - Authorization: Bearer <key>
 *   - x-api-key: <key>
 *
 * When API_SECRET is not set (local dev), all requests pass through.
 */
export function middleware(req: NextRequest) {
  const secret = process.env.API_SECRET;

  // No secret configured — skip auth (local dev)
  if (!secret) return NextResponse.next();

  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const apiKey = req.headers.get('x-api-key');
  const token = bearer || apiKey;

  if (!token || token !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.next();
}

// Only run on /api routes
export const config = {
  matcher: '/api/:path*',
};
