const mongoose = require('mongoose');

const blogSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  slug: { type: String, required: true, unique: true, lowercase: true },
  description: { type: String, required: true, maxlength: 300 },
  content: { type: String, required: true },
  coverImage: { type: String, default: '' },
  coverImagePublicId: { type: String, default: '' },
  category: { type: String, required: true, trim: true, maxlength: 80, default: 'General' },
  tags: [{ type: String, trim: true }],
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['draft', 'published', 'scheduled'], default: 'draft' },
  approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  scheduledAt: { type: Date, default: null },
  publishedAt: { type: Date, default: null },
  isFeatured: { type: Boolean, default: false },
  views: { type: Number, default: 0 }
}, { timestamps: true });

blogSchema.index({ title: 'text', description: 'text', tags: 'text' });
blogSchema.index({ status: 1, approvalStatus: 1, publishedAt: -1 });
blogSchema.index({ status: 1, approvalStatus: 1, scheduledAt: 1 });
blogSchema.index({ status: 1, approvalStatus: 1, isFeatured: -1, views: -1 });
blogSchema.index({ tags: 1, status: 1, approvalStatus: 1 });

module.exports = mongoose.model('Blog', blogSchema);
