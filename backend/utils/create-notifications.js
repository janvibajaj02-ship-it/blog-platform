const User = require('../models/User');
const Follow = require('../models/Follow');
const Notification = require('../models/Notification');

async function createNotificationsForUsers(recipients, notifications) {
  if (!recipients.length) return [];

  const items = Array.isArray(notifications) ? notifications : [notifications];
  return Notification.insertMany(recipients.flatMap(user =>
    items.map(notification => ({ ...notification, recipient: user._id }))
  ));
}

async function createNotificationsForRole(role, notifications) {
  const recipients = await User.find({ role, accountStatus: 'active' }).select('_id');
  return createNotificationsForUsers(recipients, notifications);
}

async function createNotificationsForFollowers(author, notifications) {
  const follows = await Follow.find({ author }).select('follower');
  if (!follows.length) return [];

  const recipients = await User.find({
    _id: { $in: follows.map(follow => follow.follower) },
    role: 'reader',
    accountStatus: 'active'
  }).select('_id');
  return createNotificationsForUsers(recipients, notifications);
}

async function createNotificationForUser(recipient, notification) {
  return Notification.create({ ...notification, recipient });
}

module.exports = { createNotificationForUser, createNotificationsForRole, createNotificationsForFollowers };
