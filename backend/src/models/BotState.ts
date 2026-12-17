import mongoose, { Document, Schema } from 'mongoose';

// Single-document control state shared across stateless GitHub Actions runs.
// Holds the Telegram pause flag, the getUpdates offset (so we never re-read the
// same command twice), and inbox-monitor bookkeeping.
export interface IBotState extends Document {
  key: string;              // always 'global' — enforces a single document
  paused: boolean;          // when true, the agent prepares drafts but never submits
  telegramOffset: number;   // last processed Telegram update_id
  lastInboxCheck: Date;     // timestamp of the last inbox scan
  alertedEmailIds: string[]; // message-ids already alerted on (dedupes interview alerts)
  createdAt: Date;
  updatedAt: Date;
}

const BotStateSchema = new Schema<IBotState>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    paused: { type: Boolean, default: false },
    telegramOffset: { type: Number, default: 0 },
    lastInboxCheck: { type: Date, default: () => new Date(Date.now() - 48 * 60 * 60 * 1000) },
    alertedEmailIds: { type: [String], default: [] },
  },
  { timestamps: true }
);

export const BotState = mongoose.model<IBotState>('BotState', BotStateSchema);

// Convenience accessor: always returns the single global document, creating it
// on first use.
export async function getBotState(): Promise<IBotState> {
  const existing = await BotState.findOne({ key: 'global' });
  if (existing) return existing;
  return BotState.create({ key: 'global' });
}
