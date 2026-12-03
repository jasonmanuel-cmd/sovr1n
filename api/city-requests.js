const states = require('../lib/launch-states.json');
const { applySecurityHeaders, rateLimit } = require('../lib/security');
const { badRequest, serverError } = require('../lib/errors');
const { requireAdmin } = require('../lib/admin-auth');

function createHandler(query) {
  return async (req, res) => {
    applySecurityHeaders(res);
    res.setHeader('Cache-Control', 'no-store');
    if (!rateLimit(req, res, { limit: req.method === 'POST' ? 6 : 25, scope: 'city-requests-' + req.method })) return;
    if (!['HEAD','POST','GET'].includes(req.method)) {
      res.setHeader('Allow', 'HEAD, GET, POST');
      return res.status(405).json({error: 'Method not allowed'});
    }
    if (req.method === 'GET' && requireAdmin(req,res)) return;

    if (req.method === 'HEAD') {
      try {
        const rows = await query`
          SELECT COALESCE(has_table_privilege(to_regclass('public.city_requests'), 'INSERT'), false) AS ready
        `;
        return res.status(rows[0]?.ready === true ? 204 : 503).end();
      } catch {
        return res.status(503).end();
      }
    }

    try {
      if (req.method === 'GET') {
        const cities = await query`
          SELECT state, MIN(city) AS city, COUNT(*)::int AS count
          FROM city_requests GROUP BY state, city_key ORDER BY count DESC, state, city
        `;
        return res.status(200).json({cities});
      }

      const body = req.body || {};
      if (['state','city','email'].some(key => typeof body[key] !== 'string')) {
        return badRequest(res, 'Enter a state, city and email.');
      }
      const state = body.state.trim().toUpperCase();
      const city = body.city.normalize('NFKC').trim().replace(/\s+/g,' ');
      const email = body.email.trim().toLowerCase();
      const cityKey = city.toLocaleLowerCase('en-US');
      if (!Object.hasOwn(states,state) || city.length < 2 || city.length > 80 ||
          !/^\p{L}[\p{L}\p{M} .’'-]*$/u.test(city) || email.length > 254 || !/^\S+@[^\s@]+\.[^\s@]+$/.test(email) || email.split("@").length !== 2) {
        return badRequest(res, 'Enter a valid state, city and email.');
      }
      if (state === 'CA' && cityKey === 'bakersfield') {
        return badRequest(res, 'Bakersfield is already open.');
      }
      await query`
        INSERT INTO city_requests (state, city, city_key, email)
        VALUES (${state}, ${city}, ${cityKey}, ${email})
        ON CONFLICT (state, city_key, email) DO NOTHING
      `;
      // Keep duplicates indistinguishable from new submissions.
      return res.status(200).json({success:true});
    } catch {
      console.error('[city-requests] Storage unavailable.');
      return serverError(res);
    }
  };
}

module.exports = createHandler((strings,...values) => require('../lib/db').query(strings,...values));
module.exports.createHandler = createHandler;
