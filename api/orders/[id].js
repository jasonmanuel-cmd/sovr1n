const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, forbidden, notFound, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { isUuid } = require('../../lib/security');

const VALID_TRANSITIONS = {
  requesting:  ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed:   [],
  cancelled:   [],
};

module.exports = async (req, res) => {
  if (!applyCors(req, res, { methods: 'GET, PUT, OPTIONS' })) return;

  const user = await requireAuth(req, res);
  if (!user) return;

  const { id } = req.query;
  if (!isUuid(id)) return notFound(res, 'Order not found');

  try {
    const found = await query`SELECT * FROM orders WHERE id = ${id}`;
    const order = found[0];

    if (!order) return notFound(res, 'Order not found');
    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      return forbidden(res, 'Not a participant in this order');
    }

    if (req.method === 'GET') {
      return res.status(200).json({ order });
    }

    if (req.method === 'PUT') {
      const { status } = req.body || {};
      if (!status) return badRequest(res, 'status is required');

      const allowed = VALID_TRANSITIONS[order.status] || [];
      if (!allowed.includes(status)) {
        return badRequest(res, `Cannot transition from '${order.status}' to '${status}'`);
      }

      // Only the seller can accept (move to in_progress); either party can cancel
      if (status === 'in_progress' && order.seller_id !== user.id) {
        return forbidden(res, 'Only the seller can accept an order');
      }
      if (status === 'completed' && order.seller_id !== user.id) {
        return forbidden(res, 'Only the seller can mark an order completed');
      }

      const rows = await query`UPDATE orders SET status = ${status} WHERE id = ${id} RETURNING *`;
      return res.status(200).json({ order: rows[0] });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return serverError(res, err.message);
  }
};
