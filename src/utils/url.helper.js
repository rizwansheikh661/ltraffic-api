'use strict';

const env = require('../config/env');
const crypto = require('crypto');

/** Build an absolute public URL for an API path. Always uses PUBLIC_BASE_URL. */
function absoluteUrl(pathname = '') {
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  const suffix = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${base}${suffix}`;
}

/**
 * Build a public URL for a stored file path. The DB stores relative paths
 * matching the PHP folder layout (e.g. 'admin/hsupload/foo.jpg', 'bulletin/img.png').
 * In production these are served by Apache/IIS from FILES_BASE_URL. In dev,
 * PUBLIC_BASE_URL is used and Node serves the same folder as a static fallback.
 *
 * Absolute inputs (http/https) are returned unchanged.
 * Null/empty inputs return null.
 */
function fileUrl(relativePath) {
  if (relativePath == null || relativePath === '') return null;
  const raw = String(relativePath).trim();
  if (/^https?:\/\//i.test(raw)) return raw;

  const base = (env.FILES_BASE_URL || env.PUBLIC_BASE_URL).replace(/\/+$/, '');
  const clean = raw.replace(/^\/+/, '');
  const encoded = clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${base}/${encoded}`;
}

/** Build the legacy PHP-generated PDF report URL for an entity. */
function pdfUrl(endpoint, id) {
  if (id == null || id === '') return null;
  const type = String(endpoint).replace(/\.php$/i, '');
  const expires = Math.floor(Date.now() / 1000) + 15 * 60;
  const payload = `${type}:${id}:${expires}`;
  const signature = crypto.createHmac('sha256', env.JWT_SECRET).update(payload).digest('base64url');
  return absoluteUrl(`${env.API_PREFIX}/reports/${encodeURIComponent(type)}/${encodeURIComponent(id)}.pdf?expires=${expires}&signature=${signature}`);
}

module.exports = { absoluteUrl, fileUrl, pdfUrl };
