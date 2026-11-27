const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Blog = require('../models/Blog');
const seoRoutes = require('../routes/seo');

async function requestSeo(path) {
  const app = express();
  app.use('/api/seo', seoRoutes);
  app.use('/', seoRoutes);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: response.status, text: await response.text(), headers: response.headers };
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('sitemap lists public pages, tags, categories, and published stories', async () => {
  const originalSiteUrl = process.env.PUBLIC_SITE_URL;
  const originalFind = Blog.find;
  const originalDistinct = Blog.distinct;
  process.env.PUBLIC_SITE_URL = 'https://journal.example/';
  Blog.find = filter => {
    assert.deepEqual(filter, { status: 'published', approvalStatus: 'approved' });
    return {
      select() { return this; },
      sort: async () => [{
        slug: 'thoughtful-story-123',
        updatedAt: new Date('2026-11-27T00:00:00.000Z')
      }]
    };
  };
  Blog.distinct = async field => field === 'category' ? ['Education & Learning'] : ['life & work'];
  try {
    const response = await requestSeo('/api/seo/sitemap.xml');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/xml/);
    assert.match(response.headers.get('cache-control'), /s-maxage=3600/);
    assert.match(response.text, /https:\/\/journal\.example\/blog\/thoughtful-story-123/);
    assert.match(response.text, /categories\/Education%20%26%20Learning/);
    assert.match(response.text, /tags\/life%20%26%20work/);
  } finally {
    if (originalSiteUrl === undefined) delete process.env.PUBLIC_SITE_URL;
    else process.env.PUBLIC_SITE_URL = originalSiteUrl;
    Blog.find = originalFind;
    Blog.distinct = originalDistinct;
  }
});

test('robots endpoint advertises sitemap and blocks private dashboards', async () => {
  const originalSiteUrl = process.env.PUBLIC_SITE_URL;
  process.env.PUBLIC_SITE_URL = 'https://journal.example';
  try {
    const response = await requestSeo('/robots.txt');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/plain/);
    assert.match(response.text, /Disallow: \/admin/);
    assert.match(response.text, /Sitemap: https:\/\/journal\.example\/sitemap\.xml/);
  } finally {
    if (originalSiteUrl === undefined) delete process.env.PUBLIC_SITE_URL;
    else process.env.PUBLIC_SITE_URL = originalSiteUrl;
  }
});
