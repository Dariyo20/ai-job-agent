import { NextResponse } from 'next/server';

// Triggers the GitHub Actions workflow manually.
// Required environment variables on Vercel:
//   GITHUB_PAT         — Personal Access Token with actions:write scope
//   GITHUB_REPO_OWNER  — Your GitHub username
//   GITHUB_REPO_NAME   — Repository name (e.g. ai-job-agent)

export async function POST() {
  const token = process.env.GITHUB_PAT;
  const owner = process.env.GITHUB_REPO_OWNER;
  const repo = process.env.GITHUB_REPO_NAME;

  if (!token || !owner || !repo) {
    return NextResponse.json(
      { message: 'GitHub Actions trigger not configured. Agent runs automatically every 6 hours via cron. Set GITHUB_PAT, GITHUB_REPO_OWNER, GITHUB_REPO_NAME on Vercel to enable manual triggers.' },
      { status: 200 }
    );
  }

  try {
    const response = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/actions/workflows/agent.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main' }),
      }
    );

    if (response.status === 204) {
      return NextResponse.json({ message: 'Agent started via GitHub Actions' });
    }

    const data = await response.json().catch(() => ({}));
    return NextResponse.json(
      { message: `GitHub API error: ${data.message || response.statusText}` },
      { status: response.status }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('POST /api/agent/start error:', message);
    return NextResponse.json({ message: 'Failed to trigger agent' }, { status: 500 });
  }
}
