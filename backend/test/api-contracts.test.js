const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const Blog = require('../models/Blog');
const Comment = require('../models/Comment');
const Category = require('../models/Category');
const User = require('../models/User');
const Follow = require('../models/Follow');
const Notification = require('../models/Notification');
const blogRoutes = require('../routes/blogs');
const bookmarkRoutes = require('../routes/bookmarks');
const commentRoutes = require('../routes/comments');
const adminRoutes = require('../routes/admin');
const userRoutes = require('../routes/users');
const uploadRoutes = require('../routes/uploads');
const notificationRoutes = require('../routes/notifications');
const { publishScheduledBlogs } = require('../utils/publish-scheduled-blogs');

async function requestApi(path, method = 'GET', body, extraHeaders = {}) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/blogs', blogRoutes);
  app.use('/api/bookmarks', bookmarkRoutes);
  app.use('/api/comments', commentRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use((error, req, res, next) => res.status(500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json(), setCookie: response.headers.get('set-cookie') };
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('public blog listing rejects invalid pagination before database access', async () => {
  const response = await requestApi('/api/blogs?limit=1000');
  assert.equal(response.status, 400);
});

test('blog type suggestions include distinct types from published stories', async () => {
  const originalFind = Category.find;
  const originalDistinct = Blog.distinct;
  let publishedFilter;
  Category.find = () => ({
    sort() { return this; },
    select: async () => [{ _id: 'managed-id', name: 'Travel', description: 'Travel stories' }]
  });
  Blog.distinct = async (field, filter) => {
    assert.equal(field, 'category');
    publishedFilter = filter;
    return ['Technology', ' travel ', '', null];
  };
  try {
    const response = await requestApi('/api/blogs/categories');
    assert.equal(response.status, 200);
    const names = response.body.categories.map(category => category.name);
    assert.ok(names.includes('Education'));
    assert.ok(names.includes('Technology'));
    assert.equal(names.filter(name => name === 'Travel').length, 1);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
    assert.deepEqual(publishedFilter, { status: 'published', approvalStatus: 'approved' });
  } finally {
    Category.find = originalFind;
    Blog.distinct = originalDistinct;
  }
});

test('public blog type filtering is case-insensitive', async () => {
  const originalFind = Blog.find;
  const originalCountDocuments = Blog.countDocuments;
  let appliedFilter;
  Blog.find = filter => {
    appliedFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      skip() { return this; },
      limit: async () => []
    };
  };
  Blog.countDocuments = async filter => {
    assert.equal(filter, appliedFilter);
    return 0;
  };
  try {
    const response = await requestApi('/api/blogs?category=travel');
    assert.equal(response.status, 200);
    assert.deepEqual(appliedFilter.category, { $regex: '^travel$', $options: 'i' });
  } finally {
    Blog.find = originalFind;
    Blog.countDocuments = originalCountDocuments;
  }
});

test('public tag filtering is case-insensitive and safely escaped', async () => {
  const originalFind = Blog.find;
  const originalCountDocuments = Blog.countDocuments;
  let appliedFilter;
  Blog.find = filter => {
    appliedFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      skip() { return this; },
      limit: async () => []
    };
  };
  Blog.countDocuments = async filter => {
    assert.equal(filter, appliedFilter);
    return 0;
  };
  try {
    const response = await requestApi('/api/blogs?tag=Travel.*');
    assert.equal(response.status, 200);
    assert.deepEqual(appliedFilter.tags, { $regex: '^Travel\\.\\*$', $options: 'i' });
  } finally {
    Blog.find = originalFind;
    Blog.countDocuments = originalCountDocuments;
  }
});

test('public story views increment once per short-lived browser cookie', async () => {
  const originalFindOne = Blog.findOne;
  const originalUpdateOne = Blog.updateOne;
  const story = { _id: '012345678901234567890123', views: 0 };
  let increments = 0;
  Blog.findOne = () => ({ populate: async () => story });
  Blog.updateOne = async () => {
    increments += 1;
    return {};
  };
  try {
    const first = await requestApi(`/api/blogs/${story._id}`);
    const cookie = first.setCookie.split(';')[0];
    const second = await requestApi(`/api/blogs/${story._id}`, 'GET', undefined, { Cookie: cookie });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(increments, 1);
    assert.equal(first.body.blog.views, 1);
    assert.equal(second.body.blog.views, 1);
  } finally {
    Blog.findOne = originalFindOne;
    Blog.updateOne = originalUpdateOne;
  }
});

