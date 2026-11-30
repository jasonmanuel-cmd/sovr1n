const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;
  const { id } = req.query;

  if (req.method === 'GET') {
    try {
      const rows = await query`SELECT * FROM listings WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Listing not found');

      await query`UPDATE listings SET views = views + 1 WHERE id = ${id}`;
      const [listing] = await attachUsers([{ ...rows[0], views: (rows[0].views || 0) + 1 }], 'user_id');
      return res.status(200).json({ listing });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'PUT') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { title, description, tags, price, photos, category, is_active } = req.body;

    try {
      const existing = await query`SELECT user_id FROM listings WHERE id = ${id}`;
      if (!existing[0]) return notFound(res, 'Listing not found');
      if (existing[0].user_id !== user.id) return res.status(403).json({ error: 'Not your listing' });

      const rows = await query`
        UPDATE listings SET
          title = COALESCE(${title !== undefined ? sanitizeText(title, 120) : null}, title),
          description = COALESCE(${description !== undefined ? sanitizeText(description, 2000) : null}, description),
          tags = COALESCE(${Array.isArray(tags) ? tags.map(t => sanitizeText(t, 40)).filter(Boolean) : null}, tags),
          price = COALESCE(${price !== undefined && Number.isFinite(Number(price)) ? Number(price) : null}, price),
          photos = COALESCE(${Array.isArray(photos) ? photos.filter(p => typeof p === 'string').slice(0, 8) : null}, photos),
          category = COALESCE(${category !== undefined ? sanitizeText(category, 60) : null}, category),
          is_active = COALESCE(${typeof is_active === 'boolean' ? is_active : null}, is_active)
        WHERE id = ${id}
        RETURNING *
      `;
      return res.status(200).json({ listing: rows[0] });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'DELETE') {
    const user = await requireAuth(req, res);
    if (!user) return;

    try {
      const existing = await query`SELECT user_id FROM listings WHERE id = ${id}`;
      if (!existing[0]) return notFound(res, 'Listing not found');
      if (existing[0].user_id !== user.id) return res.status(403).json({ error: 'Not your listing' });

      await query`UPDATE listings SET is_active = FALSE WHERE id = ${id}`;
      return res.status(200).json({ message: 'Listing deleted' });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
