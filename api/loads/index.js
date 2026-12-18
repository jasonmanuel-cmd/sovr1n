const { query, sql, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');
const { attachPosters } = require('../../lib/people');
const { EQUIPMENT_TYPES } = require('../../lib/transport');

const CARGO_TIERS = new Set(['small', 'medium', 'large', 'heavy']);

const VEHICLE_TYPE_LABELS = {
  'car-pickup': 'Car/Pickup (sedan, SUV, truck)',
  'hotshot': 'Hot Shot (F250/350 + flatbed)',
  'class-a': 'Class A (semi truck + trailer)',
};

// Public responses: no full_name. The name shown is the one the poster chose
// (attachPosters adds it), so a member's legal name is never published.
const POSTER_FIELDS = ['city', 'avatar_url'];

// The loads table has no columns yet for scheduling/notes data the form
// collects. Persist those details inside the description so nothing the
// user typed is silently dropped (the UI parses these lines back out).
function composeLoadDescription(base, { timeframe, priorDamage, vehicleType }) {
  const lines = [];
  if (timeframe) lines.push(`Delivery timeframe: ${timeframe}`);
  if (priorDamage) lines.push(`Prior damage: ${priorDamage}`);
  const vehicleLabel = VEHICLE_TYPE_LABELS[vehicleType] || vehicleType;
  if (vehicleLabel) lines.push(`Vehicle needed: ${vehicleLabel}`);
  if (!lines.length) return base;
  return [base, '—', ...lines].filter(part => part != null && part !== '').join('\n');
}

function parsePage(value, fallback, max) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), max) : fallback;
}

function safeServerError(res, error) {
  console.error('[Loads API]', error);
  return serverError(res);
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'POST' ? 15 : 120 })) return;

  if (req.method === 'GET') {
    const page = parsePage(req.query.page, 1, 10_000);
    const limit = parsePage(req.query.limit, 20, 100);
    const city = sanitizeText(req.query.city, 100);
    const status = sanitizeText(req.query.status, 30);
    const cargoTier = sanitizeText(req.query.cargoTier, 20);
    if (cargoTier && !CARGO_TIERS.has(cargoTier)) return badRequest(res, 'Invalid cargo tier');
    const equipmentType = sanitizeText(req.query.equipmentType, 40);
    if (equipmentType && !EQUIPMENT_TYPES[equipmentType]) return badRequest(res, 'Invalid equipment type');

    const where = [sql`TRUE`];
    if (city) where.push(sql`city = ${city}`);
    if (status) where.push(sql`status = ${status}`);
    if (cargoTier) where.push(sql`cargo_tier = ${cargoTier}`);
    if (equipmentType) where.push(sql`equipment_type = ${equipmentType}`);
    const filter = sql.join(where, ' AND ');

    try {
      const rows = await query`
        SELECT * FROM loads
        WHERE ${filter}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      `;
      const counted = await query`SELECT count(*)::int AS count FROM loads WHERE ${filter}`;
      const loads = await attachPosters(await attachUsers(rows, 'poster_id', POSTER_FIELDS), 'poster_id');
      return res.status(200).json({ loads, total: counted[0].count, page, limit });
    } catch (error) {
      return safeServerError(res, error);
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireAuth(req, res);
  if (!user) return;

  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 5000);
  const pickupAddress = sanitizeText(req.body?.pickupAddress, 300);
  const dropoffAddress = sanitizeText(req.body?.dropoffAddress, 300);
  const city = sanitizeText(req.body?.city, 100) || 'Bakersfield';
  const cargoTier = sanitizeText(req.body?.cargoTier, 20);
  const dimensions = sanitizeText(req.body?.dimensions, 200) || null;
  const timeframe = sanitizeText(req.body?.timeframe, 200);
  const priorDamage = sanitizeText(req.body?.priorDamage, 1000);
  const vehicleType = sanitizeText(req.body?.vehicleType, 40);
  const offeredPrice = Number(req.body?.offeredPrice);
  const equipmentType = sanitizeText(req.body?.equipmentType, 40) || null;
  const weightKg = req.body?.weightKg === '' || req.body?.weightKg == null ? null : Number(req.body.weightKg);

  if (!title || !pickupAddress || !dropoffAddress || !cargoTier || !Number.isFinite(offeredPrice) || offeredPrice <= 0) {
    return badRequest(res, 'Title, pickup, drop-off, cargo tier, and a positive offered price are required');
  }
  if (!CARGO_TIERS.has(cargoTier)) return badRequest(res, 'Invalid cargo tier');
  if (equipmentType && !EQUIPMENT_TYPES[equipmentType]) return badRequest(res, 'Invalid equipment type');
  if (weightKg !== null && (!Number.isFinite(weightKg) || weightKg < 0)) return badRequest(res, 'Weight must be a positive number');
  // Both columns are DECIMAL(10,2).
  if (offeredPrice >= 1e8) return badRequest(res, 'Offered price is too large');
  if (weightKg !== null && weightKg >= 1e8) return badRequest(res, 'Weight is too large');

  try {
    const rows = await query`
      INSERT INTO loads (
        poster_id, city, title, description, cargo_tier, weight_kg,
        dimensions, pickup_address, dropoff_address, offered_price, equipment_type
      ) VALUES (
        ${user.id},
        ${city},
        ${title},
        ${composeLoadDescription(description, { timeframe, priorDamage, vehicleType })},
        ${cargoTier},
        ${weightKg},
        ${dimensions},
        ${pickupAddress},
        ${dropoffAddress},
        ${offeredPrice},
        ${equipmentType}
      )
      RETURNING *
    `;
    const [load] = await attachPosters(await attachUsers(rows, 'poster_id', POSTER_FIELDS), 'poster_id');
    return res.status(201).json({ load });
  } catch (error) {
    return safeServerError(res, error);
  }
};
