// /api/events — the community calendar (Dec 18).
//   GET ?city=&userId=   -> upcoming events, soonest first (public)
//   POST { title, startsAt, endsAt, place, zip, description, link }
//   DELETE ?id=<event id> -> take down your own event
const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, forbidden, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isUuid } = require('../../lib/security');
const { attachPosters } = require('../../lib/people');
const { cleanEvent, upcomingEvents, isMissingTable } = require('../../lib/events');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 20, scope: 'events-' + req.method })) return;

  try {
    if (req.method === 'GET') {
      const city = sanitizeText(req.query?.city, 100);
      const userId = req.query?.userId;
      if (userId && !isUuid(userId)) return res.status(200).json({ events: [] });
      return res.status(200).json({ events: await upcomingEvents({ city, userId }) });
    }

    if (!['POST', 'DELETE'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
    const user = await requireAuth(req, res);
    if (!user) return;

    if (req.method === 'DELETE') {
      const id = req.query?.id;
      if (!isUuid(id)) return notFound(res, 'Event not found');
      const rows = await query`SELECT user_id FROM events WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Event not found');
      if (rows[0].user_id !== user.id) return forbidden(res, 'Only the person who posted this event can remove it');
      await query`UPDATE events SET is_active = FALSE WHERE id = ${id}`;
      return res.status(200).json({ removed: true });
    }

    const { event, error } = cleanEvent(req.body);
    if (error) return badRequest(res, error);
    const rows = await query`
      INSERT INTO events (user_id, city, title, starts_at, ends_at, place, zip, description, link)
      VALUES (
        ${user.id},
        ${sanitizeText(req.body?.city, 100) || user.city || 'Bakersfield'},
        ${event.title}, ${event.startsAt}, ${event.endsAt}, ${event.place},
        ${event.zip}, ${event.description}, ${event.link}
      )
      RETURNING id, user_id, city, title, starts_at, ends_at, place, zip, description, link, created_at
    `;
    const [saved] = await attachPosters(rows, 'user_id');
    return res.status(201).json({ event: saved });
  } catch (error) {
    if (isMissingTable(error)) return res.status(503).json({ error: 'The calendar is not open yet. Please try again soon.' });
    console.error('[Events API]', error);
    return serverError(res);
  }
};
