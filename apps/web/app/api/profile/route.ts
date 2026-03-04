import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Profile } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await dbConnect();
    const profile = await Profile.findOne({ isActive: true }).lean();
    if (!profile) return NextResponse.json({ error: 'No profile found' }, { status: 404 });
    return NextResponse.json(profile);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    await dbConnect();
    const body = await req.json();
    const profile = await Profile.findOneAndUpdate(
      { isActive: true },
      { $set: body },
      { new: true, upsert: true, runValidators: true }
    );
    return NextResponse.json(profile);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
