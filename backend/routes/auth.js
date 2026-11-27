const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { protect } = require('../middleware/auth');

const router = express.Router();

function googleOAuthConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CALLBACK_URL);
}

function googleOAuthClient() {
  return new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_CALLBACK_URL
  );
}

function configuredFrontendOrigin() {
  return new URL(process.env.CLIENT_URL || 'http://localhost:5173').origin;
}

function isAllowedFrontendOrigin(origin) {
  if (origin === configuredFrontendOrigin()) return true;
  return process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}

function resolveFrontendOrigin(req) {
  try {
    const refererOrigin = new URL(req.get('referer')).origin;
    if (isAllowedFrontendOrigin(refererOrigin)) return refererOrigin;
  } catch {
    return configuredFrontendOrigin();
  }
  return configuredFrontendOrigin();
}

function redirectToFrontend(res, path, query = {}, frontendOrigin = configuredFrontendOrigin()) {
  const destination = new URL(path, frontendOrigin);
  Object.entries(query).forEach(([key, value]) => destination.searchParams.set(key, value));
  return res.redirect(destination.toString());
}

function googleNonceCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth/google',
    maxAge: 10 * 60 * 1000
  };
}

function clearGoogleNonceCookie(res) {
  const options = googleNonceCookieOptions();
  delete options.maxAge;
  res.clearCookie('google_oauth_nonce', options);
}

async function createGoogleUsername(email) {
  const emailName = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  const base = emailName.length >= 3 ? emailName : `user_${emailName || 'account'}`;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const username = `${base.slice(0, 23)}_${crypto.randomBytes(3).toString('hex')}`;
    if (!await User.exists({ username })) return username;
  }
  throw new Error('Unable to create a unique username for this Google account');
}

function signToken(user, rememberMe) {
  return jwt.sign({ id: user._id, role: user.role, sessionVersion: user.sessionVersion || 0, rememberMe }, process.env.JWT_SECRET, { expiresIn: rememberMe ? '30d' : '1d' });
}

function setAuthCookie(res, token, rememberMe) {
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/',
    maxAge: (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000
  });
}

function clearAuthCookie(res) {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/'
  });
}

async function sendEmail(to, subject, text) {
  if (!process.env.EMAIL_HOST || !process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
    const error = new Error('Password reset email is not configured');
    error.status = 503;
    throw error;
  }
  const port = Number(process.env.EMAIL_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD }
  });
  await transporter.sendMail({ from: process.env.EMAIL_USER, to, subject, text });
}

router.post('/register', async (req, res, next) => {
  try {
    const { name, username, email, password, confirmPassword, role = 'reader', acceptedTerms } = req.body || {};
    if (![name, username, email, password, confirmPassword].every(value => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ message: 'All fields are required' });
    }
    if (name.length > 80 || username.length > 30 || email.length > 254 || !/^[a-z0-9_]{3,30}$/i.test(username)) {
      return res.status(400).json({ message: 'Name, username or email is invalid' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: 'Enter a valid email address' });
    if (password !== confirmPassword) return res.status(400).json({ message: 'Passwords do not match' });
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password) || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ message: 'Password must be 8+ characters with uppercase, lowercase and number (maximum 72 bytes)' });
    }
    if (!['reader', 'author'].includes(role)) return res.status(400).json({ message: 'Invalid role' });
    if (acceptedTerms !== true) return res.status(400).json({ message: 'Please accept the Terms and Conditions' });
    const exists = await User.findOne({ $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }] });
    if (exists) return res.status(409).json({ message: 'Email or username already exists' });
    const user = await User.create({
      name,
      username,
      email,
      password,
      role,
      acceptedTermsAt: new Date()
    });
    res.status(201).json({ message: 'Registration successful. You can now sign in.', user: { id: user._id, name: user.name, role: user.role } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Email or username already exists' });
    next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { identifier, password, selectedRole, rememberMe = false } = req.body || {};
    if (typeof identifier !== 'string' || typeof password !== 'string' || !identifier.trim() || !password) {
      return res.status(400).json({ message: 'Email/username and password are required' });
    }
    if (identifier.length > 254 || password.length > 128) return res.status(400).json({ message: 'Invalid login input' });
    const user = await User.findOne({ $or: [{ email: identifier.toLowerCase() }, { username: identifier.toLowerCase() }] }).select('+password');
    if (!user || !(await user.comparePassword(password))) return res.status(401).json({ message: 'Invalid email/username or password' });
    if (selectedRole && user.role !== selectedRole) {
      return res.status(403).json({ message: `This account is registered as ${user.role === 'author' ? 'an Author' : 'a Reader'}. Please select the correct login.` });
    }
    if (user.accountStatus !== 'active') {
      return res.status(403).json({ message: user.accountStatus === 'deactivated' ? 'Your account is deactivated' : 'Your account is blocked' });
    }
    const shouldRemember = rememberMe === true;
    setAuthCookie(res, signToken(user, shouldRemember), shouldRemember);
    res.json({ message: 'Login successful', user: { id: user._id, name: user.name, username: user.username, role: user.role, profileImage: user.profileImage } });
  } catch (error) { next(error); }
});

