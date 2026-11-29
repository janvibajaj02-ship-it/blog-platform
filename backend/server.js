require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const mongoose = require('mongoose');

const authRoutes = require('./routes/auth');
const blogRoutes = require('./routes/blogs');
const adminRoutes = require('./routes/admin');
const userRoutes = require('./routes/users');
const uploadRoutes = require('./routes/uploads');
const commentRoutes = require('./routes/comments');
const contactRoutes = require('./routes/contact');
const bookmarkRoutes = require('./routes/bookmarks');
const seoRoutes = require('./routes/seo');
const notificationRoutes = require('./routes/notifications');
const User = require('./models/User');
const Comment = require('./models/Comment');
const { startScheduledPublishing } = require('./utils/publish-scheduled-blogs');

const app = express();

app.set('trust proxy', 1);
app.disable('etag');
app.use(helmet());
app.use(compression());
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const configuredClientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
app.use(cors({
  origin(origin, callback) {
    const isLocalDevelopmentOrigin = process.env.NODE_ENV !== 'production' &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || '');
    if (!origin || origin === configuredClientUrl || isLocalDevelopmentOrigin) {
      return callback(null, true);
    }
    return callback(new Error('Origin is not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
morgan.token('url', req => req.path === '/api/auth/google/callback' ? req.path : req.originalUrl);
app.use(morgan('dev'));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true }));

app.get('/api/health', (req, res) => res.json({ status: 'ok', name: 'The Thought Journal' }));
app.use('/api/auth', authRoutes);
app.use('/api/blogs', blogRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/users', userRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/seo', seoRoutes);
app.use('/', seoRoutes);

app.use((req, res) => res.status(404).json({ message: 'API route not found' }));
app.use((error, req, res, next) => {
  const validationError = error.name === 'ValidationError' || error.name === 'CastError';
  const status = error.status || error.statusCode || (validationError ? 400 : 600);
  if (status >= 500) console.error(error);
  res.status(status).json({ message: status < 500 ? error.message : 'Internal server error' });
});

async function seedAdmin() {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return;
  const existing = await User.findOne({ email: process.env.ADMIN_EMAIL.toLowerCase() });
  if (existing) return;
  await User.create({
    name: 'The Thought Journal Admin',
    username: 'admin',
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    role: 'admin'
  });
  console.log('Admin account initialized');
}

async function start() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(process.env.MONGODB_URI);
  const legacyComments = await Comment.updateMany(
    { isApproved: { $exists: false } },
    { $set: { isApproved: true, isRejected: false } }
  );
  if (legacyComments.modifiedCount) console.log(`Preserved ${legacyComments.modifiedCount} existing approved comments`);
  await seedAdmin();
  startScheduledPublishing();
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`The Thought Journal API running on port ${port}`));
}

start().catch(error => {
  console.error('Startup failed:', error.message);
  process.exit(1);
});
