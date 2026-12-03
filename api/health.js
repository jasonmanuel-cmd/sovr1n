const { applySecurityHeaders, rateLimit } = require('../lib/security');
const { query } = require('../lib/db');
const { env } = require('../lib/env');
const gateway = require('../lib/ai-gateway');

// GET /api/health          — is the function up, and are the variables set?
// GET /api/health?deep=1   — also call each Neon service once and report
//                            whether it answered. No values are returned,
//                            only yes/no and a short reason.
//
// Deep results are remembered for a short time so repeated requests cannot
// be used to hammer the database or the gateway.
const DEEP_TTL_MS = 30000;
let deepCache = null;

async function checkDatabase() {
  if (!env('DATABASE_URL')) return { ok: false, reason: 'not_configured' };
  try {
    const rows = await query`SELECT to_regclass('public.users') IS NOT NULL AS has_users`;
    return rows[0] && rows[0].has_users ? { ok: true } : { ok: false, reason: 'schema_missing' };
  } catch (err) {
    console.error('[health] database check failed:', err.message || err.code || err);
    return { ok: false, reason: 'unreachable' };
  }
}

async function checkAiGateway() {
  if (!gateway.isConfigured()) return { ok: false, reason: 'not_configured' };
  const model = gateway.defaultModel();
  try {
    const models = await gateway.listModels();
    const entry = models.find(m => m && m.id === model);
    if (!entry) return { ok: false, model, reason: 'model_not_in_catalog' };
    if (entry.enabled === false) {
      return { ok: false, model, reason: entry.unavailable_reason || 'model_disabled' };
    }
    return { ok: true, model };
  } catch (err) {
    console.error('[health] AI gateway check failed:', err.message);
    return { ok: false, model, reason: err.status === 401 ? 'token_rejected' : 'unreachable' };
  }
}

async function deepChecks() {
  const now = Date.now();
  if (deepCache && now - deepCache.at < DEEP_TTL_MS) return deepCache.checks;
  const [database, aiGateway] = await Promise.all([checkDatabase(), checkAiGateway()]);
  const checks = { database, aiGateway };
  deepCache = { at: now, checks };
  return checks;
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60, scope: '/api/health' })) return;

  const body = {
    ok: true,
    env: {
      hasDatabaseUrl: !!env('DATABASE_URL'),
      hasJwtSecret: !!env('JWT_SECRET'),
      hasAiGateway: gateway.isConfigured(),
    },
  };

  const deep = req.query && (req.query.deep === '1' || req.query.deep === 'true');
  if (deep) body.checks = await deepChecks();

  res.status(200).json(body);
};