router.get('/google', (req, res, next) => {
  try {
    const frontendOrigin = resolveFrontendOrigin(req);
    if (!googleOAuthConfigured()) return redirectToFrontend(res, '/login', { googleError: 'not-configured' }, frontendOrigin);
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'login';
    const role = typeof req.query.role === 'string' ? req.query.role : 'reader';
    if (!['login', 'register'].includes(mode) ||
      !['reader', 'author', 'admin'].includes(role) ||
      (mode === 'register' && role === 'admin')) {
      return redirectToFrontend(res, mode === 'register' ? '/register' : '/login', { googleError: 'invalid-request' }, frontendOrigin);
    }
    if (mode === 'register' && req.query.termsAccepted !== 'true') {
      return redirectToFrontend(res, '/register', { googleError: 'terms-required' }, frontendOrigin);
    }
    const nonce = crypto.randomBytes(32).toString('hex');
    const state = jwt.sign({ nonce, mode, role, frontendOrigin }, process.env.JWT_SECRET, { expiresIn: '10m' });
    res.cookie('google_oauth_nonce', nonce, googleNonceCookieOptions());
    const authorizationUrl = googleOAuthClient().generateAuthUrl({
      access_type: 'online',
      nonce,
      prompt: 'select_account',
      scope: ['openid', 'email', 'profile'],
      state
    });
    return res.redirect(authorizationUrl);
  } catch (error) { return next(error); }
});

router.get('/google/callback', async (req, res, next) => {
  if (!googleOAuthConfigured()) {
    clearGoogleNonceCookie(res);
    return redirectToFrontend(res, '/login', { googleError: 'not-configured' });
  }
  if (typeof req.query.state !== 'string' ||
    typeof req.cookies?.google_oauth_nonce !== 'string' || !process.env.JWT_SECRET) {
    clearGoogleNonceCookie(res);
    return redirectToFrontend(res, '/login', { googleError: 'invalid-state' });
  }

  let state;
  try {
    state = jwt.verify(req.query.state, process.env.JWT_SECRET);
  } catch {
    clearGoogleNonceCookie(res);
    return redirectToFrontend(res, '/login', { googleError: 'invalid-state' });
  }
  const cookieNonce = Buffer.from(req.cookies.google_oauth_nonce);
  const stateNonce = Buffer.from(typeof state.nonce === 'string' ? state.nonce : '');
  if (cookieNonce.length !== stateNonce.length || !crypto.timingSafeEqual(cookieNonce, stateNonce) ||
    !['login', 'register'].includes(state.mode) ||
    !['reader', 'author', 'admin'].includes(state.role) ||
    typeof state.frontendOrigin !== 'string' || !isAllowedFrontendOrigin(state.frontendOrigin)) {
    clearGoogleNonceCookie(res);
    return redirectToFrontend(res, '/login', { googleError: 'invalid-state' });
  }
  clearGoogleNonceCookie(res);
  const redirect = (path, query) => redirectToFrontend(res, path, query, state.frontendOrigin);
  if (req.query.error) return redirect('/login', { googleError: 'cancelled' });
  if (typeof req.query.code !== 'string') return redirect('/login', { googleError: 'failed' });

  let googleProfile;
  try {
    const { tokens } = await googleOAuthClient().getToken(req.query.code);
    if (!tokens.id_token) return redirect('/login', { googleError: 'failed' });
    const ticket = await googleOAuthClient().verifyIdToken({
      idToken: tokens.id_token,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    googleProfile = ticket.getPayload();
  } catch {
    return redirect('/login', { googleError: 'failed' });
  }
  if (!googleProfile || googleProfile.nonce !== state.nonce || typeof googleProfile.sub !== 'string') {
    return redirect('/login', { googleError: 'failed' });
  }
  if (typeof googleProfile.email !== 'string' || googleProfile.email_verified !== true) {
    return redirect('/login', { googleError: 'unverified-email' });
  }

  try {
    const email = googleProfile.email.trim().toLowerCase();
    let user = await User.findOne({ googleId: googleProfile.sub });
    if (!user) {
      const emailOwner = await User.findOne({ email });
      if (emailOwner) return redirect('/login', { googleError: 'account-exists' });
      if (state.mode !== 'register') return redirect('/login', { googleError: 'account-not-found' });
      if (!['reader', 'author'].includes(state.role)) {
        return redirect('/register', { googleError: 'invalid-request' });
      }
      const fallbackName = email.split('@')[0];
      user = await User.create({
        name: (typeof googleProfile.name === 'string' && googleProfile.name.trim() ? googleProfile.name : fallbackName).slice(0, 80),
        username: await createGoogleUsername(email),
        email,
        googleId: googleProfile.sub,
        profileImage: typeof googleProfile.picture === 'string' ? googleProfile.picture : '',
        role: state.role,
        acceptedTermsAt: new Date()
      });
    }
    if (user.accountStatus !== 'active') {
      return redirect('/login', { googleError: 'inactive-account' });
    }
    if (user.role !== state.role) return redirect('/login', { googleError: 'role-mismatch' });
    setAuthCookie(res, signToken(user, false), false);
    return redirect('/auth/google/callback');
  } catch (error) {
    if (error.code === 11000) return redirect('/login', { googleError: 'account-exists' });
    return next(error);
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ message: 'Logged out successfully' });
});

router.post('/logout-all', protect, async (req, res, next) => {
  try {
    req.user.sessionVersion = (req.user.sessionVersion || 0) + 1;
    await req.user.save();
    clearAuthCookie(res);
    res.json({ message: 'Logged out from all devices' });
  } catch (error) { next(error); }
});

router.delete('/account', protect, async (req, res, next) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = await User.findById(req.user._id).select('+password');
    if (!user) return res.status(404).json({ message: 'Account not found' });
    if (user.password && !password) return res.status(400).json({ message: 'Password is required to deactivate your account' });
    if (user.password && !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Password is incorrect' });
    }
    user.accountStatus = 'deactivated';
    user.deactivatedAt = new Date();
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    await user.save();
    clearAuthCookie(res);
    res.json({ message: 'Account deactivated. Contact an administrator if you need it restored.' });
  } catch (error) { next(error); }
});

