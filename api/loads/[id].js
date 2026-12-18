const { query, sql, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, forbidden, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isUuid } = require('../../lib/security');
const { attachPosters } = require('../../lib/people');
const { EQUIPMENT_TYPES } = require('../../lib/transport');

const EDITABLE_FIELDS = {
  title: ['title', 160],
  description: ['description', 5000],
  pickupAddress: ['pickup_address', 300],
  dropoffAddress: ['dropoff_address', 300],
  city: ['city', 100],
  dimensions: ['dimensions', 200],
};
const CARGO_TIERS = new Set(['small', 'medium', 'large', 'heavy']);
// Public responses: no full_name; attachPosters adds the name the poster chose.
const POSTER_FIELDS = ['city', 'avatar_url'];

// Columns the form can set, as fixed SQL: a name from the request never
// reaches the statement text.
const COLUMN_ASSIGNMENTS = {
  title: value => sql`title = ${value}`,
  description: value => sql`description = ${value}`,
  pickup_address: value => sql`pickup_address = ${value}`,
  dropoff_address: value => sql`dropoff_address = ${value}`,
  city: value => sql`city = ${value}`,
  dimensions: value => sql`dimensions = ${value}`,
  cargo_tier: value => sql`cargo_tier = ${value}`,
  offered_price: value => sql`offered_price = ${value}`,
  weight_kg: value => sql`weight_kg = ${value}`,
  equipment_type: value => sql`equipment_type = ${value}`,
};

function safeServerError(res, error) {
  console.error('[Load API]', error);
  return serverError(res);
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;
  const id = sanitizeText(req.query.id, 100);
  if (!id) return badRequest(res, 'A load id is required');

  if (req.method === 'GET') {
    if (!isUuid(id)) return notFound(res, 'Load not found');
    try {
      const rows = await query`SELECT * FROM loads WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Load not found');
      const [load] = await attachPosters(await attachUsers(rows, 'poster_id', POSTER_FIELDS), 'poster_id');
      return res.status(200).json({ load });
    } catch (error) {
      return safeServerError(res, error);
    }
  }

  if (!['PUT', 'DELETE'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireAuth(req, res);
  if (!user) return;
  if (!isUuid(id)) return notFound(res, 'Load not found');

  try {
    const found = await query`SELECT poster_id, status FROM loads WHERE id = ${id}`;
    const existing = found[0];
    if (!existing) return notFound(res, 'Load not found');
    if (existing.poster_id !== user.id) return forbidden(res, 'Only the poster can change this load');

    if (req.method === 'DELETE') {
      const rows = await query`UPDATE loads SET status = 'cancelled' WHERE id = ${id} RETURNING *`;
      return res.status(200).json({ load: rows[0] });
    }

    if (existing.status !== 'open') return badRequest(res, 'Only open loads can be edited');
    const updates = {};
    for (const [input, [column, maxLength]] of Object.entries(EDITABLE_FIELDS)) {
      if (req.body?.[input] !== undefined) updates[column] = sanitizeText(req.body[input], maxLength);
    }
    if (req.body?.cargoTier !== undefined) {
      if (!CARGO_TIERS.has(req.body.cargoTier)) return badRequest(res, 'Invalid cargo tier');
      updates.cargo_tier = req.body.cargoTier;
    }
    if (req.body?.equipmentType !== undefined) {
      const equipmentType = sanitizeText(req.body.equipmentType, 40) || null;
      if (equipmentType && !EQUIPMENT_TYPES[equipmentType]) return badRequest(res, 'Invalid equipment type');
      updates.equipment_type = equipmentType;
    }
    for (const [input, column] of [['offeredPrice', 'offered_price'], ['weightKg', 'weight_kg']]) {
      if (req.body?.[input] !== undefined) {
        // An empty weight box means "not given", as it does when posting.
        if (input === 'weightKg' && (req.body[input] === '' || req.body[input] === null)) {
          updates[column] = null;
          continue;
        }
        const value = Number(req.body[input]);
        if (!Number.isFinite(value) || value < 0 || value >= 1e8 || (input === 'offeredPrice' && value === 0)) return badRequest(res, `Invalid ${input}`);
        updates[column] = value;
      }
    }
    if (!Object.keys(updates).length) return badRequest(res, 'No editable fields provided');

    const assignments = Object.entries(updates).map(([column, value]) => COLUMN_ASSIGNMENTS[column](value));
    const rows = await query`UPDATE loads SET ${sql.join(assignments)} WHERE id = ${id} RETURNING *`;
    const [load] = await attachPosters(await attachUsers(rows, 'poster_id', POSTER_FIELDS), 'poster_id');
    return res.status(200).json({ load });
  } catch (error) {
    return safeServerError(res, error);
  }
};
