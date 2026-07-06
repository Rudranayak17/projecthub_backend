import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const callLogSchema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    direction: { type: String, enum: ['incoming', 'outgoing'], required: true },
    status: { type: String, enum: ['completed', 'missed', 'failed', 'declined'], required: true },
    type: { type: String, enum: ['video', 'audio'], required: true },
    peer_id: { type: Schema.Types.ObjectId, ref: 'User' },
    peer_name: { type: String, required: true },
    peer_avatar: { type: String, default: '' },
    project_id: { type: String },
    project_name: { type: String, required: true },
    started_at: { type: Date, required: true },
    duration_seconds: { type: Number, default: 0 },
    network_quality: { type: String, enum: ['good', 'medium', 'poor'], default: 'good' },
    notes: { type: String },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

callLogSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

callLogSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type CallLogDoc = InferSchemaType<typeof callLogSchema> & { _id: mongoose.Types.ObjectId };
export const CallLog = mongoose.model('CallLog', callLogSchema);