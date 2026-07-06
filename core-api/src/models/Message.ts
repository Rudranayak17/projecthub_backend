import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const messageSchema = new Schema(
  {
    conversation_id: { type: String, required: true, index: true },
    sender_id: { type: String, required: true },
    text: { type: String },
    type: {
      type: String,
      enum: ['text', 'file', 'invoice', 'image', 'images', 'system'],
      default: 'text',
    },
    file: {
      name: String,
      size: Number,
      type: String,
      url: String,
      preview: String,
    },
    files: [
      {
        name: String,
        size: Number,
        type: String,
        url: String,
        preview: String,
      },
    ],
    caption: { type: String },
    invoice: {
      id: String,
      amount: Number,
      description: String,
      status: { type: String, enum: ['pending', 'paid'], default: 'pending' },
    },
    status: { type: String, enum: ['sending', 'sent', 'delivered', 'read'], default: 'sent' },
    is_deleted: { type: Boolean, default: false },
    deleted_at: { type: Date },
    deleted_by: { type: String },
    deleted_reason: { type: String },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

messageSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

messageSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type MessageDoc = InferSchemaType<typeof messageSchema> & { _id: mongoose.Types.ObjectId };
export const Message = mongoose.model('Message', messageSchema);