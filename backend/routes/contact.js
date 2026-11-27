const express = require('express');
const rateLimit = require('express-rate-limit');
const ContactMessage = require('../models/ContactMessage');

const router = express.Router();
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  message: { message: 'Too many messages. Try again later.' }
});

router.post('/', contactLimiter, async (req, res, next) => {
  try {
    const { name, email, subject, message } = req.body || {};
    if (![name, email, subject, message].every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (name.length > 80 || email.length > 254 || subject.length > 140 || message.length > 3000) {
      return res.status(400).json({ message: 'Contact form fields exceed the allowed length' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address' });
    }
    const contactMessage = await ContactMessage.create({ name, email, subject, message });
    res.status(201).json({ message: 'Your message has been received', id: contactMessage._id });
  } catch (error) { next(error); }
});

module.exports = router;
