const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');

async function decorateOrder(row) {
  const [listingRows, buyerRows, sellerRows] = await Promise.all([
    row.listing_id ? query`SELECT id, title, vertical, price_rate FROM listings WHERE id = ${row.listing_id}` : [],
    query`SELECT id, full_name FROM users WHERE id = ${row.buyer_id}`,
    query`SELECT id, full_name FROM users WHERE id = ${row.seller_id}`,
  ]);
  return {
    id: row.id,
    status: row.status,
    has_reviewed: row.has_reviewed,
    created_at: row.created_at,
    listing: listingRows[0] || null,
    buyer: buyerRows[0] || null,
    seller: sellerRows[0] || null,
  };
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  applyCors(req, res);
  if (!rateLimit(req, res, { limit: 60 })) return;
  const { id } = req.query;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireAuth(req, res);
  if (!user) return;

  try {
    const rows = await query`SELECT * FROM orders WHERE id = ${id}`;
    const order = rows[0];
    if (!order) return notFound(res, 'Order not found');
    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      return res.status(403).json({ error: 'Not authorized to view this order' });
    }
    return res.status(200).json({ order: await decorateOrder(order) });
  } catch (err) {
    return serverError(res, err.message);
  }
};

// POST and PATCH share the transition logic in index.js
module.exports.applyTransition = async function (req, res) {
  const { transitionStatus } = require('./index');
  const user = await requireAuth(req, res);
  if (!user) return;
  const { id } = req.query;
  const { action } = req.body || {};

  try {
    const rows = await query`SELECT * FROM orders WHERE id = ${id}`;
    const order = rows[0];
    if (!order) return notFound(res, 'Order not found');
    if (order.buyer_id !== user.id && order.seller_id !== user.id) {
      return res.status(403).json({ error: 'Not authorized to modify this order' });
    }

    const outcome = transitionStatus(order, user, action);
    if (outcome.error) return badRequest(res, outcome.error);

    const updated = await query`
      UPDATE orders SET status = ${outcome.status} WHERE id = ${id} RETURNING *
    `;
    return res.status(200).json({ order: await decorateOrder(updated[0]) });
  } catch (err) {
    return serverError(res, err.message);
  }
};
