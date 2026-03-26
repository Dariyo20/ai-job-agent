import { NextRequest, NextResponse } from 'next/server';
import { dbConnect } from '@/lib/db';
import { Profile } from '@/lib/models';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('cv') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Only PDF files are accepted' }, { status: 400 });
    }
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'File too large (max 10MB)' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const base64 = Buffer.from(bytes).toString('base64');

    await dbConnect();
    await Profile.findOneAndUpdate(
      { isActive: true },
      { $set: { cvBase64: base64, cvFilePath: './uploads/cv.pdf' } },
      { new: true, upsert: true }
    );

    return NextResponse.json({ success: true, cvFilePath: './uploads/cv.pdf', filename: file.name });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('POST /api/profile/upload-cv error:', message);
    return NextResponse.json({ error: 'Failed to upload CV' }, { status: 500 });
  }
}
