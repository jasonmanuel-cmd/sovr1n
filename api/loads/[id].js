const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

const MAX_DESCRIPTION = 3000;
const EDITABLE_FIELDS = new Set(['title', 'description', 'photos', 'cargoTier', 'weightKg', 'dimensions', 'pickupAddress', 'dropoffAddress', 'offeredPrice']);

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;
  const { id } = req.query;

  if (req.method === 'GET') {
    try {
      const rows = await query`SELECT * FROM loads WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Load not found');
      const [load] = await attachUsers(rows, 'poster_id');
      return res.status(200).json({ load });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'PUT') {
    const user = await requireAuth(req, res);
    if (!user) return;
    const updates = req.body || {};

    for (const key of Object.keys(updates)) {
      if (!EDITABLE_FIELDS.has(key)) {
        return badRequest(res, `Field '${key}' is not editable`);
      }
    }

    try {
      const rows = await query`SELECT * FROM loads WHERE id = ${id}`;
      const load = rows[0];
      if (!load) return notFound(res, 'Load not found');
      if (load.poster_id !== user.id) return res.status(403).json({ error: 'Only the poster can edit this load' });

      const title = updates.title !== undefined ? sanitizeText(updates.title, 160) : null;
      const description = updates.description !== undefined ? sanitizeText(updates.description, MAX_DESCRIPTION) : null;
      const cargoTier = updates.cargoTier !== undefined ? updates.cargoTier : null;
      const pickupAddress = updates.pickupAddress !== undefined ? sanitizeText(updates.pickupAddress, 300) : null;
      const dropoffAddress = updates.dropoffAddress !== undefined ? sanitizeText(updates.dropoffAddress, 300) : null;
      const offeredPrice = updates.offeredPrice !== undefined ? Number(updates.offeredPrice) : null;

      if (cargoTier && !['small', 'medium', 'large', 'heavy'].includes(cargoTier)) {
        return badRequest(res, 'cargoTier must be small, medium, large, or heavy');
      }
      if (offeredPrice !== null && (!Number.isFinite(offeredPrice) || offeredPrice <= 0)) {
        return badRequest(res, 'offeredPrice must be a positive number');
      }

      const updated = await query`
        UPDATE loads SET
          title = COALESCE(${title}, title),
          description = COALESCE(${description}, description),
          photos = COALESCE(${Array.isArray(updates.photos) ? updates.photos.filter(p => typeof p === 'string').slice(0, 6) : null}, photos),
          cargo_tier = COALESCE(${cargoTier}, cargo_tier),
          weight_kg = COALESCE(${updates.weightKg !== undefined && Number(updates.weightKg) > 0 ? Number(updates.weightKg) : null}, weight_kg),
          dimensions = COALESCE(${updates.dimensions !== undefined ? sanitizeText(updates.dimensions, 100) : null}, dimensions),
          pickup_address = COALESCE(${pickupAddress}, pickup_address),
          dropoff_address = COALESCE(${dropoffAddress}, dropoff_address),
          offered_price = COALESCE(${offeredPrice}, offered_price)
        WHERE id = ${id}
        RETURNING *
      `;
      const [load2] = await attachUsers(updated, 'poster_id');
      return res.status(200).json({ load: load2 });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'DELETE') {
    const user = await requireAuth(req, res);
    if (!user) return;

    try {
      const rows = await query`SELECT poster_id, status FROM loads WHERE id = ${id}`;
      const load = rows[0];
      if (!load) return notFound(res, 'Load not found');
      if (load.poster_id !== user.id) return res.status(403).json({ error: 'Only the poster can cancel this load' });

      await query`UPDATE loads SET status = 'cancelled' WHERE id = ${id}`;
      return res.status(200).json({ message: 'Load cancelled' });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
