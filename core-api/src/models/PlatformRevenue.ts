import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const platformRevenueSchema = new Schema(
  {
    source_type: {
      type: String,
      enum: ['bid', 'payment', 'credit_purchase'],
      required: true,
      index: true,
    },
    source_id: { type: String, required: true, index: true },
    project_id: { type: String },
    project_name: { type: String },
    user_id: { type: Schema.Types.ObjectId, ref: 'User' },
    user_name: { type: String },
    description: { type: String, required: true },
    gross_amount: { type: Number, required: true },
    platform_fee_percent: { type: Number, default: 5 },
    platform_fee: { type: Number, required: true },
    net_amount: { type: Number, required: true },
    status: {
      type: String,
      enum: ['collected', 'pending'],
      default: 'collected',
      index: true,
    },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

platformRevenueSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

platformRevenueSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type PlatformRevenueDoc = InferSchemaType<typeof platformRevenueSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const PlatformRevenue = mongoose.model('PlatformRevenue', platformRevenueSchema);