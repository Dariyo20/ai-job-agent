'use client';

import { useEffect, useState } from 'react';
import { fetchApplication, type Application } from '@/lib/api';
import { ArrowLeft, ExternalLink, CheckCircle2, XCircle, Mail, Clock, Loader2 } from 'lucide-react';
import Link from 'next/link';
import clsx from 'clsx';

function fmtDate(d: string | Date) {
  return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const STATUS_STYLES: Record<string, string> = {
  applied: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
  skipped: 'bg-slate-100 text-slate-500',
  'email-pending': 'bg-amber-100 text-amber-700',
};

export default function ApplicationDetailPage({ params }: { params: { id: string } }) {
  const [app, setApp] = useState<Application | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchApplication(params.id)
      .then(setApp)
      .catch((err) => {
        console.error(err);
        setError(err instanceof Error ? err.message : 'Failed to load application');
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <p className="text-red-500">Error: {error}</p>
        <Link href="/applications" className="text-blue-600 text-sm mt-2 inline-block">
          ← Back to applications
        </Link>
      </div>
    );
  }

  if (!app) {
    return (
      <div className="p-8">
        <p className="text-slate-500">Application not found.</p>
        <Link href="/applications" className="text-blue-600 text-sm mt-2 inline-block">
          ← Back to applications
        </Link>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-4xl">
      {/* Header */}
      <div className="mb-6">
        <Link href="/applications" className="text-sm text-slate-500 hover:text-slate-700 flex items-center gap-1 mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to Applications
        </Link>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{app.jobTitle}</h1>
            <p className="text-slate-500 mt-1">{app.company} · <span className="capitalize">{app.jobBoard}</span></p>
          </div>
          <div className="flex items-center gap-2">
            <span className={clsx('badge text-sm py-1 px-3', STATUS_STYLES[app.status])}>
              {app.status}
            </span>
            <a
              href={app.jobUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary flex items-center gap-2"
            >
              <ExternalLink className="w-4 h-4" />
              View Job
            </a>
          </div>
        </div>
      </div>

      {/* Score & Details */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="card p-4 text-center">
          <p className="text-3xl font-bold text-blue-600">{app.matchScore ?? 'N/A'}{app.matchScore != null ? '%' : ''}</p>
          <p className="text-xs text-slate-500 mt-1">Match Score</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Matched Skills</p>
          <div className="flex flex-wrap gap-1">
            {app.matchedSkills.map((s) => (
              <span key={s} className="badge bg-green-50 text-green-700">{s}</span>
            ))}
            {app.matchedSkills.length === 0 && <p className="text-xs text-slate-400">None</p>}
          </div>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Missing Skills</p>
          <div className="flex flex-wrap gap-1">
            {app.missingSkills.map((s) => (
              <span key={s} className="badge bg-red-50 text-red-700">{s}</span>
            ))}
            {app.missingSkills.length === 0 && <p className="text-xs text-slate-400">None</p>}
          </div>
        </div>
      </div>

      {/* AI Recommendation */}
      {app.recommendation && (
        <div className="card p-4 mb-6 bg-blue-50 border-blue-100">
          <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-1">AI Recommendation</p>
          <p className="text-sm text-slate-700">{app.recommendation}</p>
        </div>
      )}

      {/* Fail reason */}
      {app.failReason && (
        <div className="card p-4 mb-6 bg-red-50 border-red-100">
          <p className="text-xs font-semibold text-red-600 uppercase tracking-wide mb-1">Failure Reason</p>
          <p className="text-sm text-slate-700">{app.failReason}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-6 mb-6">
        {/* CV Summary */}
        <div className="card">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 text-sm">Tailored CV Summary</h2>
          </div>
          <div className="p-4">
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {app.cvSummaryUsed || <span className="text-slate-400">Not generated</span>}
            </p>
          </div>
        </div>

        {/* Cover Letter */}
        <div className="card">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 text-sm">Cover Letter</h2>
          </div>
          <div className="p-4 max-h-80 overflow-y-auto">
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {app.coverLetterUsed || <span className="text-slate-400">Not generated</span>}
            </p>
          </div>
        </div>
      </div>

      {/* Job Description */}
      {app.jobDescription && (
        <div className="card mb-6">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 text-sm">Job Description</h2>
          </div>
          <div className="p-4 max-h-52 overflow-y-auto">
            <p className="text-sm text-slate-600 whitespace-pre-line">{app.jobDescription}</p>
          </div>
        </div>
      )}

      {/* Screenshot */}
      {app.screenshotPath && (() => {
        const filename = app.screenshotPath.split('/').pop() || '';
        const isSafe = /^[a-zA-Z0-9._-]+$/.test(filename);
        return isSafe ? (
          <div className="card">
            <div className="p-4 border-b border-slate-100">
              <h2 className="font-semibold text-slate-900 text-sm">Submission Screenshot</h2>
            </div>
            <div className="p-4">
              <img
                src={`${process.env.NEXT_PUBLIC_BACKEND_URL || ''}/screenshots/${filename}`}
                alt="Application screenshot"
                className="rounded-lg border border-slate-200 w-full"
              />
            </div>
          </div>
        ) : null;
      })()}

      <p className="text-xs text-slate-400 mt-6">
        Applied {fmtDate(app.appliedAt)}
      </p>
    </div>
  );
}
