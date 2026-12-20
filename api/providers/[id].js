const { query, attachUsers } = require('../../lib/db');
const { attachPosters } = require('../../lib/people');
const { notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, isUuid } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { id } = req.query;
  if (!isUuid(id)) return notFound(res, 'Provider not found');

  try {
    const rows = await query`SELECT * FROM service_providers WHERE id = ${id}`;
    if (!rows[0]) return notFound(res, 'Provider not found');
    // Same shape as the list: the owner's chosen display name (poster), never
    // their legal name, which stays private outside a transaction.
    const [provider] = await attachPosters(await attachUsers(rows, 'user_id', ['avatar_url', 'city']), 'user_id');
    return res.status(200).json({ provider });
  } catch (err) {
    return serverError(res, err.message);
  }
};
