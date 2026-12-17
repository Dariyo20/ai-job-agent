import axios from 'axios';

// In production (Vercel) NEXT_PUBLIC_BACKEND_URL is not set → use Next.js API routes at /api
// Locally it points to http://localhost:4000/api (Express backend)
const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || '';
const API_SECRET = process.env.NEXT_PUBLIC_API_SECRET || '';

export const api = axios.create({
  baseURL: `${BACKEND_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
    ...(API_SECRET ? { 'x-api-key': API_SECRET } : {}),
  },
});

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Profile {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  cvText: string;
  cvFilePath: string;
  skills: string[];
  targetRoles: string[];
  targetLocations: string[];
  experienceYears: number;
  salaryMin: number;
  blacklistedCompanies: string[];
  preferRemote: boolean;
  minMatchScore: number;
}

export interface Application {
  _id: string;
  jobId: string;
  company: string;
  jobTitle: string;
  jobUrl: string;
  jobBoard: string;
  jobDescription: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  recommendation: string;
  cvSummaryUsed: string;
  coverLetterUsed: string;
  status: 'applied' | 'failed' | 'skipped' | 'email-pending';
  failReason: string;
  appliedAt: string;
  screenshotPath: string;
}

export interface AgentLog {
  _id: string;
  runId: string;
  startedAt: string;
  completedAt?: string;
  jobsFound: number;
  jobsScored: number;
  jobsApplied: number;
  jobsSkipped: number;
  jobsFailed: number;
  runErrors?: string[];
  status: 'running' | 'completed' | 'partial' | 'crashed';
}

export interface Stats {
  appliedToday: number;
  appliedThisWeek: number;
  totalApplied: number;
  totalFailed: number;
  totalSkipped: number;
  totalEmailPending: number;
  successRate: number;
  avgMatchScore: number;
  topJobBoard: string;
  recentApplications: Application[];
}

export interface AgentStatus {
  running: boolean;
  runId: string | null;
  appliedToday: number;
  dailyLimit: number;
  remainingSlots: number;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

// ─── API Calls ──────────────────────────────────────────────────────────────

export const fetchProfile = () => api.get<Profile>('/profile').then((r) => r.data);
export const updateProfile = (data: Partial<Profile>) => api.put<Profile>('/profile', data).then((r) => r.data);
export const uploadCV = (file: File) => {
  const form = new FormData();
  form.append('cv', file);
  return api.post<{ success: boolean; cvFilePath: string; filename: string }>(
    '/profile/upload-cv',
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  ).then((r) => r.data);
};

export const fetchStats = () => api.get<Stats>('/stats').then((r) => r.data);

export const fetchApplications = (params?: Record<string, string | number>) =>
  api.get<{ applications: Application[]; pagination: Pagination }>('/applications', { params }).then((r) => r.data);

export const fetchApplication = (id: string) =>
  api.get<Application>(`/applications/${id}`).then((r) => r.data);

export const fetchLogs = (params?: Record<string, string | number>) =>
  api.get<{ logs: AgentLog[]; pagination: Pagination }>('/logs', { params }).then((r) => r.data);

export const fetchAgentStatus = () => api.get<AgentStatus>('/agent/status').then((r) => r.data);
export const startAgent = () => api.post<{ message: string }>('/agent/start').then((r) => r.data);
export const stopAgent = () => api.post<{ message: string }>('/agent/stop').then((r) => r.data);

export const fetchSettings = () => api.get('/settings').then((r) => r.data);
export const updateSettings = (data: Record<string, unknown>) =>
  api.put('/settings', data).then((r) => r.data);
