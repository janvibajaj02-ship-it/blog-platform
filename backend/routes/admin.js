const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Blog = require('../models/Blog');
const Comment = require('../models/Comment');
const Category = require('../models/Category');
const Like = require('../models/Like');
const ContactMessage = require('../models/ContactMessage');
const Bookmark = require('../models/Bookmark');
const ReadingHistory = require('../models/ReadingHistory');
const Follow = require('../models/Follow');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const deleteCommentTree = require('../utils/delete-comment-tree');
const { createNotificationForUser, createNotificationsForFollowers } = require('../utils/create-notifications');

const router = express.Router();
router.use(protect, authorize('admin'));

function validId(id, res, label) {
  if (mongoose.isValidObjectId(id)) return true;
  res.status(400).json({ message: `Invalid ${label} id` });
  return false;
}

router.get('/dashboard', async (req, res) => {
  const [totalUsers, totalAuthors, totalReaders, totalBlogs, publishedBlogs, pendingBlogs, totalComments, totalCategories, totalLikes, viewResult] = await Promise.all([
    User.countDocuments(), User.countDocuments({ role: 'author' }), User.countDocuments({ role: 'reader' }),
    Blog.countDocuments(), Blog.countDocuments({ status: 'published', approvalStatus: 'approved' }),
    Blog.countDocuments({ status: 'published', approvalStatus: 'pending' }), Comment.countDocuments(),
    Category.countDocuments(), Like.countDocuments(), Blog.aggregate([{ $group: { _id: null, totalViews: { $sum: '$views' } } }])
  ]);
  res.json({ stats: {
    totalUsers, totalAuthors, totalReaders, totalBlogs, publishedBlogs, pendingBlogs,
    totalComments, totalCategories, totalLikes, totalViews: viewResult[0]?.totalViews || 0
  } });
});

router.get('/users', async (req, res) => {
  const search = req.query.search || '';
  if (typeof search !== 'string' || search.length > 100) return res.status(400).json({ message: 'Search must be a string under 100 characters' });
  const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const filter = escapedSearch ? { $or: [
    { name: { $regex: escapedSearch, $options: 'i' } },
    { username: { $regex: escapedSearch, $options: 'i' } },
    { email: { $regex: escapedSearch, $options: 'i' } }
  ] } : {};
  const users = await User.find(filter).select('-password').sort({ createdAt: -1 }).limit(200);
  res.json({ users });
});

