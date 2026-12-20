// ============================================================
// API tests. Every handler runs against a real Postgres server
// through the same driver the app uses (see test/helpers/database.js),
// so SQL that Postgres would reject fails here too. Auth is real as
// well: scrypt password hashes and signed JWTs.
//
// Without a Postgres (no TEST_DATABASE_URL and no embedded-postgres
// installed) the database-backed tests are skipped, and say so.
// ============================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.JWT_SECRET = 'test-secret';
process.env.ADMIN_SECRET = 'test-admin-secret';

const ROOT = path.join(__dirname, '..');
const database = require('./helpers/database');
const appDb = require(path.join(ROOT, 'lib', 'db.js'));
const { signSession } = require(path.join(ROOT, 'lib', 'auth.js'));
const { hashPassword, verifyPassword } = require(path.join(ROOT, 'lib', 'passwords.js'));

const SKIP = 'no Postgres available: set TEST_DATABASE_URL or run `npm i --no-save embedded-postgres`';
const PASSWORD = 'Secret123';
const PASSWORD_HASH = hashPassword(PASSWORD); // hashed once; scrypt is slow on purpose
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let db = null; // the test database, or null when none is available
let f = null;  // fixtures for the current test

test.before(async () => {
  db = await database.start();
  if (db) process.env.DATABASE_URL = db.url;
  else console.log(`\n  NOTE: database-backed API tests are skipped (${SKIP}).\n`);
});

test.after(async () => {
  await appDb.closePool();
  if (db) await db.stop();
});

// ---------------------------------------------------------------
// Fixtures: three people and one of everything they can own.
// ---------------------------------------------------------------
async function insert(table, row) {
  const columns = Object.keys(row);
  const [created] = await db.sql(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    columns.map(c => row[c])
  );
  return created;
}

async function seed() {
  const person = (email, name, extra = {}) => insert('users', {
    email, password_hash: PASSWORD_HASH, full_name: name, city: 'Bakersfield', roles: ['customer'], ...extra,
  });
  const ada = await person('ada@example.com', 'Ada Poster', { business_name: 'Ada Moves', phone: '(661) 555-0101' });
  const ben = await person('ben@example.com', 'Ben Driver', { vehicle_class: 'hotshot' });
  const cy = await person('cy@example.com', 'Cy Bystander');

  const desk = await insert('listings', {
    user_id: ada.id, city: 'Bakersfield', type: 'market', title: 'Oak desk', description: 'Solid oak, light wear',
    tags: ['furniture', 'desk'], price: 120, category: 'furniture', created_at: '2026-01-02T00:00:00Z',
  });
  const mowing = await insert('listings', {
    user_id: ben.id, city: 'Delano', type: 'service', title: 'Lawn mowing', description: 'Weekly yard care',
    tags: ['yard'], price: 40, category: 'yard', created_at: '2026-01-03T00:00:00Z',
  });
  const hidden = await insert('listings', {
    user_id: ada.id, city: 'Bakersfield', type: 'market', title: 'Sold lamp', description: 'Gone',
    tags: ['furniture'], is_active: false, created_at: '2026-01-04T00:00:00Z',
  });

  const sofaLoad = await insert('loads', {
    poster_id: ada.id, city: 'Bakersfield', title: 'Move a sofa', description: 'Two flights of stairs',
    cargo_tier: 'medium', pickup_address: '100 A St, Bakersfield 93301', dropoff_address: '200 B St, Bakersfield 93304',
    offered_price: 80, status: 'open',
  });

  const adaMoves = await insert('service_providers', {
    user_id: ada.id, city: 'Bakersfield', business_name: 'Ada Moves', category: 'moving', is_active: true, rating_avg: 4.5, rating_count: 2,
  });
  const benYard = await insert('service_providers', {
    user_id: ben.id, city: 'Bakersfield', business_name: 'Ben Yard Care', category: 'yard', is_active: false,
  });

  // Ben is buying Ada's desk.
  const order = await insert('orders', { buyer_id: ben.id, seller_id: ada.id, listing_id: desk.id, status: 'requesting' });

  return { ada, ben, cy, desk, mowing, hidden, sofaLoad, adaMoves, benYard, order };
}

// A test that needs the database: starts from freshly seeded tables.
function dbTest(name, fn) {
  test(name, async t => {
    if (!db) return t.skip(SKIP);
    await db.reset();
    f = await seed();
    await fn(t);
  });
}

// ---------------------------------------------------------------
// Calling handlers the way Vercel does.
// ---------------------------------------------------------------
let requestCount = 0;

