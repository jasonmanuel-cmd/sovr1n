const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;

  if (req.method === 'GET') {
    const { city, type, category, status } = req.query;
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    try {
      const rows = await query`
        SELECT * FROM listings
        WHERE is_active = TRUE
          AND (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(type, 20) || null} IS NULL OR type = ${sanitizeText(type, 20)})
          AND (${sanitizeText(category, 60) || null} IS NULL OR category = ${sanitizeText(category, 60)})
          AND (${sanitizeText(status, 20) || null} IS NULL OR status = ${sanitizeText(status, 20)})
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
      const countRows = await query`
        SELECT count(*)::int AS count FROM listings
        WHERE is_active = TRUE
          AND (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(type, 20) || null} IS NULL OR type = ${sanitizeText(type, 20)})
          AND (${sanitizeText(category, 60) || null} IS NULL OR category = ${sanitizeText(category, 60)})
          AND (${sanitizeText(status, 20) || null} IS NULL OR status = ${sanitizeText(status, 20)})
      `;
      const listings = await attachUsers(rows, 'user_id');
      return res.status(200).json({ listings, total: countRows[0]?.count ?? listings.length, page: Math.floor(offset / limit) + 1, limit });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { title, description, tags, price, photos, category, type } = req.body;
    if (!title || !category || !type) return badRequest(res, 'title, category, and type are required');
    if (!['market', 'service'].includes(type)) return badRequest(res, 'type must be market or service');

    try {
      const rows = await query`
        INSERT INTO listings (user_id, city, type, title, description, tags, price, photos, category)
        VALUES (
          ${user.id},
          ${user.city || 'Bakersfield'},
          ${type},
          ${sanitizeText(title, 120)},
          ${sanitizeText(description, 2000)},
          ${Array.isArray(tags) ? tags.map(t => sanitizeText(t, 40)).filter(Boolean) : []},
          ${Number(price) || null},
          ${Array.isArray(photos) ? photos.filter(p => typeof p === 'string').slice(0, 8) : []},
          ${sanitizeText(category, 60)}
        )
        RETURNING *
      `;
      return res.status(201).json({ listing: rows[0] });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
