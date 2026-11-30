const { query } = require('../../lib/db');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');
const { requireAdmin } = require('../../lib/admin-auth');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  // This endpoint lists tester names, emails, phones and notes, and can edit or
  // delete those records. It was reachable by anonymous GET/PATCH/DELETE, which
  // exposed every beta sign-up to anyone who guessed the URL.
  if (requireAdmin(req, res)) return;

  if (!rateLimit(req, res, { limit: 30 })) return;

  // GET /api/beta/testers - list all testers
  if (req.method === 'GET') {
    try {
      const data = await query`
        SELECT * FROM beta_signups ORDER BY signed_up_at DESC
      `;

      return res.status(200).json({
        success: true,
        testers: data || [],
        count: data?.length || 0
      });
    } catch (error) {
      console.error('[Get Testers]', error);
      return serverError(res);
    }
  }

  // PATCH /api/beta/testers/:id - update tester status
  if (req.method === 'PATCH') {
    try {
      const testerId = req.query.id;
      const { status, notes } = req.body;

      if (!testerId) {
        return badRequest(res, 'Tester ID required');
      }

      const rows = await query`
        UPDATE beta_signups SET
          status = COALESCE(${status || null}, status),
          notes = COALESCE(${notes !== undefined ? notes : null}, notes),
          updated_at = ${new Date().toISOString()}
        WHERE id = ${testerId}
        RETURNING *
      `;

      return res.status(200).json({
        success: true,
        tester: rows[0],
        message: 'Tester updated'
      });
    } catch (error) {
      console.error('[Update Tester]', error);
      return serverError(res);
    }
  }

  // DELETE /api/beta/testers/:id - remove tester
  if (req.method === 'DELETE') {
    try {
      const testerId = req.query.id;

      if (!testerId) {
        return badRequest(res, 'Tester ID required');
      }

      await query`DELETE FROM beta_signups WHERE id = ${testerId}`;

      return res.status(200).json({
        success: true,
        message: 'Tester removed'
      });
    } catch (error) {
      console.error('[Delete Tester]', error);
      return serverError(res);
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
