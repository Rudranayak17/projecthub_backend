import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const conversationSchema = new Schema(
  {
    type: { type: String, enum: ['direct', 'group'], default: 'direct' },
    name: { type: String, default: '' },
    avatar: { type: String, default: '' },
    created_by: { type: Schema.Types.ObjectId, ref: 'User' },
    project_id: { type: String, required: true },
    project_name: { type: String, required: true },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    other_user: { type: String, default: '' },
    other_user_avatar: { type: String, default: '' },
    last_message: { type: String, default: '' },
    last_message_time: { type: Date, default: Date.now },
    unread_counts: {
      type: Map,
      of: Number,
      default: {},
    },
    blocked_by: {
      type: Map,
      of: Boolean,
      default: {},
    },
    removal_log: [
      {
        user_id: { type: String, required: true },
        removed_by: { type: String, required: true },
        reason: { type: String, required: true },
        reason_detail: { type: String, default: '' },
        removed_at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

conversationSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

conversationSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type ConversationDoc = InferSchemaType<typeof conversationSchema> & { _id: mongoose.Types.ObjectId };
export const Conversation = mongoose.model('Conversation', conversationSchema);