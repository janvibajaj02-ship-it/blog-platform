const Blog = require('../models/Blog');
const { createNotificationsForFollowers } = require('./create-notifications');

async function publishScheduledBlogs(now = new Date()) {
  const dueBlogs = await Blog.find({
    status: 'scheduled',
    approvalStatus: 'approved',
    scheduledAt: { $lte: now }
  }).select('_id title author');

  let publishedCount = 0;
  for (const dueBlog of dueBlogs) {
    const blog = await Blog.findOneAndUpdate(
      {
        _id: dueBlog._id,
        status: 'scheduled',
        approvalStatus: 'approved',
        scheduledAt: { $lte: now }
      },
      {
        $set: { status: 'published', publishedAt: now },
        $unset: { scheduledAt: 1 }
      },
      { new: true }
    );
    if (!blog) continue;

    await createNotificationsForFollowers(blog.author, {
      type: 'new_story',
      title: 'New story published',
      message: `"${blog.title}" is now available to read.`,
      blog: blog._id
    });
    publishedCount += 1;
  }
  return publishedCount;
}

function startScheduledPublishing() {
  const publishDueStories = async () => {
    try {
      const count = await publishScheduledBlogs();
      if (count) console.log(`Published ${count} scheduled stories`);
    } catch (error) {
      console.error('Scheduled publishing failed:', error);
    }
  };

  void publishDueStories();
  const timer = setInterval(publishDueStories, 30_000);
  timer.unref();
}

module.exports = { publishScheduledBlogs, startScheduledPublishing };
