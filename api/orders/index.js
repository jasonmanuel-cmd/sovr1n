const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');

async function decorateOrders(rows) {
  if (!rows.length) return [];
  const listingIds = [...new Set(rows.map(o => o.listing_id).filter(Boolean))];
  const userIds = [...new Set(rows.flatMap(o => [o.buyer_id, o.seller_id]).filter(Boolean))];

  const [listings, users] = await Promise.all([
    listingIds.length
      ? query`SELECT id, title, vertical, price_rate FROM listings WHERE id = ANY(${listingIds})`
      : [],
    userIds.length
      ? query`SELECT id, full_name FROM users WHERE id = ANY(${userIds})`
      : [],
  ]);
  const listingById = new Map(listings.map(l => [l.id, l]));
  const userById = new Map(users.map(u => [u.id, u]));

  return rows.map(o => ({
    id: o.id,
    status: o.status,
    has_reviewed: o.has_reviewed,
    created_at: o.created_at,
    listing: o.listing_id ? listingById.get(o.listing_id) || null : null,
    buyer: userById.get(o.buyer_id) || null,
    seller: userById.get(o.seller_id) || null,
  }));
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  applyCors(req, res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireAuth(req, res);
  if (!user) return;

  try {
    const rows = await query`
      SELECT * FROM orders
      WHERE buyer_id = ${user.id} OR seller_id = ${user.id}
      ORDER BY created_at DESC
    `;
    const orders = await decorateOrders(rows);
    return res.status(200).json({ orders });
  } catch (err) {
    return serverError(res, err.message);
  }
};

// Shared transition rules for POST and PATCH (kept identical to the
// original state machine).
function transitionStatus(order, user, action) {
  const isSeller = user.id === order.seller_id;

  if (action === 'accept') {
    if (order.status !== 'requesting') return { error: 'Order is not awaiting acceptance' };
    if (!isSeller) return { error: 'Only the seller can accept an order' };
    return { status: 'in_progress' };
  }

  if (action === 'complete') {
    if (order.status !== 'in_progress') return { error: 'Order is not in progress' };
    if (!isSeller) return { error: 'Only the seller can mark an order complete' };
    return { status: 'completed' };
  }

  if (action === 'cancel') {
    if (['completed', 'cancelled'].includes(order.status)) return { error: 'Order is already closed' };
    return { status: 'cancelled' };
  }

  return { error: 'Unknown action' };
}

module.exports.transitionStatus = transitionStatus;
