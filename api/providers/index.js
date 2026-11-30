const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;

  if (req.method === 'GET') {
    const { city, category, limit: limitQ, offset: offsetQ } = req.query;
    const limit = Math.min(parseInt(limitQ, 10) || 20, 50);
    const offset = Math.max(parseInt(offsetQ, 10) || 0, 0);

    try {
      const rows = await query`
        SELECT * FROM service_providers
        WHERE is_active = TRUE
          AND (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(category, 60) || null} IS NULL OR category = ${sanitizeText(category, 60)})
        ORDER BY rating_avg DESC, created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
      const countRows = await query`
        SELECT count(*)::int AS count FROM service_providers
        WHERE is_active = TRUE
          AND (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(category, 60) || null} IS NULL OR category = ${sanitizeText(category, 60)})
      `;
      const providers = await attachUsers(rows, 'user_id');
      return res.status(200).json({ providers, total: countRows[0]?.count ?? providers.length, page: Math.floor(offset / limit) + 1, limit });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { businessName, description, category, photos, phone, email, website, city } = req.body;
    if (!businessName || !category) return badRequest(res, 'businessName and category are required');
    if (phone && !isValidPhone(phone)) return badRequest(res, 'Enter a valid phone number');

    try {
      const existing = await query`
        SELECT id FROM service_providers WHERE user_id = ${user.id}
      `;
      if (existing.length) {
        return res.status(409).json({ error: 'You already have a service provider profile' });
      }

      const rows = await query`
        INSERT INTO service_providers (user_id, city, business_name, description, category, photos, phone, email, website)
        VALUES (
          ${user.id},
          ${sanitizeText(city, 100) || user.city || 'Bakersfield'},
          ${sanitizeText(businessName, 160)},
          ${sanitizeText(description, 2000)},
          ${sanitizeText(category, 60)},
          ${Array.isArray(photos) ? photos.filter(p => typeof p === 'string').slice(0, 8) : []},
          ${sanitizeText(phone, 40)},
          ${sanitizeText(email, 254)},
          ${sanitizeText(website, 300)}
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
