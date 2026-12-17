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
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('GET /api/profile error:', message);
    return NextResponse.json({ error: 'Failed to fetch profile' }, { status: 500 });
  }
}

const ALLOWED_PROFILE_FIELDS = new Set([
  'fullName', 'email', 'phone', 'location',
  'linkedinUrl', 'githubUrl', 'portfolioUrl',
  'cvText', // cvFilePath is only set via the upload endpoint
  'skills', 'targetRoles', 'targetLocations',
  'experienceYears', 'salaryMin',
  'blacklistedCompanies', 'preferRemote', 'minMatchScore',
]);

export async function PUT(req: NextRequest) {
  try {
    await dbConnect();
    const body = await req.json();

    const sanitized: Record<string, unknown> = {};
    for (const key of Object.keys(body)) {
      if (ALLOWED_PROFILE_FIELDS.has(key)) {
        sanitized[key] = body[key];
      }
    }

    const profile = await Profile.findOneAndUpdate(
      { isActive: true },
      { $set: sanitized },
      { new: true, upsert: true, runValidators: true }
    );
    return NextResponse.json(profile);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('PUT /api/profile error:', message);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
