import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { AgentLog } from '@/lib/models';

export const dynamic = 'force-dynamic';

const VALID_LOG_STATUSES = new Set(['running', 'completed', 'partial', 'crashed']);

export async function GET(req: NextRequest) {
  try {
    await dbConnect();
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));
    const status = searchParams.get('status');

    const query: Record<string, any> = {};
    if (status) {
      if (!VALID_LOG_STATUSES.has(status)) {
        return NextResponse.json({ error: 'Invalid status value' }, { status: 400 });
      }
      query.status = status;
    }

    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      AgentLog.find(query).sort({ startedAt: -1 }).skip(skip).limit(limit).lean(),
      AgentLog.countDocuments(query),
    ]);

    return NextResponse.json({
      logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/logs error:', message);
    return NextResponse.json({ error: 'Failed to fetch logs' }, { status: 500 });
  }
}
