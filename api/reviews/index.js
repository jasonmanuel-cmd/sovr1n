const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, forbidden, conflict, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { sanitizeText, isUuid } = require('../../lib/security');

module.exports = async (req, res) => {
  if (!applyCors(req, res, { methods: 'POST, OPTIONS' })) return;

  const user = await requireAuth(req, res);
  if (!user) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { order_id, rating, comment } = req.body || {};
  const stars = parseInt(rating, 10);

  if (!order_id) return badRequest(res, 'order_id is required');
  if (!rating || !Number.isInteger(stars) || stars < 1 || stars > 5) return badRequest(res, 'rating must be 1–5');
  if (!isUuid(order_id)) return badRequest(res, 'Order not found');

  try {
    // Verified-purchase check: order must exist, be completed, and current user must be the buyer
    const found = await query`
      SELECT id, buyer_id, seller_id, status, has_reviewed FROM orders WHERE id = ${order_id}
    `;
    const order = found[0];

    if (!order) return badRequest(res, 'Order not found');
    if (order.buyer_id !== user.id) return forbidden(res, 'Only the buyer can leave a review');
    if (order.status !== 'completed') return forbidden(res, 'Can only review a completed order');
    if (order.has_reviewed) return conflict(res, 'This order has already been reviewed');

    // Claim the order first: only one request can flip has_reviewed, so two
    // submissions at the same moment cannot both insert a review.
    const claimed = await query`
      UPDATE orders SET has_reviewed = TRUE
      WHERE id = ${order_id} AND has_reviewed IS NOT TRUE
      RETURNING id
    `;
    if (!claimed[0]) return conflict(res, 'Review already submitted for this order');

    let review;
    try {
      const rows = await query`
        INSERT INTO reviews (order_id, reviewer_id, reviewee_id, rating, comment, type)
        VALUES (${order_id}, ${user.id}, ${order.seller_id}, ${stars}, ${sanitizeText(comment, 2000) || null}, 'seller_rating')
        RETURNING *
      `;
      review = rows[0];
    } catch (insertErr) {
      // Give the order back so the buyer can try again.
      await query`UPDATE orders SET has_reviewed = FALSE WHERE id = ${order_id}`.catch(() => {});
      throw insertErr;
    }

    return res.status(201).json({ review });
  } catch (err) {
    return serverError(res, err.message);
  }
};
