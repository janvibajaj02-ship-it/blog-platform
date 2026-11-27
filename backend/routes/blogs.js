const express = require('express');
const mongoose = require('mongoose');
const Blog = require('../models/Blog');
const Comment = require('../models/Comment');
const Like = require('../models/Like');
const Bookmark = require('../models/Bookmark');
const ReadingHistory = require('../models/ReadingHistory');
const Category = require('../models/Category');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const jwt = require('jsonwebtoken');
const { createNotificationsForRole } = require('../utils/create-notifications');

const router = express.Router();
const DEFAULT_BLOG_TYPES = [
  'Art & Culture',
  'Books & Literature',
  'Business',
  'Career',
  'Crafts & DIY',
  'Education',
  'Entertainment',
  'Fashion',
  'Finance',
  'Food',
  'General',
  'Health & Wellness',
  'History',
  'Lifestyle',
  'News',
  'Other',
  'Parenting',
  'Personal Development',
  'Relationships',
  'Reviews',
  'Science',
  'Spirituality',
  'Sports',
  'Technology',
  'Travel'
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function validBlogId(id, res) {
  if (mongoose.isValidObjectId(id)) return true;
  res.status(400).json({ message: 'Invalid blog id' });
  return false;
}

function makeSlug(title, id) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'story';
  return `${base}-${id.toString()}`;
}

function parseScheduledAt(value, res, requireFuture = false) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    res.status(400).json({ message: 'Scheduled publication time must be a date string' });
    return false;
  }
  const scheduledAt = new Date(value);
  if (Number.isNaN(scheduledAt.getTime())) {
    res.status(400).json({ message: 'Scheduled publication time is invalid' });
    return false;
  }
  if (requireFuture && scheduledAt <= new Date()) {
    res.status(400).json({ message: 'Scheduled publication time must be in the future' });
    return false;
  }
  return scheduledAt;
}

function decodeOptionalToken(token) {
  if (!token) return null;
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'NotBeforeError' || error.name === 'JsonWebTokenError') return null;
    throw error;
  }
}

router.get('/', async (req, res, next) => {
  try {
    const { search = '', category = '', tag = '', page = '1', limit = '12', sort = 'latest' } = req.query;
    if ([search, category, tag, page, limit, sort].some(value => typeof value !== 'string')) {
      return res.status(400).json({ message: 'Invalid search, category, tag or pagination parameters' });
    }
    const pageNumber = Number(page);
    const pageSize = Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) {
      return res.status(400).json({ message: 'Page must be positive and page size must be between 1 and 50' });
    }
    if (!['latest', 'popular'].includes(sort)) return res.status(400).json({ message: 'Sort must be latest or popular' });
    if (search.length > 100 || category.length > 80 || tag.length > 30) return res.status(400).json({ message: 'Search, category or tag is too long' });
    const filter = { status: 'published', approvalStatus: 'approved' };
    if (category) filter.category = { $regex: `^${escapeRegex(category)}$`, $options: 'i' };
    if (tag) filter.tags = { $regex: `^${escapeRegex(tag)}$`, $options: 'i' };
    if (search) filter.$text = { $search: search };
    const sortOption = sort === 'popular'
      ? { isFeatured: -1, views: -1, publishedAt: -1 }
      : { isFeatured: -1, publishedAt: -1, createdAt: -1 };
    res.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    const [blogs, total] = await Promise.all([
      Blog.find(filter).populate('author', 'name username profileImage').sort(sortOption).skip((pageNumber - 1) * pageSize).limit(pageSize),
      Blog.countDocuments(filter)
    ]);
    res.json({ blogs, pagination: { page: pageNumber, pages: Math.ceil(total / pageSize), total } });
  } catch (error) { next(error); }
});

