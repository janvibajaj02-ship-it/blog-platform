const express = require('express');
const mongoose = require('mongoose');
const Comment = require('../models/Comment');
const Blog = require('../models/Blog');
const { protect } = require('../middleware/auth');
const deleteCommentTree = require('../utils/delete-comment-tree');

const router = express.Router();

router.get('/:blogId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.blogId)) return res.status(400).json({ message: 'Invalid blog id' });
    const blog = await Blog.findOne({ _id: req.params.blogId, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    const comments = await Comment.find({
      blog: blog._id,
      $or: [{ isApproved: true }, { isApproved: { $exists: false } }]
    })
      .populate('user', 'name username profileImage')
      .sort({ createdAt: -1 });
    res.set('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    res.json({ comments });
  } catch (error) { next(error); }
});

router.post('/', protect, async (req, res, next) => {
  try {
    const { blogId, parentComment } = req.body || {};
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 1000) return res.status(400).json({ message: 'Comment must be between 1 and 1000 characters' });
    if (!mongoose.isValidObjectId(blogId)) return res.status(400).json({ message: 'Invalid blog id' });
    const blog = await Blog.findOne({ _id: blogId, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    let parentId = null;
    if (parentComment) {
      const parent = await Comment.findOne({
        _id: parentComment,
        blog: blog._id,
        $or: [{ isApproved: true }, { isApproved: { $exists: false } }]
      }).select('_id');
      if (!parent) return res.status(400).json({ message: 'Reply target is invalid' });
      parentId = parent._id;
    }
    const comment = await Comment.create({ blog: blog._id, user: req.user._id, text, parentComment: parentId, isApproved: false });
    await comment.populate('user', 'name username profileImage');
    res.status(201).json({ comment, message: 'Your comment is awaiting administrator approval' });
  } catch (error) { next(error); }
});

router.put('/:id', protect, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid comment id' });
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 1000) return res.status(400).json({ message: 'Comment must be between 1 and 1000 characters' });
    const comment = await Comment.findById(req.params.id);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    if (req.user.role !== 'admin' && comment.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You can only edit your own comment' });
    }
    comment.text = text;
    comment.isApproved = false;
    comment.isRejected = false;
    await comment.save();
    await comment.populate('user', 'name username profileImage');
    res.json({ comment, message: 'Comment updated' });
  } catch (error) { next(error); }
});

router.delete('/:id', protect, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid comment id' });
    const comment = await Comment.findById(req.params.id);
    if (!comment) return res.status(404).json({ message: 'Comment not found' });
    if (req.user.role !== 'admin' && comment.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You can only delete your own comment' });
    }
    await deleteCommentTree(comment._id);
    res.json({ message: 'Comment deleted' });
  } catch (error) { next(error); }
});

module.exports = router;
