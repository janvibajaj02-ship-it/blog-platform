const express = require('express');
const User = require('../models/User');
const Bookmark = require('../models/Bookmark');
const ReadingHistory = require('../models/ReadingHistory');
const Follow = require('../models/Follow');
const { protect, authorize } = require('../middleware/auth');
const Blog = require('../models/Blog');

const router = express.Router();

router.get('/author/:username', async (req, res, next) => {
  try {
    const user = await User.findOne({
      username: String(req.params.username).toLowerCase(),
      role: 'author',
      accountStatus: 'active'
    }).select('name username profileImage bio createdAt');
    if (!user) return res.status(404).json({ message: 'Author not found' });
    const [blogs, followerCount] = await Promise.all([
      Blog.find({
        author: user._id,
        status: 'published',
        approvalStatus: 'approved'
      }).sort({ createdAt: -1 }).select('title slug description coverImage category tags views createdAt publishedAt isFeatured'),
      Follow.countDocuments({ author: user._id })
    ]);
    res.json({ author: user, blogs, followerCount });
  } catch (error) { next(error); }
});

router.use(protect);

router.get('/following', authorize('reader'), async (req, res, next) => {
  try {
    const follows = await Follow.find({ follower: req.user._id })
      .populate({ path: 'author', match: { role: 'author', accountStatus: 'active' }, select: 'name username profileImage bio' })
      .sort({ createdAt: -1 });
    res.json({ authors: follows.map(follow => follow.author).filter(Boolean) });
  } catch (error) { next(error); }
});

router.get('/author/:username/follow-status', authorize('reader'), async (req, res, next) => {
  try {
    const author = await User.findOne({
      username: String(req.params.username).toLowerCase(),
      role: 'author',
      accountStatus: 'active'
    }).select('_id');
    if (!author) return res.status(404).json({ message: 'Author not found' });
    const following = await Follow.exists({ follower: req.user._id, author: author._id });
    res.json({ following: Boolean(following) });
  } catch (error) { next(error); }
});

router.post('/author/:username/follow', authorize('reader'), async (req, res, next) => {
  try {
    const author = await User.findOne({
      username: String(req.params.username).toLowerCase(),
      role: 'author',
      accountStatus: 'active'
    }).select('_id');
    if (!author) return res.status(404).json({ message: 'Author not found' });
    try {
      await Follow.updateOne(
        { follower: req.user._id, author: author._id },
        { $setOnInsert: { follower: req.user._id, author: author._id } },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    res.json({ following: true });
  } catch (error) { next(error); }
});

router.delete('/author/:username/follow', authorize('reader'), async (req, res, next) => {
  try {
    const author = await User.findOne({
      username: String(req.params.username).toLowerCase(),
      role: 'author',
      accountStatus: 'active'
    }).select('_id');
    if (!author) return res.status(404).json({ message: 'Author not found' });
    await Follow.deleteOne({ follower: req.user._id, author: author._id });
    res.json({ following: false });
  } catch (error) { next(error); }
});

router.get('/profile', (req, res) => {
  res.json({ user: {
    id: req.user._id,
    name: req.user.name,
    username: req.user.username,
    email: req.user.email,
    role: req.user.role,
    profileImage: req.user.profileImage,
    profileImagePublicId: req.user.profileImagePublicId,
    bio: req.user.bio
  } });
});

router.put('/profile', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const allowed = ['name', 'username', 'bio', 'profileImage', 'profileImagePublicId'];
    for (const field of allowed) {
      if (body[field] !== undefined && typeof body[field] !== 'string') {
        return res.status(400).json({ message: `${field} must be a string` });
      }
    }
    allowed.forEach(field => {
      if (body[field] !== undefined) req.user[field] = body[field];
    });
    if (body.name !== undefined && !body.name.trim()) return res.status(400).json({ message: 'Name is required' });
    if (body.username !== undefined && !/^[a-z0-9_]{3,30}$/i.test(body.username.trim())) {
      return res.status(400).json({ message: 'Username must be 3-30 letters, numbers or underscores' });
    }
    if (body.bio?.length > 500) return res.status(400).json({ message: 'Bio cannot exceed 500 characters' });
    if (body.profileImage?.length > 2048) return res.status(400).json({ message: 'Profile image URL is too long' });
    if (body.profileImagePublicId?.length > 200) return res.status(400).json({ message: 'Profile image public ID is too long' });
    await req.user.save();
    res.json({ message: 'Profile updated', user: {
      id: req.user._id,
      name: req.user.name,
      username: req.user.username,
      role: req.user.role,
      profileImage: req.user.profileImage,
      profileImagePublicId: req.user.profileImagePublicId,
      bio: req.user.bio
    } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Username already exists' });
    next(error);
  }
});

router.get('/bookmarks', async (req, res, next) => {
  try {
    const bookmarks = await Bookmark.find({ user: req.user._id })
      .populate({ path: 'blog', populate: { path: 'author', select: 'name username' } })
      .sort({ createdAt: -1 });
    res.json({ bookmarks: bookmarks.map(item => item.blog).filter(Boolean) });
  } catch (error) { next(error); }
});

router.get('/reading-history', async (req, res, next) => {
  try {
    const history = await ReadingHistory.find({ user: req.user._id })
      .populate({ path: 'blog', populate: { path: 'author', select: 'name username' } })
      .sort({ updatedAt: -1 })
      .limit(50);
    res.json({ history: history.map(item => item.blog).filter(Boolean) });
  } catch (error) { next(error); }
});

module.exports = router;