router.get('/mine', protect, authorize('author', 'admin'), async (req, res, next) => {
  try {
    const blogs = await Blog.find({ author: req.user._id }).sort({ updatedAt: -1 });
    const blogIds = blogs.map(blog => blog._id);
    const [totalLikes, totalComments] = await Promise.all([
      Like.countDocuments({ blog: { $in: blogIds } }),
      Comment.countDocuments({ blog: { $in: blogIds } })
    ]);
    const stats = {
      totalBlogs: blogs.length,
      publishedBlogs: blogs.filter(blog => blog.status === 'published' && blog.approvalStatus === 'approved').length,
      draftBlogs: blogs.filter(blog => blog.status === 'draft').length,
      pendingApproval: blogs.filter(blog => blog.status === 'published' && blog.approvalStatus === 'pending').length,
      scheduledBlogs: blogs.filter(blog => blog.status === 'scheduled' && blog.approvalStatus === 'approved').length,
      totalViews: blogs.reduce((sum, blog) => sum + blog.views, 0),
      totalLikes,
      totalComments
    };
    res.json({ blogs, stats });
  } catch (error) { next(error); }
});

router.get('/categories', async (req, res, next) => {
  try {
    const [managedCategories, publishedTypes] = await Promise.all([
      Category.find().sort({ name: 1 }).select('name description'),
      Blog.distinct('category', { status: 'published', approvalStatus: 'approved' })
    ]);
    const categoriesByName = new Map(
      DEFAULT_BLOG_TYPES.map(name => [name.toLowerCase(), { name, description: '' }])
    );
    for (const category of managedCategories) {
      categoriesByName.set(category.name.trim().toLowerCase(), category);
    }
    for (const type of publishedTypes) {
      if (typeof type !== 'string' || !type.trim()) continue;
      const name = type.trim();
      const key = name.toLowerCase();
      if (!categoriesByName.has(key)) categoriesByName.set(key, { name, description: '' });
    }
    const categories = [...categoriesByName.values()].sort((a, b) => a.name.localeCompare(b.name));
    res.set('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
    res.json({ categories });
  } catch (error) { next(error); }
});

router.get('/tags', async (req, res, next) => {
  try {
    const tags = await Blog.distinct('tags', { status: 'published', approvalStatus: 'approved' });
    const normalizedTags = [...new Set(tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    res.set('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
    res.json({ tags: normalizedTags });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const reference = req.params.id;
    const lookup = mongoose.isValidObjectId(reference)
      ? { _id: reference }
      : /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(reference) ? { slug: reference } : null;
    if (!lookup) return res.status(400).json({ message: 'Invalid blog id or slug' });
    const blog = await Blog.findOne({
      ...lookup,
      status: 'published',
      approvalStatus: 'approved'
    }).populate('author', 'name username profileImage bio');
    if (!blog) return res.status(404).json({ message: 'Blog not found' });
    const viewCookie = `tj_view_${blog._id}`;
    if (!req.cookies?.[viewCookie]) {
      await Blog.updateOne({ _id: blog._id }, { $inc: { views: 1 } });
      blog.views += 1;
      res.cookie(viewCookie, '1', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 30 * 60 * 1000
      });
    }
    res.set('Cache-Control', 'private, no-store');
    const decoded = decodeOptionalToken(req.cookies?.token);
    if (decoded?.id) {
      await ReadingHistory.findOneAndUpdate(
        { user: decoded.id, blog: blog._id },
        { $set: { user: decoded.id, blog: blog._id } },
        { upsert: true, new: true }
      );
    }
    res.json({ blog });
  } catch (error) { next(error); }
});

router.get('/:id/engagement', async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const blogId = req.params.id;
    const blog = await Blog.findOne({ _id: blogId, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Blog not found' });
    const [likeCount, commentCount] = await Promise.all([
      Like.countDocuments({ blog: blogId }),
      Comment.countDocuments({ blog: blogId, $or: [{ isApproved: true }, { isApproved: { $exists: false } }] })
    ]);
    let liked = false;
    let bookmarked = false;
    const decoded = decodeOptionalToken(req.cookies?.token);
    if (decoded?.id) {
      const [like, bookmark] = await Promise.all([
        Like.exists({ user: decoded.id, blog: blogId }),
        Bookmark.exists({ user: decoded.id, blog: blogId })
      ]);
      liked = Boolean(like);
      bookmarked = Boolean(bookmark);
    }
    res.json({ likeCount, commentCount, liked, bookmarked });
  } catch (error) { next(error); }
});

router.get('/:id/related', async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const blog = await Blog.findOne({ _id: req.params.id, status: 'published', approvalStatus: 'approved' }).select('category');
    if (!blog) return res.status(404).json({ message: 'Blog not found' });
    const blogs = await Blog.find({
      _id: { $ne: blog._id },
      category: blog.category,
      status: 'published',
      approvalStatus: 'approved'
    }).populate('author', 'name username profileImage').sort({ createdAt: -1 }).limit(3);
    res.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({ blogs });
  } catch (error) { next(error); }
});

router.post('/', protect, authorize('author', 'admin'), async (req, res, next) => {
  try {
    const { title, description, content, coverImage = '', coverImagePublicId = '', category = 'General', tags = [], status = 'draft', scheduledAt = null } = req.body || {};
    if (![title, description, content].every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ message: 'Title, description and content are required' });
    }
    if (!['draft', 'published'].includes(status)) return res.status(400).json({ message: 'Invalid blog status' });
    const parsedScheduledAt = parseScheduledAt(scheduledAt, res, status === 'published');
    if (parsedScheduledAt === false) return;
    if (typeof category !== 'string' || !category.trim() || category.trim().length > 80 ||
      typeof coverImage !== 'string' || coverImage.length > 2048 ||
      typeof coverImagePublicId !== 'string' || coverImagePublicId.length > 200) {
      return res.status(400).json({ message: 'Invalid category or cover image' });
    }
    const normalizedTags = typeof tags === 'string'
      ? tags.split(',').map(tag => tag.trim()).filter(Boolean)
      : tags;
    if (!Array.isArray(normalizedTags) || normalizedTags.length > 20 || normalizedTags.some(tag => typeof tag !== 'string' || tag.length > 30)) {
      return res.status(400).json({ message: 'Tags must be up to 20 strings, each no longer than 30 characters' });
    }
    const blogId = new mongoose.Types.ObjectId();
    const blog = await Blog.create({
      _id: blogId,
      title, description, content, coverImage, coverImagePublicId, category: category.trim(),
      tags: normalizedTags,
      slug: makeSlug(title, blogId),
      author: req.user._id,
      status,
      approvalStatus: 'pending',
      scheduledAt: parsedScheduledAt
    });
    if (status === 'published') {
      await createNotificationsForRole('admin', {
        type: 'story_submitted',
        title: 'Story submitted for review',
        message: `${req.user.name} submitted "${blog.title}" for approval.`,
        blog: blog._id
      });
    }
    res.status(201).json({ blog, message: status === 'published'
      ? (parsedScheduledAt ? 'Submitted for approval and scheduled' : 'Submitted for admin approval')
      : 'Draft saved' });
  } catch (error) { next(error); }
});

