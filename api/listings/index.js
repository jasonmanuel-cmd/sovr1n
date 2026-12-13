const { query, sql, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');
const { stringList, priceOrNull, listingDetails } = require('../../lib/values');
const { attachPosters } = require('../../lib/people');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'POST' ? 15 : 120 })) return;

  if (req.method === 'GET') {
    const city = sanitizeText(req.query.city, 100);
    const type = sanitizeText(req.query.type, 20);
    const category = sanitizeText(req.query.category, 100);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const where = [sql`is_active = TRUE`];
    if (city) where.push(sql`city = ${city}`);
    if (type) where.push(sql`type = ${type}`);
    if (category) where.push(sql`category = ${category}`);
    const filter = sql.join(where, ' AND ');

    try {
      const rows = await query`
        SELECT * FROM listings
        WHERE ${filter}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
      const counted = await query`SELECT count(*)::int AS count FROM listings WHERE ${filter}`;
      const listings = await attachPosters(await attachUsers(rows, 'user_id', ['full_name', 'avatar_url']), 'user_id');

      return res.status(200).json({ listings, total: counted[0].count, page, limit });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const body = req.body || {};
    const title = sanitizeText(body.title, 200);
    const type = body.type;

    if (!title || !type) {
      return badRequest(res, 'Title and type are required');
    }

    if (!['market', 'service'].includes(type)) {
      return badRequest(res, 'Type must be market or service');
    }

    try {
      const rows = await query`
        INSERT INTO listings (user_id, city, type, title, description, tags, price, photos, category, details)
        VALUES (
          ${user.id},
          ${sanitizeText(body.city, 100) || 'Bakersfield'},
          ${type},
          ${title},
          ${sanitizeText(body.description, 5000)},
          ${stringList(body.tags, 40, 30)},
          ${priceOrNull(body.price)},
          ${stringList(body.photos, 2000, 12)},
          ${sanitizeText(body.category, 100) || null},
          ${JSON.stringify(listingDetails(body.details))}::jsonb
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
