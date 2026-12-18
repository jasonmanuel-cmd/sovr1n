const { query, sql } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');
const { isProfane } = require('../../lib/profanity');
const { upcomingEvents } = require('../../lib/events');
const { DISPLAY_AS, USERNAME_PATTERN, displayName, avatarUrl } = require('../../lib/people');
const { cleanContact } = require('../../lib/contact');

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
    username: data.username || '',
    displayAs: data.display_as || 'name',
    displayName: displayName(data),
    bio: data.bio || '',
    contact: data.contact || {},
    avatarUrl: avatarUrl(data),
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
        const [listings, loads, provider, equipment, events] = await Promise.all([
          query`
            SELECT id, type, title, description, price, is_active, details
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
          query`
            SELECT id, vehicle_class, equipment_type, capacity, description, is_active
            FROM equipment WHERE owner_id = ${user.id} AND is_active = TRUE
            ORDER BY created_at DESC
          `,
          upcomingEvents({ userId: user.id, limit: 50 }),
        ]);
        return res.status(200).json({
          ...profilePayload(user),
          createdAt: user.created_at,
          listings,
          loads,
          business: provider[0] || null,
          equipment,
          events,
        });
      }

      return res.status(200).json({ ...profilePayload(user), createdAt: user.created_at });
    }

    if (req.method === 'PUT') {
      const { fullName, businessName, phone, city, avatarUrl, addRole, vehicleClass, username, displayAs, bio, contact } = req.body || {};
      let cleanedContact;
      if (contact !== undefined) {
        const result = cleanContact(contact);
        if (result.error) return badRequest(res, result.error);
        cleanedContact = result.contact;
      }
      const cleanUsername = username === undefined ? undefined : sanitizeText(username, 24);
      const cleanBusiness = businessName === undefined ? undefined : sanitizeText(businessName, 120);

      if (cleanUsername && !USERNAME_PATTERN.test(cleanUsername)) {
        return badRequest(res, 'Usernames are 3 to 24 letters, numbers, dots, dashes, or underscores');
      }
      if ((cleanUsername && isProfane(cleanUsername)) || (cleanBusiness && isProfane(cleanBusiness))) {
        return badRequest(res, 'Please choose a name without offensive words');
      }
      if (displayAs !== undefined && !DISPLAY_AS.has(displayAs)) {
        return badRequest(res, 'Choose how your name appears: name, business, or username');
      }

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
      if (cleanBusiness !== undefined) updates.push(sql`business_name = ${cleanBusiness || null}`);
      if (cleanUsername !== undefined) updates.push(sql`username = ${cleanUsername || null}`);
      if (displayAs !== undefined) updates.push(sql`display_as = ${displayAs}`);
      if (bio !== undefined) updates.push(sql`bio = ${sanitizeText(bio, 600) || null}`);
      if (cleanedContact !== undefined) updates.push(sql`contact = ${JSON.stringify(cleanedContact)}::jsonb`);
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

      let rows;
      try {
        rows = updates.length
          ? await query`UPDATE users SET ${sql.join(updates)} WHERE id = ${user.id} RETURNING *`
          : await query`SELECT * FROM users WHERE id = ${user.id}`;
      } catch (error) {
        if (error?.code === '23505') return res.status(409).json({ error: 'That username is taken' });
        throw error;
      }

      if (!rows[0]) return serverError(res, 'Profile not found');

      return res.status(200).json(profilePayload(rows[0]));
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return serverError(res, err.message);
  }
};
