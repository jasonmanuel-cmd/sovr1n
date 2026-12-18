// ============================================================
// lib/events.js — the community calendar (Dec 18).
//
// Members post upcoming events: a market day, a pop-up, a workshop.
// Everyone can read them; only the member who posted one can remove it.
// The place is whatever venue or area the member types in. Nothing is
// taken from their profile, so no home address is ever shown.
// ============================================================
const { query, sql } = require('./db');
const { sanitizeText } = require('./security');
const { cleanUrl } = require('./contact');
const { isProfane } = require('./profanity');
const { attachPosters } = require('./people');

const DAY = 24 * 60 * 60 * 1000;
const MAX_AHEAD_DAYS = 366;
const MAX_LENGTH_DAYS = 14;
// Events stay listed until they end (or, with no end time, for 6 hours
// after they start), so an event that is on right now still shows.
const NO_END_GRACE = 6 * 60 * 60 * 1000;

// Postgres "undefined_table": the events table is created by
// `npm run db:push`. Until then the calendar is empty instead of broken.
function isMissingTable(error) {
  return error && error.code === '42P01';
}

function parseTime(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time;
}

// Returns { event } with clean values, or { error } with a message for the
// member. `now` is passed in by tests.
function cleanEvent(body, now = new Date()) {
  const input = body && typeof body === 'object' ? body : {};
  const title = sanitizeText(input.title, 120);
  if (title.length < 3) return { error: 'Give the event a title (at least 3 characters)' };
  if (isProfane(title)) return { error: 'Please choose a different title' };

  const startsAt = parseTime(input.startsAt);
  if (!startsAt) return { error: 'Choose when the event starts' };
  if (startsAt.getTime() < now.getTime() - 60 * 60 * 1000) return { error: 'The start time has already passed' };
  if (startsAt.getTime() > now.getTime() + MAX_AHEAD_DAYS * DAY) return { error: 'Events can be posted up to a year ahead' };

  let endsAt = null;
  if (input.endsAt) {
    endsAt = parseTime(input.endsAt);
    if (!endsAt) return { error: 'The end time is not a valid time' };
    if (endsAt <= startsAt) return { error: 'The end time must be after the start time' };
    if (endsAt.getTime() - startsAt.getTime() > MAX_LENGTH_DAYS * DAY) return { error: 'An event can last up to 14 days' };
  }

  const zip = sanitizeText(input.zip, 10);
  if (zip && !/^\d{5}$/.test(zip)) return { error: 'ZIP code must be 5 digits' };

  const link = cleanUrl(input.link);
  if (link === null) return { error: 'The link must be a web address, like example.com' };

  return {
    event: {
      title,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt ? endsAt.toISOString() : null,
      place: sanitizeText(input.place, 120) || null,
      zip: zip || null,
      description: sanitizeText(input.description, 1000) || null,
      link: link || null,
    },
  };
}

const COLUMNS = sql`id, user_id, city, title, starts_at, ends_at, place, zip, description, link, created_at`;

// Upcoming events, soonest first. Filters: city, userId.
async function upcomingEvents({ city, userId, limit = 100, now = new Date() } = {}) {
  // Still listed while it is on: until it ends, or for 6 hours after it
  // starts when it has no end time.
  const startedSince = new Date(now.getTime() - NO_END_GRACE).toISOString();
  const where = [
    sql`is_active = TRUE`,
    sql`(ends_at >= ${now.toISOString()}::timestamptz OR (ends_at IS NULL AND starts_at >= ${startedSince}::timestamptz))`,
  ];
  if (city) where.push(sql`city = ${city}`);
  if (userId) where.push(sql`user_id = ${userId}`);
  try {
    const rows = await query`
      SELECT ${COLUMNS} FROM events
      WHERE ${sql.join(where, ' AND ')}
      ORDER BY starts_at ASC LIMIT ${Math.min(Math.max(Number(limit) || 100, 1), 200)}
    `;
    return await attachPosters(rows, 'user_id');
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

module.exports = { cleanEvent, upcomingEvents, isMissingTable, COLUMNS };
