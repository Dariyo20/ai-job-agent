'use client';

import { useEffect, useState } from 'react';
import { fetchLogs, type AgentLog, type Pagination } from '@/lib/api';
import { Loader2, ChevronLeft, ChevronRight, CheckCircle2, XCircle, AlertCircle, Clock } from 'lucide-react';
import clsx from 'clsx';

function fmtDate(d: string | Date) {
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const STATUS_STYLES: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
  completed: { label: 'Completed', cls: 'bg-green-100 text-green-700', icon: <CheckCircle2 className="w-3 h-3" /> },
  partial:   { label: 'Partial',   cls: 'bg-amber-100 text-amber-700', icon: <AlertCircle className="w-3 h-3" /> },
  crashed:   { label: 'Crashed',   cls: 'bg-red-100 text-red-700',     icon: <XCircle className="w-3 h-3" /> },
  running:   { label: 'Running',   cls: 'bg-blue-100 text-blue-700',   icon: <Clock className="w-3 h-3 animate-spin" /> },
};

export default function LogsPage() {
  const [logs, setLogs] = useState<AgentLog[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchLogs({ page, limit: 20 })
      .then((res) => {
        setLogs(Array.isArray(res?.logs) ? res.logs : []);
        setPagination(res?.pagination ?? null);
      })
      .catch((err) => {
        setError('Could not load logs  make sure the backend is running on port 4000.');
        console.error(err);
      })
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-slate-900">Agent Logs</h1>
        <p className="text-slate-500 text-sm mt-1">Every agent run is logged here</p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 mb-6 text-sm">
           {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        </div>
      ) : logs.length === 0 ? (
        <div className="card text-center py-20 text-slate-400">
          <p>No agent runs yet. Start the agent from the dashboard.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => {
            const s = STATUS_STYLES[log.status] ?? STATUS_STYLES.completed;
            const isExpanded = expanded === log._id;
            const errs: string[] = log.runErrors ?? [];
            const durationSec = log.completedAt
              ? Math.round((new Date(log.completedAt).getTime() - new Date(log.startedAt).getTime()) / 1000)
              : null;

            return (
              <div key={log._id} className="card overflow-hidden">
                <button
                  className="w-full p-4 flex items-center justify-between hover:bg-slate-50/50 transition-colors text-left"
                  onClick={() => setExpanded(isExpanded ? null : log._id)}
                >
                  <div className="flex items-center gap-4">
                    <span className={clsx('badge flex items-center gap-1', s.cls)}>
                      {s.icon} {s.label}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        Run {(log.runId ?? '').substring(0, 8)}...
                      </p>
                      <p className="text-xs text-slate-500">
                        {fmtDate(log.startedAt)}
                        {durationSec !== null && `  ${durationSec}s`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 text-sm">
                    <Stat label="Found"   value={log.jobsFound ?? 0} />
                    <Stat label="Scored"  value={log.jobsScored ?? 0} />
                    <Stat label="Applied" value={log.jobsApplied ?? 0} color="text-green-600" />
                    <Stat label="Skipped" value={log.jobsSkipped ?? 0} color="text-slate-400" />
                    <Stat label="Failed"  value={log.jobsFailed ?? 0} color="text-red-500" />
                    <span className="text-slate-400 text-xs">{isExpanded ? '' : ''}</span>
                  </div>
                </button>

                {isExpanded && errs.length > 0 && (
                  <div className="px-4 pb-4 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                      Errors ({errs.length})
                    </p>
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {errs.map((e, i) => (
                        <p key={i} className="text-xs text-red-600 bg-red-50 rounded px-2 py-1 font-mono">
                          {e}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pagination && pagination.pages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-sm text-slate-500">Page {page} of {pagination.pages}</p>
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

function Stat({ label, value, color = 'text-slate-700' }: { label: string; value: number; color?: string }) {
  return (
    <div className="text-center min-w-[3rem]">
      <p className={clsx('font-bold', color)}>{value}</p>
      <p className="text-xs text-slate-400">{label}</p>
    </div>
  );
}
