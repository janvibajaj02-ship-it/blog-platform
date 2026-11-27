const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  username: { type: String, required: true, unique: true, trim: true, lowercase: true, minlength: 3, maxlength: 30 },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  password: { type: String, minlength: 8, select: false },
  googleId: { type: String, unique: true, sparse: true },
  role: { type: String, enum: ['reader', 'author', 'admin'], default: 'reader' },
  profileImage: { type: String, default: '' },
  profileImagePublicId: { type: String, default: '' },
  bio: { type: String, default: '', maxlength: 500 },
  acceptedTermsAt: { type: Date },
  accountStatus: { type: String, enum: ['active', 'blocked', 'deactivated'], default: 'active' },
  sessionVersion: { type: Number, default: 0 },
  deactivatedAt: { type: Date },
  resetTokenHash: { type: String, select: false },
  resetTokenExpires: { type: Date, select: false }
}, { timestamps: true });

userSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function (password) {
  return this.password ? bcrypt.compare(password, this.password) : false;
};

module.exports = mongoose.model('User', userSchema);
