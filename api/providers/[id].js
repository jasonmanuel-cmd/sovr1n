const { query, attachUsers } = require('../../lib/db');
const { notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { id } = req.query;

  try {
    const rows = await query`SELECT * FROM service_providers WHERE id = ${id}`;
    if (!rows[0]) return notFound(res, 'Provider not found');
    const [provider] = await attachUsers(rows, 'user_id');
    return res.status(200).json({ provider });
  } catch (err) {
    return serverError(res, err.message);
  }
};
