import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { AgentLog, Application } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await dbConnect();

    // Check if there's a currently running log
    const latestLog = await AgentLog.findOne().sort({ startedAt: -1 }).lean() as any;
    const running = latestLog?.status === 'running';

    // Today's count
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const appliedToday = await Application.countDocuments({ appliedAt: { $gte: today }, status: 'applied' });

    const dailyLimit = parseInt(process.env.AGENT_DAILY_LIMIT || '100', 10);

    return NextResponse.json({
      running,
      runId: running ? latestLog?.runId : null,
      appliedToday,
      dailyLimit,
      remainingSlots: Math.max(0, dailyLimit - appliedToday),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
