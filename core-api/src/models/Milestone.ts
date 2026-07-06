import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const milestoneSchema = new Schema(
  {
    project_id: { type: String, required: true, index: true },
    project_name: { type: String, required: true },
    client_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    freelancer_id: { type: Schema.Types.ObjectId, ref: 'User' },
    client_name: { type: String, required: true },
    client_avatar: { type: String, default: '' },
    title: { type: String, required: true },
    description: { type: String, required: true },
    amount: { type: Number, required: true },
    due_date: { type: String, required: true },
    completed_date: { type: String },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'under_review', 'completed', 'overdue'],
      default: 'pending',
    },
    order: { type: Number, default: 1 },
    submission_note: { type: String, default: '' },
    submitted_at: { type: Date },
    submitted_by: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

milestoneSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

milestoneSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type MilestoneDoc = InferSchemaType<typeof milestoneSchema> & { _id: mongoose.Types.ObjectId };
export const Milestone = mongoose.model('Milestone', milestoneSchema);