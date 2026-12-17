import mongoose, { Document, Schema } from 'mongoose';

export interface IBoardBlock extends Document {
  board: string;
  failCount: number;
  pausedUntil: Date;
}

const BoardBlockSchema = new Schema<IBoardBlock>(
  {
    board: { type: String, required: true, unique: true },
    failCount: { type: Number, default: 0 },
    pausedUntil: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Auto-delete documents 24h after their pausedUntil expires
BoardBlockSchema.index({ pausedUntil: 1 }, { expireAfterSeconds: 86400 });

export const BoardBlock = mongoose.model<IBoardBlock>('BoardBlock', BoardBlockSchema);
