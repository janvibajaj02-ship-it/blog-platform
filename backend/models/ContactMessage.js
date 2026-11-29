const mongoose = require('mongoose');

// Define Contact Message Schema
const contactMessageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254
    },

    subject: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140
    },

    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 3000
    },

    status: {
      type: String,
      enum: ['new', 'reviewed'],
      default: 'new'
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

// Create index for filtering messages by status
contactMessageSchema.index({ status: 1, createdAt: -1 });

// Export ContactMessage Model
const ContactMessage = mongoose.model(
  'ContactMessage',
  contactMessageSchema
);

module.exports = ContactMessage;
