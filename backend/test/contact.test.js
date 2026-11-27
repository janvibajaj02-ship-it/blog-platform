const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const contactRoutes = require('../routes/contact');

async function postContact(body) {
  const app = express();
  app.use(express.json());
  app.use('/api/contact', contactRoutes);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('contact endpoint requires every field', async () => {
  const response = await postContact({});
  assert.equal(response.status, 400);
  assert.equal(response.body.message, 'All fields are required');
});

test('contact endpoint rejects invalid email addresses before saving', async () => {
  const response = await postContact({
    name: 'Reader',
    email: 'not-an-email',
    subject: 'Question',
    message: 'Hello'
  });
  assert.equal(response.status, 400);
  assert.equal(response.body.message, 'Enter a valid email address');
});
