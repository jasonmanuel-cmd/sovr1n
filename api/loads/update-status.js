const { query, attachUsers } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');

const VALID_STATUSES = ['available', 'in-discussion', 'contracted', 'completed', 'cancelled'];

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 30 })) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireAuth(req, res);
  if (!user) return;

  const { loadId, newStatus, contractId, driverId } = req.body || {};

  if (!loadId || !newStatus) {
    return badRequest(res, 'loadId and newStatus are required');
  }

  if (!VALID_STATUSES.includes(newStatus)) {
    return badRequest(res, `newStatus must be one of: ${VALID_STATUSES.join(', ')}`);
  }

  try {
    const rows = await query`SELECT id, poster_id, status, driver_id FROM loads WHERE id = ${loadId}`;
    const load = rows[0];
    if (!load) return badRequest(res, 'Load not found');

    // Check authorization (poster can update status, or driver if accepted)
    if (load.poster_id !== user.id && load.driver_id !== user.id) {
      return res.status(403).json({ error: 'Not authorized to update this load' });
    }

    const validTransitions = {
      'available': ['in-discussion', 'cancelled'],
      'in-discussion': ['available', 'contracted', 'cancelled'],
      'contracted': ['completed', 'cancelled'],
      'completed': [],
      'cancelled': []
    };

    if (!validTransitions[load.status]?.includes(newStatus)) {
      return badRequest(res, `Cannot transition from '${load.status}' to '${newStatus}'`);
    }

    // Add driver if accepting load
    if (newStatus === 'in-discussion' && driverId && load.poster_id === user.id) {
      return badRequest(res, 'Driver should update status via their action, not load poster');
    }

    let setDriverId = load.driver_id;
    if (newStatus === 'contracted' && !load.driver_id && driverId) {
      setDriverId = driverId;
    }

    const updated = await query`
      UPDATE loads SET
        status = ${newStatus},
        contract_id = COALESCE(${newStatus === 'contracted' && contractId ? contractId : null}, contract_id),
        driver_id = COALESCE(${setDriverId}, driver_id)
      WHERE id = ${loadId}
      RETURNING *
    `;

    // Log status change for audit (best-effort)
    try {
      await query`
        INSERT INTO load_status_history (load_id, from_status, to_status, changed_by, notes)
        VALUES (${loadId}, ${load.status}, ${newStatus}, ${user.id}, ${contractId ? `Contract: ${contractId}` : null})
      `;
    } catch (logErr) {
      console.error('Failed to log status change:', logErr.message);
    }

    let responseMessage = '';
    switch (newStatus) {
      case 'in-discussion':
        responseMessage = 'Driver is interested! You can start negotiating or confirm the price.';
        break;
      case 'contracted':
        responseMessage = 'Deal is locked in! Contract has been generated. Both parties should review and sign.';
        break;
      case 'completed':
        responseMessage = 'Delivery complete! Both parties can now rate each other.';
        break;
      case 'cancelled':
        responseMessage = 'Load has been cancelled.';
        break;
      case 'available':
        responseMessage = 'Load is back on the board.';
        break;
    }

    const [load2] = await attachUsers(updated, 'poster_id');
    return res.status(200).json({
      success: true,
      message: responseMessage,
      load: load2
    });
  } catch (error) {
    return serverError(res, error.message);
  }
};