async function api(file, { method = 'GET', query = {}, body, as, headers = {}, ip } = {}) {
  const handler = require(path.join(ROOT, file));
  requestCount += 1;
  const search = new URLSearchParams(query).toString();
  const req = {
    method,
    query,
    body, // undefined when nothing was sent, as on Vercel
    url: `/${file.replace(/\.js$/, '')}${search ? `?${search}` : ''}`,
    headers: {
      // A different address per request, so rate limits never leak between tests.
      'x-forwarded-for': ip || `10.${(requestCount >> 16) & 255}.${(requestCount >> 8) & 255}.${requestCount & 255}`,
      ...(as ? { authorization: `Bearer ${signSession(as).accessToken}` } : {}),
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
  };
  const res = {
    statusCode: null,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(key, value) { this.headers[key] = value; return this; },
    json(payload) { this.body = payload; return this; },
    end(payload) { if (payload !== undefined) this.body = payload; return this; },
  };

  const logged = [];
  const realError = console.error;
  console.error = (...args) => logged.push(args.map(a => (a && a.message) || String(a)).join(' '));
  try {
    await handler(req, res);
  } finally {
    console.error = realError;
  }
  return { status: res.statusCode, body: res.body, headers: res.headers, logged };
}

async function withFetch(stub, fn) {
  const real = global.fetch;
  global.fetch = stub;
  try { return await fn(); } finally { global.fetch = real; }
}

async function withEnv(vars, fn) {
  const saved = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { return await fn(); } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const GATEWAY = { NEON_AI_GATEWAY_BASE_URL: 'https://gateway.example', NEON_AI_GATEWAY_TOKEN: 'nt_test', AI_MODEL: undefined };

// ---------------------------------------------------------------
// Schema
// ---------------------------------------------------------------
dbTest('schema.sql can be applied again and leaves one updated_at trigger per table', async () => {
  await db.sql(fs.readFileSync(path.join(ROOT, 'neon', 'schema.sql'), 'utf8'));
  const triggers = await db.sql(
    `SELECT c.relname AS tbl, t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace ORDER BY 1`
  );
  assert.equal(triggers.length, 9);
  for (const trigger of triggers) assert.equal(trigger.name, `set_${trigger.tbl}_updated_at`);

  const [before] = await db.sql('SELECT updated_at FROM users WHERE id = $1', [f.ada.id]);
  await new Promise(resolve => setTimeout(resolve, 15));
  await db.sql(`UPDATE users SET phone = '(661) 555-0199' WHERE id = $1`, [f.ada.id]);
  const [after] = await db.sql('SELECT updated_at FROM users WHERE id = $1', [f.ada.id]);
  assert.ok(after.updated_at > before.updated_at, 'updated_at must move on UPDATE');
});

// ---------------------------------------------------------------
// Every route, every method the app sends: never a 5xx, always JSON.
// ---------------------------------------------------------------
dbTest('every route answers every request shape without a server error', async t => {
  const loadPost = { title: 'Desk', pickupAddress: 'A', dropoffAddress: 'B', cargoTier: 'small', offeredPrice: '25' };
  const routes = [
    ['api/health.js', 'GET', {}],
    ['api/health.js', 'GET', { query: { deep: '1' } }],
    ['api/auth/login.js', 'POST', { body: { email: 'ada@example.com', password: PASSWORD } }],
    ['api/auth/register.js', 'POST', { body: { firstName: 'N', lastName: 'U', businessName: 'NU', phone: '6615550100', email: 'nu@example.com', password: PASSWORD } }],
    ['api/auth/logout.js', 'POST', {}],
    ['api/auth/profile.js', 'GET', {}],
    ['api/auth/profile.js', 'GET', { query: { view: 'dashboard' } }],
    ['api/auth/profile.js', 'PUT', { body: { addRole: 'driver' } }],
    ['api/listings/index.js', 'GET', { query: { city: 'Bakersfield', limit: '50' } }],
    ['api/listings/index.js', 'GET', { query: { city: 'Bakersfield', limit: '50', type: 'market' } }],
    ['api/listings/index.js', 'GET', {}],
    ['api/listings/index.js', 'POST', { body: { title: 'Chair', type: 'market' } }],
    ['api/listings/[id].js', 'GET', { id: 'desk' }],
    ['api/listings/[id].js', 'PUT', { id: 'desk', body: { title: 'Oak desk (updated)' } }],
    ['api/listings/[id].js', 'DELETE', { id: 'desk' }],
    ['api/listings/search.js', 'GET', { query: { q: 'desk', city: 'Bakersfield', limit: '50' } }],
    ['api/loads/index.js', 'GET', { query: { city: 'Bakersfield', status: 'open', limit: '20' } }],
    ['api/loads/index.js', 'GET', { query: { city: 'Bakersfield', status: 'open', limit: '50' } }],
    ['api/loads/index.js', 'GET', { query: { city: 'Bakersfield', cargoTier: 'medium', page: '1', limit: '20' } }],
    ['api/loads/index.js', 'POST', { body: loadPost }],
    ['api/loads/[id].js', 'GET', { id: 'sofaLoad' }],
    ['api/loads/[id].js', 'PUT', { id: 'sofaLoad', body: { ...loadPost, city: 'Bakersfield', timeframe: '', priorDamage: '', vehicleType: '' } }],
    ['api/loads/[id].js', 'DELETE', { id: 'sofaLoad' }],
    ['api/loads/update-status.js', 'PUT', { id: 'sofaLoad', body: { status: 'cancelled' } }],
    ['api/providers/index.js', 'GET', { query: { city: 'Bakersfield', limit: '20' } }],
    ['api/providers/index.js', 'GET', { query: { city: 'Bakersfield', limit: '50' } }],
    ['api/providers/index.js', 'POST', { as: 'cy', body: { businessName: 'Cy Co' } }],
    ['api/providers/[id].js', 'GET', { id: 'adaMoves' }],
    ['api/orders/index.js', 'GET', {}],
    ['api/orders/index.js', 'POST', { as: 'cy', body: { seller_id: 'ada' } }],
    ['api/orders/[id].js', 'GET', { id: 'order' }],
    ['api/orders/[id].js', 'PUT', { id: 'order', body: { status: 'in_progress' } }],
    ['api/reviews/index.js', 'POST', { as: 'ben', body: { order_id: 'order', rating: 5 } }],
    ['api/contracts/generate.js', 'POST', { body: {} }],
    ['api/driver/verify.js', 'POST', { body: { licenseNumber: 'D1234567', licenseState: 'CA', vehicleClass: 'hotshot' } }],
    ['api/ai/describe.js', 'POST', { body: { title: 'Oak desk', kind: 'listing' } }],
    ['api/beta/testers.js', 'GET', {}],
    ['api/users/[id].js', 'GET', { id: 'ada' }],
    ['api/users/avatar.js', 'GET', { query: { id: UNKNOWN_ID } }],
    ['api/users/avatar.js', 'PUT', { body: { image: 'data:image/png;base64,iVBORw0KGgo=' } }],
    ['api/users/avatar.js', 'DELETE', {}],
    ['api/messages/index.js', 'GET', {}],
    ['api/messages/index.js', 'GET', { query: { with: 'ben' } }],
    ['api/messages/index.js', 'POST', { body: { to: 'ben', text: 'Is the desk still available?' } }],
    ['api/equipment/index.js', 'GET', { query: { city: 'Bakersfield' } }],
    ['api/equipment/index.js', 'POST', { body: { vehicleClass: 'medium', equipmentType: 'flatbed' } }],
    ['api/events/index.js', 'GET', { query: { city: 'Bakersfield' } }],
    ['api/events/index.js', 'POST', { body: { title: 'Market day', startsAt: new Date(Date.now() + 86400000).toISOString() } }],
    ['api/events/index.js', 'DELETE', { query: { id: UNKNOWN_ID } }],
    ['api/suggestions.js', 'POST', { body: { message: 'Add a dark mode please' } }],
    ['api/suggestions.js', 'GET', {}],
  ];

  // Fixture names in a body ("ada", "order") stand for that row's id.
  const resolve = value => (typeof value === 'string' && f[value] ? f[value].id : value);
  // The AI service, standing in for both of its endpoints.
  const gateway = async url => ({
    ok: true,
    status: 200,
    json: async () => (String(url).endsWith('/v1/models')
      ? { data: [{ id: 'gpt-5-mini', enabled: true }] }
      : { choices: [{ message: { content: 'A draft.' } }] }),
  });

  for (const [file, method, spec] of routes) {
    for (const who of ['signed in', 'signed out', 'malformed id']) {
      if (who === 'malformed id' && !spec.id) continue;
      await t.test(`${method} ${file} ${JSON.stringify(spec.query || spec.body || {}).slice(0, 60)} (${who})`, async () => {
        await db.reset();
        f = await seed();
        const body = spec.body && Object.fromEntries(Object.entries(spec.body).map(([k, v]) => [k, resolve(v)]));
        const query = Object.fromEntries(Object.entries(spec.query || {}).map(([k, v]) => [k, resolve(v)]));
        if (spec.id) query.id = who === 'malformed id' ? 'not-a-uuid' : f[spec.id].id;
        const { status, body: answer, logged } = await withEnv(GATEWAY, () => withFetch(gateway, () => api(file, {
          method, query, body,
          as: who === 'signed out' ? undefined : f[spec.as || 'ada'],
        })));
        assert.ok(status >= 200 && status < 500, `answered ${status}: ${JSON.stringify(answer)} ${logged.join(' | ')}`);
        assert.ok(answer && typeof answer === 'object', 'answers with JSON');
        if (who === 'malformed id' && method === 'GET') assert.equal(status, 404);
      });
    }
  }
});

// ---------------------------------------------------------------
// Listings
// ---------------------------------------------------------------
dbTest('GET /listings filters, pages, counts, and embeds the owner', async () => {
  let r = await api('api/listings/index.js', { query: { city: 'Bakersfield', limit: '50' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk'], 'inactive listings and other cities are left out');
  assert.equal(r.body.total, 1);
  assert.equal(r.body.page, 1);
  assert.equal(r.body.limit, 50);
  assert.deepEqual(r.body.listings[0].users, { avatar_url: null });
  assert.deepEqual(r.body.listings[0].tags, ['furniture', 'desk']);
  assert.equal(Number(r.body.listings[0].price), 120);

  r = await api('api/listings/index.js', {});
  assert.deepEqual(r.body.listings.map(l => l.title), ['Lawn mowing', 'Oak desk'], 'newest first');
  assert.equal(r.body.total, 2);
  assert.equal(r.body.limit, 20, 'default page size');

  r = await api('api/listings/index.js', { query: { type: 'service' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Lawn mowing']);
  r = await api('api/listings/index.js', { query: { category: 'furniture' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk']);
  r = await api('api/listings/index.js', { query: { city: 'Nowhere' } });
  assert.deepEqual(r.body, { listings: [], total: 0, page: 1, limit: 20 });

  r = await api('api/listings/index.js', { query: { limit: '1', page: '2' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk']);
  assert.equal(r.body.total, 2);
  assert.equal(r.body.page, 2);

  // Values that are not numbers fall back to sensible paging.
  r = await api('api/listings/index.js', { query: { limit: 'lots', page: '-4' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.page, 1);
  assert.equal(r.body.limit, 20);
  r = await api('api/listings/index.js', { query: { limit: '5000' } });
  assert.equal(r.body.limit, 100);
});

dbTest('POST /listings needs a signed-in user and valid input, and stores what was sent', async () => {
  let r = await api('api/listings/index.js', { method: 'POST', body: { title: 'Chair', type: 'market' } });
  assert.equal(r.status, 401);

  r = await api('api/listings/index.js', { method: 'POST', as: f.cy, body: { type: 'market' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Title and type are required');
  r = await api('api/listings/index.js', { method: 'POST', as: f.cy, body: { title: 'Chair', type: 'rental' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Type must be market or service');
  r = await api('api/listings/index.js', { method: 'POST', as: f.cy });
  assert.equal(r.status, 400, 'a request with no body is a bad request, not a crash');

  r = await api('api/listings/index.js', {
    method: 'POST', as: f.cy,
    body: { title: 'Chair', type: 'market', description: 'Wooden', tags: ['furniture', 'wood'], price: '15.50', photos: ['https://example.com/a.jpg'], category: 'furniture', city: 'Delano' },
  });
  assert.equal(r.status, 201);
  const [row] = await db.sql('SELECT * FROM listings WHERE id = $1', [r.body.listing.id]);
  assert.equal(row.user_id, f.cy.id);
  assert.equal(row.city, 'Delano');
  assert.equal(row.title, 'Chair');
  assert.deepEqual(row.tags, ['furniture', 'wood']);
  assert.deepEqual(row.photos, ['https://example.com/a.jpg']);
  assert.equal(row.price, '15.50');
  assert.equal(row.is_active, true);

  // The form sends empty strings for fields left blank.
  r = await api('api/listings/index.js', { method: 'POST', as: f.cy, body: { title: 'Free pallet', type: 'market', price: '', tags: '', category: '' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.listing.city, 'Bakersfield');
  assert.equal(r.body.listing.price, null);
  assert.deepEqual(r.body.listing.tags, []);
  assert.equal(r.body.listing.category, null);
  assert.equal(r.body.listing.description, '');
});

dbTest('GET /listings/:id returns the listing, counts the view, and 404s for unknown ids', async () => {
  let r = await api('api/listings/[id].js', { query: { id: f.desk.id } });
  assert.equal(r.status, 200);
  assert.equal(r.body.listing.title, 'Oak desk');
  assert.deepEqual(r.body.listing.users, { avatar_url: null });
  await api('api/listings/[id].js', { query: { id: f.desk.id } });
  const [row] = await db.sql('SELECT views FROM listings WHERE id = $1', [f.desk.id]);
  assert.equal(row.views, 2);

  for (const id of [UNKNOWN_ID, 'listing-1', '']) {
    r = await api('api/listings/[id].js', { query: { id } });
    assert.equal(r.status, 404, `id ${JSON.stringify(id)}`);
    assert.equal(r.body.error, 'Listing not found');
  }
});

dbTest('PUT and DELETE /listings/:id are for the owner only', async () => {
  let r = await api('api/listings/[id].js', { method: 'PUT', query: { id: f.desk.id }, body: { title: 'X' } });
  assert.equal(r.status, 401);
  r = await api('api/listings/[id].js', { method: 'PUT', query: { id: f.desk.id }, as: f.ben, body: { title: 'Hijacked' } });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Not your listing');
  r = await api('api/listings/[id].js', { method: 'DELETE', query: { id: f.desk.id }, as: f.ben });
  assert.equal(r.status, 403);
  r = await api('api/listings/[id].js', { method: 'PUT', query: { id: UNKNOWN_ID }, as: f.ada, body: { title: 'X' } });
  assert.equal(r.status, 404);

  r = await api('api/listings/[id].js', {
    method: 'PUT', query: { id: f.desk.id }, as: f.ada,
    body: { title: 'Oak desk, refinished', price: 150, tags: ['furniture'] },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.listing.title, 'Oak desk, refinished');
  assert.equal(r.body.listing.price, '150.00');
  assert.deepEqual(r.body.listing.tags, ['furniture']);
  assert.equal(r.body.listing.description, 'Solid oak, light wear', 'fields that were not sent stay as they were');

  r = await api('api/listings/[id].js', { method: 'PUT', query: { id: f.desk.id }, as: f.ada, body: {} });
  assert.equal(r.status, 200, 'nothing to change is not an error');
  assert.equal(r.body.listing.title, 'Oak desk, refinished');

  r = await api('api/listings/[id].js', { method: 'DELETE', query: { id: f.desk.id }, as: f.ada });
  assert.equal(r.status, 200);
  assert.equal(r.body.message, 'Listing deleted');
  r = await api('api/listings/index.js', { query: { city: 'Bakersfield' } });
  assert.deepEqual(r.body.listings, [], 'a deleted listing leaves the public list');
  const [row] = await db.sql('SELECT is_active FROM listings WHERE id = $1', [f.desk.id]);
  assert.equal(row.is_active, false, 'the row is kept, marked inactive');
});

dbTest('GET /listings/search matches title, description, and tags, and logs searches with no result', async () => {
  let r = await api('api/listings/search.js', { query: { city: 'Bakersfield' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Search query (q) is required');

  r = await api('api/listings/search.js', { query: { q: 'desk', city: 'Bakersfield', limit: '50' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk']);
  assert.deepEqual(r.body.listings[0].users, { avatar_url: null });
  assert.equal(r.body.total, 1);
  assert.equal(r.body.query, 'desk');
  assert.equal(r.body.page, 1);
  assert.equal(r.body.limit, 50);

  r = await api('api/listings/search.js', { query: { q: 'WEAR' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk'], 'description, any letter case');
  r = await api('api/listings/search.js', { query: { q: 'yard tools' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Lawn mowing'], 'any word matching a tag');
  r = await api('api/listings/search.js', { query: { q: 'furniture' } });
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk'], 'inactive listings never match');
  r = await api('api/listings/search.js', { query: { q: 'desk', type: 'service' } });
  assert.deepEqual(r.body.listings, []);
  r = await api('api/listings/search.js', { query: { q: 'desk', city: 'Delano' } });
  assert.deepEqual(r.body.listings, []);

  // Pattern characters in the query are text, not wildcards.
  await db.sql('TRUNCATE search_log');
  r = await api('api/listings/search.js', { query: { q: '%' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.listings, []);
  r = await api('api/listings/search.js', { query: { q: "o'brien_100%" } });
  assert.equal(r.status, 200);

  await db.sql('TRUNCATE search_log');
  r = await api('api/listings/search.js', { query: { q: 'unicorn saddle' } });
  assert.deepEqual(r.body, { listings: [], total: 0, query: 'unicorn saddle', page: 1, limit: 20 });
  r = await api('api/listings/search.js', { query: { q: 'unicorn', city: 'Delano' } });
  const log = await db.sql('SELECT query, city, results_count FROM search_log ORDER BY created_at');
  assert.deepEqual(log, [
    { query: 'unicorn saddle', city: 'Bakersfield', results_count: 0 },
    { query: 'unicorn', city: 'Delano', results_count: 0 },
  ]);

  r = await api('api/listings/search.js', { method: 'POST', query: { q: 'desk' } });
  assert.equal(r.status, 405);
});

// ---------------------------------------------------------------
// Loads
// ---------------------------------------------------------------
dbTest('GET /loads filters by city, status, and cargo tier, and pages by page number', async () => {
  for (let i = 1; i <= 3; i++) {
    await insert('loads', {
      poster_id: f.ben.id, city: 'Bakersfield', title: `Pallet ${i}`, cargo_tier: 'large',
      pickup_address: 'A', dropoff_address: 'B', offered_price: 10 * i, status: i === 3 ? 'cancelled' : 'open',
      created_at: `2026-02-0${i}T00:00:00Z`,
    });
  }

  let r = await api('api/loads/index.js', { query: { city: 'Bakersfield', status: 'open', limit: '20' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.loads.map(l => l.title), ['Move a sofa', 'Pallet 2', 'Pallet 1']);
  assert.equal(r.body.total, 3);
  assert.equal(r.body.page, 1);
  assert.equal(r.body.limit, 20);
  assert.deepEqual(r.body.loads[0].users, { city: 'Bakersfield', avatar_url: null });

  r = await api('api/loads/index.js', { query: { city: 'Bakersfield', cargoTier: 'large' } });
  assert.deepEqual(r.body.loads.map(l => l.title), ['Pallet 3', 'Pallet 2', 'Pallet 1']);
  r = await api('api/loads/index.js', { query: { cargoTier: 'enormous' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Invalid cargo tier');

  // The transport board asks for pages by number (Marketplace.loadBoard).
  r = await api('api/loads/index.js', { query: { city: 'Bakersfield', page: '1', limit: '2' } });
  assert.deepEqual(r.body.loads.map(l => l.title), ['Move a sofa', 'Pallet 3']);
  r = await api('api/loads/index.js', { query: { city: 'Bakersfield', page: '2', limit: '2' } });
  assert.deepEqual(r.body.loads.map(l => l.title), ['Pallet 2', 'Pallet 1']);
  assert.equal(r.body.page, 2);
  assert.equal(r.body.total, 4);
  r = await api('api/loads/index.js', { query: { city: 'Bakersfield', page: '3', limit: '2' } });
  assert.deepEqual(r.body.loads, []);

  r = await api('api/loads/index.js', {});
  assert.equal(r.body.total, 4, 'no filters at all');
});

// What Marketplace.parseLoadDescription (public/app/marketplace.js) reads back.
function parseLoadDescription(text) {
  const grab = label => (text.match(new RegExp('^' + label + ':\\s*(.+)$', 'mi')) || [])[1] || '';
  const summary = text.split('\n')
    .filter(line => line.trim() !== '—' && !/^(Delivery timeframe|Prior damage|Vehicle needed):/i.test(line))
    .join('\n').trim();
  return { summary, timeframe: grab('Delivery timeframe'), priorDamage: grab('Prior damage'), vehicle: grab('Vehicle needed') };
}

dbTest('POST /loads stores the form fields, including the details the board parses back out', async () => {
  // Exactly what the post-load form submits: every field as a string.
  const form = {
    title: 'Fridge to Oildale', description: 'Ground floor both ends', pickupAddress: '1 Main St 93301',
    dropoffAddress: '9 Oak Ave 93308', cargoTier: 'large', weightKg: '90', dimensions: '70x30x30 in',
    offeredPrice: '120', timeframe: 'Saturday morning', priorDamage: 'Dent on left door',
    vehicleType: 'hotshot', city: 'Bakersfield',
  };

  let r = await api('api/loads/index.js', { method: 'POST', body: form });
  assert.equal(r.status, 401);

  r = await api('api/loads/index.js', { method: 'POST', as: f.ben, body: form });
  assert.equal(r.status, 201);
  const load = r.body.load;
  assert.equal(load.poster_id, f.ben.id);
  assert.equal(load.status, 'open');
  assert.equal(load.cargo_tier, 'large');
  assert.equal(load.weight_kg, '90.00');
  assert.equal(load.offered_price, '120.00');
  assert.equal(load.dimensions, '70x30x30 in');
  assert.deepEqual(load.users, { city: 'Bakersfield', avatar_url: null });
  assert.equal(load.description, [
    'Ground floor both ends', '—',
    'Delivery timeframe: Saturday morning',
    'Prior damage: Dent on left door',
    'Vehicle needed: Hot Shot (F250/350 + flatbed)',
  ].join('\n'));
  assert.deepEqual(parseLoadDescription(load.description), {
    summary: 'Ground floor both ends',
    timeframe: 'Saturday morning',
    priorDamage: 'Dent on left door',
    vehicle: 'Hot Shot (F250/350 + flatbed)',
  });

  // Blank optional fields: no weight, no extra lines.
  r = await api('api/loads/index.js', {
    method: 'POST', as: f.ben,
    body: { ...form, weightKg: '', dimensions: '', timeframe: '', priorDamage: '', vehicleType: '', description: 'Just a box' },
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.load.weight_kg, null);
  assert.equal(r.body.load.dimensions, null);
  assert.equal(r.body.load.description, 'Just a box');

  for (const [change, message] of [
    [{ title: '' }, 'Title, pickup, drop-off, cargo tier, and a positive offered price are required'],
    [{ offeredPrice: '0' }, 'Title, pickup, drop-off, cargo tier, and a positive offered price are required'],
    [{ offeredPrice: 'free' }, 'Title, pickup, drop-off, cargo tier, and a positive offered price are required'],
    [{ cargoTier: 'colossal' }, 'Invalid cargo tier'],
    [{ weightKg: '-5' }, 'Weight must be a positive number'],
    [{ weightKg: 'heavy' }, 'Weight must be a positive number'],
    [{ offeredPrice: '1e12' }, 'Offered price is too large'],
  ]) {
    r = await api('api/loads/index.js', { method: 'POST', as: f.ben, body: { ...form, ...change } });
    assert.equal(r.status, 400, JSON.stringify(change));
    assert.equal(r.body.error, message);
  }
  r = await api('api/loads/index.js', { method: 'POST', as: f.ben });
  assert.equal(r.status, 400, 'no body at all');
  r = await api('api/loads/index.js', { method: 'PATCH', as: f.ben });
  assert.equal(r.status, 405);
});

dbTest('GET /loads/:id returns the load with its poster and 404s for unknown ids', async () => {
  let r = await api('api/loads/[id].js', { query: { id: f.sofaLoad.id } });
  assert.equal(r.status, 200);
  assert.equal(r.body.load.title, 'Move a sofa');
  assert.deepEqual(r.body.load.users, { city: 'Bakersfield', avatar_url: null });

  for (const id of [UNKNOWN_ID, 'load-1']) {
    r = await api('api/loads/[id].js', { query: { id } });
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Load not found');
  }
  r = await api('api/loads/[id].js', { query: {} });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'A load id is required');
});

dbTest('PUT /loads/:id accepts everything the edit form sends and changes only editable fields', async () => {
  // App.initLoadForm sends the whole form plus city on save.
  const form = {
    title: 'Move a sofa and a chair', description: 'Two flights of stairs', pickupAddress: '100 A St, Bakersfield 93301',
    dropoffAddress: '200 B St, Bakersfield 93304', cargoTier: 'large', weightKg: '', dimensions: '',
    offeredPrice: '95', timeframe: '', priorDamage: '', vehicleType: '', city: 'Bakersfield',
  };

  let r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, body: form });
  assert.equal(r.status, 401);
  r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, as: f.ben, body: form });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only the poster can change this load');

  r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, as: f.ada, body: form });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.load.title, 'Move a sofa and a chair');
  assert.equal(r.body.load.cargo_tier, 'large');
  assert.equal(r.body.load.offered_price, '95.00');
  assert.equal(r.body.load.weight_kg, null);
  assert.equal(r.body.load.status, 'open');
  assert.deepEqual(r.body.load.users, { city: 'Bakersfield', avatar_url: null });

  r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, as: f.ada, body: { offeredPrice: '100' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.load.offered_price, '100.00');
  assert.equal(r.body.load.title, 'Move a sofa and a chair', 'a one-field change leaves the rest alone');

  for (const [body, message] of [
    [{ cargoTier: 'colossal' }, 'Invalid cargo tier'],
    [{ offeredPrice: '0' }, 'Invalid offeredPrice'],
    [{ offeredPrice: 'lots' }, 'Invalid offeredPrice'],
    [{ weightKg: '-1' }, 'Invalid weightKg'],
    [{ status: 'completed', poster_id: f.ben.id }, 'No editable fields provided'],
    [{}, 'No editable fields provided'],
  ]) {
    r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, as: f.ada, body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.body.error, message);
  }
  const [untouched] = await db.sql('SELECT status, poster_id FROM loads WHERE id = $1', [f.sofaLoad.id]);
  assert.deepEqual(untouched, { status: 'open', poster_id: f.ada.id });

  await db.sql(`UPDATE loads SET status = 'contracted' WHERE id = $1`, [f.sofaLoad.id]);
  r = await api('api/loads/[id].js', { method: 'PUT', query: { id: f.sofaLoad.id }, as: f.ada, body: { title: 'Too late' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Only open loads can be edited');
});

dbTest('DELETE /loads/:id cancels the load and returns it', async () => {
  let r = await api('api/loads/[id].js', { method: 'DELETE', query: { id: f.sofaLoad.id }, as: f.ben });
  assert.equal(r.status, 403);
  r = await api('api/loads/[id].js', { method: 'DELETE', query: { id: UNKNOWN_ID }, as: f.ada });
  assert.equal(r.status, 404);
  r = await api('api/loads/[id].js', { method: 'DELETE', query: { id: f.sofaLoad.id }, as: f.ada });
  assert.equal(r.status, 200);
  assert.equal(r.body.load.id, f.sofaLoad.id);
  assert.equal(r.body.load.status, 'cancelled');
  r = await api('api/loads/index.js', { query: { city: 'Bakersfield', status: 'open' } });
  assert.deepEqual(r.body.loads, [], 'a cancelled load leaves the open board');
});

dbTest('PUT /loads/update-status moves a load through its states and records each step', async () => {
  await db.sql(`UPDATE loads SET status = 'available' WHERE id = $1`, [f.sofaLoad.id]);
  const call = (as, body, query = { id: f.sofaLoad.id }, method = 'PUT') =>
    api('api/loads/update-status.js', { method, query, as, body });

  let r = await call(undefined, { status: 'cancelled' });
  assert.equal(r.status, 401);
  r = await call(f.ada, { status: 'cancelled' }, { id: f.sofaLoad.id }, 'POST');
  assert.equal(r.status, 405);
  r = await call(f.ada, { status: 'cancelled' }, {});
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Load ID is required');
  r = await call(f.ada, {});
  assert.equal(r.body.error, 'Status is required');
  r = await call(f.ada, { status: 'teleported' });
  assert.equal(r.body.error, 'Invalid status. Must be one of: available, in-discussion, contracted, completed, cancelled');
  r = await call(f.ada, { status: 'cancelled' }, { id: UNKNOWN_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Load not found');
  r = await call(f.ada, { status: 'cancelled' }, { id: 'load-1' });
  assert.equal(r.body.error, 'Load not found');
  r = await call(f.cy, { status: 'cancelled' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Not authorized to update this load');
  r = await call(f.ada, { status: 'completed' });
  assert.equal(r.body.error, "Cannot transition from 'available' to 'completed'");
  r = await call(f.ada, { status: 'in-discussion', driverId: f.ben.id });
  assert.equal(r.body.error, 'Driver should update status via their action, not load poster');

  r = await call(f.ada, { status: 'in-discussion' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.success, true);
  assert.equal(r.body.status, 'in-discussion');
  assert.equal(r.body.message, 'Driver is interested! You can start negotiating or confirm the price.');
  assert.equal(r.body.load.status, 'in-discussion');
  assert.deepEqual(r.body.load.users, { full_name: 'Ada Poster', email: 'ada@example.com', avatar_url: null });
  assert.ok(!Number.isNaN(Date.parse(r.body.timestamp)));

  r = await call(f.ada, { status: 'contracted', contractId: 'CONTRACT-1-abc', driverId: 'not-an-id' });
  assert.equal(r.status, 400);
  r = await call(f.ada, { status: 'contracted', contractId: 'CONTRACT-1-abc', driverId: UNKNOWN_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Driver not found');
  // The id can also arrive in the body, and PATCH works like PUT.
  r = await call(f.ada, { loadId: f.sofaLoad.id, status: 'contracted', contractId: 'CONTRACT-1-abc', driverId: f.ben.id }, {}, 'PATCH');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.load.contract_id, 'CONTRACT-1-abc');
  assert.equal(r.body.load.driver_id, f.ben.id);

  // The assigned driver may now update it too.
  r = await call(f.ben, { status: 'completed' });
  assert.equal(r.status, 200);
  assert.equal(r.body.message, 'Delivery complete! Both parties can now rate each other.');
  r = await call(f.ada, { status: 'cancelled' });
  assert.equal(r.body.error, "Cannot transition from 'completed' to 'cancelled'");

  const history = await db.sql(
    'SELECT from_status, to_status, changed_by, notes FROM load_status_history WHERE load_id = $1 ORDER BY changed_at',
    [f.sofaLoad.id]
  );
  assert.deepEqual(history, [
    { from_status: 'available', to_status: 'in-discussion', changed_by: f.ada.id, notes: null },
    { from_status: 'in-discussion', to_status: 'contracted', changed_by: f.ada.id, notes: 'Contract: CONTRACT-1-abc' },
    { from_status: 'contracted', to_status: 'completed', changed_by: f.ben.id, notes: null },
  ]);
});

// ---------------------------------------------------------------
// Providers
// ---------------------------------------------------------------
dbTest('GET /providers lists active providers, best rated first', async () => {
  await insert('service_providers', { user_id: f.cy.id, city: 'Bakersfield', business_name: 'Cy Hauling', category: 'moving', is_active: true, rating_avg: 4.9 });
  await insert('service_providers', { user_id: f.cy.id, city: 'Delano', business_name: 'Cy North', category: 'moving', is_active: true });

  let r = await api('api/providers/index.js', { query: { city: 'Bakersfield', limit: '20' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.providers.map(p => p.business_name), ['Cy Hauling', 'Ada Moves'], 'inactive providers are left out');
  assert.equal(r.body.total, 2);
  assert.equal(r.body.page, 1);
  assert.equal(r.body.limit, 20);
  assert.deepEqual(r.body.providers[1].users, { avatar_url: null });

  r = await api('api/providers/index.js', { query: { category: 'moving' } });
  assert.equal(r.body.total, 3);
  r = await api('api/providers/index.js', { query: { city: 'Bakersfield', limit: '1', page: '2' } });
  assert.deepEqual(r.body.providers.map(p => p.business_name), ['Ada Moves']);
  r = await api('api/providers/index.js', {});
  assert.equal(r.body.total, 3);
});

dbTest('POST /providers registers a business once per account', async () => {
  let r = await api('api/providers/index.js', { method: 'POST', body: { businessName: 'Cy Co' } });
  assert.equal(r.status, 401);
  r = await api('api/providers/index.js', { method: 'POST', as: f.cy, body: {} });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Business name is required');
  r = await api('api/providers/index.js', { method: 'POST', as: f.cy });
  assert.equal(r.status, 400);

  r = await api('api/providers/index.js', { method: 'POST', as: f.cy, body: { businessName: 'Cy Co', category: 'cleaning', phone: '(661) 555-0155' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.provider.business_name, 'Cy Co');
  assert.equal(r.body.provider.city, 'Bakersfield');
  assert.equal(r.body.provider.email, 'cy@example.com', 'defaults to the account email');
  assert.equal(r.body.provider.is_active, false, 'new providers wait for activation');
  assert.deepEqual(r.body.provider.photos, []);

  r = await api('api/providers/index.js', { method: 'POST', as: f.cy, body: { businessName: 'Cy Again' } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Already registered as a provider');
  r = await api('api/providers/index.js', { method: 'DELETE', as: f.cy });
  assert.equal(r.status, 405);
});

dbTest('GET /providers/:id returns the provider with its owner', async () => {
  let r = await api('api/providers/[id].js', { query: { id: f.adaMoves.id } });
  assert.equal(r.status, 200);
  assert.equal(r.body.provider.business_name, 'Ada Moves');
  assert.deepEqual(r.body.provider.users, { avatar_url: null, city: 'Bakersfield' });
  assert.equal(r.body.provider.poster.id, f.adaMoves.user_id);
  assert.ok(!('full_name' in r.body.provider.users), 'the legal name stays out of a public response');
  for (const id of [UNKNOWN_ID, 'provider-1']) {
    r = await api('api/providers/[id].js', { query: { id } });
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Provider not found');
  }
  r = await api('api/providers/[id].js', { method: 'POST', query: { id: f.adaMoves.id } });
  assert.equal(r.status, 405);
});

// ---------------------------------------------------------------
// Orders and reviews
// ---------------------------------------------------------------
dbTest('GET /orders lists the orders a person is part of', async () => {
  let r = await api('api/orders/index.js', {});
  assert.equal(r.status, 401);

  r = await api('api/orders/index.js', { as: f.ben });
  assert.equal(r.status, 200);
  assert.equal(r.body.orders.length, 1);
  const order = r.body.orders[0];
  assert.deepEqual(Object.keys(order).sort(), ['buyer', 'created_at', 'has_reviewed', 'id', 'listing', 'seller', 'status']);
  assert.equal(order.id, f.order.id);
  assert.equal(order.status, 'requesting');
  assert.equal(order.has_reviewed, false);
  assert.deepEqual(order.listing, { id: f.desk.id, title: 'Oak desk', vertical: null, price: '120.00' });
  assert.deepEqual(order.buyer, { id: f.ben.id, full_name: 'Ben Driver' });
  assert.deepEqual(order.seller, { id: f.ada.id, full_name: 'Ada Poster' });

  r = await api('api/orders/index.js', { as: f.ada });
  assert.equal(r.body.orders.length, 1, 'the seller sees it too');
  r = await api('api/orders/index.js', { as: f.cy });
  assert.deepEqual(r.body.orders, [], 'nobody else does');
  r = await api('api/orders/index.js', { as: f.ben, query: { status: 'completed' } });
  assert.deepEqual(r.body.orders, []);
  r = await api('api/orders/index.js', { as: f.ben, query: { status: 'requesting' } });
  assert.equal(r.body.orders.length, 1);
});

dbTest('POST /orders places an order with a seller', async () => {
  const post = (as, body) => api('api/orders/index.js', { method: 'POST', as, body });
  let r = await post(undefined, { seller_id: f.ada.id });
  assert.equal(r.status, 401);
  r = await post(f.cy, {});
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'seller_id is required');
  r = await post(f.cy, undefined);
  assert.equal(r.status, 400);
  r = await post(f.ada, { seller_id: f.ada.id });
  assert.equal(r.body.error, 'Cannot place an order on your own listing');
  r = await post(f.cy, { seller_id: 'user-1' });
  assert.equal(r.status, 400);
  r = await post(f.cy, { seller_id: UNKNOWN_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Seller not found');
  r = await post(f.cy, { seller_id: f.ada.id, listing_id: UNKNOWN_ID });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Listing not found');

  r = await post(f.cy, { seller_id: f.ada.id, listing_id: f.desk.id });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.order.buyer_id, f.cy.id);
  assert.equal(r.body.order.seller_id, f.ada.id);
  assert.equal(r.body.order.listing_id, f.desk.id);
  assert.equal(r.body.order.status, 'requesting');

  r = await post(f.cy, { seller_id: f.ben.id });
  assert.equal(r.status, 201, 'an order without a listing');
  assert.equal(r.body.order.listing_id, null);

  r = await api('api/orders/index.js', { method: 'DELETE', as: f.cy });
  assert.equal(r.status, 405);
});

dbTest('/orders/:id is for the two people in the order, and follows the order states', async () => {
  const get = (as, id = f.order.id) => api('api/orders/[id].js', { query: { id }, as });
  const put = (as, body) => api('api/orders/[id].js', { method: 'PUT', query: { id: f.order.id }, as, body });

  let r = await get(undefined);
  assert.equal(r.status, 401);
  r = await get(f.cy);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Not a participant in this order');
  r = await get(f.ben, UNKNOWN_ID);
  assert.equal(r.status, 404);
  r = await get(f.ben, 'order-1');
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'Order not found');
  r = await get(f.ben);
  assert.equal(r.status, 200);
  assert.equal(r.body.order.id, f.order.id);

  r = await put(f.ben, {});
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'status is required');
  r = await put(f.ben, undefined);
  assert.equal(r.status, 400);
  r = await put(f.ada, { status: 'completed' });
  assert.equal(r.body.error, "Cannot transition from 'requesting' to 'completed'");
  r = await put(f.ben, { status: 'in_progress' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only the seller can accept an order');

  r = await put(f.ada, { status: 'in_progress' });
  assert.equal(r.status, 200);
  assert.equal(r.body.order.status, 'in_progress');
  r = await put(f.ben, { status: 'completed' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only the seller can mark an order completed');
  r = await put(f.ada, { status: 'completed' });
  assert.equal(r.body.order.status, 'completed');
  r = await put(f.ben, { status: 'cancelled' });
  assert.equal(r.body.error, "Cannot transition from 'completed' to 'cancelled'");

  r = await api('api/orders/[id].js', { method: 'DELETE', query: { id: f.order.id }, as: f.ben });
  assert.equal(r.status, 405);

  // Either side may cancel while it is still open.
  const other = await insert('orders', { buyer_id: f.cy.id, seller_id: f.ada.id, status: 'requesting' });
  r = await api('api/orders/[id].js', { method: 'PUT', query: { id: other.id }, as: f.cy, body: { status: 'cancelled' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.order.status, 'cancelled');
});

dbTest('POST /reviews lets the buyer review a completed order, once', async () => {
  const post = (as, body, method = 'POST') => api('api/reviews/index.js', { method, as, body });

  let r = await post(undefined, { order_id: f.order.id, rating: 5 });
  assert.equal(r.status, 401);
  r = await post(f.ben, { order_id: f.order.id, rating: 5 }, 'GET');
  assert.equal(r.status, 405);
  r = await post(f.ben, { rating: 5 });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'order_id is required');
  for (const rating of [0, 6, 'great', undefined]) {
    r = await post(f.ben, { order_id: f.order.id, rating });
    assert.equal(r.status, 400, `rating ${rating}`);
    assert.equal(r.body.error, 'rating must be 1–5');
  }
  for (const id of [UNKNOWN_ID, 'order-1']) {
    r = await post(f.ben, { order_id: id, rating: 5 });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Order not found');
  }
  r = await post(f.ada, { order_id: f.order.id, rating: 5 });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Only the buyer can leave a review');
  r = await post(f.ben, { order_id: f.order.id, rating: 5 });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'Can only review a completed order');

  await db.sql(`UPDATE orders SET status = 'completed' WHERE id = $1`, [f.order.id]);
  r = await post(f.ben, { order_id: f.order.id, rating: '4', comment: 'Smooth handoff' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.review.order_id, f.order.id);
  assert.equal(r.body.review.reviewer_id, f.ben.id);
  assert.equal(r.body.review.reviewee_id, f.ada.id);
  assert.equal(r.body.review.rating, 4);
  assert.equal(r.body.review.comment, 'Smooth handoff');
  assert.equal(r.body.review.type, 'seller_rating');

  r = await post(f.ben, { order_id: f.order.id, rating: 5 });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'This order has already been reviewed');
  const [count] = await db.sql('SELECT count(*)::int AS n FROM reviews');
  assert.equal(count.n, 1);

  // Two submissions at the same moment: exactly one review.
  const second = await insert('orders', { buyer_id: f.ben.id, seller_id: f.ada.id, status: 'completed' });
  const both = await Promise.all([
    post(f.ben, { order_id: second.id, rating: 5 }),
    post(f.ben, { order_id: second.id, rating: 1 }),
  ]);
  assert.deepEqual(both.map(x => x.status).sort(), [201, 409]);
  const [forSecond] = await db.sql('SELECT count(*)::int AS n FROM reviews WHERE order_id = $1', [second.id]);
  assert.equal(forSecond.n, 1);
});

// ---------------------------------------------------------------
// Sign-up, sign-in, profile
// ---------------------------------------------------------------
const SIGNUP = {
  email: 'new@example.com', password: PASSWORD, firstName: 'New', lastName: 'User',
  businessName: 'New Co', phone: '(661) 555-0100', city: 'Bakersfield',
};

dbTest('register stores the sign-up fields and a profile row', async () => {
  const r = await api('api/auth/register.js', { method: 'POST', body: { ...SIGNUP, email: '  New@Example.com ', vehicleClass: 'class-a' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(Object.keys(r.body.user).sort(), ['businessName', 'city', 'displayAs', 'email', 'fullName', 'id', 'username', 'vehicleClass']);
  assert.equal(r.body.user.displayAs, 'name');
  assert.equal(r.body.user.email, 'new@example.com');
  assert.equal(r.body.user.fullName, 'New User');
  assert.equal(r.body.user.vehicleClass, 'class-a');

  const [row] = await db.sql('SELECT * FROM users WHERE id = $1', [r.body.user.id]);
  assert.equal(row.full_name, 'New User');
  assert.equal(row.business_name, 'New Co');
  assert.equal(row.phone, '(661) 555-0100');
  assert.equal(row.vehicle_class, 'class-a');
  assert.ok(verifyPassword(PASSWORD, row.password_hash));
  assert.ok(!row.password_hash.includes(PASSWORD));
  const profiles = await db.sql('SELECT display_name, user_type FROM profiles WHERE id = $1', [row.id]);
  assert.deepEqual(profiles, [{ display_name: 'New User', user_type: 'individual' }]);
});

dbTest('register answers 409 for an email that is taken and 400 for bad input', async () => {
  let r = await api('api/auth/register.js', { method: 'POST', body: { ...SIGNUP, email: 'ada@example.com' } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'Email already registered');
  r = await api('api/auth/register.js', { method: 'POST', body: { ...SIGNUP, email: 'ADA@example.com' } });
  assert.equal(r.status, 409, 'whatever the letter case');
  const [count] = await db.sql(`SELECT count(*)::int AS n FROM users WHERE lower(email) = 'ada@example.com'`);
  assert.equal(count.n, 1);

  for (const [change, pattern] of [
    [{ email: 'not-an-email' }, /valid email/i],
    [{ password: 'secret123' }, /capital letter/i],
    [{ password: 'Ab1' }, /at least 6/i],
    [{ phone: 'call-me' }, /phone/i],
    [{ firstName: '', lastName: '', businessName: '' }, /at least one is required/i],
    [{ username: 'x' }, /3 to 24/i],
    [{ username: 'sh1tlord' }, /offensive/i],
    [{ businessName: 'F.u.c.k Moving' }, /offensive/i],
    [{ displayAs: 'nickname' }, /name, business, or username/i],
    [{ password: '' }, /required/i],
    [{ vehicleClass: 'semi-truck-9000' }, /driver's class/i],
  ]) {
    r = await api('api/auth/register.js', { method: 'POST', body: { ...SIGNUP, ...change } });
    assert.equal(r.status, 400, JSON.stringify(change));
    assert.match(r.body.error, pattern);
  }
  r = await api('api/auth/register.js', { method: 'POST' });
  assert.equal(r.status, 400);
  r = await api('api/auth/register.js', { method: 'GET' });
  assert.equal(r.status, 405);
});

dbTest('sign up, sign in, and read the profile with the session that comes back', async () => {
  let r = await api('api/auth/register.js', { method: 'POST', body: SIGNUP });
  assert.equal(r.status, 201);

  r = await api('api/auth/login.js', { method: 'POST', body: { email: 'NEW@example.com', password: PASSWORD } });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body.session).sort(), ['accessToken', 'expiresIn', 'refreshToken']);
  assert.equal(r.body.user.email, 'new@example.com');
  assert.equal(r.body.user.fullName, 'New User');
  assert.equal(r.body.user.businessName, 'New Co');
  assert.deepEqual(r.body.user.roles, []);
  assert.equal(r.body.user.isVerified, false);
  const token = r.body.session.accessToken;

  r = await api('api/auth/profile.js', { headers: { authorization: `Bearer ${token}` } });
  assert.equal(r.status, 200);
  assert.equal(r.headers['Cache-Control'], 'private, no-store');
  assert.equal(r.body.email, 'new@example.com', 'the profile is the response itself, not wrapped');
  assert.equal(r.body.fullName, 'New User');
  assert.equal(r.body.businessName, 'New Co');
  assert.equal(r.body.phone, '(661) 555-0100');
  assert.equal(r.body.city, 'Bakersfield');
  assert.equal(r.body.isVerified, false);
  assert.deepEqual(r.body.roles, []);
  assert.ok(!Number.isNaN(Date.parse(r.body.createdAt)));
  assert.ok(!('password_hash' in r.body) && !JSON.stringify(r.body).includes('scrypt'));

  for (const body of [
    { email: 'new@example.com', password: 'Wrong123' },
    { email: 'nobody@example.com', password: PASSWORD },
  ]) {
    r = await api('api/auth/login.js', { method: 'POST', body });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'Invalid email or password');
  }
  r = await api('api/auth/login.js', { method: 'POST', body: { email: 'new@example.com' } });
  assert.equal(r.status, 400);
  r = await api('api/auth/login.js', { method: 'POST' });
  assert.equal(r.status, 400);

  r = await api('api/auth/logout.js', { method: 'POST' });
  assert.deepEqual([r.status, r.body], [200, { message: 'Logged out' }]);
});

dbTest('a session only works for a user who still exists', async () => {
  for (const authorization of [undefined, 'Bearer garbage', 'Basic abc', `Bearer ${signSession({ id: 'user-1', email: 'x@example.com' }).accessToken}`]) {
    const r = await api('api/auth/profile.js', { headers: authorization ? { authorization } : {} });
    assert.equal(r.status, 401, String(authorization).slice(0, 20));
    assert.deepEqual(r.logged, [], 'an unusable token is not a server error');
  }
  const token = signSession(f.cy).accessToken;
  await db.sql('DELETE FROM users WHERE id = $1', [f.cy.id]);
  const r = await api('api/auth/profile.js', { headers: { authorization: `Bearer ${token}` } });
  assert.equal(r.status, 401);
});

dbTest('the dashboard view adds the listings, loads, and business the page renders', async () => {
  const r = await api('api/auth/profile.js', { query: { view: 'dashboard' }, as: f.ada });
  assert.equal(r.status, 200);
  assert.equal(r.body.fullName, 'Ada Poster');
  assert.equal(r.body.businessName, 'Ada Moves');
  // Marketplace.profileGroup reads title, price, is_active and description from
  // each listing, and title, offered_price and status from each load.
  assert.deepEqual(r.body.listings, [
    { id: f.hidden.id, type: 'market', title: 'Sold lamp', description: 'Gone', price: null, is_active: false, details: {} },
    { id: f.desk.id, type: 'market', title: 'Oak desk', description: 'Solid oak, light wear', price: '120.00', is_active: true, details: {} },
  ]);
  assert.deepEqual(r.body.loads, [{ id: f.sofaLoad.id, title: 'Move a sofa', offered_price: '80.00', status: 'open' }]);
  assert.deepEqual(r.body.business, { business_name: 'Ada Moves', rating_avg: '4.50', rating_count: 2 });

  const empty = await api('api/auth/profile.js', { query: { view: 'dashboard' }, as: f.cy });
  assert.deepEqual([empty.body.listings, empty.body.loads, empty.body.business, empty.body.equipment], [[], [], null, []]);
});

dbTest('PUT /auth/profile changes what was sent and adds a role once', async () => {
  const put = (body, as = f.cy) => api('api/auth/profile.js', { method: 'PUT', as, body });

  let r = await put({ addRole: 'driver' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.roles, ['customer', 'driver']);
  r = await put({ addRole: 'driver' });
  assert.deepEqual(r.body.roles, ['customer', 'driver'], 'adding it again changes nothing');
  r = await put({ addRole: 'load_board' });
  assert.deepEqual(r.body.roles, ['customer', 'driver', 'load_board']);
  r = await put({ addRole: 'admin' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Role must be one of: customer, service_provider, driver, load_board');

  await db.sql('UPDATE users SET roles = NULL WHERE id = $1', [f.ben.id]);
  r = await put({ addRole: 'driver' }, f.ben);
  assert.deepEqual(r.body.roles, ['driver'], 'an account with no roles yet');

  r = await put({ fullName: 'Cy Updated', phone: '(661) 555-0177', city: 'Delano', businessName: 'Cy Co', vehicleClass: 'class-b', avatarUrl: 'https://example.com/cy.png' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    id: f.cy.id, email: 'cy@example.com', fullName: 'Cy Updated', businessName: 'Cy Co', phone: '(661) 555-0177',
    city: 'Delano', avatarUrl: 'https://example.com/cy.png', roles: ['customer', 'driver', 'load_board'],
    isVerified: false, vehicleClass: 'class-b', username: '', displayAs: 'name', displayName: 'Cy Updated', bio: '', contact: {},
  });

  r = await put({});
  assert.equal(r.status, 200);
  assert.equal(r.body.fullName, 'Cy Updated');
  r = await put(undefined);
  assert.equal(r.status, 200);
  r = await put({ city: '' });
  assert.equal(r.body.city, 'Delano', 'a blank city keeps the current one');
  r = await put({ phone: 'call-me' });
  assert.equal(r.status, 400);
  r = await put({ vehicleClass: 'rocket' });
  assert.equal(r.status, 400);
  r = await api('api/auth/profile.js', { method: 'PUT', body: { fullName: 'Nobody' } });
  assert.equal(r.status, 401);
  r = await api('api/auth/profile.js', { method: 'DELETE', as: f.cy });
  assert.equal(r.status, 405);
});

// ---------------------------------------------------------------
// Beta programme
// ---------------------------------------------------------------
dbTest('POST /beta/signup records a tester once per email', async () => {
  const noEmail = async () => { throw new Error('no email service in tests'); };
  const signup = body => withFetch(noEmail, () => api('api/beta/signup.js', { method: 'POST', body, headers: { host: 'example.test' } }));

  let r = await signup({ name: 'Tess', email: 'tess@example.com', role: 'driver', problem: 'Finding loads', frequency: 'weekly', areas: ['Bakersfield', 'Delano'] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.success, true);
  assert.equal(r.body.status, 'pending');
  assert.equal(r.body.emailSent, false);
  assert.match(r.body.message, /in touch shortly/);
  const [row] = await db.sql('SELECT * FROM beta_signups WHERE id = $1', [r.body.signupId]);
  assert.equal(row.name, 'Tess');
  assert.equal(row.role, 'driver');
  assert.equal(row.areas, 'Bakersfield,Delano');
  assert.equal(row.status, 'pending');

  r = await signup({ name: 'Tess Again', email: 'tess@example.com', role: 'driver' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'already_registered');
  const [count] = await db.sql('SELECT count(*)::int AS n FROM beta_signups');
  assert.equal(count.n, 1);

  r = await signup({ name: 'Min', email: 'min@example.com', role: 'customer' });
  assert.equal(r.status, 201, 'only name, email, and role are required');

  for (const [body, message] of [
    [{ email: 'x@example.com', role: 'driver' }, 'Name, email, and role are required'],
    [{ name: 'X', email: 'nope', role: 'driver' }, 'Invalid email format'],
    [{ name: 'X', email: 'x@example.com', role: 'astronaut' }, 'Invalid role'],
  ]) {
    r = await signup(body);
    assert.equal(r.status, 400);
    assert.equal(r.body.error, message);
  }
  r = await signup(undefined);
  assert.equal(r.status, 400);
  r = await api('api/beta/signup.js', { method: 'GET' });
  assert.equal(r.status, 405);
});

dbTest('/beta/testers is admin-only and can list, update, and remove testers', async () => {
  const tester = await insert('beta_signups', { name: 'Tess', email: 'tess@example.com', role: 'driver', problem: 'Finding loads' });
  const admin = { 'x-admin-secret': 'test-admin-secret' };
  const call = (method, query = {}, body, headers = admin) => api('api/beta/testers.js', { method, query, body, headers });

  let r = await call('GET', {}, undefined, {});
  assert.equal(r.status, 401);
  r = await call('GET', {}, undefined, { 'x-admin-secret': 'wrong' });
  assert.equal(r.status, 401);
  r = await api('api/beta/testers.js', { as: f.ada });
  assert.equal(r.status, 401, 'a signed-in user is not an admin');

  r = await call('GET');
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 1);
  assert.equal(r.body.testers[0].email, 'tess@example.com');

  r = await call('PATCH', { id: tester.id }, { status: 'approved', notes: 'Great fit' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.tester.status, 'approved');
  assert.equal(r.body.tester.notes, 'Great fit');
  r = await call('PATCH', { id: tester.id }, { status: 'active' });
  assert.equal(r.body.tester.status, 'active');
  assert.equal(r.body.tester.notes, 'Great fit', 'notes are kept when only the status changes');
  r = await call('PATCH', {}, { status: 'approved' });
  assert.equal(r.status, 400);
  for (const id of [UNKNOWN_ID, 'tester-1']) {
    r = await call('PATCH', { id }, { status: 'approved' });
    assert.equal(r.status, 404);
  }

  r = await call('DELETE', { id: tester.id });
  assert.equal(r.status, 200);
  r = await call('GET');
  assert.equal(r.body.count, 0);
  r = await call('DELETE', {});
  assert.equal(r.status, 400);
  r = await call('PUT', { id: tester.id });
  assert.equal(r.status, 405);
});

// ---------------------------------------------------------------
// Contracts and driver verification
// ---------------------------------------------------------------
const CONTRACT = {
  buyerName: 'Ada Poster', buyerEmail: 'ada@example.com', driverName: 'Ben Driver', driverEmail: 'ben@example.com',
  loadTitle: 'Move a sofa', loadDescription: 'Two flights of stairs', pickupAddress: '100 A St', dropoffAddress: '200 B St',
  agreedPrice: '100', timeframe: 'Saturday', cargoSize: 'medium',
};

dbTest('POST /contracts/generate writes the contract and stores it', async () => {
  const post = (body, as = f.ada) => api('api/contracts/generate.js', { method: 'POST', as: as || undefined, body });

  let r = await post(CONTRACT, null); // signed out
  assert.equal(r.status, 401);
  r = await post({ ...CONTRACT, loadTitle: '' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Missing required field: loadTitle');
  r = await post(undefined);
  assert.equal(r.status, 400);
  r = await post({ ...CONTRACT, agreedPrice: '-5' });
  assert.equal(r.body.error, 'Agreed price must be a positive number');
  r = await post({ ...CONTRACT, buyerId: 'user-1' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'buyerId is not a valid id');
  r = await post({ ...CONTRACT, driverId: UNKNOWN_ID });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /does not match an existing record/);

  r = await post({ ...CONTRACT, buyerId: f.ada.id, driverId: f.ben.id, loadId: f.sofaLoad.id, weightKg: '40' });
  assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  assert.equal(r.body.success, true);
  assert.match(r.body.contractId, /^CONTRACT-\d+-\w+$/);
  assert.equal(r.body.contract.contract_id, r.body.contractId);
  assert.equal(r.body.contract.status, 'pending');
  assert.equal(r.body.agreedPrice, 100);
  assert.equal(r.body.platformFee, '2.60');
  assert.equal(r.body.driverEarnings, '97.40');
  assert.match(r.body.contractText, /DELIVERY CONTRACT/);

  const [row] = await db.sql('SELECT * FROM contracts WHERE contract_id = $1', [r.body.contractId]);
  assert.equal(row.buyer_id, f.ada.id);
  assert.equal(row.driver_id, f.ben.id);
  assert.equal(row.load_id, f.sofaLoad.id);
  assert.equal(row.agreed_price, '100.00');
  assert.equal(row.platform_fee, '2.60');
  assert.equal(row.driver_earnings, '97.40');
  assert.equal(row.buyer_data.loadTitle, 'Move a sofa', 'stored as JSON, not as text');
  assert.equal(row.buyer_data.weightKg, 40);

  r = await post(CONTRACT);
  assert.equal(r.status, 201, 'the party and load ids are optional');
  r = await api('api/contracts/generate.js', { method: 'GET', as: f.ada });
  assert.equal(r.status, 405);
});

dbTest('POST /driver/verify saves a submission and resets review flags on resubmission', async () => {
  const post = (body, as = f.ben) => api('api/driver/verify.js', { method: 'POST', as: as || undefined, body });
  const details = { licenseNumber: 'D1234567', licenseState: 'CA', vehicleClass: 'hotshot', insuranceProvider: 'Acme', insurancePolicy: 'P-1' };

  let r = await post(details, null); // signed out
  assert.equal(r.status, 401);
  r = await post({ ...details, licenseNumber: '' });
  assert.equal(r.status, 400);
  r = await post(undefined);
  assert.equal(r.status, 400);
  r = await post({ ...details, vehicleClass: 'rocket' });
  assert.equal(r.status, 400);
  r = await post({ ...details, licenseState: 'ca' });
  assert.equal(r.status, 400);

  r = await post(details);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'pending');
  assert.equal(r.body.verification.driver_id, f.ben.id);
  assert.equal(r.body.verification.license_verified, false);
  const [user] = await db.sql('SELECT is_driver, vehicle_class FROM users WHERE id = $1', [f.ben.id]);
  assert.deepEqual(user, { is_driver: true, vehicle_class: 'hotshot' });

  // An admin approves; the driver then changes the licence: review starts over.
  await db.sql('UPDATE driver_verification SET license_verified = TRUE, insurance_verified = TRUE WHERE driver_id = $1', [f.ben.id]);
  r = await post({ ...details, licenseNumber: 'D7654321', vehicleClass: 'class-b' });
  assert.equal(r.status, 201);
  const rows = await db.sql('SELECT license_number, vehicle_class, license_verified, insurance_verified FROM driver_verification WHERE driver_id = $1', [f.ben.id]);
  assert.deepEqual(rows, [{ license_number: 'D7654321', vehicle_class: 'class-b', license_verified: false, insurance_verified: false }]);
});

// ---------------------------------------------------------------
// AI writing help (Neon AI Gateway)
// ---------------------------------------------------------------
const draft = text => async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }] }) });

dbTest('AI describe drafts a description through the gateway', async () => {
  let sent;
  const r = await withEnv(GATEWAY, () => withFetch(async (url, opts) => {
    sent = { url, opts };
    return draft('A sturdy oak desk, lightly used.')();
  }, () => api('api/ai/describe.js', {
    method: 'POST', as: f.ada,
    body: { title: 'Oak desk', kind: 'listing', category: 'Furniture', city: 'Bakersfield' },
  })));
  assert.equal(r.status, 200);
  assert.match(r.body.description, /oak desk/i);
  assert.equal(sent.url, 'https://gateway.example/v1/chat/completions');
  assert.equal(sent.opts.headers.Authorization, 'Bearer nt_test');
  const request = JSON.parse(sent.opts.body);
  assert.equal(request.model, 'gpt-5-mini');
  assert.equal(request.messages.length, 2);
  assert.match(request.messages[1].content, /Title: Oak desk/);
  assert.ok(!('max_tokens' in request), 'no output cap: a low cap can cut the answer off before any text');
});

dbTest('AI describe needs a signed-in user, a title, and a configured gateway', async () => {
  let r = await withEnv(GATEWAY, () => api('api/ai/describe.js', { method: 'POST', body: { title: 'Oak desk' } }));
  assert.equal(r.status, 401);
  r = await withEnv(GATEWAY, () => api('api/ai/describe.js', { method: 'POST', as: f.ada, body: {} }));
  assert.equal(r.status, 400);
  r = await withEnv(GATEWAY, () => api('api/ai/describe.js', { method: 'POST', as: f.ada }));
  assert.equal(r.status, 400);
  r = await withEnv(GATEWAY, () => api('api/ai/describe.js', { method: 'GET', as: f.ada }));
  assert.equal(r.status, 405);
  r = await withEnv({ ...GATEWAY, NEON_AI_GATEWAY_TOKEN: undefined }, () => api('api/ai/describe.js', { method: 'POST', as: f.ada, body: { title: 'Oak desk' } }));
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'AI writing help is not configured yet.');
});

dbTest('AI describe answers 502 with a friendly message when the gateway refuses', async () => {
  const refuse = async () => ({ ok: false, status: 403, text: async () => '{"error":{"unavailable_reason":"paid_plan_required"}}' });
  const r = await withEnv(GATEWAY, () => withFetch(refuse, () => api('api/ai/describe.js', {
    method: 'POST', as: f.ada, body: { title: 'Oak desk', kind: 'listing' },
  })));
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'AI writing help is unavailable right now.');
  // The reason reaches the server log, not the visitor.
  assert.ok(r.logged.some(line => /403/.test(line) && /paid_plan_required/.test(line)));
  assert.ok(!JSON.stringify(r.body).includes('paid_plan_required'));
});

dbTest('AI describe clamps an over-long draft', async () => {
  const r = await withEnv(GATEWAY, () => withFetch(draft('x'.repeat(5000)), () => api('api/ai/describe.js', {
    method: 'POST', as: f.ada, body: { title: 'Oak desk', kind: 'listing' },
  })));
  assert.equal(r.status, 200);
  assert.equal(r.body.description.length, 1200);
});

dbTest('AI describe limits drafts per account, whatever the address or query string', async () => {
  let gatewayCalls = 0;
  const statuses = [];
  await withEnv(GATEWAY, () => withFetch(async () => { gatewayCalls += 1; return draft('A draft.')(); }, async () => {
    for (let i = 0; i < 12; i++) {
      const r = await api('api/ai/describe.js', {
        method: 'POST', as: f.cy, query: { attempt: String(i) },
        body: { title: 'Oak desk', kind: 'listing' },
      });
      statuses.push(r.status);
    }
  }));
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(200));
  assert.deepEqual(statuses.slice(10), [429, 429]);
  assert.equal(gatewayCalls, 10, 'refused requests must not reach the gateway');
});

// ---------------------------------------------------------------
// Health
// ---------------------------------------------------------------
dbTest('plain health check reports configuration without touching the database or the gateway', async () => {
  let fetched = 0;
  let queried = 0;
  appDb.setClient(async () => { queried += 1; return []; });
  try {
    const r = await withFetch(async () => { fetched += 1; throw new Error('must not be called'); },
      () => api('api/health.js', {}));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, env: { hasDatabaseUrl: true, hasJwtSecret: true, hasAiGateway: false } });
  } finally {
    appDb.setClient(null);
  }
  assert.equal(fetched, 0);
  assert.equal(queried, 0);
});

dbTest('deep health check asks the real database and the gateway', async () => {
  const seen = [];
  const models = async (url, opts) => {
    seen.push({ url, auth: opts.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ object: 'list', data: [{ id: 'gpt-5-mini', enabled: true }] }) };
  };
  delete require.cache[require.resolve(path.join(ROOT, 'api', 'health.js'))]; // start with nothing remembered
  const r = await withEnv(GATEWAY, () => withFetch(models, () => api('api/health.js', { query: { deep: '1' } })));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.checks, { database: { ok: true }, aiGateway: { ok: true, model: 'gpt-5-mini' } });
  assert.deepEqual(seen, [{ url: 'https://gateway.example/v1/models', auth: 'Bearer nt_test' }]);
  const text = JSON.stringify(r.body);
  for (const secret of ['nt_test', 'gateway.example', 'test:test@']) assert.ok(!text.includes(secret), `leaked ${secret}`);

  // Remembered: five more requests, no new probe.
  await withEnv(GATEWAY, () => withFetch(models, async () => {
    for (let i = 0; i < 5; i++) await api('api/health.js', { query: { deep: '1', n: String(i) } });
  }));
  assert.equal(seen.length, 1);
});

dbTest('deep health check names what is wrong', async () => {
  const fresh = () => delete require.cache[require.resolve(path.join(ROOT, 'api', 'health.js'))];
  const deep = (env, fetchStub) => {
    fresh();
    return withEnv({ ...GATEWAY, ...env }, () => withFetch(fetchStub, () => api('api/health.js', { query: { deep: '1' } })));
  };
  const catalog = data => async () => ({ ok: true, status: 200, json: async () => ({ data }) });

  let r = await deep({}, catalog([{ id: 'gpt-5-mini', enabled: false, unavailable_reason: 'paid_plan_required', recovery_url: 'https://console.neon.tech/app/org-x/billing' }]));
  assert.deepEqual(r.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'paid_plan_required' });
  assert.ok(!JSON.stringify(r.body).includes('console.neon.tech'), 'the billing link stays out of a public response');

  r = await deep({}, catalog([{ id: 'claude-haiku-4-5', enabled: true }]));
  assert.deepEqual(r.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'model_not_in_catalog' });
  r = await deep({ AI_MODEL: 'claude-haiku-4-5' }, catalog([{ id: 'claude-haiku-4-5', enabled: true }]));
  assert.deepEqual(r.body.checks.aiGateway, { ok: true, model: 'claude-haiku-4-5' });
  r = await deep({}, async () => ({ ok: false, status: 401, text: async () => 'no' }));
  assert.deepEqual(r.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'token_rejected' });
  r = await deep({}, async () => { throw new Error('getaddrinfo ENOTFOUND'); });
  assert.deepEqual(r.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'unreachable' });
  r = await deep({ NEON_AI_GATEWAY_TOKEN: undefined }, async () => { throw new Error('must not be called'); });
  assert.deepEqual(r.body.checks.aiGateway, { ok: false, reason: 'not_configured' });

  // Database: schema behind the code (db:push not run), then tables missing, then unreachable.
  await db.sql('ALTER TABLE users RENAME COLUMN contact TO contact_moved');
  await db.sql('ALTER TABLE events RENAME TO events_moved');
  try {
    r = await deep({}, catalog([{ id: 'gpt-5-mini', enabled: true }]));
    assert.deepEqual(r.body.checks.database, { ok: false, reason: 'schema_outdated', missing: ['users.contact', 'events'] });
  } finally {
    await db.sql('ALTER TABLE users RENAME COLUMN contact_moved TO contact');
    await db.sql('ALTER TABLE events_moved RENAME TO events');
  }
  r = await deep({}, catalog([{ id: 'gpt-5-mini', enabled: true }]));
  assert.deepEqual(r.body.checks.database, { ok: true });

  await db.sql('ALTER TABLE users RENAME TO users_moved');
  try {
    r = await deep({}, catalog([{ id: 'gpt-5-mini', enabled: true }]));
    assert.deepEqual(r.body.checks.database, { ok: false, reason: 'schema_missing' });
  } finally {
    await db.sql('ALTER TABLE users_moved RENAME TO users');
  }
  appDb.setClient(async () => { throw new Error('connect ETIMEDOUT'); });
  try {
    r = await deep({}, catalog([{ id: 'gpt-5-mini', enabled: true }]));
    assert.deepEqual(r.body.checks.database, { ok: false, reason: 'unreachable' });
  } finally {
    appDb.setClient(null);
  }
  fresh();
});

// ---------------------------------------------------------------
// Behaviour shared by every endpoint
// ---------------------------------------------------------------
dbTest('a database failure is a 500 with a generic message, never the database error text', async () => {
  appDb.setClient(async () => { throw new Error('relation "listings" does not exist at character 15 -- postgres://user:pw@host'); });
  try {
    for (const [file, options] of [
      ['api/listings/index.js', { query: { city: 'Bakersfield' } }],
      ['api/loads/index.js', { query: { city: 'Bakersfield' } }],
      ['api/providers/index.js', {}],
      ['api/listings/search.js', { query: { q: 'desk' } }],
      ['api/auth/login.js', { method: 'POST', body: { email: 'ada@example.com', password: PASSWORD } }],
      ['api/auth/register.js', { method: 'POST', body: SIGNUP }],
    ]) {
      const r = await api(file, options);
      assert.equal(r.status, 500, file);
      assert.equal(r.body.error, 'Something went wrong. Please try again.');
      assert.ok(!JSON.stringify(r.body).includes('postgres://'), file);
    }
  } finally {
    appDb.setClient(null);
  }
});

test('responses carry the security headers', async () => {
  const r = await api('api/health.js', {});
  assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(r.headers['X-Frame-Options'], 'DENY');
  assert.ok(r.headers['Content-Security-Policy']);
});

test('rate limiting returns 429 once the limit is passed', async () => {
  let last;
  for (let i = 0; i < 70; i++) last = await api('api/health.js', { ip: '203.0.113.9' });
  assert.equal(last.status, 429);
  assert.equal(last.body.error, 'Too many requests. Please try again shortly.');
  assert.ok(Number(last.headers['Retry-After']) > 0);
  const other = await api('api/health.js', { ip: '203.0.113.10' });
  assert.equal(other.status, 200, 'another address is unaffected');
});

test('password hashing round-trips and rejects tampering', () => {
  const hash = hashPassword('secret123');
  assert.ok(verifyPassword('secret123', hash));
  assert.ok(!verifyPassword('wrong', hash));
  assert.ok(!verifyPassword('secret123', 'garbage'));
  assert.notEqual(hash, hashPassword('secret123')); // fresh salt every time
});

// ---------------------------------------------------------------
// Supabase import tool (scripts/import-supabase-data.js)
// ---------------------------------------------------------------
dbTest('the import tool builds a complete upsert for any table', async () => {
  const { buildUpsert } = require(path.join(ROOT, 'scripts', 'import-supabase-data.js'));
  const columns = async table => new Map((await db.sql(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [table]
  )).map(r => [r.column_name, r.data_type]));

  // A row as Supabase returns it, with a column Neon does not have.
  const listing = {
    id: '11111111-1111-4111-8111-111111111111', user_id: f.ada.id, city: 'Bakersfield', type: 'market',
    title: 'Imported "quoted" title', description: null, tags: ['a', 'b c'], price: 12.5, photos: [],
    is_active: true, views: 7, created_at: '2025-06-01T12:00:00+00:00', fts_vector: "'import':1",
  };
  const statement = buildUpsert('listings', listing, await columns('listings'));
  assert.ok(!statement.text.includes('fts_vector'), 'columns Neon does not have are left out');
  assert.equal(statement.values.length, Object.keys(listing).length - 1);
  await db.sql(statement.text, statement.values);
  await db.sql(statement.text, statement.values); // running it twice updates, never duplicates
  const rows = await db.sql('SELECT title, tags, price, views FROM listings WHERE id = $1', [listing.id]);
  assert.deepEqual(rows, [{ title: 'Imported "quoted" title', tags: ['a', 'b c'], price: '12.50', views: 7 }]);

  const config = buildUpsert('contracts', {
    id: '22222222-2222-4222-8222-222222222222', contract_id: 'C-1', buyer_data: { loadTitle: 'Sofa', notes: ['x'] },
  }, await columns('contracts'));
  await db.sql(config.text, config.values);
  const [contract] = await db.sql('SELECT buyer_data FROM contracts WHERE contract_id = $1', ['C-1']);
  assert.deepEqual(contract.buyer_data, { loadTitle: 'Sofa', notes: ['x'] });

  const signup = buildUpsert('beta_signups', { name: 'T', email: 't@example.com', role: 'driver', problem: 'p' }, await columns('beta_signups'));
  assert.match(signup.text, /ON CONFLICT \("email"\)/);
  await db.sql(signup.text, signup.values);
  await db.sql(signup.text, signup.values);
  const [count] = await db.sql(`SELECT count(*)::int AS n FROM beta_signups WHERE email = 't@example.com'`);
  assert.equal(count.n, 1);

  assert.equal(buildUpsert('listings', { unknown_column: 1 }, await columns('listings')), null);
});


// ---------------------------------------------------------------
// Dec 12 meeting: identity, public profiles, pictures, messages,
// fleets, suggestions, listing details, load equipment.
// ---------------------------------------------------------------
const { isProfane } = require(path.join(ROOT, 'lib', 'profanity.js'));

test('the username filter blocks offensive names and lets ordinary ones through', () => {
  for (const bad of ['fuuuck', 'F.U.C.K', 'sh1thead', 'b1tch_boy', 'Nice Ass', 'kkk_rider']) assert.equal(isProfane(bad), true, bad);
  for (const ok of ['Frank Hernandez', 'Glass Works', 'Spice Kitchen', 'The Therapist', 'Scunthorpe Movers',
    'Vacuum Pros', 'Peacock Hauling', 'Bassett Hauling', 'Analytics Inc', 'classic cars']) assert.equal(isProfane(ok), false, ok);
});

dbTest('register takes a username alone as the identifier and keeps usernames unique', async () => {
  const body = { email: 'solo@example.com', password: PASSWORD, username: 'RoadRunner_661' };
  let r = await api('api/auth/register.js', { method: 'POST', body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.user.displayAs, 'username');
  const [row] = await db.sql('SELECT full_name, username, display_as FROM users WHERE id = $1', [r.body.user.id]);
  assert.deepEqual(row, { full_name: '', username: 'RoadRunner_661', display_as: 'username' });
  const [profile] = await db.sql('SELECT display_name FROM profiles WHERE id = $1', [r.body.user.id]);
  assert.equal(profile.display_name, 'RoadRunner_661');

  r = await api('api/auth/register.js', { method: 'POST', body: { ...body, email: 'other@example.com', username: 'roadrunner_661' } });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /username is taken/i);

  r = await api('api/auth/register.js', { method: 'POST', body: { email: 'biz@example.com', password: PASSWORD, businessName: 'Kern Haulers' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.displayAs, 'business');
});

dbTest('a public profile shows the chosen name, listings and fleet, and never contact details', async () => {
  await db.sql(`UPDATE users SET display_as = 'business', bio = 'Family movers' WHERE id = $1`, [f.ada.id]);
  await insert('equipment', { owner_id: f.ada.id, vehicle_class: 'medium', equipment_type: 'flatbed', capacity: '2 tons' });
  const r = await api('api/users/[id].js', { query: { id: f.ada.id } });
  assert.equal(r.status, 200);
  assert.equal(r.body.profile.name, 'Ada Moves');
  assert.equal(r.body.profile.bio, 'Family movers');
  assert.equal(r.body.profile.businessName, null, 'already shown as the name');
  assert.deepEqual(r.body.listings.map(l => l.title), ['Oak desk'], 'active listings only');
  assert.deepEqual(r.body.equipment.map(e => e.equipment_type), ['flatbed']);
  const text = JSON.stringify(r.body);
  assert.ok(!text.includes('ada@example.com') && !text.includes('555-0101'), 'no email or phone');
  assert.equal((await api('api/users/[id].js', { query: { id: UNKNOWN_ID } })).status, 404);
});

dbTest('a profile picture can be uploaded, served, and removed by its owner', async () => {
  const png = 'data:image/png;base64,' + Buffer.from('fake-png-bytes').toString('base64');
  let r = await api('api/users/avatar.js', { method: 'PUT', as: f.ben, body: { image: png } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.avatarUrl, new RegExp(`^/api/users/avatar\\?id=${f.ben.id}&v=\\d+$`));

  r = await api('api/users/avatar.js', { query: { id: f.ben.id } });
  assert.equal(r.status, 200);
  assert.equal(r.headers['Content-Type'], 'image/png');
  assert.equal(Buffer.from(r.body).toString(), 'fake-png-bytes');

  const listed = await api('api/listings/index.js', { query: { city: 'Delano' } });
  assert.match(listed.body.listings[0].poster.avatarUrl, /^\/api\/users\/avatar/);

  for (const image of ['data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/x.png', 'data:image/png;base64,' + 'A'.repeat(420000)]) {
    r = await api('api/users/avatar.js', { method: 'PUT', as: f.ben, body: { image } });
    assert.equal(r.status, 400, image.slice(0, 30));
  }
  assert.equal((await api('api/users/avatar.js', { method: 'PUT', body: { image: png } })).status, 401);
  r = await api('api/users/avatar.js', { method: 'DELETE', as: f.ben });
  assert.equal(r.body.avatarUrl, null);
  assert.equal((await api('api/users/avatar.js', { query: { id: f.ben.id } })).status, 404);
});

dbTest('members can message each other, with one conversation per pair and unread counts', async () => {
  let r = await api('api/messages/index.js', { method: 'POST', as: f.cy, body: { to: f.ada.id, text: 'Is the desk still for sale?' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const conversationId = r.body.conversationId;
  r = await api('api/messages/index.js', { method: 'POST', as: f.ada, body: { to: f.cy.id, text: 'Yes, come by Saturday.' } });
  assert.equal(r.body.conversationId, conversationId, 'replies land in the same conversation');
  await api('api/messages/index.js', { method: 'POST', as: f.ada, body: { to: f.cy.id, text: 'Bring a truck.' } });

  r = await api('api/messages/index.js', { as: f.cy });
  assert.equal(r.status, 200);
  assert.equal(r.body.unread, 2);
  assert.equal(r.body.conversations.length, 1);
  assert.equal(r.body.conversations[0].with.name, 'Ada Poster');
  assert.equal(r.body.conversations[0].lastMessage, 'Bring a truck.');

  r = await api('api/messages/index.js', { as: f.cy, query: { with: f.ada.id } });
  assert.deepEqual(r.body.messages.map(m => [m.mine, m.text]), [
    [true, 'Is the desk still for sale?'], [false, 'Yes, come by Saturday.'], [false, 'Bring a truck.'],
  ]);
  assert.equal((await api('api/messages/index.js', { as: f.cy })).body.unread, 0, 'reading the thread marks it read');
  assert.equal((await api('api/messages/index.js', { as: f.ben })).body.conversations.length, 0, 'others see nothing');

  for (const body of [{ to: f.cy.id, text: 'me' }, { to: 'nobody', text: 'hi' }, { to: f.ada.id, text: '' }]) {
    r = await api('api/messages/index.js', { method: 'POST', as: f.cy, body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await api('api/messages/index.js', { method: 'POST', as: f.cy, body: { to: UNKNOWN_ID, text: 'hi' } })).status, 404);
  assert.equal((await api('api/messages/index.js', {})).status, 401);
});

dbTest('transporters add equipment to a fleet; only open classes; only the owner removes it', async () => {
  let r = await api('api/equipment/index.js', { method: 'POST', as: f.ben, body: { vehicleClass: 'medium', equipmentType: 'reefer', capacity: '1 ton' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.equipment.poster.name, 'Ben Driver');
  const id = r.body.equipment.id;
  r = await api('api/equipment/index.js', { method: 'POST', as: f.ben, body: { vehicleClass: 'heavy', equipmentType: 'flatbed' } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /not open yet/);
  r = await api('api/equipment/index.js', { method: 'POST', as: f.ben, body: { vehicleClass: 'small', equipmentType: 'jetpack' } });
  assert.equal(r.status, 400);

  r = await api('api/equipment/index.js', { query: { city: 'Bakersfield', equipmentType: 'reefer' } });
  assert.deepEqual(r.body.equipment.map(e => e.id), [id]);
  r = await api('api/equipment/index.js', { query: { equipmentType: 'flatbed' } });
  assert.deepEqual(r.body.equipment, []);

  assert.equal((await api('api/equipment/index.js', { method: 'DELETE', as: f.ada, query: { id } })).status, 403);
  assert.equal((await api('api/equipment/index.js', { method: 'DELETE', as: f.ben, query: { id } })).status, 200);
  assert.deepEqual((await api('api/equipment/index.js', {})).body.equipment, []);
});

dbTest('the suggestions box saves feedback and only an admin can read it', async () => {
  let r = await api('api/suggestions.js', { method: 'POST', body: { message: 'Bigger buttons on mobile', contact: '661-555-0110' } });
  assert.equal(r.status, 201);
  r = await api('api/suggestions.js', { method: 'POST', as: f.ben, body: { message: 'Add reefer loads' } });
  assert.equal(r.status, 201);
  assert.equal((await api('api/suggestions.js', { method: 'POST', body: { message: 'hi' } })).status, 400);
  assert.equal((await api('api/suggestions.js', {})).status, 401);
  r = await api('api/suggestions.js', { headers: { 'x-admin-secret': 'test-admin-secret' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.suggestions.map(s => [s.message, s.user_id]), [['Add reefer loads', f.ben.id], ['Bigger buttons on mobile', null]]);
});

dbTest('listing details keep only the known form fields, and listings carry the poster', async () => {
  let r = await api('api/listings/index.js', { method: 'POST', as: f.ada, body: {
    title: 'Tamales', type: 'service', price: 30,
    details: { quantity: '12', availability: 'Fri-Sun', leadTime: '2 days notice', delivery: ['pickup', 'teleport', 'pickup'], priceUnit: 'per dozen', secret: 'x' },
  } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body.listing.details, { quantity: 12, availability: 'Fri-Sun', leadTime: '2 days notice', delivery: ['pickup'], priceUnit: 'per dozen' });
  r = await api('api/listings/[id].js', { method: 'PUT', as: f.ada, query: { id: r.body.listing.id }, body: { details: { condition: 'new' } } });
  assert.deepEqual(r.body.listing.details, { condition: 'new' });

  await db.sql(`UPDATE users SET username = 'adam', display_as = 'username' WHERE id = $1`, [f.ada.id]);
  r = await api('api/listings/index.js', { query: { city: 'Bakersfield', type: 'market' } });
  assert.deepEqual(r.body.listings[0].poster, { id: f.ada.id, name: 'adam', avatarUrl: null });
});

dbTest('listings show a ZIP and a 20 or 30 mile radius, never more (Dec 17 call)', async () => {
  let r = await api('api/listings/index.js', { method: 'POST', as: f.ada, body: {
    title: 'Pecans', type: 'market', details: { zip: '93308', radiusMiles: '30', streetAddress: '123 Main St' },
  } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body.listing.details, { zip: '93308', radiusMiles: 30 });
  for (const [zip, radiusMiles, expected] of [
    ['9330', 20, {}], ['93308-1234', 20, {}], ['93308', 25, { zip: '93308' }], ['', 20, {}], [' 93301 ', 20, { zip: '93301', radiusMiles: 20 }],
  ]) {
    r = await api('api/listings/[id].js', { method: 'PUT', as: f.ada, query: { id: r.body.listing.id }, body: { details: { zip, radiusMiles } } });
    assert.deepEqual(r.body.listing.details, expected, `${zip} / ${radiusMiles}`);
  }
});

dbTest('loads record the equipment they need and the board filters by it', async () => {
  const load = { title: 'Frozen food', pickupAddress: 'A 93301', dropoffAddress: 'B 93304', cargoTier: 'small', offeredPrice: '40' };
  let r = await api('api/loads/index.js', { method: 'POST', as: f.ada, body: { ...load, equipmentType: 'reefer' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.load.equipment_type, 'reefer');
  assert.equal(r.body.load.poster.name, 'Ada Poster');
  assert.equal((await api('api/loads/index.js', { method: 'POST', as: f.ada, body: { ...load, equipmentType: 'warp-drive' } })).status, 400);
  r = await api('api/loads/index.js', { query: { equipmentType: 'reefer' } });
  assert.deepEqual(r.body.loads.map(l => l.title), ['Frozen food']);
  r = await api('api/loads/[id].js', { method: 'PUT', as: f.ada, query: { id: f.sofaLoad.id }, body: { equipmentType: 'pickup-bed' } });
  assert.equal(r.body.load.equipment_type, 'pickup-bed');
});

dbTest('profile contact links stay private until the member chooses to show them (Dec 17 call)', async () => {
  const contact = { website: 'adaspecans.com', social: ['instagram.com/adaspecans', 'javascript-is-fine.com'], email: 'shop@adaspecans.com', phone: '661-555-0142', preferred: 'email' };
  let r = await api('api/auth/profile.js', { method: 'PUT', as: f.ada, body: { contact } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.contact, {
    website: 'https://adaspecans.com/', social: ['https://instagram.com/adaspecans', 'https://javascript-is-fine.com/'],
    email: 'shop@adaspecans.com', phone: '661-555-0142', preferred: 'email', public: false,
  });
  r = await api('api/users/[id].js', { query: { id: f.ada.id } });
  assert.equal(r.body.profile.contact, null, 'hidden until the member ticks show');

  r = await api('api/auth/profile.js', { method: 'PUT', as: f.ada, body: { contact: { ...contact, public: true } } });
  assert.equal(r.status, 200);
  r = await api('api/users/[id].js', { query: { id: f.ada.id } });
  assert.deepEqual(r.body.profile.contact, {
    website: 'https://adaspecans.com/', social: ['https://instagram.com/adaspecans', 'https://javascript-is-fine.com/'],
    email: 'shop@adaspecans.com', phone: '661-555-0142', preferred: 'email',
  });
  assert.equal(JSON.stringify(r.body).includes('ada@example.com'), false, 'sign-in email never shown');

  for (const [bad, message] of [
    [{ website: 'javascript:alert(1)' }, /website/],
    [{ social: ['data:text/html,hi'] }, /social/],
    [{ email: 'not-an-email' }, /email/],
    [{ phone: 'call me' }, /phone/],
    [{ preferred: 'phone' }, /prefer/],
    ['links', /format/],
  ]) {
    r = await api('api/auth/profile.js', { method: 'PUT', as: f.ada, body: { contact: bad } });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, message);
  }
});

dbTest('cash option and taking a listing down (Dec 17 call)', async () => {
  let r = await api('api/listings/index.js', { method: 'POST', as: f.ada, body: {
    title: 'Tamales', type: 'service', details: { cash: true, zip: '93301', radiusMiles: 20 },
  } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.listing.id;
  assert.equal(r.body.listing.details.cash, true);
  r = await api('api/listings/[id].js', { method: 'PUT', as: f.ada, query: { id }, body: { details: { cash: 'nope' } } });
  assert.equal(r.body.listing.details.cash, undefined);

  r = await api('api/listings/[id].js', { method: 'PUT', as: f.ada, query: { id }, body: { is_active: false } });
  assert.equal(r.status, 200);
  assert.equal((await api('api/listings/[id].js', { query: { id } })).status, 404, 'gone for visitors');
  assert.equal((await api('api/listings/[id].js', { as: f.ben, query: { id } })).status, 404, 'gone for other members');
  assert.equal((await api('api/listings/[id].js', { as: f.ada, query: { id } })).status, 200, 'the seller still sees it');
  r = await api('api/listings/index.js', { query: { city: 'Bakersfield', type: 'service' } });
  assert.equal(r.body.listings.some(l => l.id === id), false, 'not on the board');
  r = await api('api/users/[id].js', { query: { id: f.ada.id } });
  assert.equal(r.body.listings.some(l => l.id === id), false, 'not on the public profile');
});

dbTest('a signed-in member gets their saved contact links back', async () => {
  await api('api/auth/profile.js', { method: 'PUT', as: f.ada, body: { contact: { website: 'ada.com', preferred: 'website' } } });
  const r = await api('api/auth/profile.js', { as: f.ada });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.contact, { website: 'https://ada.com/', preferred: 'website', public: false });
});


// ---- Community calendar (Dec 18) ----
const { cleanEvent } = require(path.join(ROOT, 'lib', 'events.js'));

test('cleanEvent checks titles, times, ZIP codes and links', () => {
  const now = new Date('2026-12-18T16:00:00Z');
  const start = '2026-12-19T16:00:00Z';
  const ok = cleanEvent({ title: ' Farmers market booth ', startsAt: start, endsAt: '2026-12-19T20:00:00Z', zip: '93308', link: 'example.com/market', place: 'Mill Creek Park' }, now);
  assert.equal(ok.error, undefined);
  assert.equal(ok.event.title, 'Farmers market booth');
  assert.equal(ok.event.link, 'https://example.com/market');
  assert.equal(ok.event.endsAt, '2026-12-19T20:00:00.000Z');
  const bad = [
    { title: 'ab', startsAt: start },
    { title: 'Market', startsAt: 'not a date' },
    { title: 'Market', startsAt: '2026-12-17T10:00:00Z' },
    { title: 'Market', startsAt: '2028-01-01T10:00:00Z' },
    { title: 'Market', startsAt: start, endsAt: '2026-12-19T15:00:00Z' },
    { title: 'Market', startsAt: start, endsAt: '2027-01-19T15:00:00Z' },
    { title: 'Market', startsAt: start, zip: '9330' },
    { title: 'Market', startsAt: start, link: 'javascript:alert(1)' },
    { title: 'shit sale', startsAt: start },
  ];
  for (const body of bad) assert.ok(cleanEvent(body, now).error, JSON.stringify(body));
  assert.equal(cleanEvent(null, now).error, 'Give the event a title (at least 3 characters)');
});

dbTest('members post calendar events; everyone sees upcoming ones; only the poster removes them', async () => {
  const hour = 60 * 60 * 1000;
  const later = h => new Date(Date.now() + h * hour).toISOString();
  let r = await api('api/events/index.js', { method: 'POST', body: { title: 'Market day', startsAt: later(24) } });
  assert.equal(r.status, 401);
  r = await api('api/events/index.js', { method: 'POST', as: f.ada, body: { title: 'Saturday market booth', startsAt: later(48), endsAt: later(52), place: 'Mill Creek Park', zip: '93301', link: 'example.com' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.event.poster.name, 'Ada Poster');
  assert.equal(r.body.event.link, 'https://example.com/');
  const market = r.body.event.id;
  r = await api('api/events/index.js', { method: 'POST', as: f.ben, body: { title: 'Pop-up tool sale', startsAt: later(24) } });
  assert.equal(r.status, 201);
  const sale = r.body.event.id;
  r = await api('api/events/index.js', { method: 'POST', as: f.ben, body: { title: 'Bad times', startsAt: later(24), endsAt: later(23) } });
  assert.equal(r.status, 400);

  // Started 8 hours ago with no end time: no longer listed.
  await appDb.query`INSERT INTO events (user_id, title, starts_at) VALUES (${f.ben.id}, 'Old swap meet', ${new Date(Date.now() - 8 * hour).toISOString()})`;
  // On right now: listed until it ends.
  await appDb.query`INSERT INTO events (user_id, title, starts_at, ends_at) VALUES (${f.ben.id}, 'All-day fair', ${new Date(Date.now() - 2 * hour).toISOString()}, ${later(3)})`;
  await appDb.query`INSERT INTO events (user_id, city, title, starts_at) VALUES (${f.ben.id}, 'Fresno', 'Fresno meetup', ${later(5)})`;

  r = await api('api/events/index.js', { query: { city: 'Bakersfield' } });
  assert.deepEqual(r.body.events.map(e => e.title), ['All-day fair', 'Pop-up tool sale', 'Saturday market booth']);
  r = await api('api/events/index.js', { query: { userId: f.ada.id } });
  assert.deepEqual(r.body.events.map(e => e.id), [market]);
  r = await api('api/events/index.js', { query: { userId: 'nope' } });
  assert.deepEqual(r.body.events, []);

  r = await api('api/auth/profile.js', { as: f.ada, query: { view: 'dashboard' } });
  assert.deepEqual(r.body.events.map(e => e.id), [market]);
  r = await api('api/users/[id].js', { query: { id: f.ada.id } });
  assert.deepEqual(r.body.events.map(e => e.title), ['Saturday market booth']);

  assert.equal((await api('api/events/index.js', { method: 'DELETE', as: f.ada, query: { id: sale } })).status, 403);
  assert.equal((await api('api/events/index.js', { method: 'DELETE', as: f.ben, query: { id: sale } })).status, 200);
  r = await api('api/events/index.js', { query: { city: 'Bakersfield' } });
  assert.deepEqual(r.body.events.map(e => e.title), ['All-day fair', 'Saturday market booth']);
});

dbTest('profiles and the calendar still load before the events table exists', async () => {
  await appDb.query`ALTER TABLE events RENAME TO events_not_yet`;
  try {
    let r = await api('api/events/index.js', { query: { city: 'Bakersfield' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.events, []);
    r = await api('api/events/index.js', { method: 'POST', as: f.ada, body: { title: 'Market day', startsAt: new Date(Date.now() + 86400000).toISOString() } });
    assert.equal(r.status, 503);
    r = await api('api/auth/profile.js', { as: f.ada, query: { view: 'dashboard' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.events, []);
    r = await api('api/users/[id].js', { query: { id: f.ada.id } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.events, []);
  } finally {
    await appDb.query`ALTER TABLE events_not_yet RENAME TO events`;
  }
});