test('public comments exclude unapproved comments but keep legacy comments visible', async () => {
  const originalBlogFindOne = Blog.findOne;
  const originalCommentFind = Comment.find;
  let appliedFilter;
  Blog.findOne = () => ({ select: async () => ({ _id: '012345678901234567890123' }) });
  Comment.find = filter => {
    appliedFilter = filter;
    return { populate() { return this; }, sort: async () => [] };
  };
  try {
    const response = await requestApi('/api/comments/012345678901234567890123');
    assert.equal(response.status, 200);
    assert.deepEqual(appliedFilter.$or, [
      { isApproved: true },
      { isApproved: { $exists: false } }
    ]);
  } finally {
    Blog.findOne = originalBlogFindOne;
    Comment.find = originalCommentFind;
  }
});

test('admin can explicitly reject a comment through moderation state', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const originalUpdate = Comment.findByIdAndUpdate;
  const secret = 'test-secret-for-comment-moderation';
  const adminId = '012345678901234567890124';
  const commentId = '012345678901234567890125';
  let appliedUpdate;
  const comment = { _id: commentId, populate() { return this; } };
  const query = {
    populate() { return this; },
    then(resolve, reject) { return Promise.resolve(comment).then(resolve, reject); }
  };
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({ _id: adminId, role: 'admin', accountStatus: 'active', sessionVersion: 0 });
  Comment.findByIdAndUpdate = (id, update) => {
    appliedUpdate = update;
    return query;
  };
  try {
    const token = jwt.sign({ id: adminId, sessionVersion: 0 }, secret);
    const response = await requestApi(`/api/admin/comments/${commentId}/approval`, 'PUT', { status: 'rejected' }, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(response.status, 200);
    assert.deepEqual(appliedUpdate, { isApproved: false, isRejected: true });
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalFindById;
    Comment.findByIdAndUpdate = originalUpdate;
  }
});

test('author story submission creates an admin review notification', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const originalFind = User.find;
  const originalCreate = Blog.create;
  const originalInsertMany = Notification.insertMany;
  const secret = 'test-secret-for-story-submission';
  const authorId = '012345678901234567890130';
  let inserted;
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: authorId,
    name: 'Test Author',
    role: 'author',
    accountStatus: 'active',
    sessionVersion: 0
  });
  User.find = () => ({ select: async () => [{ _id: '012345678901234567890131' }] });
  Blog.create = async blog => ({ ...blog });
  Notification.insertMany = async notifications => {
    inserted = notifications;
    return notifications;
  };
  try {
    const token = jwt.sign({ id: authorId, sessionVersion: 0 }, secret);
    const response = await requestApi('/api/blogs', 'POST', {
      title: 'A New Story',
      description: 'A story for readers',
      content: '# Story',
      category: 'General',
      status: 'published'
    }, { Authorization: `Bearer ${token}` });
    assert.equal(response.status, 201);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].type, 'story_submitted');
    assert.equal(inserted[0].title, 'Story submitted for review');
    assert.match(inserted[0].message, /Test Author submitted "A New Story"/);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalFindById;
    User.find = originalFind;
    Blog.create = originalCreate;
    Notification.insertMany = originalInsertMany;
  }
});

