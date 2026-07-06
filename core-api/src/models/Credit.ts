import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const creditBalanceSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    balance: { type: Number, default: 20 },
    lifetime_earned: { type: Number, default: 20 },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

const creditTransactionSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true },
    type: {
      type: String,
      enum: ['purchase', 'subscription', 'bid_placed', 'bid_refund', 'bonus', 'admin', 'referral', 'profile_bonus'],
      required: true,
    },
    description: { type: String, required: true },
    reference_id: { type: String },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

const creditPlanSchema = new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  credits: { type: Number, required: true },
  price_inr: { type: Number, required: true },
  type: { type: String, enum: ['one_time', 'subscription'], required: true },
  popular: { type: Boolean, default: false },
  description: { type: String },
});

creditBalanceSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

creditTransactionSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

[creditBalanceSchema, creditTransactionSchema].forEach((schema) => {
  schema.set('toJSON', {
    virtuals: true,
    transform(_doc, ret) {
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  });
});

export type CreditBalanceDoc = InferSchemaType<typeof creditBalanceSchema> & { _id: mongoose.Types.ObjectId };
export type CreditTransactionDoc = InferSchemaType<typeof creditTransactionSchema> & { _id: mongoose.Types.ObjectId };

export const CreditBalance = mongoose.model('CreditBalance', creditBalanceSchema);
export const CreditTransaction = mongoose.model('CreditTransaction', creditTransactionSchema);
export const CreditPlan = mongoose.model('CreditPlan', creditPlanSchema);