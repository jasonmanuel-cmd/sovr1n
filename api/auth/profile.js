const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

const VALID_ROLES = ['customer', 'service_provider', 'driver', 'load_board'];

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;
  const user = await requireAuth(req, res);
  if (!user) return;

  if (req.method === 'GET') {
    try {
      const profile = {
        id: user.id,
        email: user.email,
        fullName: user.full_name || '',
        phone: user.phone || '',
        city: user.city || '',
        avatarUrl: user.avatar_url || null,
        roles: user.roles || [],
        createdAt: user.created_at,
      };

      if (req.query.view === 'dashboard') {
        const [listingRows, loadRows, businessRows] = await Promise.all([
          query`
            SELECT id, title, type, is_active, views, created_at
            FROM listings WHERE user_id = ${user.id}
            ORDER BY created_at DESC LIMIT 20
          `,
          query`
            SELECT id, title, cargo_tier, status, offered_price, pickup_address,
                   dropoff_address, created_at
            FROM loads WHERE poster_id = ${user.id}
            ORDER BY created_at DESC LIMIT 20
          `,
          query`
            SELECT id, business_name, category, rating_avg, rating_count,
                   subscription_status, is_active
            FROM service_providers WHERE user_id = ${user.id}
            LIMIT 1
          `,
        ]);
        profile.listings = listingRows;
        profile.loads = loadRows;
        profile.business = businessRows[0] || null;
      }

      return res.status(200).json({ profile });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'PUT') {
    const { fullName, phone, city, avatarUrl, addRole } = req.body || {};

    if (addRole !== undefined && !VALID_ROLES.includes(addRole)) {
      return badRequest(res, 'Invalid role');
    }
    if (phone !== undefined && phone && !isValidPhone(phone)) {
      return badRequest(res, 'Enter a valid phone number');
    }

    try {
      let roles = user.roles || [];
      if (addRole && !roles.includes(addRole)) {
        roles = [...roles, addRole];
      }

      const rows = await query`
        UPDATE users SET
          full_name = COALESCE(${fullName !== undefined ? sanitizeText(fullName, 120) : null}, full_name),
          phone = COALESCE(${phone !== undefined ? sanitizeText(phone, 40) : null}, phone),
          city = COALESCE(${city !== undefined ? sanitizeText(city, 100) : null}, city),
          avatar_url = COALESCE(${avatarUrl !== undefined ? sanitizeText(avatarUrl, 500) : null}, avatar_url),
          roles = ${roles}
        WHERE id = ${user.id}
        RETURNING id, full_name, phone, city, avatar_url, roles
      `;

      return res.status(200).json({
        id: rows[0].id,
        fullName: rows[0].full_name || '',
        phone: rows[0].phone || '',
        city: rows[0].city || '',
        avatarUrl: rows[0].avatar_url || null,
        roles: rows[0].roles || [],
      });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
