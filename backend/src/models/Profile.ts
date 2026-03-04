import mongoose, { Document, Schema } from 'mongoose';

export interface IProfile extends Document {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  cvText: string;
  cvFilePath: string;
  cvBase64: string;
  skills: string[];
  targetRoles: string[];
  targetLocations: string[];
  experienceYears: number;
  salaryMin: number;
  blacklistedCompanies: string[];
  preferRemote: boolean;
  minMatchScore: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ProfileSchema = new Schema<IProfile>(
  {
    fullName: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String, default: '' },
    location: { type: String, default: '' },
    linkedinUrl: { type: String, default: '' },
    githubUrl: { type: String, default: '' },
    portfolioUrl: { type: String, default: '' },
    cvText: { type: String, default: '' },
    cvFilePath: { type: String, default: '' },
    cvBase64: { type: String, default: '' },
    skills: { type: [String], default: [] },
    targetRoles: { type: [String], default: [] },
    targetLocations: { type: [String], default: [] },
    experienceYears: { type: Number, default: 0 },
    salaryMin: { type: Number, default: 0 },
    blacklistedCompanies: { type: [String], default: [] },
    preferRemote: { type: Boolean, default: true },
    minMatchScore: { type: Number, default: 70 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const Profile = mongoose.model<IProfile>('Profile', ProfileSchema);
