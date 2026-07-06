import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const walletBalanceSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    balance_inr: { type: Number, default: 0 },
    frozen_inr: { type: Number, default: 0 },
    lifetime_earned: { type: Number, default: 0 },
    lifetime_withdrawn: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

const withdrawalSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true },
    status: { type: String, enum: ['pending', 'completed', 'rejected'], default: 'pending' },
    method: { type: String, enum: ['bank_transfer', 'upi'], default: 'upi' },
    notes: { type: String },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

walletBalanceSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

withdrawalSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

[walletBalanceSchema, withdrawalSchema].forEach((schema) => {
  schema.set('toJSON', {
    virtuals: true,
    transform(_doc, ret) {
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  });
});

export const WalletBalance = mongoose.model('WalletBalance', walletBalanceSchema);
export const Withdrawal = mongoose.model('Withdrawal', withdrawalSchema);