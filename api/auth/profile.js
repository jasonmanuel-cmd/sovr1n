const { query, sql } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

const VALID_ROLES = ['customer', 'service_provider', 'driver', 'load_board'];
const VALID_VEHICLE_CLASSES = new Set(['car-pickup', 'hotshot', 'class-b', 'class-a']);

// The frontend (Auth.loadProfile / Marketplace.renderProfile) reads this
// object directly from the response root.
function profilePayload(data) {
  return {
    id: data.id,
    email: data.email,
    fullName: data.full_name || '',
    businessName: data.business_name || '',
    phone: data.phone || '',
    city: data.city || '',
    avatarUrl: data.avatar_url || null,
    roles: data.roles || [],
    isVerified: data.is_verified || false,
    vehicleClass: data.vehicle_class || null,
  };
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (!rateLimit(req, res, { limit: 30 })) return;
  const user = await requireAuth(req, res);
  if (!user) return;

  try {
    if (req.method === 'GET') {
      // requireAuth already loaded the current users row.
      if (req.query?.view === 'dashboard') {
        const [listings, loads, provider] = await Promise.all([
          query`
            SELECT id, type, title, description, price, is_active
            FROM listings WHERE user_id = ${user.id}
            ORDER BY created_at DESC
          `,
          query`
            SELECT id, title, offered_price, status
            FROM loads WHERE poster_id = ${user.id}
            ORDER BY created_at DESC
          `,
          query`
            SELECT business_name, rating_avg, rating_count
            FROM service_providers WHERE user_id = ${user.id}
            ORDER BY created_at DESC LIMIT 1
          `,
        ]);
        return res.status(200).json({
          ...profilePayload(user),
          createdAt: user.created_at,
          listings,
          loads,
          business: provider[0] || null,
        });
      }

      return res.status(200).json({ ...profilePayload(user), createdAt: user.created_at });
    }

    if (req.method === 'PUT') {
      const { fullName, businessName, phone, city, avatarUrl, addRole, vehicleClass } = req.body || {};

      if (addRole !== undefined && !VALID_ROLES.includes(addRole)) {
        return badRequest(res, `Role must be one of: ${VALID_ROLES.join(', ')}`);
      }
      if (phone !== undefined && phone && !isValidPhone(phone)) {
        return badRequest(res, 'Enter a valid phone number');
      }
      if (vehicleClass !== undefined && vehicleClass && !VALID_VEHICLE_CLASSES.has(vehicleClass)) {
        return badRequest(res, "Invalid driver's class");
      }

      const updates = [];
      if (fullName !== undefined) updates.push(sql`full_name = ${sanitizeText(fullName, 120)}`);
      if (businessName !== undefined) updates.push(sql`business_name = ${sanitizeText(businessName, 120) || null}`);
      if (phone !== undefined) updates.push(sql`phone = ${sanitizeText(phone, 40) || null}`);
      // city is required on the row; an empty value leaves it as it is.
      if (city !== undefined && sanitizeText(city, 100)) updates.push(sql`city = ${sanitizeText(city, 100)}`);
      if (avatarUrl !== undefined) updates.push(sql`avatar_url = ${sanitizeText(avatarUrl, 500) || null}`);
      if (vehicleClass !== undefined) updates.push(sql`vehicle_class = ${sanitizeText(vehicleClass, 20) || null}`);
      if (addRole !== undefined) {
        // Append inside the statement so two requests cannot overwrite each other.
        updates.push(sql`roles = CASE
          WHEN ${addRole}::text = ANY(COALESCE(roles, '{}'::text[])) THEN roles
          ELSE array_append(COALESCE(roles, '{}'::text[]), ${addRole}::text)
        END`);
      }

      const rows = updates.length
        ? await query`UPDATE users SET ${sql.join(updates)} WHERE id = ${user.id} RETURNING *`
        : await query`SELECT * FROM users WHERE id = ${user.id}`;

      if (!rows[0]) return serverError(res, 'Profile not found');

      return res.status(200).json(profilePayload(rows[0]));
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return serverError(res, err.message);
  }
};
