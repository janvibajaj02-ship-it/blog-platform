const express = require('express');
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { protect } = require('../middleware/auth');

const router = express.Router(); 
router.use(protect);

router.get('/', async (req, res, next) => {
  try {
    const limit = Number(req.query.limit || 30);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({ message: 'Limit must be between 1 and 100' });
    }
    const filter = { recipient: req.user._id };
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter)
        .populate('blog', 'title slug')
        .sort({ createdAt: -1 })
        .limit(limit),
      Notification.countDocuments({ ...filter, isRead: false })
    ]);
    return res.json({ notifications, unreadCount });
  } catch (error) { return next(error); }
});

router.put('/read-all', async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { $set: { isRead: true } }
    );
    return res.json({ message: 'Notifications marked as read', updated: result.modifiedCount });
  } catch (error) { return next(error); }
});

router.put('/:id/read', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid notification id' });
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { $set: { isRead: true } },
      { new: true }
    ).populate('blog', 'title slug');
    if (!notification) return res.status(404).json({ message: 'Notification not found' });
    return res.json({ notification });
  } catch (error) { return next(error); }
});

module.exports = router;
