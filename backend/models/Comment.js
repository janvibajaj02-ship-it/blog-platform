const mongoose = require('mongoose');

module.exports = mongoose.model('Comment', new mongoose.Schema({
  blog: { type: mongoose.Schema.Types.ObjectId, ref: 'Blog', required: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true, maxlength: 1000 },
  parentComment: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null },
  isApproved: { type: Boolean, default: false },
  isRejected: { type: Boolean, default: false }
}, { timestamps: true }));
