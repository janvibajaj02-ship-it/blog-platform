const express = require('express');
const Blog = require('../models/Blog');

const router = express.Router();

function xmlEscape(value) {
  return String(value).replace(/[<>&'"]/g, character => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    "'": '&apos;',
    '"': '&quot;'
  })[character]);
}

function getPublicSiteUrl(req) {
  if (process.env.PUBLIC_SITE_URL) return new URL(process.env.PUBLIC_SITE_URL).origin;
  const forwardedHost = req.get('x-forwarded-host');
  const host = forwardedHost || req.get('host');
  const protocol = req.get('x-forwarded-proto') || req.protocol;
  return new URL(`${protocol}://${host}`).origin;
}

router.get('/sitemap.xml', async (req, res, next) => {
  try {
    const siteUrl = getPublicSiteUrl(req);
    const filter = { status: 'published', approvalStatus: 'approved' };
    const [blogs, categories, tags] = await Promise.all([
      Blog.find(filter).select('slug updatedAt publishedAt').sort({ publishedAt: -1, updatedAt: -1 }),
      Blog.distinct('category', filter),
      Blog.distinct('tags', filter)
    ]);
    const staticPaths = ['', '/explore', '/about', '/terms'];
    const staticEntries = staticPaths.map(path => `<url><loc>${xmlEscape(`${siteUrl}${path}`)}</loc></url>`);
    const categoryEntries = [...new Set(categories.filter(value => typeof value === 'string' && value.trim()))]
      .map(category => `<url><loc>${xmlEscape(`${siteUrl}/categories/${encodeURIComponent(category)}`)}</loc></url>`);
    const tagEntries = [...new Set(tags.filter(value => typeof value === 'string' && value.trim()))]
      .map(tag => `<url><loc>${xmlEscape(`${siteUrl}/tags/${encodeURIComponent(tag)}`)}</loc></url>`);
    const storyEntries = blogs.map(blog => {
      const lastModified = blog.updatedAt || blog.publishedAt;
      const modifiedEntry = lastModified ? `<lastmod>${new Date(lastModified).toISOString()}</lastmod>` : '';
      return `<url><loc>${xmlEscape(`${siteUrl}/blog/${blog.slug}`)}</loc>${modifiedEntry}</url>`;
    });
    const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...staticEntries, ...categoryEntries, ...tagEntries, ...storyEntries].join('')}</urlset>`;
    res.set({
      'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      'Content-Type': 'application/xml; charset=utf-8'
    });
    res.send(xml);
  } catch (error) { next(error); }
});

router.get('/robots.txt', (req, res) => {
  const siteUrl = getPublicSiteUrl(req);
  res.set({
    'Cache-Control': 'public, max-age=300, s-maxage=1800',
    'Content-Type': 'text/plain; charset=utf-8'
  });
  res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /profile\nDisallow: /author\nDisallow: /reader\nDisallow: /bookmarks\nDisallow: /reading-history\nSitemap: ${siteUrl}/sitemap.xml\n`);
});

module.exports = router;
