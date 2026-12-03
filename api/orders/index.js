const { query, sql } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, serverError } = require('../../lib/errors');
const { applyCors } = require('../../lib/cors');
const { sanitizeText, isUuid } = require('../../lib/security');

module.exports = async (req, res) => {
  if (!applyCors(req, res, { methods: 'GET, POST, OPTIONS' })) return;

  const user = await requireAuth(req, res);
  if (!user) return;

  if (req.method === 'GET') {
    const status = sanitizeText(req.query?.status, 30);

    const where = [sql`(o.buyer_id = ${user.id} OR o.seller_id = ${user.id})`];
    if (status) where.push(sql`o.status = ${status}`);

    try {
      const rows = await query`
        SELECT o.id, o.status, o.has_reviewed, o.created_at,
               l.id AS listing_id, l.title AS listing_title, l.vertical AS listing_vertical, l.price AS listing_price,
               b.id AS buyer_id, b.full_name AS buyer_name,
               s.id AS seller_id, s.full_name AS seller_name
        FROM orders o
        LEFT JOIN listings l ON l.id = o.listing_id
        LEFT JOIN users b ON b.id = o.buyer_id
        LEFT JOIN users s ON s.id = o.seller_id
        WHERE ${sql.join(where, ' AND ')}
        ORDER BY o.created_at DESC
        LIMIT 50
      `;
      const orders = rows.map(row => ({
        id: row.id,
        status: row.status,
        has_reviewed: row.has_reviewed,
        created_at: row.created_at,
        listing: row.listing_id
          ? { id: row.listing_id, title: row.listing_title, vertical: row.listing_vertical, price: row.listing_price }
          : null,
        buyer: row.buyer_id ? { id: row.buyer_id, full_name: row.buyer_name } : null,
        seller: row.seller_id ? { id: row.seller_id, full_name: row.seller_name } : null,
      }));
      return res.status(200).json({ orders });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'POST') {
    const { listing_id, seller_id } = req.body || {};
    if (!seller_id) return badRequest(res, 'seller_id is required');
    if (seller_id === user.id) return badRequest(res, 'Cannot place an order on your own listing');
    if (!isUuid(seller_id)) return badRequest(res, 'seller_id is not a valid id');
    if (listing_id && !isUuid(listing_id)) return badRequest(res, 'listing_id is not a valid id');

    try {
      const sellers = await query`SELECT id FROM users WHERE id = ${seller_id}`;
      if (!sellers[0]) return badRequest(res, 'Seller not found');
      if (listing_id) {
        const listings = await query`SELECT id FROM listings WHERE id = ${listing_id}`;
        if (!listings[0]) return badRequest(res, 'Listing not found');
      }

      const rows = await query`
        INSERT INTO orders (buyer_id, seller_id, listing_id, status)
        VALUES (${user.id}, ${seller_id}, ${listing_id || null}, 'requesting')
        RETURNING *
      `;
      return res.status(201).json({ order: rows[0] });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