router.put('/users/:id/status', async (req, res) => {
  if (!validId(req.params.id, res, 'user')) return;
  const body = req.body || {};
  if (!['active', 'blocked'].includes(body.accountStatus)) return res.status(400).json({ message: 'Invalid account status' });
  if (req.params.id === req.user._id.toString() && body.accountStatus !== 'active') {
    return res.status(400).json({ message: 'Admin cannot block their own account' });
  }
  const user = await User.findByIdAndUpdate(req.params.id, {
    $set: { accountStatus: body.accountStatus },
    $inc: { sessionVersion: 1 }
  }, { new: true }).select('-password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  res.json({ user });
});

router.put('/users/:id/role', async (req, res) => {
  if (!validId(req.params.id, res, 'user')) return;
  const body = req.body || {};
  if (!['reader', 'author'].includes(body.role)) return res.status(400).json({ message: 'Only Reader or Author roles can be assigned' });
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (user.role === 'admin') return res.status(403).json({ message: 'Admin role cannot be changed here' });
  user.role = body.role;
  await user.save();
  res.json({ user: { id: user._id, name: user.name, role: user.role } });
});

router.get('/blogs', async (req, res) => {
  const blogs = await Blog.find().populate('author', 'name username').sort({ createdAt: -1 });
  res.json({ blogs });
});

router.put('/blogs/:id/approve', async (req, res) => {
  if (!validId(req.params.id, res, 'blog')) return;
  const blog = await Blog.findById(req.params.id);
  if (!blog) return res.status(404).json({ message: 'Blog not found' });
  const alreadyApproved = ['published', 'scheduled'].includes(blog.status) && blog.approvalStatus === 'approved';
  const publishLater = blog.scheduledAt && blog.scheduledAt > new Date();
  blog.approvalStatus = 'approved';
  blog.status = publishLater ? 'scheduled' : 'published';
  blog.publishedAt = publishLater ? null : new Date();
  await blog.save();
  if (!alreadyApproved) {
    const notifications = [createNotificationForUser(blog.author, {
      type: 'story_approved',
      title: 'Your story was approved',
      message: `Your story "${blog.title}" was approved by ${req.user.name}, an admin.${publishLater ? ' It is scheduled for publication.' : ''}`,
      blog: blog._id
    })];
    if (!publishLater) {
      notifications.push(createNotificationsForFollowers(blog.author, {
        type: 'new_story',
        title: 'New story published',
        message: `"${blog.title}" is now available to read.`,
        blog: blog._id
      }));
    }
    await Promise.all(notifications);
  }
  res.json({ blog, message: publishLater ? 'Blog approved and scheduled' : 'Blog approved and published' });
});

router.put('/blogs/:id/reject', async (req, res) => {
  if (!validId(req.params.id, res, 'blog')) return;
  const blog = await Blog.findById(req.params.id);
  if (!blog) return res.status(404).json({ message: 'Blog not found' });
  const alreadyRejected = blog.approvalStatus === 'rejected';
  blog.approvalStatus = 'rejected';
  blog.isFeatured = false;
  await blog.save();
  if (!alreadyRejected) {
    await createNotificationForUser(blog.author, {
      type: 'story_rejected',
      title: 'Your story was rejected',
      message: `Your story "${blog.title}" was rejected by ${req.user.name}, an admin.`,
      blog: blog._id
    });
  }
  res.json({ blog, message: 'Blog rejected' });
});

router.put('/blogs/:id/feature', async (req, res) => {
  if (!validId(req.params.id, res, 'blog')) return;
  if (typeof req.body?.isFeatured !== 'boolean') return res.status(400).json({ message: 'isFeatured must be a boolean' });
  const blog = await Blog.findById(req.params.id);
  if (!blog) return res.status(404).json({ message: 'Blog not found' });
  if (req.body.isFeatured && (blog.status !== 'published' || blog.approvalStatus !== 'approved')) {
    return res.status(400).json({ message: 'Only approved published stories can be featured' });
  }
  blog.isFeatured = req.body.isFeatured;
  await blog.save();
  res.json({ blog, message: blog.isFeatured ? 'Blog featured' : 'Blog unfeatured' });
});

router.delete('/blogs/:id', async (req, res) => {
  if (!validId(req.params.id, res, 'blog')) return;
  const blog = await Blog.findByIdAndDelete(req.params.id);
  if (!blog) return res.status(404).json({ message: 'Blog not found' });
  await Promise.all([
    Comment.deleteMany({ blog: blog._id }),
    Like.deleteMany({ blog: blog._id }),
    Bookmark.deleteMany({ blog: blog._id }),
    ReadingHistory.deleteMany({ blog: blog._id }),
    Notification.deleteMany({ blog: blog._id })
  ]);
  res.json({ message: 'Blog deleted' });
});

router.delete('/users/:id', async (req, res) => {
  if (!validId(req.params.id, res, 'user')) return;
  if (req.params.id === req.user._id.toString()) return res.status(400).json({ message: 'Admin cannot delete their own account' });
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  if (user.role === 'admin') return res.status(403).json({ message: 'Admin accounts cannot be deleted here' });
  const authoredBlogs = await Blog.find({ author: user._id }).select('_id');
  const blogIds = authoredBlogs.map(blog => blog._id);
  await Promise.all([
    Blog.deleteMany({ author: user._id }),
    Comment.deleteMany({ $or: [{ user: user._id }, { blog: { $in: blogIds } }] }),
    Like.deleteMany({ $or: [{ user: user._id }, { blog: { $in: blogIds } }] }),
    Bookmark.deleteMany({ $or: [{ user: user._id }, { blog: { $in: blogIds } }] }),
    ReadingHistory.deleteMany({ $or: [{ user: user._id }, { blog: { $in: blogIds } }] }),
    Follow.deleteMany({ $or: [{ follower: user._id }, { author: user._id }] }),
    Notification.deleteMany({ $or: [{ recipient: user._id }, { blog: { $in: blogIds } }] })
  ]);
  await user.deleteOne();
  res.json({ message: 'User deleted' });
});

router.get('/categories', async (req, res) => {
  res.json({ categories: await Category.find().sort({ name: 1 }) });
});

router.get('/comments', async (req, res) => {
  const comments = await Comment.find()
    .populate('user', 'name username')
    .populate('blog', 'title')
    .sort({ createdAt: -1 });
  res.json({ comments });
});

router.put('/comments/:id/approval', async (req, res) => {
  if (!validId(req.params.id, res, 'comment')) return;
  if (!['approved', 'rejected'].includes(req.body?.status)) return res.status(400).json({ message: 'Status must be approved or rejected' });
  const isApproved = req.body.status === 'approved';
  const comment = await Comment.findByIdAndUpdate(
    req.params.id,
    { isApproved, isRejected: !isApproved },
    { new: true, runValidators: true }
  ).populate('user', 'name username').populate('blog', 'title');
  if (!comment) return res.status(404).json({ message: 'Comment not found' });
  res.json({ comment, message: isApproved ? 'Comment approved' : 'Comment rejected' });
});

router.get('/contact-messages', async (req, res) => {
  const messages = await ContactMessage.find().sort({ createdAt: -1 });
  res.json({ messages });
});

router.put('/contact-messages/:id/status', async (req, res) => {
  if (!validId(req.params.id, res, 'contact message')) return;
  const body = req.body || {};
  if (!['new', 'reviewed'].includes(body.status)) return res.status(400).json({ message: 'Invalid message status' });
  const message = await ContactMessage.findByIdAndUpdate(req.params.id, { status: body.status }, { new: true });
  if (!message) return res.status(404).json({ message: 'Contact message not found' });
  res.json({ message });
});

router.post('/categories', async (req, res) => {
  const body = req.body || {};
  if (typeof body.name !== 'string' || !body.name.trim()) return res.status(400).json({ message: 'Category name is required' });
  if (body.name.length > 50 || (body.description !== undefined && typeof body.description !== 'string') || body.description?.length > 200) {
    return res.status(400).json({ message: 'Invalid category name or description' });
  }
  const category = await Category.create({ name: body.name.trim(), description: body.description || '' });
  res.status(201).json({ category });
});

router.put('/categories/:id', async (req, res) => {
  if (!validId(req.params.id, res, 'category')) return;
  const body = req.body || {};
  if (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 50)) {
    return res.status(400).json({ message: 'Invalid category name' });
  }
  if (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 200)) {
    return res.status(400).json({ message: 'Invalid category description' });
  }
  const updates = {};
  if (body.name !== undefined) updates.name = body.name.trim();
  if (body.description !== undefined) updates.description = body.description;
  const category = await Category.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
  if (!category) return res.status(404).json({ message: 'Category not found' });
  res.json({ category });
});

router.delete('/categories/:id', async (req, res) => {
  if (!validId(req.params.id, res, 'category')) return;
  const category = await Category.findByIdAndDelete(req.params.id);
  if (!category) return res.status(404).json({ message: 'Category not found' });
  res.json({ message: 'Category deleted' });
});

router.delete('/comments/:id', async (req, res) => {
  if (!validId(req.params.id, res, 'comment')) return;
  const comment = await Comment.findById(req.params.id);
  if (!comment) return res.status(404).json({ message: 'Comment not found' });
  await deleteCommentTree(comment._id);
  res.json({ message: 'Comment deleted' });
});

module.exports = router;