router.post('/bulk', protect, authorize('author', 'admin'), async (req, res, next) => {
  try {
    const { ids, action } = req.body || {};
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      ids.some(id => typeof id !== 'string' || !mongoose.isValidObjectId(id)) ||
      new Set(ids).size !== ids.length) {
      return res.status(400).json({ message: 'Select between 1 and 100 unique valid stories' });
    }
    if (!['submit', 'delete'].includes(action)) return res.status(400).json({ message: 'Action must be submit or delete' });
    const blogs = await Blog.find({ _id: { $in: ids }, author: req.user._id }).select('_id title status approvalStatus scheduledAt');
    if (blogs.length !== ids.length) return res.status(403).json({ message: 'You can only manage your own stories' });
    if (action === 'submit') {
      if (blogs.some(blog => blog.scheduledAt && blog.scheduledAt <= new Date())) {
        return res.status(400).json({ message: 'Update past scheduled times before submitting stories' });
      }
      const submittedBlogs = blogs.filter(blog => blog.status !== 'published' || blog.approvalStatus !== 'pending');
      await Blog.updateMany(
        { _id: { $in: ids }, author: req.user._id },
        { $set: { status: 'published', approvalStatus: 'pending', publishedAt: null, isFeatured: false } }
      );
      if (submittedBlogs.length) {
        await createNotificationsForRole('admin', submittedBlogs.map(blog => ({
          type: 'story_submitted',
          title: 'Story submitted for review',
          message: `${req.user.name} submitted "${blog.title}" for approval.`,
          blog: blog._id
        })));
      }
      return res.json({ message: `${ids.length} stories submitted for admin approval`, count: ids.length });
    }
    await Promise.all([
      Blog.deleteMany({ _id: { $in: ids }, author: req.user._id }),
      Comment.deleteMany({ blog: { $in: ids } }),
      Like.deleteMany({ blog: { $in: ids } }),
      Bookmark.deleteMany({ blog: { $in: ids } }),
      ReadingHistory.deleteMany({ blog: { $in: ids } }),
      Notification.deleteMany({ blog: { $in: ids } })
    ]);
    res.json({ message: `${ids.length} stories deleted`, count: ids.length });
  } catch (error) { next(error); }
});

