import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Application } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await dbConnect();
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, parseInt(searchParams.get('limit') || '20', 10));
    const status = searchParams.get('status');
    const jobBoard = searchParams.get('jobBoard');
    const search = searchParams.get('search');
    const minScore = searchParams.get('minScore');
    const maxScore = searchParams.get('maxScore');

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
        { company: { $regex: search, $options: 'i' } },
        { jobTitle: { $regex: search, $options: 'i' } },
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
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
