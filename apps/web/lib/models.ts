/**
 * Mongoose models for use in Next.js API routes.
 * Uses the same collection names as the backend so they share the same data.
 */
import mongoose, { Schema } from 'mongoose';

// ─── Application ─────────────────────────────────────────────────────────────
const ApplicationSchema = new Schema({
  jobId: String,
  company: String,
  jobTitle: String,
  jobUrl: String,
  jobBoard: String,
  jobDescription: String,
  matchScore: Number,
  matchedSkills: [String],
  missingSkills: [String],
  recommendation: String,
  cvSummaryUsed: String,
  coverLetterUsed: String,
  status: { type: String, enum: ['applied', 'failed', 'skipped', 'email-pending'], default: 'applied' },
  failReason: String,
  appliedAt: { type: Date, default: Date.now },
  screenshotPath: String,
}, { timestamps: true });

export const Application =
  mongoose.models.Application || mongoose.model('Application', ApplicationSchema);

// ─── Profile ──────────────────────────────────────────────────────────────────
const ProfileSchema = new Schema({
  fullName: String,
  email: String,
  phone: String,
  location: String,
  linkedinUrl: String,
  githubUrl: String,
  portfolioUrl: String,
  cvText: String,
  cvFilePath: String,
  cvBase64: String,
  skills: [String],
  targetRoles: [String],
  targetLocations: [String],
  experienceYears: Number,
  salaryMin: Number,
  blacklistedCompanies: [String],
  preferRemote: Boolean,
  minMatchScore: Number,
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

export const Profile =
  mongoose.models.Profile || mongoose.model('Profile', ProfileSchema);

// ─── AgentLog ─────────────────────────────────────────────────────────────────
const AgentLogSchema = new Schema({
  runId: String,
  startedAt: Date,
  completedAt: Date,
  status: { type: String, enum: ['running', 'completed', 'partial', 'crashed'], default: 'running' },
  jobsFound: Number,
  jobsScored: Number,
  jobsApplied: Number,
  jobsSkipped: Number,
  jobsFailed: Number,
  runErrors: [String],
}, { timestamps: true });

export const AgentLog =
  mongoose.models.AgentLog || mongoose.model('AgentLog', AgentLogSchema);
