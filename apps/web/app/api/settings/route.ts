import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Profile } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await dbConnect();
    const profile = await Profile.findOne({ isActive: true })
      .select('minMatchScore')
      .lean<{ minMatchScore?: number }>();

    return NextResponse.json({
      dailyLimit: parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10) || 100,
      cronSchedule: process.env.AGENT_CRON_SCHEDULE || '0 */3 * * *',
      minMatchScore: profile?.minMatchScore ?? 70,
      playwright: {
        headless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
        screenshotsDir: process.env.SCREENSHOTS_DIR || './screenshots',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/settings error:', message);
    return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await dbConnect();
    const body = await req.json();
    const { minMatchScore } = body;

    let savedScore = minMatchScore;
    if (minMatchScore !== undefined) {
      const score = Number(minMatchScore);
      if (isNaN(score) || score < 0 || score > 100) {
        return NextResponse.json({ error: 'minMatchScore must be 0-100' }, { status: 400 });
      }
      await Profile.updateMany({ isActive: true }, { $set: { minMatchScore: score } });
      savedScore = score;
    }

    return NextResponse.json({ message: 'Settings updated', minMatchScore: savedScore });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('PUT /api/settings error:', message);
    return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
  }
}