test('approving a story notifies its author and active followers only', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalUserFindById = User.findById;
  const originalUserFind = User.find;
  const originalFollowFind = Follow.find;
  const originalBlogFindById = Blog.findById;
  const originalNotificationCreate = Notification.create;
  const originalNotificationInsertMany = Notification.insertMany;
  const secret = 'test-secret-for-story-approval';
  const adminId = '012345678901234567890132';
  const authorId = '012345678901234567890133';
  const readerId = '012345678901234567890134';
  const inactiveReaderId = '012345678901234567890138';
  const blogId = '012345678901234567890135';
  const authorNotifications = [];
  const readerNotifications = [];
  const blog = {
    _id: blogId,
    title: 'Approved Story',
    slug: 'approved-story',
    author: authorId,
    status: 'published',
    approvalStatus: 'pending',
    async save() { this.saved = true; }
  };
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: adminId,
    name: 'Admin Reviewer',
    role: 'admin',
    accountStatus: 'active',
    sessionVersion: 0
  });
  Follow.find = filter => {
    assert.deepEqual(filter, { author: authorId });
    return { select: async () => [{ follower: readerId }, { follower: inactiveReaderId }] };
  };
  User.find = filter => {
    assert.deepEqual(filter, {
      _id: { $in: [readerId, inactiveReaderId] },
      role: 'reader',
      accountStatus: 'active'
    });
    return { select: async () => [{ _id: readerId }] };
  };
  Blog.findById = async () => blog;
  Notification.create = async notification => {
    authorNotifications.push(notification);
    return notification;
  };
  Notification.insertMany = async notifications => {
    readerNotifications.push(...notifications);
    return notifications;
  };
  try {
    const token = jwt.sign({ id: adminId, sessionVersion: 0 }, secret);
    const response = await requestApi(`/api/admin/blogs/${blogId}/approve`, 'PUT', {}, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(response.status, 200);
    assert.equal(blog.approvalStatus, 'approved');
    assert.equal(blog.saved, true);
    assert.equal(authorNotifications.length, 1);
    assert.equal(authorNotifications[0].recipient, authorId);
    assert.equal(authorNotifications[0].type, 'story_approved');
    assert.match(authorNotifications[0].message, /approved by Admin Reviewer, an admin/);
    assert.equal(readerNotifications.length, 1);
    assert.equal(readerNotifications[0].recipient, readerId);
    assert.equal(readerNotifications[0].type, 'new_story');
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalUserFindById;
    User.find = originalUserFind;
    Follow.find = originalFollowFind;
    Blog.findById = originalBlogFindById;
    Notification.create = originalNotificationCreate;
    Notification.insertMany = originalNotificationInsertMany;
  }
});

test('readers can follow and unfollow active authors', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalUserFindById = User.findById;
  const originalUserFindOne = User.findOne;
  const originalFollowUpdateOne = Follow.updateOne;
  const originalFollowExists = Follow.exists;
  const originalFollowDeleteOne = Follow.deleteOne;
  const secret = 'test-secret-for-author-follows';
  const readerId = '012345678901234567890139';
  const authorId = '012345678901234567890140';
  let role = 'reader';
  let following = false;
  let updateCount = 0;
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: readerId,
    role,
    accountStatus: 'active',
    sessionVersion: 0
  });
  User.findOne = filter => {
    assert.deepEqual(filter, { username: 'test_author', role: 'author', accountStatus: 'active' });
    return { select: async () => ({ _id: authorId }) };
  };
  Follow.updateOne = async (filter, update, options) => {
    assert.deepEqual(filter, { follower: readerId, author: authorId });
    assert.deepEqual(update, { $setOnInsert: { follower: readerId, author: authorId } });
    assert.equal(options.upsert, true);
    updateCount += 1;
    following = true;
  };
  Follow.exists = async filter => {
    assert.deepEqual(filter, { follower: readerId, author: authorId });
    return following ? { _id: '012345678901234567890141' } : null;
  };
  Follow.deleteOne = async filter => {
    assert.deepEqual(filter, { follower: readerId, author: authorId });
    following = false;
  };
  try {
    const token = jwt.sign({ id: readerId, sessionVersion: 0 }, secret);
    const headers = { Authorization: `Bearer ${token}` };
    const followed = await requestApi('/api/users/author/test_author/follow', 'POST', {}, headers);
    assert.equal(followed.status, 200);
    assert.deepEqual(followed.body, { following: true });

    const status = await requestApi('/api/users/author/test_author/follow-status', 'GET', undefined, headers);
    assert.equal(status.status, 200);
    assert.deepEqual(status.body, { following: true });

    role = 'author';
    const forbidden = await requestApi('/api/users/author/test_author/follow', 'POST', {}, headers);
    assert.equal(forbidden.status, 403);
    assert.equal(updateCount, 1);
    role = 'reader';

    const unfollowed = await requestApi('/api/users/author/test_author/follow', 'DELETE', undefined, headers);
    assert.equal(unfollowed.status, 200);
    assert.deepEqual(unfollowed.body, { following: false });
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalUserFindById;
    User.findOne = originalUserFindOne;
    Follow.updateOne = originalFollowUpdateOne;
    Follow.exists = originalFollowExists;
    Follow.deleteOne = originalFollowDeleteOne;
  }
});

