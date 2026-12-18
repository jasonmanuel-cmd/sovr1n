// GET /api/users/:id — a person's public page: the name they chose to
// show, picture, city, bio, member-since, active listings and fleet.
// Never returns the sign-in email, phone, or anything used to sign in. A
// member's own contact links appear only if they chose to show them.
const { query } = require('../../lib/db');
const { notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, isUuid } = require('../../lib/security');
const { displayName, avatarUrl } = require('../../lib/people');
const { publicContact } = require('../../lib/contact');
const { upcomingEvents } = require('../../lib/events');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 120 })) return;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const id = req.query?.id;
  if (!isUuid(id)) return notFound(res, 'Profile not found');

  try {
    const people = await query`
      SELECT id, full_name, business_name, username, display_as, avatar_url, bio, city,
        -- Read through to_jsonb so profiles still load before the contact
        -- column is added (npm run db:push).
        to_jsonb(u) -> 'contact' AS contact,
        (avatar_data IS NOT NULL) AS has_avatar, created_at, updated_at
      FROM users u WHERE id = ${id}
    `;
    const person = people[0];
    if (!person) return notFound(res, 'Profile not found');

    const [listings, equipment, provider, events] = await Promise.all([
      query`
        SELECT id, type, title, description, price, category, photos, details, city, created_at
        FROM listings WHERE user_id = ${id} AND is_active = TRUE
        ORDER BY created_at DESC LIMIT 50
      `,
      query`
        SELECT id, vehicle_class, equipment_type, capacity, description, city
        FROM equipment WHERE owner_id = ${id} AND is_active = TRUE
        ORDER BY created_at DESC LIMIT 50
      `,
      query`
        SELECT rating_avg, rating_count FROM service_providers
        WHERE user_id = ${id} ORDER BY created_at DESC LIMIT 1
      `,
      upcomingEvents({ userId: id, limit: 20 }),
    ]);

    return res.status(200).json({
      profile: {
        id: person.id,
        name: displayName(person),
        businessName: person.display_as === 'business' ? null : person.business_name || null,
        avatarUrl: avatarUrl(person),
        bio: person.bio || '',
        // Only when the member ticked "Show on my public profile".
        contact: publicContact(person.contact),
        city: person.city,
        memberSince: person.created_at,
        rating: provider[0]?.rating_count
          ? { average: Number(provider[0].rating_avg), count: provider[0].rating_count }
          : null,
      },
      listings,
      equipment,
      events,
    });
  } catch (error) {
    console.error('[Users API]', error);
    return serverError(res);
  }
};
