import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    full_name: { type: String, required: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    avatar: { type: String, default: '' },
    role: { type: String, enum: ['client', 'freelancer', 'admin'], required: true },
    bio: { type: String, default: '' },
    skills: { type: [String], default: [] },
    rating: { type: Number, default: 0 },
    completed_projects: { type: Number, default: 0 },
    referral_code: { type: String, unique: true, sparse: true, uppercase: true, trim: true },
    referred_by: { type: Schema.Types.ObjectId, ref: 'User' },
    github_url: { type: String, default: '' },
    linkedin_url: { type: String, default: '' },
    github_verified: { type: Boolean, default: false },
    linkedin_verified: { type: Boolean, default: false },
    account_status: {
      type: String,
      enum: ['active', 'frozen', 'banned'],
      default: 'active',
    },
    freeze_reason: { type: String, default: '' },
    ban_reason: { type: String, default: '' },
    scam_reports_count: { type: Number, default: 0 },
    withdrawal_limit_inr: { type: Number, default: 1500 },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

userSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

userSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    delete ret.password;
    return ret;
  },
});

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
export const User = mongoose.model('User', userSchema);