// /api/equipment — transporters' fleets, kept apart from loads
// (Dec 12 meeting: "adding a load" and "adding equipment" are separate).
//   GET ?city=&vehicleClass=&equipmentType=  -> available equipment
//   POST { vehicleClass, equipmentType, capacity, description, city }
//   DELETE ?id=<equipment id>                -> retire your own equipment
const { query, sql } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, forbidden, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isUuid } = require('../../lib/security');
const { attachPosters } = require('../../lib/people');
const { VEHICLE_CLASSES, EQUIPMENT_TYPES } = require('../../lib/transport');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 20, scope: 'equipment-' + req.method })) return;

  try {
    if (req.method === 'GET') {
      const city = sanitizeText(req.query?.city, 100);
      const vehicleClass = sanitizeText(req.query?.vehicleClass, 20);
      const equipmentType = sanitizeText(req.query?.equipmentType, 40);
      if (vehicleClass && !VEHICLE_CLASSES[vehicleClass]) return badRequest(res, 'Invalid vehicle class');
      if (equipmentType && !EQUIPMENT_TYPES[equipmentType]) return badRequest(res, 'Invalid equipment type');
      const where = [sql`is_active = TRUE`];
      if (city) where.push(sql`city = ${city}`);
      if (vehicleClass) where.push(sql`vehicle_class = ${vehicleClass}`);
      if (equipmentType) where.push(sql`equipment_type = ${equipmentType}`);
      const rows = await query`
        SELECT id, owner_id, city, vehicle_class, equipment_type, capacity, description, created_at
        FROM equipment WHERE ${sql.join(where, ' AND ')}
        ORDER BY created_at DESC LIMIT 100
      `;
      return res.status(200).json({ equipment: await attachPosters(rows, 'owner_id') });
    }

    if (!['POST', 'DELETE'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
    const user = await requireAuth(req, res);
    if (!user) return;

    if (req.method === 'DELETE') {
      const id = req.query?.id;
      if (!isUuid(id)) return notFound(res, 'Equipment not found');
      const rows = await query`SELECT owner_id FROM equipment WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Equipment not found');
      if (rows[0].owner_id !== user.id) return forbidden(res, 'Only the owner can remove this equipment');
      await query`UPDATE equipment SET is_active = FALSE WHERE id = ${id}`;
      return res.status(200).json({ removed: true });
    }

    const vehicleClass = sanitizeText(req.body?.vehicleClass, 20);
    const equipmentType = sanitizeText(req.body?.equipmentType, 40);
    if (!VEHICLE_CLASSES[vehicleClass]) return badRequest(res, 'Choose a vehicle class');
    if (!VEHICLE_CLASSES[vehicleClass].open) return badRequest(res, 'That vehicle class is not open yet');
    if (!EQUIPMENT_TYPES[equipmentType]) return badRequest(res, 'Choose an equipment type');
    const rows = await query`
      INSERT INTO equipment (owner_id, city, vehicle_class, equipment_type, capacity, description)
      VALUES (
        ${user.id},
        ${sanitizeText(req.body?.city, 100) || user.city || 'Bakersfield'},
        ${vehicleClass},
        ${equipmentType},
        ${sanitizeText(req.body?.capacity, 120) || null},
        ${sanitizeText(req.body?.description, 1000) || null}
      )
      RETURNING *
    `;
    const [equipment] = await attachPosters(rows, 'owner_id');
    return res.status(201).json({ equipment });
  } catch (error) {
    console.error('[Equipment API]', error);
    return serverError(res);
  }
};