router.get('/me', async (req, res, next) => {
  const token = req.cookies?.token || (req.headers.authorization?.startsWith('Bearer ') && req.headers.authorization.split(' ')[1]);
  if (!token) return res.json({ user: null });
  if (!process.env.JWT_SECRET) return next(new Error('JWT_SECRET is required'));

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('+password');
    if (!user || user.accountStatus !== 'active' || (decoded.sessionVersion || 0) !== (user.sessionVersion || 0)) {
      clearAuthCookie(res);
      return res.json({ user: null });
    }
    return res.json({ user: { id: user._id, name: user.name, username: user.username, email: user.email, role: user.role, profileImage: user.profileImage, hasPassword: Boolean(user.password) } });
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'NotBeforeError' || error.name === 'JsonWebTokenError') {
      clearAuthCookie(res);
      return res.json({ user: null });
    }
    return next(error);
  }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    if (!process.env.EMAIL_HOST || !process.env.EMAIL_USER || !process.env.EMAIL_PASSWORD) {
      return res.status(503).json({ message: 'Password reset email is not configured on the server' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const user = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? await User.findOne({ email }) : null;
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      user.resetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
      user.resetTokenExpires = new Date(Date.now() + 30 * 60 * 1000);
      const resetLink = new URL('/reset-password', resolveFrontendOrigin(req));
      resetLink.searchParams.set('token', token);
      await user.save();
      await sendEmail(user.email, 'Reset your The Thought Journal password',
        `Reset password: ${resetLink.toString()}`);
    }
    res.json({ message: 'If that email is registered, a password reset link has been sent' });
  } catch (error) { next(error); }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password, confirmPassword } = req.body || {};
    if (typeof token !== 'string' || typeof password !== 'string' || password !== confirmPassword) {
      return res.status(400).json({ message: 'Valid token and matching passwords are required' });
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password) || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ message: 'Password must be 8+ characters with uppercase, lowercase and number (maximum 72 bytes)' });
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetTokenHash: tokenHash,
      resetTokenExpires: { $gt: new Date() }
    }).select('+resetTokenHash +resetTokenExpires');
    if (!user) return res.status(400).json({ message: 'Reset token is invalid or expired' });
    user.password = password;
    user.resetTokenHash = undefined;
    user.resetTokenExpires = undefined;
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    await user.save();
    res.json({ message: 'Password reset successful' });
  } catch (error) { next(error); }
});

router.post('/change-password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if ((currentPassword !== undefined && typeof currentPassword !== 'string') ||
      typeof newPassword !== 'string' || newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'Matching new passwords are required' });
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(newPassword) || Buffer.byteLength(newPassword, 'utf8') > 72) {
      return res.status(400).json({ message: 'Password must be 8+ characters with uppercase, lowercase and number (maximum 72 bytes)' });
    }
    const user = await User.findById(req.user._id).select('+password');
    if (!user) return res.status(404).json({ message: 'Account not found' });
    if (user.password && (!currentPassword || !(await user.comparePassword(currentPassword)))) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }
    user.password = newPassword;
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    await user.save();
    const rememberMe = req.auth?.rememberMe === true;
    setAuthCookie(res, signToken(user, rememberMe), rememberMe);
    res.json({ message: 'Password changed successfully' });
  } catch (error) { next(error); }
});

module.exports = router;
