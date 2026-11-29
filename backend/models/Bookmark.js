const mongoose = require('mongoose');

// Bookmark Schema
const bookmarkSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },

    blog: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Blog',
      required: true
    }
  },
  {
    timestamps: true
  }
);

// Prevent duplicate bookmarks by the same user
bookmarkSchema.index(
  { user: 1, blog: 1 },
  { unique: true }
);

// Export Bookmark Model
module.exports = mongoose.model('Bookmark', bookmarkSchema);