test('scheduled submissions reject times that are not in the future', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalUserFindById = User.findById;
  const originalBlogCreate = Blog.create;
  const secret = 'test-secret-for-scheduled-submit';
  const authorId = '012345678901234567890142';
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: authorId,
    name: 'Test Author',
    role: 'author',
    accountStatus: 'active',
    sessionVersion: 0
  });
  Blog.create = async () => {
    throw new Error('Past scheduled time should be rejected before creating a story');
  };
  try {
    const token = jwt.sign({ id: authorId, sessionVersion: 0 }, secret);
    const response = await requestApi('/api/blogs', 'POST', {
      title: 'Scheduled Story',
      description: 'A story for later',
      content: '# Story',
      status: 'published',
      scheduledAt: '2020-01-01T00:00:00.000Z'
    }, { Authorization: `Bearer ${token}` });
    assert.equal(response.status, 400);
    assert.match(response.body.message, /future/);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalUserFindById;
    Blog.create = originalBlogCreate;
  }
});

test('admin approval leaves a future scheduled story private until its publish time', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalUserFindById = User.findById;
  const originalBlogFindById = Blog.findById;
  const originalNotificationCreate = Notification.create;
  const originalFollowFind = Follow.find;
  const secret = 'test-secret-for-scheduled-approval';
  const adminId = '012345678901234567890143';
  const authorId = '012345678901234567890144';
  const blogId = '012345678901234567890145';
  const notifications = [];
  const blog = {
    _id: blogId,
    title: 'Future Story',
    author: authorId,
    status: 'published',
    approvalStatus: 'pending',
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000),
    publishedAt: null,
    async save() { this.saved = true; }
  };
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: adminId,
    name: 'Admin Reviewer',
    role: 'admin',
    accountStatus: 'active',
    sessionVersion: 0
  });
  Blog.findById = async () => blog;
  Notification.create = async notification => {
    notifications.push(notification);
    return notification;
  };
  Follow.find = () => {
    throw new Error('Followers must not be notified before publication');
  };
  try {
    const token = jwt.sign({ id: adminId, sessionVersion: 0 }, secret);
    const response = await requestApi(`/api/admin/blogs/${blogId}/approve`, 'PUT', {}, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(response.status, 200);
    assert.equal(blog.status, 'scheduled');
    assert.equal(blog.approvalStatus, 'approved');
    assert.equal(blog.publishedAt, null);
    assert.equal(response.body.message, 'Blog approved and scheduled');
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].message, /scheduled for publication/);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalUserFindById;
    Blog.findById = originalBlogFindById;
    Notification.create = originalNotificationCreate;
    Follow.find = originalFollowFind;
  }
});

test('scheduled publisher publishes due approved stories once and alerts followers', async () => {
  const originalBlogFind = Blog.find;
  const originalBlogFindOneAndUpdate = Blog.findOneAndUpdate;
  const originalFollowFind = Follow.find;
  const originalUserFind = User.find;
  const originalNotificationInsertMany = Notification.insertMany;
  const now = new Date('2026-11-28T12:00:00.000Z');
  const authorId = '012345678901234567890146';
  const readerId = '012345678901234567890147';
  const blogId = '012345678901234567890148';
  let scheduled = true;
  let publishedAt;
  let insertedNotifications = [];
  Blog.find = filter => {
    assert.equal(filter.status, 'scheduled');
    assert.equal(filter.approvalStatus, 'approved');
    assert.equal(filter.scheduledAt.$lte, now);
    return { select: async () => scheduled ? [{ _id: blogId, title: 'Due Story', author: authorId }] : [] };
  };
  Blog.findOneAndUpdate = async (filter, update, options) => {
    assert.deepEqual(filter, {
      _id: blogId,
      status: 'scheduled',
      approvalStatus: 'approved',
      scheduledAt: { $lte: now }
    });
    assert.deepEqual(update, {
      $set: { status: 'published', publishedAt: now },
      $unset: { scheduledAt: 1 }
    });
    assert.equal(options.new, true);
    if (!scheduled) return null;
    scheduled = false;
    publishedAt = update.$set.publishedAt;
    return { _id: blogId, title: 'Due Story', author: authorId };
  };
  Follow.find = filter => {
    assert.deepEqual(filter, { author: authorId });
    return { select: async () => [{ follower: readerId }] };
  };
  User.find = filter => {
    assert.deepEqual(filter, {
      _id: { $in: [readerId] },
      role: 'reader',
      accountStatus: 'active'
    });
    return { select: async () => [{ _id: readerId }] };
  };
  Notification.insertMany = async notifications => {
    insertedNotifications = notifications;
    return notifications;
  };
  try {
    assert.equal(await publishScheduledBlogs(now), 1);
    assert.equal(publishedAt, now);
    assert.equal(insertedNotifications.length, 1);
    assert.equal(insertedNotifications[0].recipient, readerId);
    assert.equal(insertedNotifications[0].type, 'new_story');
    assert.equal(await publishScheduledBlogs(now), 0);
    assert.equal(insertedNotifications.length, 1);
  } finally {
    Blog.find = originalBlogFind;
    Blog.findOneAndUpdate = originalBlogFindOneAndUpdate;
    Follow.find = originalFollowFind;
    User.find = originalUserFind;
    Notification.insertMany = originalNotificationInsertMany;
  }
});