router.put('/:id', protect, async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const blog = await Blog.findById(req.params.id);
    if (!blog) return res.status(404).json({ message: 'Blog not found' });
    if (req.user.role !== 'admin' && blog.author.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You can only edit your own blog' });
    const wasPendingReview = blog.status === 'published' && blog.approvalStatus === 'pending';
    const allowedFields = ['title', 'description', 'content', 'coverImage', 'coverImagePublicId', 'category', 'tags', 'status', 'scheduledAt'];
    for (const field of allowedFields) {
      if (body[field] !== undefined && !['tags', 'scheduledAt'].includes(field) && typeof body[field] !== 'string') {
        return res.status(400).json({ message: `${field} must be a string` });
      }
    }
    if (body.status !== undefined && !['draft', 'published'].includes(body.status)) {
      return res.status(400).json({ message: 'Invalid blog status' });
    }
    const scheduleInput = body.scheduledAt !== undefined ? body.scheduledAt : blog.scheduledAt;
    const requireFutureSchedule = Boolean(scheduleInput) &&
      (body.status === 'published' || (blog.status === 'scheduled' && body.scheduledAt !== undefined));
    const parsedScheduledAt = body.scheduledAt === undefined
      ? blog.scheduledAt
      : parseScheduledAt(body.scheduledAt, res, requireFutureSchedule);
    if (parsedScheduledAt === false) return;
    if (blog.status === 'scheduled' && body.scheduledAt !== undefined &&
      !parsedScheduledAt && body.status === undefined) {
      return res.status(400).json({ message: 'Submit the story as a draft or for approval to remove its schedule' });
    }
    if (body.scheduledAt === undefined && requireFutureSchedule && parsedScheduledAt <= new Date()) {
      return res.status(400).json({ message: 'Scheduled publication time must be in the future' });
    }
    if (body.coverImagePublicId !== undefined && body.coverImagePublicId.length > 200) {
      return res.status(400).json({ message: 'Cloudinary public ID is too long' });
    }
    if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.length > 20 ||
      body.tags.some(tag => typeof tag !== 'string' || tag.length > 30))) {
      return res.status(400).json({ message: 'Tags must be up to 20 strings, each no longer than 30 characters' });
    }
    if (body.category !== undefined && (!body.category.trim() || body.category.trim().length > 80)) {
      return res.status(400).json({ message: 'Blog type must be between 1 and 80 characters' });
    }
    for (const field of allowedFields) {
      if (body[field] !== undefined && field !== 'scheduledAt') blog[field] = body[field];
    }
    if (body.scheduledAt !== undefined) blog.scheduledAt = parsedScheduledAt;
    if (blog.status === 'published' && req.user.role !== 'admin') {
      blog.approvalStatus = 'pending';
      blog.publishedAt = null;
    } else if (blog.status === 'draft') {
      blog.publishedAt = null;
      blog.isFeatured = false;
    } else if (blog.status === 'published' && blog.approvalStatus === 'approved' && !blog.publishedAt) {
      blog.publishedAt = new Date();
    }
    await blog.save();
    if (req.user.role !== 'admin' && blog.status === 'published' && !wasPendingReview) {
      await createNotificationsForRole('admin', {
        type: 'story_submitted',
        title: 'Story submitted for review',
        message: `${req.user.name} submitted "${blog.title}" for approval.`,
        blog: blog._id
      });
    }
    res.json({ blog, message: 'Blog updated' });
  } catch (error) { next(error); }
});

