const { query, sql, attachUsers } = require('../../lib/db');
const { attachPosters } = require('../../lib/people');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');
const { stringList } = require('../../lib/values');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'POST' ? 15 : 60 })) return;

  if (req.method === 'GET') {
    const city = sanitizeText(req.query.city, 100);
    const category = sanitizeText(req.query.category, 100);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const where = [sql`is_active = TRUE`];
    if (city) where.push(sql`city = ${city}`);
    if (category) where.push(sql`category = ${category}`);
    const filter = sql.join(where, ' AND ');

    try {
      const rows = await query`
        SELECT * FROM service_providers
        WHERE ${filter}
        ORDER BY rating_avg DESC NULLS LAST, created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
      const counted = await query`SELECT count(*)::int AS count FROM service_providers WHERE ${filter}`;
      const providers = await attachPosters(await attachUsers(rows, 'user_id', ['full_name', 'avatar_url']), 'user_id');

      return res.status(200).json({ providers, total: counted[0].count, page, limit });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const body = req.body || {};
    const businessName = sanitizeText(body.businessName, 200);

    if (!businessName) return badRequest(res, 'Business name is required');

    try {
      const existing = await query`SELECT id FROM service_providers WHERE user_id = ${user.id} LIMIT 1`;

      if (existing[0]) {
        return res.status(409).json({ error: 'Already registered as a provider' });
      }

      const rows = await query`
        INSERT INTO service_providers (user_id, city, business_name, description, category, photos, phone, email, website)
        VALUES (
          ${user.id},
          ${sanitizeText(body.city, 100) || 'Bakersfield'},
          ${businessName},
          ${sanitizeText(body.description, 5000)},
          ${sanitizeText(body.category, 100) || null},
          ${stringList(body.photos, 2000, 12)},
          ${sanitizeText(body.phone, 40)},
          ${sanitizeText(body.email, 254) || user.email},
          ${sanitizeText(body.website, 500)}
        )
        RETURNING *
      `;

      return res.status(201).json({ provider: rows[0] });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
