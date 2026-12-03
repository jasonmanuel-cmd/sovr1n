const states = require('../lib/launch-states.json');
const { applySecurityHeaders, rateLimit } = require('../lib/security');
const { badRequest, serverError } = require('../lib/errors');
const { requireAdmin } = require('../lib/admin-auth');

const PAGE_SIZE = 25;

function detailParameters(req) {
  // Prefer the original query string to detect repeated parameters and retain compatibility
  // with the node dev server and request harness.
  const raw = new URL(req.url || '/', 'http://localhost').searchParams;
  const params = raw.size ? raw : req.query || raw;
  const get = key => params instanceof URLSearchParams
    ? (params.getAll(key).length > 1 ? [] : params.get(key) ?? undefined)
    : params[key];
  const state = get('state');
  const cityKey = get('city_key');
  const pageValue = get('page');
  if ([state, cityKey, pageValue].every(value => value === undefined)) return null;
  if (typeof state !== 'string' || !Object.hasOwn(states, state) ||
      typeof cityKey !== 'string' || cityKey.length < 2 || cityKey.length > 160 ||
      !/^\p{L}[\p{L}\p{M} .''-]*$/u.test(cityKey) ||
      (pageValue !== undefined && (typeof pageValue !== 'string' || !/^[1-9]\d{0,5}$/.test(pageValue)))) return false;
  return {state, cityKey, page: Number(pageValue || 1)};
}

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
        const detail = detailParameters(req);
        if (detail === false) return badRequest(res, 'Select a valid city and state.');
        if (detail) {
          const {state, cityKey, page} = detail;
          const offset = (page - 1) * PAGE_SIZE;
          const rows = await query`
            SELECT email, requested_at FROM city_requests
            WHERE state = ${state} AND city_key = ${cityKey}
            ORDER BY requested_at DESC NULLS LAST, email ASC
            LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}
          `;
          return res.status(200).json({
            state, city_key: cityKey, page, page_size: PAGE_SIZE,
            requests: rows.slice(0, PAGE_SIZE).map(({email, requested_at}) => ({email, requested_at})), has_next_page: rows.length > PAGE_SIZE
          });
        }
        const cities = await query`
          SELECT state, city_key, MIN(city) AS city, COUNT(*)::int AS count, MAX(requested_at) AS latest_requested_at
          FROM city_requests GROUP BY state, city_key ORDER BY count DESC, state, city
        `;
        return res.status(200).json({cities: cities.map(({state, city, city_key, count, latest_requested_at}) => ({
          state, city, count,
          ...(city_key !== undefined ? {city_key} : {}),
          ...(latest_requested_at !== undefined ? {latest_requested_at} : {})
        }))});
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
          !/^\p{L}[\p{L}\p{M} .''-]*$/u.test(city) || email.length > 254 || !/^\S+@[^\s@]+\.[^\s@]+$/.test(email) || email.split("@").length !== 2) {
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