test('notification inbox only returns records belonging to the signed-in user', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalUserFindById = User.findById;
  const originalNotificationFind = Notification.find;
  const originalCountDocuments = Notification.countDocuments;
  const secret = 'test-secret-for-notification-inbox';
  const readerId = '012345678901234567890136';
  const notification = { _id: '012345678901234567890137', recipient: readerId, title: 'New story', isRead: false };
  let listFilter;
  let unreadFilter;
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: readerId,
    role: 'reader',
    accountStatus: 'active',
    sessionVersion: 0
  });
  Notification.find = filter => {
    listFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      limit: async () => [notification]
    };
  };
  Notification.countDocuments = async filter => {
    unreadFilter = filter;
    return 1;
  };
  try {
    const token = jwt.sign({ id: readerId, sessionVersion: 0 }, secret);
    const response = await requestApi('/api/notifications', 'GET', undefined, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(response.status, 200);
    assert.deepEqual(listFilter, { recipient: readerId });
    assert.deepEqual(unreadFilter, { recipient: readerId, isRead: false });
    assert.equal(response.body.unreadCount, 1);
    assert.equal(response.body.notifications[0]._id, notification._id);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalUserFindById;
    Notification.find = originalNotificationFind;
    Notification.countDocuments = originalCountDocuments;
  }
});

test('public comment lookup rejects malformed blog ids', async () => {
  const response = await requestApi('/api/comments/not-an-object-id');
  assert.equal(response.status, 400);
  assert.equal(response.body.message, 'Invalid blog id');
});

test('bookmarks require an authenticated user', async () => {
  const response = await requestApi('/api/bookmarks');
  assert.equal(response.status, 401);
});

test('reader and author data endpoints require an authenticated user', async () => {
  const [blogs, profile, comments, upload] = await Promise.all([
    requestApi('/api/blogs/mine'),
    requestApi('/api/users/profile'),
    requestApi('/api/comments', 'POST', { blogId: '012345678901234567890123', text: 'Hello' }),
    requestApi('/api/uploads', 'POST')
  ]);
  assert.equal(blogs.status, 401);
  assert.equal(profile.status, 401);
  assert.equal(comments.status, 401);
  assert.equal(upload.status, 401);
});

test('legacy account with an unverified flag can access protected endpoints', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const secret = 'test-secret-for-email-verification';
  const readerId = '012345678901234567890126';
  process.env.JWT_SECRET = secret;
  User.findById = async () => ({
    _id: readerId,
    role: 'reader',
    accountStatus: 'active',
    sessionVersion: 0,
    emailVerified: false
  });
  try {
    const token = jwt.sign({ id: readerId, sessionVersion: 0 }, secret);
    const response = await requestApi('/api/bookmarks/invalid', 'DELETE', undefined, {
      Authorization: `Bearer ${token}`
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.message, 'Invalid blog id');
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findById = originalFindById;
  }
});

test('admin endpoints require administrator authentication', async () => {
  const response = await requestApi('/api/admin/dashboard');
  assert.equal(response.status, 401);
});

test('public engagement and related-story endpoints reject malformed ids', async () => {
  const engagement = await requestApi('/api/blogs/invalid/engagement');
  const related = await requestApi('/api/blogs/invalid/related');
  assert.equal(engagement.status, 400);
  assert.equal(related.status, 400);
});

