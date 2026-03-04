import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { AgentLog } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await dbConnect();
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(50, parseInt(searchParams.get('limit') || '20', 10));
    const status = searchParams.get('status');

    const query: Record<string, any> = {};
    if (status) query.status = status;

    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      AgentLog.find(query).sort({ startedAt: -1 }).skip(skip).limit(limit).lean(),
      AgentLog.countDocuments(query),
    ]);

    return NextResponse.json({
      logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
