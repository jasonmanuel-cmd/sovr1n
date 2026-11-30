const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  applyCors(req, res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method === 'GET') {
    const { revieweeId, listingId, loadId, orderId } = req.query;
    try {
      const rows = await query`
        SELECT * FROM reviews
        WHERE (${sanitizeText(revieweeId, 60) || null} IS NULL OR reviewee_id = ${sanitizeText(revieweeId, 60)})
          AND (${sanitizeText(listingId, 60) || null} IS NULL OR listing_id = ${sanitizeText(listingId, 60)})
          AND (${sanitizeText(loadId, 60) || null} IS NULL OR load_id = ${sanitizeText(loadId, 60)})
          AND (${sanitizeText(orderId, 60) || null} IS NULL OR order_id = ${sanitizeText(orderId, 60)})
        ORDER BY created_at DESC
      `;
      return res.status(200).json({ reviews: rows });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { orderId, rating, comment } = req.body || {};
    const ratingNum = Number(rating);

    if (!orderId || !rating) {
      return badRequest(res, 'orderId and rating are required');
    }
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return badRequest(res, 'rating must be an integer between 1 and 5');
    }

    try {
      const orderRows = await query`SELECT * FROM orders WHERE id = ${orderId}`;
      const order = orderRows[0];
      if (!order) return notFound(res, 'Order not found');
      if (order.buyer_id !== user.id) return badRequest(res, 'Only the buyer can review this order');
      if (order.status !== 'completed') return badRequest(res, 'Order must be completed before reviewing');
      if (order.has_reviewed) return badRequest(res, 'Order has already been reviewed');

      const reviewRows = await query`
        INSERT INTO reviews (order_id, listing_id, reviewer_id, reviewee_id, rating, comment, type)
        VALUES (
          ${orderId}, ${order.listing_id}, ${user.id}, ${order.seller_id},
          ${ratingNum}, ${sanitizeText(comment, 1000)}, 'buyer_rating'
        )
        RETURNING *
      `;

      await query`UPDATE orders SET has_reviewed = TRUE WHERE id = ${orderId}`;
      return res.status(201).json({ review: reviewRows[0] });
    } catch (err) {
      // Unique violation: one review per order
      if (err?.code === '23505') {
        return res.status(409).json({ error: 'Order has already been reviewed' });
      }
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
