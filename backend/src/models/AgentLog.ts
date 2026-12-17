import mongoose, { Document, Schema } from 'mongoose';

export type AgentLogStatus = 'running' | 'completed' | 'partial' | 'crashed';

export interface IAgentLog extends Document {
  runId: string;
  startedAt: Date;
  completedAt?: Date;
  jobsFound: number;
  jobsScored: number;
  jobsApplied: number;
  jobsSkipped: number;
  jobsFailed: number;
  runErrors: string[];
  status: AgentLogStatus;
  createdAt: Date;
  updatedAt: Date;
}

const AgentLogSchema = new Schema<IAgentLog>(
  {
    runId: { type: String, required: true, unique: true },
    startedAt: { type: Date, required: true },
    completedAt: { type: Date },
    jobsFound: { type: Number, default: 0 },
    jobsScored: { type: Number, default: 0 },
    jobsApplied: { type: Number, default: 0 },
    jobsSkipped: { type: Number, default: 0 },
    jobsFailed: { type: Number, default: 0 },
    runErrors: { type: [String], default: [] },
    status: {
      type: String,
      enum: ['running', 'completed', 'partial', 'crashed'],
      default: 'running',
    },
  },
  { timestamps: true }
);

AgentLogSchema.index({ startedAt: -1 });
AgentLogSchema.index({ status: 1 });

export const AgentLog = mongoose.model<IAgentLog>('AgentLog', AgentLogSchema);
