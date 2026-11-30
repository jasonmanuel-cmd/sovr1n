const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

const MAX_PHOTOS = 6;
const MAX_PRICE = 100000;
const MAX_DESCRIPTION = 3000;

function composeLoadDescription(fields) {
  const extras = [];
  if (fields.timeframe) extras.push(`Timeframe: ${fields.timeframe}`);
  if (fields.priorDamage) extras.push(`Prior damage: ${fields.priorDamage}`);
  if (fields.vehicle) extras.push(`Vehicle notes: ${fields.vehicle}`);
  const base = (fields.description || '').trim();
  return [base, ...extras].filter(Boolean).join('\n');
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;

  if (req.method === 'GET') {
    const { city, status, cargoTier, posterId, driverId, assignedDriverId, mine, limit: limitQ, offset: offsetQ } = req.query;
    const limit = Math.min(parseInt(limitQ, 10) || 20, 50);
    const offset = Math.max(parseInt(offsetQ, 10) || 0, 0);

    try {
      const rows = await query`
        SELECT * FROM loads
        WHERE (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(status, 20) || null} IS NULL OR status = ${sanitizeText(status, 20)})
          AND (${sanitizeText(cargoTier, 20) || null} IS NULL OR cargo_tier = ${sanitizeText(cargoTier, 20)})
          AND (${sanitizeText(posterId, 60) || null} IS NULL OR poster_id = ${sanitizeText(posterId, 60)})
          AND (${sanitizeText(driverId, 60) || null} IS NULL OR driver_id = ${sanitizeText(driverId, 60)})
          AND (${sanitizeText(assignedDriverId, 60) || null} IS NULL OR assigned_driver_id = ${sanitizeText(assignedDriverId, 60)})
          AND (${mine !== 'true'} OR poster_id = ${sanitizeText(req.query.userId, 60)})
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;
      const countRows = await query`
        SELECT count(*)::int AS count FROM loads
        WHERE (${sanitizeText(city, 100) || null} IS NULL OR city = ${sanitizeText(city, 100)})
          AND (${sanitizeText(status, 20) || null} IS NULL OR status = ${sanitizeText(status, 20)})
          AND (${sanitizeText(cargoTier, 20) || null} IS NULL OR cargo_tier = ${sanitizeText(cargoTier, 20)})
          AND (${sanitizeText(posterId, 60) || null} IS NULL OR poster_id = ${sanitizeText(posterId, 60)})
          AND (${sanitizeText(driverId, 60) || null} IS NULL OR driver_id = ${sanitizeText(driverId, 60)})
          AND (${sanitizeText(assignedDriverId, 60) || null} IS NULL OR assigned_driver_id = ${sanitizeText(assignedDriverId, 60)})
          AND (${mine !== 'true'} OR poster_id = ${sanitizeText(req.query.userId, 60)})
      `;
      const loads = await attachUsers(rows, 'poster_id');
      return res.status(200).json({ loads, total: countRows[0]?.count ?? loads.length, page: Math.floor(offset / limit) + 1, limit });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { title, description, photos, cargoTier, weightKg, dimensions,
      pickupAddress, dropoffAddress, offeredPrice, pickupContactName,
      pickupContactPhone, dropoffContactName, dropoffContactPhone,
      timeframe, priorDamage, vehicle } = req.body || {};

    const pickup = sanitizeText(pickupAddress, 300);
    const dropoff = sanitizeText(dropoffAddress, 300);
    const price = Number(offeredPrice);

    if (!title || !pickup || !dropoff || !cargoTier || !Number.isFinite(price) || price <= 0) {
      return badRequest(res, 'title, pickupAddress, dropoffAddress, cargoTier, and a positive offeredPrice are required');
    }
    if (pickupContactPhone && !isValidPhone(pickupContactPhone)) return badRequest(res, 'Enter a valid pickup contact phone');
    if (dropoffContactPhone && !isValidPhone(dropoffContactPhone)) return badRequest(res, 'Enter a valid dropoff contact phone');
    if (price > MAX_PRICE) return badRequest(res, `offeredPrice must be ${MAX_PRICE} or less`);
    if (photos && (!Array.isArray(photos) || photos.length > MAX_PHOTOS)) {
      return badRequest(res, `photos must be an array of at most ${MAX_PHOTOS} URLs`);
    }

    const composedDescription = composeLoadDescription({
      description: sanitizeText(description, MAX_DESCRIPTION),
      timeframe: sanitizeText(timeframe, 200),
      priorDamage: sanitizeText(priorDamage, 500),
      vehicle: sanitizeText(vehicle, 200),
    });

    try {
      const rows = await query`
        INSERT INTO loads (
          poster_id, city, title, description, photos, cargo_tier,
          weight_kg, dimensions, pickup_address, dropoff_address, offered_price
        ) VALUES (
          ${user.id},
          ${sanitizeText(req.body?.city, 100) || user.city || 'Bakersfield'},
          ${sanitizeText(title, 160)},
          ${composedDescription || null},
          ${Array.isArray(photos) ? photos.filter(p => typeof p === 'string').slice(0, MAX_PHOTOS) : []},
          ${cargoTier},
          ${Number(weightKg) > 0 ? Number(weightKg) : null},
          ${sanitizeText(dimensions, 100)},
          ${pickup},
          ${dropoff},
          ${price}
        )
        RETURNING *
      `;
      const [load] = await attachUsers(rows, 'poster_id');
      return res.status(201).json({ load });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
