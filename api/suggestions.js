// /api/suggestions — the homepage suggestions box for beta testers.
//   POST { message, name?, contact? } -> saved (no sign-in needed)
//   GET  (admin header)              -> newest 200 suggestions
const { query } = require('../lib/db');
const { getUserFromRequest } = require('../lib/auth');
const { badRequest, serverError } = require('../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../lib/security');
const { requireAdmin } = require('../lib/admin-auth');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (!rateLimit(req, res, { limit: req.method === 'POST' ? 5 : 30, scope: 'suggestions-' + req.method })) return;

  try {
    if (req.method === 'GET') {
      if (requireAdmin(req, res)) return;
      const suggestions = await query`
        SELECT id, message, name, contact, user_id, created_at
        FROM suggestions ORDER BY created_at DESC LIMIT 200
      `;
      return res.status(200).json({ suggestions });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const message = sanitizeText(req.body?.message, 2000);
    if (message.length < 5) return badRequest(res, 'Tell us a little more (at least 5 characters)');
    const user = await getUserFromRequest(req).catch(() => null);
    await query`
      INSERT INTO suggestions (message, name, contact, user_id)
      VALUES (${message}, ${sanitizeText(req.body?.name, 120) || null},
              ${sanitizeText(req.body?.contact, 254) || null}, ${user?.id || null})
    `;
    return res.status(201).json({ success: true });
  } catch (error) {
    console.error('[Suggestions API]', error);
    return serverError(res);
  }
};
