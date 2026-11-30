const { query, attachUsers } = require('../../lib/db');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const q = sanitizeText(req.query.q, 200).trim();
  const city = sanitizeText(req.query.city, 100).trim();
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  if (!q && !city) {
    return badRequest(res, 'Provide a search term or a city');
  }

  try {
    const term = q ? `%${q}%` : '%';
    const rows = await query`
      SELECT * FROM listings
      WHERE is_active = TRUE
        AND (${q} = '' OR title ILIKE ${term}
             OR description ILIKE ${term}
             OR category ILIKE ${term}
             OR EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE t ILIKE ${term}))
        AND (${city} = '' OR city = ${city})
      ORDER BY created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    const countRows = await query`
      SELECT count(*)::int AS count FROM listings
      WHERE is_active = TRUE
        AND (${q} = '' OR title ILIKE ${term}
             OR description ILIKE ${term}
             OR category ILIKE ${term}
             OR EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE t ILIKE ${term}))
        AND (${city} = '' OR city = ${city})
    `;

    const total = countRows[0]?.count ?? rows.length;
    const listings = await attachUsers(rows, 'user_id');

    // Track zero-result searches for the ops checklist.
    if (total === 0 && q) {
      try {
        await query`
          INSERT INTO search_log (query, city, results_count)
          VALUES (${q}, ${city || 'all'}, 0)
        `;
      } catch (logErr) {
        console.error('[Search] log failed:', logErr.message);
      }
    }

    return res.status(200).json({ listings, total, query: q, page: Math.floor(offset / limit) + 1, limit });
  } catch (err) {
    return serverError(res, err.message);
  }
};
