const mongoose = require('mongoose');

module.exports = mongoose.model('ReadingHistory', new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  blog: { type: mongoose.Schema.Types.ObjectId, ref: 'Blog', required: true }
}, { timestamps: true }));
