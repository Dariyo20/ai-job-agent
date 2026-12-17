'use client';

import { useEffect, useState, useRef } from 'react';
import { fetchProfile, updateProfile, uploadCV, type Profile } from '@/lib/api';
import { Loader2, Save, Plus, X, Upload, CheckCircle2, FileText } from 'lucide-react';

export default function ProfilePage() {
  const [profile, setProfile] = useState<Partial<Profile>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [newSkill, setNewSkill] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newBlacklist, setNewBlacklist] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadedFilename, setUploadedFilename] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchProfile()
      .then((p) => {
        setProfile(p);
        if (p.cvFilePath) {
          const parts = p.cvFilePath.replace(/\\/g, '/').split('/');
          setUploadedFilename(parts[parts.length - 1]);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await updateProfile(profile);
      setProfile(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: any) {
      alert('Failed to save: ' + (e?.response?.data?.error || e.message));
    } finally {
      setSaving(false);
    }
  };

  const handleCVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      alert('Please select a PDF file');
      return;
    }
    setUploading(true);
    try {
      const result = await uploadCV(file);
      setUploadedFilename(result.filename);
      setProfile((prev) => ({ ...prev, cvFilePath: result.cvFilePath }));
    } catch (err: any) {
      alert('Upload failed: ' + (err?.response?.data?.error || err.message));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const addToArray = (field: keyof Profile, value: string, setter: (v: string) => void) => {
    if (!value.trim()) return;
    const arr = (profile[field] as string[]) || [];
    if (!arr.includes(value.trim())) {
      setProfile({ ...profile, [field]: [...arr, value.trim()] });
    }
    setter('');
  };

  const removeFromArray = (field: keyof Profile, value: string) => {
    const arr = (profile[field] as string[]) || [];
    setProfile({ ...profile, [field]: arr.filter((v) => v !== value) });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Profile</h1>
          <p className="text-slate-500 text-sm mt-1">Configure your job application profile</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="btn-primary flex items-center gap-2"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saved ? 'Saved!' : 'Save Profile'}
        </button>
      </div>

      <div className="space-y-6">
        {/* Personal Info */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-4">Personal Information</h2>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Full Name">
              <input className="input" value={profile.fullName || ''} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} />
            </Field>
            <Field label="Email">
              <input className="input" type="email" value={profile.email || ''} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input className="input" value={profile.phone || ''} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
            </Field>
            <Field label="Location">
              <input className="input" value={profile.location || ''} onChange={(e) => setProfile({ ...profile, location: e.target.value })} />
            </Field>
            <Field label="LinkedIn URL">
              <input className="input" value={profile.linkedinUrl || ''} onChange={(e) => setProfile({ ...profile, linkedinUrl: e.target.value })} />
            </Field>
            <Field label="GitHub URL">
              <input className="input" value={profile.githubUrl || ''} onChange={(e) => setProfile({ ...profile, githubUrl: e.target.value })} />
            </Field>
            <Field label="Portfolio URL">
              <input className="input" value={profile.portfolioUrl || ''} onChange={(e) => setProfile({ ...profile, portfolioUrl: e.target.value })} />
            </Field>
            <Field label="Years of Experience">
              <input className="input" type="number" value={profile.experienceYears || 0} onChange={(e) => setProfile({ ...profile, experienceYears: parseInt(e.target.value) })} />
            </Field>
          </div>
          <div className="mt-4">
            <Field label="Minimum Salary (USD/year)">
              <input className="input w-48" type="number" value={profile.salaryMin || 0} onChange={(e) => setProfile({ ...profile, salaryMin: parseInt(e.target.value) })} />
            </Field>
          </div>
        </div>

        {/* CV Text */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-4">CV Text <span className="text-slate-400 font-normal text-sm">(plain text — Claude uses this to generate tailored summaries)</span></h2>
          <textarea
            className="input w-full min-h-48 font-mono text-xs"
            value={profile.cvText || ''}
            onChange={(e) => setProfile({ ...profile, cvText: e.target.value })}
            placeholder="Paste your full CV as plain text here..."
          />
        </div>

        {/* Resume PDF Upload */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-1">Resume PDF</h2>
          <p className="text-xs text-slate-500 mb-4">
            Upload your PDF resume — the agent will attach it automatically when applying to jobs that require a file upload.
          </p>
          <div className="flex items-center gap-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={handleCVUpload}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="btn-secondary flex items-center gap-2"
            >
              {uploading
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <Upload className="w-4 h-4" />}
              {uploading ? 'Uploading...' : 'Choose PDF'}
            </button>

            {uploadedFilename ? (
              <span className="flex items-center gap-1.5 text-sm text-green-700 font-medium">
                <CheckCircle2 className="w-4 h-4" />
                {uploadedFilename}
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-sm text-slate-400">
                <FileText className="w-4 h-4" />
                No resume uploaded yet
              </span>
            )}
          </div>
        </div>

        {/* Skills */}
        <TagEditor
          label="Skills"
          items={(profile.skills as string[]) || []}
          onRemove={(v) => removeFromArray('skills', v)}
          inputValue={newSkill}
          onInputChange={setNewSkill}
          onAdd={() => addToArray('skills', newSkill, setNewSkill)}
          placeholder="Add skill..."
          badgeClass="bg-blue-50 text-blue-700"
        />

        {/* Target Roles */}
        <TagEditor
          label="Target Roles"
          items={(profile.targetRoles as string[]) || []}
          onRemove={(v) => removeFromArray('targetRoles', v)}
          inputValue={newRole}
          onInputChange={setNewRole}
          onAdd={() => addToArray('targetRoles', newRole, setNewRole)}
          placeholder="Add role..."
          badgeClass="bg-purple-50 text-purple-700"
        />

        {/* Target Locations */}
        <TagEditor
          label="Target Locations"
          items={(profile.targetLocations as string[]) || []}
          onRemove={(v) => removeFromArray('targetLocations', v)}
          inputValue={newLocation}
          onInputChange={setNewLocation}
          onAdd={() => addToArray('targetLocations', newLocation, setNewLocation)}
          placeholder="Add location..."
          badgeClass="bg-green-50 text-green-700"
        />

        {/* Blacklisted Companies */}
        <TagEditor
          label="Blacklisted Companies"
          description="Companies you never want to apply to"
          items={(profile.blacklistedCompanies as string[]) || []}
          onRemove={(v) => removeFromArray('blacklistedCompanies', v)}
          inputValue={newBlacklist}
          onInputChange={setNewBlacklist}
          onAdd={() => addToArray('blacklistedCompanies', newBlacklist, setNewBlacklist)}
          placeholder="Add company to blacklist..."
          badgeClass="bg-red-50 text-red-700"
        />

        {/* Preferences */}
        <div className="card p-6">
          <h2 className="font-semibold text-slate-900 mb-4">Preferences</h2>
          <div className="flex items-center gap-3">
            <input
              type="checkbox"
              id="preferRemote"
              checked={profile.preferRemote || false}
              onChange={(e) => setProfile({ ...profile, preferRemote: e.target.checked })}
              className="w-4 h-4 accent-blue-600"
            />
            <label htmlFor="preferRemote" className="text-sm font-medium text-slate-700">Prefer remote work</label>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

function TagEditor({
  label, description, items, onRemove, inputValue, onInputChange, onAdd, placeholder, badgeClass,
}: {
  label: string;
  description?: string;
  items: string[];
  onRemove: (v: string) => void;
  inputValue: string;
  onInputChange: (v: string) => void;
  onAdd: () => void;
  placeholder: string;
  badgeClass: string;
}) {
  return (
    <div className="card p-6">
      <h2 className="font-semibold text-slate-900 mb-1">{label}</h2>
      {description && <p className="text-xs text-slate-500 mb-3">{description}</p>}
      <div className="flex flex-wrap gap-2 mb-3">
        {items.map((item) => (
          <span key={item} className={`badge inline-flex items-center gap-1.5 ${badgeClass}`}>
            {item}
            <button onClick={() => onRemove(item)} className="hover:opacity-70">
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        {items.length === 0 && <p className="text-xs text-slate-400">None added yet</p>}
      </div>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          value={inputValue}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onAdd()}
          placeholder={placeholder}
        />
        <button onClick={onAdd} className="btn-secondary flex items-center gap-1">
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>
    </div>
  );
}
