'use client';

import { useEffect, useState } from 'react';
import { fetchSettings, updateSettings } from '@/lib/api';
import { Loader2, Save, Info } from 'lucide-react';

export default function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetchSettings()
      .then(setSettings)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSettings({ minMatchScore: settings.minMatchScore });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: any) {
      alert('Failed to save: ' + (e?.response?.data?.error || e.message));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="p-8 max-w-2xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Settings</h1>
          <p className="text-slate-500 text-sm mt-1">Configure agent behavior</p>
        </div>
        <button onClick={handleSave} disabled={saving} className="btn-primary flex items-center gap-2">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saved ? 'Saved!' : 'Save Settings'}
        </button>
      </div>

      <div className="space-y-6">
        {/* Agent Settings */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-4">Agent Configuration</h2>
          <div className="space-y-4">
            <SettingRow
              label="Daily Application Limit"
              description="Max applications per day (requires restart to change)"
            >
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={settings.dailyLimit || 100}
                  disabled
                  className="input w-24 bg-slate-50 text-slate-500"
                />
                <p className="text-xs text-slate-400 flex items-center gap-1">
                  <Info className="w-3 h-3" /> Set via .env AGENT_DAILY_LIMIT
                </p>
              </div>
            </SettingRow>

            <SettingRow
              label="Cron Schedule"
              description="When the agent runs automatically"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={settings.cronSchedule || '0 */3 * * *'}
                  disabled
                  className="input w-40 bg-slate-50 text-slate-500 font-mono text-xs"
                />
                <p className="text-xs text-slate-400 flex items-center gap-1">
                  <Info className="w-3 h-3" /> Set via .env AGENT_CRON_SCHEDULE
                </p>
              </div>
            </SettingRow>

            <SettingRow
              label="Minimum Match Score"
              description="Only apply to jobs scoring at or above this threshold (0-100)"
            >
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={5}
                  value={settings.minMatchScore || 70}
                  onChange={(e) => setSettings({ ...settings, minMatchScore: parseInt(e.target.value) })}
                  className="w-32 accent-blue-600"
                />
                <span className="text-lg font-bold text-blue-600 w-10">
                  {settings.minMatchScore || 70}%
                </span>
              </div>
            </SettingRow>
          </div>
        </div>

        {/* Playwright Settings */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-4">Playwright Browser</h2>
          <div className="space-y-4">
            <SettingRow label="Headless Mode" description="When false, you can see the browser while it applies">
              <div className="flex items-center gap-2">
                <div className={`badge ${settings.playwright?.headless ? 'bg-slate-100 text-slate-600' : 'bg-green-100 text-green-700'}`}>
                  {settings.playwright?.headless ? 'Headless (invisible)' : 'Visible browser'}
                </div>
                <p className="text-xs text-slate-400 flex items-center gap-1">
                  <Info className="w-3 h-3" /> Set via .env PLAYWRIGHT_HEADLESS
                </p>
              </div>
            </SettingRow>
            <SettingRow label="Screenshots Directory" description="Where proof screenshots are saved">
              <code className="text-xs bg-slate-100 px-2 py-1 rounded text-slate-700">
                {settings.playwright?.screenshotsDir || './screenshots'}
              </code>
            </SettingRow>
          </div>
        </div>

        {/* Info Card */}
        <div className="card p-5 bg-blue-50 border-blue-100">
          <h3 className="font-semibold text-blue-900 mb-2 text-sm">Environment Variables</h3>
          <p className="text-xs text-blue-700 leading-relaxed">
            Most settings are configured via the <code className="bg-blue-100 px-1 rounded">.env</code> file.
            After editing .env, restart the backend server for changes to take effect. The minimum match score can be updated here and takes effect on the next agent run.
          </p>
        </div>
      </div>
    </div>
  );
}

function SettingRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex-1">
        <p className="text-sm font-medium text-slate-700">{label}</p>
        {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
