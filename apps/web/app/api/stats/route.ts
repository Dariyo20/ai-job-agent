import { NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Application } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await dbConnect();
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const [
      appliedToday, appliedThisWeek, totalApplied,
      totalFailed, totalSkipped, totalEmailPending,
      avgScoreResult, topBoardResult, recentApplications,
    ] = await Promise.all([
      Application.countDocuments({ appliedAt: { $gte: todayStart }, status: 'applied' }),
      Application.countDocuments({ appliedAt: { $gte: weekStart }, status: 'applied' }),
      Application.countDocuments({ status: 'applied' }),
      Application.countDocuments({ status: 'failed' }),
      Application.countDocuments({ status: 'skipped' }),
      Application.countDocuments({ status: 'email-pending' }),
      Application.aggregate([{ $match: { status: 'applied' } }, { $group: { _id: null, avg: { $avg: '$matchScore' } } }]),
      Application.aggregate([{ $match: { status: 'applied' } }, { $group: { _id: '$jobBoard', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 1 }]),
      Application.find({ status: 'applied' }).sort({ appliedAt: -1 }).limit(5).select('company jobTitle jobBoard matchScore appliedAt').lean(),
    ]);

    const totalAttempted = totalApplied + totalFailed;
    return NextResponse.json({
      appliedToday, appliedThisWeek, totalApplied, totalFailed, totalSkipped, totalEmailPending,
      successRate: totalAttempted > 0 ? Math.round((totalApplied / totalAttempted) * 100) : 0,
      avgMatchScore: Math.round(avgScoreResult[0]?.avg || 0),
      topJobBoard: topBoardResult[0]?._id || 'N/A',
      recentApplications,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/stats error:', message);
    return NextResponse.json({ error: 'Failed to fetch stats' }, { status: 500 });
  }
}
