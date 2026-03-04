'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchApplications, type Application, type Pagination } from '@/lib/api';
import { ExternalLink, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import clsx from 'clsx';

function timeAgo(d: string | Date) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const dy = Math.floor(h / 24); return `${dy}d ago`;
}

const STATUS_STYLES: Record<string, string> = {
  applied: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
  skipped: 'bg-slate-100 text-slate-500',
  'email-pending': 'bg-amber-100 text-amber-700',
};

const JOB_BOARDS = [
  'all', 'indeed', 'greenhouse', 'lever', 'workable', 'ashby', 'breezy',
  'remotive', 'weworkremotely', 'himalayas', 'remoteco', 'dice',
  'wellfound', 'glassdoor', 'jobberman', 'myjobmag', 'reddit',
];

export default function ApplicationsPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [jobBoard, setJobBoard] = useState('');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');

  useEffect(() => {
    setLoading(true);
    const params: Record<string, string | number> = { page, limit: 20 };
    if (status) params.status = status;
    if (jobBoard) params.jobBoard = jobBoard;
    if (search) params.search = search;

    fetchApplications(params)
      .then(({ applications, pagination }) => {
        setApplications(applications);
        setPagination(pagination);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [page, status, jobBoard, search]);

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900">Applications</h1>
        <p className="text-slate-500 text-sm mt-1">
          {pagination ? `${pagination.total} total applications` : 'Loading...'}
        </p>
      </div>

      {/* Filters */}
      <div className="card p-4 mb-6 flex flex-wrap gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search company or job title..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { setSearch(searchInput); setPage(1); }
            }}
            className="input pl-9"
          />
        </div>

        {/* Status filter */}
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="input w-auto"
        >
          <option value="">All Statuses</option>
          <option value="applied">Applied</option>
          <option value="failed">Failed</option>
          <option value="skipped">Skipped</option>
          <option value="email-pending">Email Pending</option>
        </select>

        {/* Board filter */}
        <select
          value={jobBoard}
          onChange={(e) => { setJobBoard(e.target.value); setPage(1); }}
          className="input w-auto"
        >
          {JOB_BOARDS.map((b) => (
            <option key={b} value={b === 'all' ? '' : b}>
              {b === 'all' ? 'All Boards' : b.charAt(0).toUpperCase() + b.slice(1)}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          </div>
        ) : applications.length === 0 ? (
          <div className="text-center py-20 text-slate-400">
            <p className="text-lg">No applications found</p>
            <p className="text-sm mt-1">Start the agent to begin applying to jobs</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Job</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Board</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Score</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Applied</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {applications.map((app) => (
                <tr key={app._id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{app.jobTitle}</p>
                    <p className="text-xs text-slate-500">{app.company}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="badge bg-slate-100 text-slate-600">{app.jobBoard}</span>
                  </td>
                  <td className="px-4 py-3">
                    <ScoreBadge score={app.matchScore} />
                  </td>
                  <td className="px-4 py-3">
                    <span className={clsx('badge', STATUS_STYLES[app.status] || 'bg-slate-100 text-slate-600')}>
                      {app.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 text-xs">
                    {timeAgo(app.appliedAt)}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/applications/${app._id}`}
                      className="text-blue-600 hover:text-blue-800 text-xs font-medium"
                    >
                      Details →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-sm text-slate-500">
            Page {pagination.page} of {pagination.pages}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
              className="btn-secondary flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" /> Prev
            </button>
            <button
              onClick={() => setPage(page + 1)}
              disabled={page === pagination.pages}
              className="btn-secondary flex items-center gap-1 disabled:opacity-40"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const color =
    score >= 85 ? 'bg-green-100 text-green-700' :
    score >= 70 ? 'bg-blue-100 text-blue-700' :
    'bg-slate-100 text-slate-500';
  return <span className={clsx('badge', color)}>{score}%</span>;
}
