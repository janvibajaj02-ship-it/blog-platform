const express = require('express');
const mongoose = require('mongoose');
const Bookmark = require('../models/Bookmark');
const Blog = require('../models/Blog');
const { protect } = require('../middleware/auth');

const router = express.Router();
router.use(protect);

router.get('/', async (req, res, next) => {
  try {
    const bookmarks = await Bookmark.find({ user: req.user._id })
      .populate({ path: 'blog', populate: { path: 'author', select: 'name username profileImage' } })
      .sort({ createdAt: -1 });
    res.json({ bookmarks: bookmarks.map(item => item.blog).filter(Boolean) });
  } catch (error) {
    next(error);
  }
});

router.post('/:blogId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.blogId)) return res.status(400).json({ message: 'Invalid blog id' });
    const blog = await Blog.findOne({ _id: req.params.blogId, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    await Bookmark.updateOne(
      { user: req.user._id, blog: blog._id },
      { $setOnInsert: { user: req.user._id, blog: blog._id } },
      { upsert: true }
    );
    res.json({ message: 'Blog bookmarked' });
  } catch (error) {
    if (error.code === 11000) return res.json({ message: 'Blog bookmarked' });
    next(error);
  }
});

router.delete('/:blogId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.blogId)) return res.status(400).json({ message: 'Invalid blog id' });
    await Bookmark.deleteOne({ user: req.user._id, blog: req.params.blogId });
    res.json({ message: 'Bookmark removed' });
  } catch (error) { next(error); }
});

module.exports = router;
