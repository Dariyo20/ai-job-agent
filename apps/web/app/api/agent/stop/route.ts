import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Stop is not possible on GitHub Actions from the dashboard without a workflow cancellation API call.
// For now this just returns a message.
export async function POST() {
  return NextResponse.json({
    message: 'The agent runs as a GitHub Actions job. To stop it early, cancel the workflow run from github.com → Actions tab.',
  });
}
