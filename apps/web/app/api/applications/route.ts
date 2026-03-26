import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Application } from '@/lib/models';

export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set(['applied', 'failed', 'skipped', 'email-pending']);

export async function GET(req: NextRequest) {
  try {
    await dbConnect();
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));
    const status = searchParams.get('status');
    const jobBoard = searchParams.get('jobBoard');
    const search = searchParams.get('search');
    const minScore = searchParams.get('minScore');
    const maxScore = searchParams.get('maxScore');

    const query: Record<string, any> = {};

    // Validate status against allowlist
    if (status) {
      if (!VALID_STATUSES.has(status)) {
        return NextResponse.json({ error: 'Invalid status value' }, { status: 400 });
      }
      query.status = status;
    }

    // Validate jobBoard is a plain string (prevent operator injection)
    if (jobBoard) {
      if (jobBoard.startsWith('$')) {
        return NextResponse.json({ error: 'Invalid jobBoard value' }, { status: 400 });
      }
      query.jobBoard = jobBoard;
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
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { company: { $regex: escaped, $options: 'i' } },
        { jobTitle: { $regex: escaped, $options: 'i' } },
      ];
    }

    const skip = (page - 1) * limit;
    const [applications, total] = await Promise.all([
      Application.find(query).sort({ appliedAt: -1 }).skip(skip).limit(limit).lean(),
      Application.countDocuments(query),
    ]);

    return NextResponse.json({
      applications,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/applications error:', message);
    return NextResponse.json({ error: 'Failed to fetch applications' }, { status: 500 });
  }
}
