const { query, sql, attachUsers } = require('../../lib/db');
const { attachPosters } = require('../../lib/people');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 200) : '';
  const city = sanitizeText(req.query.city, 100);
  const type = sanitizeText(req.query.type, 20);
  const category = sanitizeText(req.query.category, 100);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

  if (!q.trim()) return badRequest(res, 'Search query (q) is required');

  const offset = (page - 1) * limit;
  const searchTags = q.toLowerCase().split(/\s+/).filter(Boolean);
  // Characters with a meaning inside a LIKE pattern are treated as spaces.
  const textQuery = q.replace(/[%_,()'"\\]/g, ' ').trim();

  // Match words in the title or description, or any overlap with the tags.
  const matches = [sql`tags && ${searchTags}::text[]`];
  if (textQuery) {
    const pattern = `%${textQuery}%`;
    matches.push(sql`title ILIKE ${pattern}`, sql`description ILIKE ${pattern}`);
  }

  const where = [sql`is_active = TRUE`, sql`(${sql.join(matches, ' OR ')})`];
  if (city) where.push(sql`city = ${city}`);
  if (type) where.push(sql`type = ${type}`);
  if (category) where.push(sql`category = ${category}`);

  try {
    const rows = await query`
      SELECT * FROM listings
      WHERE ${sql.join(where, ' AND ')}
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    const listings = await attachPosters(await attachUsers(rows, 'user_id', ['full_name', 'avatar_url']), 'user_id');
    const resultsCount = listings.length;

    if (resultsCount === 0) {
      // Zero-result searches are kept for the ops checklist; never fail the
      // search because the log could not be written.
      try {
        await query`
          INSERT INTO search_log (query, city, results_count)
          VALUES (${q}, ${city || 'Bakersfield'}, 0)
        `;
      } catch (logErr) {
        console.error('[Search] log failed:', logErr.message);
      }
    }

    return res.status(200).json({ listings, total: resultsCount, query: q, page, limit });
  } catch (err) {
    return serverError(res, err.message);
  }
};
