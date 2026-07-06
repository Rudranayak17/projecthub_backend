import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const bidSchema = new Schema(
  {
    project_id: { type: String, required: true, index: true },
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    bidder_name: { type: String, required: true },
    bidder_avatar: { type: String, default: '' },
    amount: { type: Number, required: true },
    platform_fee_percent: { type: Number, default: 5 },
    platform_fee: { type: Number, default: 0 },
    net_amount: { type: Number, default: 0 },
    delivery_days: { type: Number, required: true },
    cover_letter: { type: String, required: true },
    credits_spent: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'withdrawn'],
      default: 'pending',
    },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

bidSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

bidSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type BidDoc = InferSchemaType<typeof bidSchema> & { _id: mongoose.Types.ObjectId };
export const Bid = mongoose.model('Bid', bidSchema);