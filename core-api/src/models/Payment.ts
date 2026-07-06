import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const paymentSchema = new Schema(
  {
    project_id: { type: String, required: true, index: true },
    project_name: { type: String, required: true },
    milestone_id: { type: String },
    milestone_title: { type: String },
    client_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    freelancer_id: { type: Schema.Types.ObjectId, ref: 'User' },
    client_name: { type: String, required: true },
    client_avatar: { type: String, default: '' },
    amount: { type: Number, required: true },
    platform_fee_percent: { type: Number, default: 5 },
    platform_fee: { type: Number, default: 0 },
    freelancer_payout: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['paid', 'pending', 'processing', 'failed', 'refunded', 'disputed', 'frozen'],
      default: 'pending',
    },
    method: {
      type: String,
      enum: ['bank_transfer', 'upi', 'card', 'wallet'],
      default: 'upi',
    },
    paid_at: { type: String },
    due_at: { type: String, required: true },
    invoice_id: { type: String, required: true },
    notes: { type: String },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

paymentSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

paymentSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    if (ret.client_id) ret.client_id = ret.client_id.toString();
    if (ret.freelancer_id) ret.freelancer_id = ret.freelancer_id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type PaymentDoc = InferSchemaType<typeof paymentSchema> & { _id: mongoose.Types.ObjectId };
export const Payment = mongoose.model('Payment', paymentSchema);