router.delete('/:id', protect, async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const blog = await Blog.findById(req.params.id);
    if (!blog) return res.status(404).json({ message: 'Blog not found' });
    if (req.user.role !== 'admin' && blog.author.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You can only delete your own blog' });
    await Promise.all([
      blog.deleteOne(),
      Comment.deleteMany({ blog: blog._id }),
      Like.deleteMany({ blog: blog._id }),
      Bookmark.deleteMany({ blog: blog._id }),
      ReadingHistory.deleteMany({ blog: blog._id }),
      Notification.deleteMany({ blog: blog._id })
    ]);
    res.json({ message: 'Blog deleted' });
  } catch (error) { next(error); }
});

router.post('/:id/like', protect, async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const blog = await Blog.findOne({ _id: req.params.id, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    await Like.updateOne({ user: req.user._id, blog: req.params.id }, { $setOnInsert: { user: req.user._id, blog: req.params.id } }, { upsert: true });
    res.json({ message: 'Blog liked', liked: true });
  } catch (error) {
    if (error.code === 11000) return res.json({ message: 'Blog liked', liked: true });
    next(error);
  }
});

router.delete('/:id/like', protect, async (req, res, next) => {
  if (!validBlogId(req.params.id, res)) return;
  await Like.deleteOne({ user: req.user._id, blog: req.params.id });
  res.json({ message: 'Like removed', liked: false });
});

router.post('/:id/bookmark', protect, async (req, res, next) => {
  if (!validBlogId(req.params.id, res)) return;
  try {
    const blog = await Blog.findOne({ _id: req.params.id, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    await Bookmark.updateOne({ user: req.user._id, blog: blog._id }, { $setOnInsert: { user: req.user._id, blog: blog._id } }, { upsert: true });
    res.json({ message: 'Blog bookmarked' });
  } catch (error) {
    if (error.code === 11000) return res.json({ message: 'Blog bookmarked' });
    next(error);
  }
});

router.delete('/:id/bookmark', protect, async (req, res, next) => {
  if (!validBlogId(req.params.id, res)) return;
  await Bookmark.deleteOne({ user: req.user._id, blog: req.params.id });
  res.json({ message: 'Bookmark removed' });
});

router.get('/:id/comments', async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const blog = await Blog.findOne({ _id: req.params.id, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    const comments = await Comment.find({
      blog: blog._id,
      $or: [{ isApproved: true }, { isApproved: { $exists: false } }]
    }).populate('user', 'name username profileImage').sort({ createdAt: -1 });
    res.json({ comments });
  } catch (error) { next(error); }
});

router.post('/:id/comments', protect, async (req, res, next) => {
  try {
    if (!validBlogId(req.params.id, res)) return;
    const body = req.body || {};
    if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1000) {
      return res.status(400).json({ message: 'Comment text must be between 1 and 1000 characters' });
    }
    const blog = await Blog.findOne({ _id: req.params.id, status: 'published', approvalStatus: 'approved' }).select('_id');
    if (!blog) return res.status(404).json({ message: 'Published blog not found' });
    let parentComment = null;
    if (body.parentComment) {
      if (!mongoose.isValidObjectId(body.parentComment)) return res.status(400).json({ message: 'Reply target is invalid' });
      const parent = await Comment.findOne({
        _id: body.parentComment,
        blog: blog._id,
        $or: [{ isApproved: true }, { isApproved: { $exists: false } }]
      }).select('_id');
      if (!parent) return res.status(400).json({ message: 'Reply target is invalid' });
      parentComment = parent._id;
    }
    const comment = await Comment.create({ blog: blog._id, user: req.user._id, text: body.text.trim(), parentComment });
    await comment.populate('user', 'name username profileImage');
    res.status(201).json({ comment });
  } catch (error) { next(error); }
});

router.get('/user/bookmarks', protect, async (req, res, next) => {
  try {
    const bookmarks = await Bookmark.find({ user: req.user._id }).populate({ path: 'blog', populate: { path: 'author', select: 'name username' } }).sort({ createdAt: -1 });
    res.json({ bookmarks: bookmarks.map(item => item.blog).filter(Boolean) });
  } catch (error) { next(error); }
});

module.exports = router;
