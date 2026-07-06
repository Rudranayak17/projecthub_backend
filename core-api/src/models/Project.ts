import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const projectSchema = new Schema(
  {
    title: { type: String, required: true },
    description: { type: String, required: true },
    budget: { type: Number, required: true },
    deadline: { type: String, required: true },
    category: { type: String, required: true },
    skills: { type: [String], default: [] },
    image: { type: String, default: '' },
    author_name: { type: String, required: true },
    author_avatar: { type: String, default: '' },
    status: { type: String, enum: ['open', 'in_progress', 'completed'], default: 'open' },
    bids_count: { type: Number, default: 0 },
    user_id: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

projectSchema.virtual('id').get(function () {
  return this._id.toHexString();
});

projectSchema.set('toJSON', {
  virtuals: true,
  transform(_doc, ret) {
    if (ret.user_id) ret.user_id = ret.user_id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export type ProjectDoc = InferSchemaType<typeof projectSchema> & { _id: mongoose.Types.ObjectId };
export const Project = mongoose.model('Project', projectSchema);