import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const disputeMessageSchema = new Schema(
  {
    sender_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sender_name: { type: String, required: true },
    sender_role: { type: String, enum: ['client', 'freelancer', 'admin'], required: true },
    text: { type: String, required: true },
    is_internal: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

const disputeSchema = new Schema(
  {
    case_number: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ['work_dispute', 'payment_refund', 'scam_report', 'quality_issue', 'other'],
      required: true,
    },
    category: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    status: {
      type: String,
      enum: [
        'open',
        'under_review',
        'funds_frozen',
        'resolved_refund',
        'resolved_release',
        'resolved_partial',
        'dismissed',
        'closed',
      ],
      default: 'open',
    },
    project_id: { type: String },
    project_name: { type: String },
    payment_id: { type: String },
    milestone_id: { type: String },
    conversation_id: { type: String },
    reported_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reported_by_name: { type: String, required: true },
    against_user: { type: Schema.Types.ObjectId, ref: 'User' },
    against_user_name: { type: String },
    client_id: { type: Schema.Types.ObjectId, ref: 'User' },
    freelancer_id: { type: Schema.Types.ObjectId, ref: 'User' },
    frozen_amount: { type: Number, default: 0 },
    refund_amount: { type: Number, default: 0 },
    admin_id: { type: Schema.Types.ObjectId, ref: 'User' },
    admin_notes: { type: String },
    resolution_summary: { type: String },
    scam_confirmed: { type: Boolean, default: false },
    messages: [disputeMessageSchema],
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

disputeSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

disputeSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type DisputeDoc = InferSchemaType<typeof disputeSchema> & { _id: mongoose.Types.ObjectId };
export const Dispute = mongoose.model('Dispute', disputeSchema);