'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  fetchStats,
  fetchAgentStatus,
  startAgent,
  stopAgent,
  type Stats,
  type AgentStatus,
} from '@/lib/api';
import {
  CheckCircle2,
  XCircle,
  Clock,
  TrendingUp,
  Target,
  Award,
  Play,
  Square,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import clsx from 'clsx';

function timeAgo(date: string | Date): string {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([fetchStats(), fetchAgentStatus()]);
      setStats(s);
      setAgentStatus(a);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.data?.error || e.message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    // Poll every 10 seconds
    const interval = setInterval(loadData, 10000);
    return () => clearInterval(interval);
  }, [loadData]);

  const handleStart = async () => {
    setActionLoading(true);
    try {
      await startAgent();
      await loadData();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to start agent');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStop = async () => {
    setActionLoading(true);
    try {
      await stopAgent();
      await loadData();
    } catch (e: any) {
      alert(e?.response?.data?.error || 'Failed to stop agent');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const isRunning = agentStatus?.running ?? false;

  return (
    <div className="p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="text-slate-500 text-sm mt-1">AI-powered job applications · David Ariyo</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadData}
            className="btn-secondary flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          {isRunning ? (
            <button
              onClick={handleStop}
              disabled={actionLoading}
              className="btn-danger flex items-center gap-2"
            >
              {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Square className="w-4 h-4" />}
              Stop Agent
            </button>
          ) : (
            <button
              onClick={handleStart}
              disabled={actionLoading}
              className="btn-primary flex items-center gap-2"
            >
              {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              Start Agent
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 text-red-700 text-sm">
          ⚠️ {error} — Make sure the backend is running on port 4000.
        </div>
      )}

      {/* Agent Status Banner */}
      <div
        className={clsx(
          'rounded-xl p-4 mb-8 flex items-center gap-3 border',
          isRunning
            ? 'bg-green-50 border-green-200'
            : 'bg-slate-50 border-slate-200'
        )}
      >
        <div
          className={clsx(
            'w-3 h-3 rounded-full',
            isRunning ? 'bg-green-500 animate-pulse' : 'bg-slate-400'
          )}
        />
        <div>
          <p className={clsx('font-semibold text-sm', isRunning ? 'text-green-800' : 'text-slate-600')}>
            Agent {isRunning ? 'Running' : 'Idle'}
          </p>
          {agentStatus && (
            <p className="text-xs text-slate-500">
              {isRunning
                ? `Run ID: ${agentStatus.runId?.substring(0, 8)}...`
                : `${agentStatus.appliedToday}/${agentStatus.dailyLimit} applications today · ${agentStatus.remainingSlots} slots remaining`}
            </p>
          )}
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        <StatCard
          label="Applied Today"
          value={stats?.appliedToday ?? 0}
          icon={<CheckCircle2 className="w-5 h-5 text-green-600" />}
          color="green"
          sub={`of ${agentStatus?.dailyLimit ?? 100} daily limit`}
        />
        <StatCard
          label="Applied This Week"
          value={stats?.appliedThisWeek ?? 0}
          icon={<TrendingUp className="w-5 h-5 text-blue-600" />}
          color="blue"
          sub="rolling 7 days"
        />
        <StatCard
          label="Success Rate"
          value={`${stats?.successRate ?? 0}%`}
          icon={<Target className="w-5 h-5 text-purple-600" />}
          color="purple"
          sub="applied vs failed"
        />
        <StatCard
          label="Total Applied"
          value={stats?.totalApplied ?? 0}
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
          color="emerald"
          sub="all time"
        />
        <StatCard
          label="Avg Match Score"
          value={`${stats?.avgMatchScore ?? 0}%`}
          icon={<Award className="w-5 h-5 text-amber-600" />}
          color="amber"
          sub="AI scoring"
        />
        <StatCard
          label="Top Job Board"
          value={stats?.topJobBoard ?? 'N/A'}
          icon={<TrendingUp className="w-5 h-5 text-indigo-600" />}
          color="indigo"
          sub="most applications"
        />
      </div>

      {/* Secondary stats row */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="card p-4">
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Failed</p>
          <p className="text-3xl font-bold text-red-600 mt-1">{stats?.totalFailed ?? 0}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Skipped</p>
          <p className="text-3xl font-bold text-slate-400 mt-1">{stats?.totalSkipped ?? 0}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">Email Pending</p>
          <p className="text-3xl font-bold text-amber-500 mt-1">{stats?.totalEmailPending ?? 0}</p>
        </div>
      </div>

      {/* Recent Applications */}
      {stats?.recentApplications && stats.recentApplications.length > 0 && (
        <div className="card">
          <div className="p-5 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900">Recent Applications</h2>
          </div>
          <div className="divide-y divide-slate-50">
            {stats.recentApplications.map((app) => (
              <div key={app._id} className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900 text-sm">{app.jobTitle}</p>
                  <p className="text-xs text-slate-500">{app.company} · {app.jobBoard}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-400">
                    {timeAgo(app.appliedAt)}
                  </span>
                  <span className="badge bg-blue-50 text-blue-700">{app.matchScore}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  color,
  sub,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color: string;
  sub?: string;
}) {
  const colorMap: Record<string, string> = {
    green: 'bg-green-50',
    blue: 'bg-blue-50',
    purple: 'bg-purple-50',
    emerald: 'bg-emerald-50',
    amber: 'bg-amber-50',
    indigo: 'bg-indigo-50',
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label}</p>
        <div className={clsx('w-9 h-9 rounded-lg flex items-center justify-center', colorMap[color] || 'bg-slate-50')}>
          {icon}
        </div>
      </div>
      <p className="text-3xl font-bold text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}
