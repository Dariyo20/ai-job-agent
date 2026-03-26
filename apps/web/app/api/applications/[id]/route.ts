import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Application } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    await dbConnect();
    const application = await Application.findById(params.id).lean();
    if (!application) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(application);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/applications/:id error:', message);
    return NextResponse.json({ error: 'Failed to fetch application' }, { status: 500 });
  }
}
