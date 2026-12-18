const { query, sql, attachUsers } = require('../../lib/db');
const { requireAuth, getUserFromRequest } = require('../../lib/auth');
const { notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isUuid } = require('../../lib/security');
const { stringList, priceOrNull, listingDetails } = require('../../lib/values');
const { attachPosters } = require('../../lib/people');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: req.method === 'GET' ? 120 : 30 })) return;
  const { id } = req.query;

  if (req.method === 'GET') {
    if (!isUuid(id)) return notFound(res, 'Listing not found');
    try {
      const rows = await query`SELECT * FROM listings WHERE id = ${id}`;
      if (!rows[0]) return notFound(res, 'Listing not found');
      // A sold or taken-down listing is gone for everyone but its seller.
      if (rows[0].is_active === false) {
        const viewer = await getUserFromRequest(req);
        if (!viewer || viewer.id !== rows[0].user_id) return notFound(res, 'Listing not found');
      }

      await query`UPDATE listings SET views = COALESCE(views, 0) + 1 WHERE id = ${id}`;

      const [listing] = await attachPosters(await attachUsers(rows, 'user_id', ['avatar_url']), 'user_id');
      return res.status(200).json({ listing });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'PUT') {
    const user = await requireAuth(req, res);
    if (!user) return;
    if (!isUuid(id)) return notFound(res, 'Listing not found');

    const { title, description, tags, price, photos, category, is_active, details } = req.body || {};

    try {
      const existing = await query`SELECT user_id FROM listings WHERE id = ${id}`;
      if (!existing[0]) return notFound(res, 'Listing not found');
      if (existing[0].user_id !== user.id) return res.status(403).json({ error: 'Not your listing' });

      const updates = [];
      if (title !== undefined) updates.push(sql`title = ${sanitizeText(title, 200)}`);
      if (description !== undefined) updates.push(sql`description = ${sanitizeText(description, 5000)}`);
      if (tags !== undefined) updates.push(sql`tags = ${stringList(tags, 40, 30)}`);
      if (price !== undefined) updates.push(sql`price = ${priceOrNull(price)}`);
      if (photos !== undefined) updates.push(sql`photos = ${stringList(photos, 2000, 12)}`);
      if (category !== undefined) updates.push(sql`category = ${sanitizeText(category, 100) || null}`);
      if (is_active !== undefined) updates.push(sql`is_active = ${is_active === true || is_active === 'true'}`);
      if (details !== undefined) updates.push(sql`details = ${JSON.stringify(listingDetails(details))}::jsonb`);

      const rows = updates.length
        ? await query`UPDATE listings SET ${sql.join(updates)} WHERE id = ${id} RETURNING *`
        : await query`SELECT * FROM listings WHERE id = ${id}`;

      return res.status(200).json({ listing: rows[0] });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  if (req.method === 'DELETE') {
    const user = await requireAuth(req, res);
    if (!user) return;
    if (!isUuid(id)) return notFound(res, 'Listing not found');

    try {
      const existing = await query`SELECT user_id FROM listings WHERE id = ${id}`;
      if (!existing[0]) return notFound(res, 'Listing not found');
      if (existing[0].user_id !== user.id) return res.status(403).json({ error: 'Not your listing' });

      await query`UPDATE listings SET is_active = FALSE WHERE id = ${id}`;

      return res.status(200).json({ message: 'Listing deleted' });
    } catch (err) {
      return serverError(res, err.message);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
