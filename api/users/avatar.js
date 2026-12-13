// /api/users/avatar
//   GET ?id=<user id>  -> the uploaded profile picture (image bytes)
//   PUT { image }      -> set your own picture (a data: URL, PNG/JPEG/WebP)
//   DELETE             -> remove your own picture
// The browser shrinks the photo before sending it, so a stored picture
// is small; the size cap below is a backstop.
const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, isUuid } = require('../../lib/security');
const { avatarUrl } = require('../../lib/people');

const MAX_BYTES = 300 * 1024;
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 300 : 10, scope: 'avatar-' + req.method })) return;

  try {
    if (req.method === 'GET') {
      const id = req.query?.id;
      if (!isUuid(id)) return notFound(res, 'No picture');
      const rows = await query`SELECT avatar_data FROM users WHERE id = ${id}`;
      const match = DATA_URL.exec(rows[0]?.avatar_data || '');
      if (!match) return notFound(res, 'No picture');
      res.setHeader('Content-Type', match[1]);
      // The URL carries a version (?v=), so a changed picture gets a new URL.
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).end(Buffer.from(match[2], 'base64'));
    }

    if (req.method !== 'PUT' && req.method !== 'DELETE') {
      return res.status(405).json({ error: 'Method not allowed' });
    }
    const user = await requireAuth(req, res);
    if (!user) return;

    if (req.method === 'DELETE') {
      const rows = await query`UPDATE users SET avatar_data = NULL WHERE id = ${user.id} RETURNING *`;
      return res.status(200).json({ avatarUrl: avatarUrl(rows[0]) });
    }

    const image = typeof req.body?.image === 'string' ? req.body.image.trim() : '';
    const match = DATA_URL.exec(image);
    if (!match) return badRequest(res, 'Upload a PNG, JPEG, or WebP image');
    if (Buffer.byteLength(match[2], 'base64') > MAX_BYTES) {
      return badRequest(res, 'That picture is too large (300 KB max after resizing)');
    }
    const rows = await query`UPDATE users SET avatar_data = ${image} WHERE id = ${user.id} RETURNING *`;
    return res.status(200).json({ avatarUrl: avatarUrl(rows[0]) });
  } catch (error) {
    console.error('[Avatar API]', error);
    return serverError(res);
  }
};
