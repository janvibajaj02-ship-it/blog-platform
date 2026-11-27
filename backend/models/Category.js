const mongoose = require('mongoose');

module.exports = mongoose.model('Category', new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true, maxlength: 50 },
  description: { type: String, default: '', maxlength: 300 }
}, { timestamps: true }));
