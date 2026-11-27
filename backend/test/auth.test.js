const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const User = require('../models/User');
const authRoutes = require('../routes/auth');

async function requestAuth(path, method, body, extraHeaders = {}) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual'
    });
    return {
      status: response.status,
      location: response.headers.get('location'),
      body: response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
    };
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('registration rejects non-string identity fields before database access', async () => {
  const response = await requestAuth('/register', 'POST', {
    name: 'Reader',
    username: { $ne: null },
    email: 'reader@example.test',
    password: 'StrongPass123',
    confirmPassword: 'StrongPass123',
    acceptedTerms: true
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.message, 'All fields are required');
});

test('public registration cannot request the admin role', async () => {
  const response = await requestAuth('/register', 'POST', {
    name: 'Reader',
    username: 'reader123',
    email: 'reader@example.test',
    password: 'StrongPass123',
    confirmPassword: 'StrongPass123',
    role: 'admin',
    acceptedTerms: true
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.message, 'Invalid role');
});

test('registration succeeds without SMTP email configuration', async () => {
  const keys = ['EMAIL_HOST', 'EMAIL_USER', 'EMAIL_PASSWORD'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  keys.forEach(key => delete process.env[key]);
  User.findOne = async () => null;
  User.create = async data => ({
    _id: '012345678901234567890123',
    name: data.name,
    role: data.role
  });
  try {
    const response = await requestAuth('/register', 'POST', {
      name: 'Reader',
      username: 'reader123',
      email: 'reader@example.test',
      password: 'StrongPass123',
      confirmPassword: 'StrongPass123',
      acceptedTerms: true
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.message, 'Registration successful. You can now sign in.');
    assert.equal(response.body.user.name, 'Reader');
  } finally {
    keys.forEach(key => {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test('legacy account with an unverified flag can still sign in', async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindOne = User.findOne;
  process.env.JWT_SECRET = 'test-secret-without-email-verification';
  User.findOne = () => ({
    select: async () => ({
      _id: '012345678901234567890124',
      name: 'Legacy Reader',
      username: 'legacy_reader',
      role: 'reader',
      accountStatus: 'active',
      sessionVersion: 0,
      emailVerified: false,
      comparePassword: async () => true
    })
  });
  try {
    const response = await requestAuth('/login', 'POST', {
      identifier: 'reader@example.test',
      password: 'StrongPass123'
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.message, 'Login successful');
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    User.findOne = originalFindOne;
  }
});

test('logout-all requires an authenticated session', async () => {
  const response = await requestAuth('/logout-all', 'POST', {});
  assert.equal(response.status, 401);
});

test('current session endpoint returns an anonymous user without an error', async () => {
  const response = await requestAuth('/me', 'GET');
  assert.equal(response.status, 200);
  assert.equal(response.body.user, null);
});

test('Google sign-in reports missing OAuth configuration without calling Google', async () => {
  const keys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  keys.forEach(key => delete process.env[key]);
  try {
    const response = await requestAuth('/google', 'GET', undefined, { Referer: 'http://127.0.0.1:5174/login' });
    assert.equal(response.status, 302);
    const destination = new URL(response.location);
    assert.equal(destination.origin, 'http://127.0.0.1:5174');
    assert.equal(destination.searchParams.get('googleError'), 'not-configured');
  } finally {
    keys.forEach(key => {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  }
});

test('Google-only accounts cannot use password login without setting a password', async () => {
  const user = new User({
    name: 'Google Reader',
    username: 'google_reader',
    email: 'google@example.test',
    googleId: 'google-subject'
  });
  assert.equal(await user.comparePassword('any-password'), false);
});

test('forgot password reports missing SMTP configuration', async () => {
  const keys = ['EMAIL_HOST', 'EMAIL_USER', 'EMAIL_PASSWORD'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  keys.forEach(key => delete process.env[key]);
  try {
    const response = await requestAuth('/forgot-password', 'POST', { email: 'reader@example.test' });
    assert.equal(response.status, 503);
    assert.match(response.body.message, /not configured/i);
  } finally {
    keys.forEach(key => {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  }
});
