import mongoose, { Document, Schema } from 'mongoose';

export type ApplicationStatus = 'applied' | 'failed' | 'skipped' | 'email-pending' | 'draft';

export interface IApplication extends Document {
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
  status: ApplicationStatus;
  failReason: string;
  appliedAt: Date;
  screenshotPath: string;
  createdAt: Date;
  updatedAt: Date;
}

const ApplicationSchema = new Schema<IApplication>(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    company: { type: String, required: true },
    jobTitle: { type: String, required: true },
    jobUrl: { type: String, required: true },
    jobBoard: { type: String, required: true },
    jobDescription: { type: String, default: '' },
    matchScore: { type: Number, default: 0 },
    matchedSkills: { type: [String], default: [] },
    missingSkills: { type: [String], default: [] },
    recommendation: { type: String, default: '' },
    cvSummaryUsed: { type: String, default: '' },
    coverLetterUsed: { type: String, default: '' },
    status: {
      type: String,
      enum: ['applied', 'failed', 'skipped', 'email-pending', 'draft'],
      default: 'applied',
    },
    failReason: { type: String, default: '' },
    appliedAt: { type: Date, default: Date.now },
    screenshotPath: { type: String, default: '' },
  },
  { timestamps: true }
);

ApplicationSchema.index({ appliedAt: -1 });
ApplicationSchema.index({ status: 1 });
ApplicationSchema.index({ jobBoard: 1 });
ApplicationSchema.index({ matchScore: -1 });

export const Application = mongoose.model<IApplication>('Application', ApplicationSchema);
