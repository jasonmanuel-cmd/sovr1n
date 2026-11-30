// ============================================================
// API tests — Neon-era. Handlers run against an in-memory fake
// that understands the parameterised SQL shapes the handlers use
// (INSERT/UPDATE/DELETE/SELECT with simple WHERE clauses). Auth
// is real: actual scrypt password hashing + real JWTs, verified
// against the seeded fake users table.
// ============================================================
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

process.env.JWT_SECRET = 'test-secret';
process.env.ADMIN_SECRET = 'test-admin-secret';

const ROOT = path.join(__dirname, '..');
const db = require(path.join(ROOT, 'lib', 'db.js'));
const { signSession } = require(path.join(ROOT, 'lib', 'auth.js'));
const { hashPassword } = require(path.join(ROOT, 'lib', 'passwords.js'));

// ---------------------------------------------------------------
// In-memory SQL fake
// ---------------------------------------------------------------
let idCounter = 0;
function nextId() {
  idCounter += 1;
  return `row-${idCounter}`;
}

function norm(strings, values) {
  let sql = '';
  strings.forEach((s, i) => {
    sql += s;
    if (i < values.length) sql += `$${i + 1}`;
  });
  return sql.replace(/\s+/g, ' ').trim().toLowerCase();
}

function looseEq(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function ilikeMatch(value, pattern) {
  const rx = new RegExp(
    '^' + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$',
    'i'
  );
  return rx.test(String(value ?? ''));
}

function splitDeep(text, sepWord) {
  const parts = [];
  let depth = 0;
  let buf = '';
  const lower = text.toLowerCase();
  const sep = sepWord === ',' ? ',' : ` ${sepWord} `;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && lower.startsWith(sep, i)) {
      parts.push(buf);
      buf = '';
      i += sep.length;
      continue;
    }
    buf += ch;
    i++;
  }
  if (buf) parts.push(buf);
  return parts.map(p => p.trim()).filter(Boolean);
}

function evalAtom(atom, row, values) {
  const a = atom.trim().toLowerCase();
  let m;
  if ((m = a.match(/^\$(\d+) is null$/))) return values[Number(m[1]) - 1] == null;
  if ((m = a.match(/^\$(\d+) = ''$/))) return values[Number(m[1]) - 1] === '';
  if ((m = a.match(/^\$(\d+)$/))) return values[Number(m[1]) - 1] === true;
  if ((m = a.match(/^(\w+) = \$(\d+)$/))) return looseEq(row[m[1]], values[Number(m[2]) - 1]);
  if ((m = a.match(/^(\w+) = any\(\$(\d+)\)$/))) {
    const list = values[Number(m[2]) - 1];
    return Array.isArray(list) && list.some(v => looseEq(v, row[m[1]]));
  }
  if ((m = a.match(/^(\w+) ilike \$(\d+)$/))) return ilikeMatch(row[m[1]], values[Number(m[2]) - 1]);
  if ((m = a.match(/^(\w+) = (true|false)$/))) return row[m[1]] === (m[2] === 'true');
  if ((m = a.match(/^exists \(select 1 from unnest\((\w+)\) as (\w+) where \2 ilike \$(\d+)\)$/))) {
    const tags = row[m[1]];
    return Array.isArray(tags) && tags.some(t => ilikeMatch(t, values[Number(m[3]) - 1]));
  }
  throw new Error(`fakeSql: cannot evaluate atom "${atom}"`);
}

function evalGroup(group, row, values) {
  let text = group.trim();
  while (text.startsWith('(') && text.endsWith(')')) text = text.slice(1, -1);
  const ors = splitDeep(text, 'or');
  return ors.some(part => {
    const ands = splitDeep(part, 'and');
    return ands.every(atom => evalAtom(atom, row, values));
  });
}

function evalWhere(where, row, values) {
  if (!where) return true;
  return splitDeep(where, 'and').every(g => evalGroup(g, row, values));
}

function table(state, name) {
  if (!state.tables[name]) state.tables[name] = [];
  return state.tables[name];
}

function applyReturning(rows, returning) {
  if (!returning || returning.trim() === '*') return rows;
  return rows;
}

function parseInsertValue(slot, values) {
  const s = slot.trim();
  let m;
  if ((m = s.match(/^\$(\d+)$/))) return values[Number(m[1]) - 1];
  if ((m = s.match(/^'([^']*)'$/))) return m[1];
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  throw new Error(`fakeSql: cannot parse insert value "${slot}"`);
}

function fakeSql(state) {
  return async (strings, ...values) => {
    if (state.failNext) {
      const err = state.failNext;
      state.failNext = null;
      throw err;
    }
    if (state.results && state.results.length) {
      return state.results.shift();
    }

    let sql = norm(strings, values);
    // Strip ordering/pagination tails — the fake ignores them.
    sql = sql.replace(/ limit \$\d+( offset \$\d+)?$/, '');
    sql = sql.replace(/ offset \$\d+$/, '');
    sql = sql.replace(/ order by [\w ,.]+$/, '');

    // INSERT
    let m = sql.match(/^insert into (\w+) \(([^)]+)\) values \(([^)]+)\)( returning .*)?$/);
    if (m) {
      const cols = m[2].split(',').map(c => c.trim());
      const slots = splitDeep(m[3], ',');
      const row = { id: nextId(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      cols.forEach((col, i) => {
        row[col] = parseInsertValue(slots[i], values);
      });
      table(state, m[1]).push(row);
      return [{ ...row }];
    }

    // SELECT count(*)
    m = sql.match(/^select count\(\*\)::int as count from (\w+)(?: where (.*?))?$/);
    if (m) {
      const rows = table(state, m[1]).filter(r => evalWhere(m[2], r, values));
      return [{ count: rows.length }];
    }

    // SELECT
    m = sql.match(/^select (.*?) from (\w+)(?: where (.*?))?$/);
    if (m) {
      const rows = table(state, m[2]).filter(r => evalWhere(m[3], r, values));
      return rows.map(r => ({ ...r }));
    }

    // UPDATE
    m = sql.match(/^update (\w+) set (.*?)(?: where (.*?))?( returning .*)?$/);
    if (m) {
      const assignments = splitDeep(m[2], ',');
      const rows = table(state, m[1]).filter(r => evalWhere(m[3], r, values));
      for (const row of rows) {
        for (const assign of assignments) {
          let a;
          if ((a = assign.match(/^(\w+) = coalesce\(\$(\d+), \w+\)$/))) {
            const v = values[Number(a[2]) - 1];
            if (v != null) row[a[1]] = v;
          } else if ((a = assign.match(/^(\w+) = \$(\d+)$/))) {
            row[a[1]] = values[Number(a[2]) - 1];
          } else if ((a = assign.match(/^(\w+) = (\w+) \+ 1$/))) {
            row[a[1]] = (row[a[1]] || 0) + 1;
          } else if ((a = assign.match(/^(\w+) = (true|false)$/))) {
            row[a[1]] = a[2] === 'true';
          } else if ((a = assign.match(/^(\w+) = '([^']*)'$/))) {
            row[a[1]] = a[2];
          } else if ((a = assign.match(/^(\w+) = (-?\d+(\.\d+)?)$/))) {
            row[a[1]] = Number(a[2]);
          } else if ((a = assign.match(/^(\w+) = null$/))) {
            row[a[1]] = null;
          } else {
            throw new Error(`fakeSql: cannot evaluate assignment "${assign}"`);
          }
        }
        row.updated_at = new Date().toISOString();
      }
      return applyReturning(rows.map(r => ({ ...r })), m[4]);
    }

    // DELETE
    m = sql.match(/^delete from (\w+)(?: where (.*?))?$/);
    if (m) {
      const keep = [];
      const removed = [];
      for (const row of table(state, m[1])) {
        (evalWhere(m[2], row, values) ? removed : keep).push(row);
      }
      state.tables[m[1]] = keep;
      return [];
    }

    throw new Error(`fakeSql: cannot parse SQL: ${sql}`);
  };
}

// ---------------------------------------------------------------
// Harness
// ---------------------------------------------------------------
const USER = {
  id: 'user-1',
  email: 'driver@example.com',
  full_name: 'Ada Driver',
  city: 'Bakersfield',
  avatar_url: null,
  roles: ['customer'],
  is_verified: false,
};

function defaultState() {
  return {
    tables: {
      users: [{ ...USER }],
      listings: [
        { id: 'listing-1', user_id: 'user-1', title: 'Sofa', city: 'Bakersfield', type: 'market', category: 'furniture', is_active: true, views: 3, tags: ['furniture'], created_at: new Date().toISOString() },
      ],
      loads: [
        {
          id: 'load-1', poster_id: 'user-1', title: 'Sofa', city: 'Bakersfield',
          pickup_address: 'A', dropoff_address: 'B', cargo_tier: 'large',
          offered_price: 40, status: 'open', views: 0,
          created_at: new Date().toISOString(),
        },
      ],
      service_providers: [
        { id: 'provider-1', user_id: 'user-1', city: 'Bakersfield', business_name: 'Ada Moves', category: 'moving', is_active: true, rating_avg: 0, created_at: new Date().toISOString() },
      ],
      profiles: [],
      beta_signups: [],
      search_log: [],
      orders: [],
      reviews: [],
    },
    failNext: null,
    results: [],
  };
}

function loadHandler(relPath, state) {
  db.setClient(fakeSql(state));
  const abs = path.join(ROOT, relPath);
  delete require.cache[require.resolve(abs)];
  return require(abs);
}

function mockReq(overrides = {}) {
  return {
    method: 'GET',
    headers: { authorization: `Bearer ${signSession(USER).accessToken}` },
    query: {},
    body: {},
    socket: { remoteAddress: '127.0.0.1' },
    url: overrides.url || '/api/x',
    ...overrides,
  };
}

function mockRes() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    },
    setHeader(key, value) {
      this.headers[key] = value;
      return this;
    },
  };
}

async function call(handler, reqOverrides = {}, state = defaultState()) {
  const req = mockReq(reqOverrides);
  const res = mockRes();
  await Promise.resolve(handler(req, res));
  return { req, res };
}

// ---------------------------------------------------------------
// Routes the app actually calls must NEVER resolve to 404
// ---------------------------------------------------------------
test('every API route the frontend calls responds with a real status (no 404)', async (t) => {
  const routes = [
    ['api/health.js', 'GET', '/api/health', {}],
    ['api/auth/login.js', 'POST', '/api/auth/login', {}],
    ['api/auth/register.js', 'POST', '/api/auth/register', {}],
    ['api/auth/logout.js', 'POST', '/api/auth/logout', {}],
    ['api/auth/profile.js', 'GET', '/api/auth/profile', {}],
    ['api/auth/profile.js', 'PUT', '/api/auth/profile', {}],
    ['api/loads/index.js', 'GET', '/api/loads?city=Bakersfield&status=open&limit=20', {}],
    ['api/loads/index.js', 'POST', '/api/loads', {}],
    ['api/loads/[id].js', 'GET', '/api/loads/load-1', { id: 'load-1' }],
    ['api/loads/[id].js', 'PUT', '/api/loads/load-1', { id: 'load-1' }],
    ['api/loads/[id].js', 'DELETE', '/api/loads/load-1', { id: 'load-1' }],
    ['api/listings/index.js', 'GET', '/api/listings?city=Bakersfield&limit=50', {}],
    ['api/listings/index.js', 'POST', '/api/listings', {}],
    ['api/listings/[id].js', 'GET', '/api/listings/listing-1', { id: 'listing-1' }],
    ['api/listings/[id].js', 'PUT', '/api/listings/listing-1', { id: 'listing-1' }],
    ['api/listings/[id].js', 'DELETE', '/api/listings/listing-1', { id: 'listing-1' }],
    ['api/listings/search.js', 'GET', '/api/listings/search?q=sofa&city=Bakersfield', { q: 'sofa', city: 'Bakersfield' }],
    ['api/providers/index.js', 'GET', '/api/providers?city=Bakersfield&limit=20', {}],
    ['api/providers/index.js', 'POST', '/api/providers', {}],
    ['api/providers/[id].js', 'GET', '/api/providers/provider-1', { id: 'provider-1' }],
  ];

  for (const [file, method, url, query] of routes) {
    await t.test(`${method} ${file}`, async () => {
      const state = defaultState();
      const handler = loadHandler(file, state);
      const { res } = await call(handler, { method, url, query }, state);
      assert.ok(res.statusCode >= 200 && res.statusCode < 500, `${file} returned ${res.statusCode}`);
      assert.notEqual(res.statusCode, 404, `${file} must not 404`);
      assert.ok(res.body && typeof res.body === 'object', `${file} should return JSON`);
    });
  }
});

// ---------------------------------------------------------------
// Registration
// ---------------------------------------------------------------
const VALID_REGISTER = {
  email: 'taken@example.com',
  password: 'Secret123',
  firstName: 'Taken',
  lastName: 'User',
  businessName: 'Taken Co',
  phone: '(661) 555-0100',
  city: 'Bakersfield',
};

test('register returns 409 (not 500) when the email is already registered', async () => {
  const state = defaultState();
  state.failNext = Object.assign(
    new Error('duplicate key value violates unique constraint "users_email_key"'),
    { code: '23505' }
  );
  const handler = loadHandler('api/auth/register.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER },
  }, state);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error, 'Email already registered');
});

test('register also detects duplicate even without the error code', async () => {
  const state = defaultState();
  state.failNext = new Error('User already registered');
  const handler = loadHandler('api/auth/register.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, email: 'taken2@example.com' },
  }, state);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error, 'Email already registered');
});

test('register accepts a new, non-duplicate user and stores the sign-up fields', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/register.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, email: 'new@example.com', firstName: 'New', lastName: 'User' },
  }, state);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.user.email, 'new@example.com');
  assert.equal(res.body.user.fullName, 'New User');
  assert.equal(res.body.user.businessName, 'Taken Co');
  const row = state.tables.users.find(u => u.email === 'new@example.com');
  assert.ok(row);
  assert.equal(row.full_name, 'New User');
  assert.equal(row.business_name, 'Taken Co');
  assert.equal(row.phone, '(661) 555-0100');
  assert.ok(state.tables.profiles.some(p => p.id === res.body.user.id));
});

test('register rejects invalid input with 400 instead of crashing', async () => {
  const handler = loadHandler('api/auth/register.js', defaultState());
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { email: 'not-an-email', password: '123', firstName: '', lastName: '' },
  });
  assert.equal(res.statusCode, 400);
});

test('register requires a password with at least one capital letter', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/register.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, password: 'secret123' },
  }, state);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /capital letter/i);
});

test('register stores the driver class for load board sign-ups and rejects invalid ones', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/register.js', state);
  const ok = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, email: 'driver1@example.com', vehicleClass: 'class-a' },
  }, state);
  assert.equal(ok.res.statusCode, 201);
  assert.equal(ok.res.body.user.vehicleClass, 'class-a');

  const bad = await call(loadHandler('api/auth/register.js', state), {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, email: 'driver2@example.com', vehicleClass: 'semi-truck-9000' },
  }, state);
  assert.equal(bad.res.statusCode, 400);
});

test('register validates the phone number', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/register.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/register',
    body: { ...VALID_REGISTER, phone: 'call-me' },
  }, state);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /phone/i);
});

test('full auth round-trip: register, login with real password, hit profile with JWT', async () => {
  const state = defaultState();
  const register = loadHandler('api/auth/register.js', state);
  const regRes = await call(register, {
    method: 'POST',
    url: '/api/auth/register',
    body: {
      email: 'roundtrip@example.com', password: 'Secret123',
      firstName: 'Round', lastName: 'Trip', businessName: 'Trip Co', phone: '6615550123',
    },
  }, state);
  assert.equal(regRes.res.statusCode, 201);

  const login = loadHandler('api/auth/login.js', state);
  const loginRes = await call(login, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: 'roundtrip@example.com', password: 'Secret123' },
  }, state);
  assert.equal(loginRes.res.statusCode, 200);
  assert.equal(loginRes.res.body.user.email, 'roundtrip@example.com');
  assert.equal(loginRes.res.body.user.businessName, 'Trip Co');
  assert.ok(loginRes.res.body.session.accessToken);

  const profile = loadHandler('api/auth/profile.js', state);
  const profRes = await call(profile, {
    method: 'GET',
    url: '/api/auth/profile',
    headers: { authorization: `Bearer ${loginRes.res.body.session.accessToken}` },
  }, state);
  assert.equal(profRes.res.statusCode, 200);
  assert.equal(profRes.res.body.fullName, 'Round Trip');
  assert.equal(profRes.res.body.businessName, 'Trip Co');
});

// ---------------------------------------------------------------
// Clean error handling + sanitized server errors
// ---------------------------------------------------------------
test('server errors are sanitized - raw internals never reach the client', async () => {
  const state = defaultState();
  state.failNext = new Error('SECRET_INTERNAL_DB_DETAIL');
  const handler = loadHandler('api/loads/index.js', state);
  const { res } = await call(handler, {
    method: 'GET',
    url: '/api/loads?city=Bakersfield&limit=20',
  }, state);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, 'Something went wrong. Please try again.');
  assert.ok(!JSON.stringify(res.body).includes('SECRET_INTERNAL_DB_DETAIL'));
});

test('login failure returns a generic message, not the raw provider error', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/login.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/auth/login',
    body: { email: 'driver@example.com', password: 'wrong-password' },
  }, state);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, 'Invalid email or password');
});

test('unauthorized requests get a clean 401 (no crash)', async () => {
  const state = defaultState();
  const handler = loadHandler('api/loads/index.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/loads',
    headers: { authorization: 'Bearer expired-or-garbage' },
    body: { title: 'x', pickupAddress: 'a', dropoffAddress: 'b', cargoTier: 'small', offeredPrice: 10 },
  }, state);
  assert.equal(res.statusCode, 401);
});

// ---------------------------------------------------------------
// Load lifecycle
// ---------------------------------------------------------------
test('loads GET returns open loads for the board', async () => {
  const state = defaultState();
  const handler = loadHandler('api/loads/index.js', state);
  const { res } = await call(handler, {
    method: 'GET',
    url: '/api/loads?city=Bakersfield&status=open',
    query: { city: 'Bakersfield', status: 'open' },
  }, state);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.loads[0].title, 'Sofa');
  assert.equal(res.body.loads[0].users.full_name, 'Ada Driver');
});

test('loads POST persists a real load and returns it', async () => {
  const state = defaultState();
  const handler = loadHandler('api/loads/index.js', state);
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/loads',
    body: { title: 'Desk', pickupAddress: 'A', dropoffAddress: 'B', cargoTier: 'medium', offeredPrice: 25 },
  }, state);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.load.title, 'Desk');
  assert.equal(res.body.load.poster_id, 'user-1');
  assert.ok(state.tables.loads.some(l => l.title === 'Desk'));
});

test('loads POST validates required fields cleanly', async () => {
  const handler = loadHandler('api/loads/index.js', defaultState());
  const { res } = await call(handler, {
    method: 'POST',
    url: '/api/loads',
    body: { title: 'No price' },
  });
  assert.equal(res.statusCode, 400);
});

test('only the load poster can cancel/delete, and it soft-cancels', async () => {
  const state = defaultState();
  const handler = loadHandler('api/loads/[id].js', state);
  const owned = await call(handler, { method: 'DELETE', url: '/api/loads/load-1', query: { id: 'load-1' } }, state);
  assert.equal(owned.res.statusCode, 200);
  assert.equal(state.tables.loads.find(l => l.id === 'load-1').status, 'cancelled');

  state.tables.loads.push({ id: 'load-2', poster_id: 'someone-else', title: 'X', status: 'open' });
  const handler2 = loadHandler('api/loads/[id].js', state);
  const denied = await call(handler2, { method: 'DELETE', url: '/api/loads/load-2', query: { id: 'load-2' } }, state);
  assert.equal(denied.res.statusCode, 403);
});

test('load detail returns full detail fields for drivers', async () => {
  const state = defaultState();
  state.tables.loads = [{
    id: 'load-1', poster_id: 'user-1', title: 'Fridge', pickup_address: 'Pickup Ave', dropoff_address: 'Drop St',
    description: 'Fridge in box', cargo_tier: 'heavy', weight_kg: 80, dimensions: '1x1x2',
    offered_price: 60, status: 'open', created_at: new Date().toISOString(),
  }];
  const handler = loadHandler('api/loads/[id].js', state);
  const { res } = await call(handler, {
    method: 'GET',
    url: '/api/loads/load-1',
    query: { id: 'load-1' },
  }, state);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.load.pickup_address, 'Pickup Ave');
  assert.equal(res.body.load.dropoff_address, 'Drop St');
  assert.equal(res.body.load.offered_price, 60);
  assert.equal(res.body.load.status, 'open');
  assert.equal(res.body.load.users.full_name, 'Ada Driver');
});

// ---------------------------------------------------------------
// Auth profile (RLS regression) + security headers + rate limit
// ---------------------------------------------------------------
test('profile PUT persists roles (RLS regression - no 500)', async () => {
  const state = defaultState();
  const handler = loadHandler('api/auth/profile.js', state);
  const { res } = await call(handler, {
    method: 'PUT',
    url: '/api/auth/profile',
    body: { addRole: 'driver' },
  }, state);
  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.body.roles));
  assert.ok(res.body.roles.includes('driver'));
});

test('security headers are applied on API responses', async () => {
  const handler = loadHandler('api/health.js', defaultState());
  const { res } = await call(handler, { method: 'GET', url: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(res.headers['X-Frame-Options'], 'DENY');
  assert.equal(res.headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(res.headers['Content-Security-Policy']);
});

test('rate limiting is active and returns 429 on excess', async () => {
  const handler = loadHandler('api/health.js', defaultState());
  const url = '/api/rate-limit-probe';
  let final = null;
  for (let i = 0; i < 70; i++) {
    const { res } = await call(handler, { method: 'GET', url });
    final = res;
  }
  assert.equal(final.statusCode, 429);
  assert.equal(final.body.error, 'Too many requests. Please try again shortly.');
});

test('unsupported methods return 405, not a crash', async () => {
  const state = defaultState();
  const handler = loadHandler('api/loads/index.js', state);
  const { res } = await call(handler, { method: 'PATCH', url: '/api/loads' }, state);
  assert.equal(res.statusCode, 405);
});

// ---------------------------------------------------------------
// AI writing help (Neon AI Gateway)
// ---------------------------------------------------------------
test('AI describe drafts a description through the gateway', async () => {
  process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
  process.env.NEON_AI_GATEWAY_TOKEN = 'nt_test';
  const realFetch = global.fetch;
  let called;
  global.fetch = async (url, opts) => {
    called = { url, opts };
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'A sturdy oak desk, lightly used.' } }] }) };
  };
  try {
    const state = defaultState();
    const handler = loadHandler('api/ai/describe.js', state);
    const { res } = await call(handler, {
      method: 'POST', url: '/api/ai/describe',
      body: { title: 'Oak desk', kind: 'listing', category: 'Furniture', city: 'Bakersfield' },
    }, state);
    assert.equal(res.statusCode, 200);
    assert.match(res.body.description, /oak desk/i);
    assert.equal(called.url, 'https://gateway.example/v1/chat/completions');
    assert.equal(called.opts.headers.Authorization, 'Bearer nt_test');
    const sent = JSON.parse(called.opts.body);
    assert.equal(sent.model, 'gpt-5-mini');
    assert.equal(sent.messages.length, 2);
    assert.match(sent.messages[1].content, /Title: Oak desk/);
    assert.ok(!('max_tokens' in sent), 'no output cap: reasoning models need the headroom');
  } finally {
    global.fetch = realFetch;
    delete process.env.NEON_AI_GATEWAY_BASE_URL;
    delete process.env.NEON_AI_GATEWAY_TOKEN;
  }
});

test('AI describe answers 502 with a friendly message when the gateway refuses', async () => {
  process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
  process.env.NEON_AI_GATEWAY_TOKEN = 'nt_test';
  const realFetch = global.fetch;
  const realError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => '{"error":{"unavailable_reason":"paid_plan_required"}}',
  });
  try {
    const state = defaultState();
    const handler = loadHandler('api/ai/describe.js', state);
    const { res } = await call(handler, {
      method: 'POST', url: '/api/ai/describe',
      body: { title: 'Oak desk', kind: 'listing' },
    }, state);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.error, 'AI writing help is unavailable right now.');
    // The reason reaches the server log, not the visitor.
    assert.ok(logged.some(line => /403/.test(line) && /paid_plan_required/.test(line)));
    assert.ok(!JSON.stringify(res.body).includes('paid_plan_required'));
  } finally {
    global.fetch = realFetch;
    console.error = realError;
    delete process.env.NEON_AI_GATEWAY_BASE_URL;
    delete process.env.NEON_AI_GATEWAY_TOKEN;
  }
});

test('AI describe clamps an over-long draft', async () => {
  process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
  process.env.NEON_AI_GATEWAY_TOKEN = 'nt_test';
  const realFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'x'.repeat(5000) } }] }),
  });
  try {
    const state = defaultState();
    const handler = loadHandler('api/ai/describe.js', state);
    const { res } = await call(handler, {
      method: 'POST', url: '/api/ai/describe',
      body: { title: 'Oak desk', kind: 'listing' },
    }, state);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.description.length, 1200);
  } finally {
    global.fetch = realFetch;
    delete process.env.NEON_AI_GATEWAY_BASE_URL;
    delete process.env.NEON_AI_GATEWAY_TOKEN;
  }
});

test('AI describe limits drafts per account, whatever the query string', async () => {
  process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
  process.env.NEON_AI_GATEWAY_TOKEN = 'nt_test';
  const realFetch = global.fetch;
  let gatewayCalls = 0;
  global.fetch = async () => {
    gatewayCalls += 1;
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'A draft.' } }] }) };
  };
  try {
    // A dedicated account, so drafts made by other tests do not count here.
    const account = { ...USER, id: 'user-ai-limit', email: 'ai-limit@example.com' };
    const state = defaultState();
    state.tables.users.push(account);
    const handler = loadHandler('api/ai/describe.js', state);
    const statuses = [];
    for (let i = 0; i < 12; i++) {
      const { res } = await call(handler, {
        method: 'POST',
        // a different address and query string every time: neither may reset the count
        url: `/api/ai/describe?attempt=${i}`,
        headers: {
          authorization: `Bearer ${signSession(account).accessToken}`,
          'x-forwarded-for': `198.51.100.${i + 1}`,
        },
        body: { title: 'Oak desk', kind: 'listing' },
      }, state);
      statuses.push(res.statusCode);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(200));
    assert.deepEqual(statuses.slice(10), [429, 429]);
    assert.equal(gatewayCalls, 10, 'refused requests must not reach the gateway');
  } finally {
    global.fetch = realFetch;
    delete process.env.NEON_AI_GATEWAY_BASE_URL;
    delete process.env.NEON_AI_GATEWAY_TOKEN;
  }
});

// ---------------------------------------------------------------
// Deep health check (GET /api/health?deep=1)
// ---------------------------------------------------------------
async function deepHealth({ sql, models, modelsStatus = 200, env = {} }) {
  const vars = {
    DATABASE_URL: 'postgres://u:p@db.example/neondb',
    NEON_AI_GATEWAY_BASE_URL: 'https://gateway.example',
    NEON_AI_GATEWAY_TOKEN: 'nt_test',
    AI_MODEL: undefined,
    ...env,
  };
  const saved = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const realFetch = global.fetch;
  const realError = console.error;
  console.error = () => {};
  const seen = { sql: [], fetch: [] };
  global.fetch = async (url, opts) => {
    seen.fetch.push({ url, auth: opts.headers.Authorization });
    if (models instanceof Error) throw models;
    return {
      ok: modelsStatus >= 200 && modelsStatus < 300,
      status: modelsStatus,
      json: async () => ({ object: 'list', data: models }),
      text: async () => '{"error":"refused"}',
    };
  };
  try {
    const handler = loadHandler('api/health.js', defaultState());
    db.setClient(async (strings, ...values) => {
      seen.sql.push(strings.join('?').replace(/\s+/g, ' ').trim());
      return sql(strings, ...values);
    });
    const run = () => call(handler, {
      method: 'GET', url: '/api/health?deep=1', query: { deep: '1' },
      headers: { 'x-forwarded-for': '203.0.113.77' },
    });
    const { res } = await run();
    return { res, seen, run };
  } finally {
    global.fetch = realFetch;
    console.error = realError;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('plain health check does not touch the database or the gateway', async () => {
  const realFetch = global.fetch;
  let fetched = 0;
  global.fetch = async () => { fetched += 1; throw new Error('must not be called'); };
  try {
    const handler = loadHandler('api/health.js', defaultState());
    let queried = 0;
    db.setClient(async () => { queried += 1; return []; });
    const { res } = await call(handler, {
      method: 'GET', url: '/api/health', headers: { 'x-forwarded-for': '203.0.113.70' },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.ok(!('checks' in res.body));
    assert.deepEqual(Object.keys(res.body.env).sort(), ['hasAiGateway', 'hasDatabaseUrl', 'hasJwtSecret']);
    assert.equal(queried, 0);
    assert.equal(fetched, 0);
  } finally {
    global.fetch = realFetch;
  }
});

test('deep health check reports both services healthy', async () => {
  const { res, seen } = await deepHealth({
    sql: async () => [{ has_users: true }],
    models: [{ id: 'gpt-5-mini', enabled: true }, { id: 'claude-haiku-4-5', enabled: true }],
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.checks, {
    database: { ok: true },
    aiGateway: { ok: true, model: 'gpt-5-mini' },
  });
  assert.equal(seen.sql.length, 1);
  assert.match(seen.sql[0], /to_regclass\('public\.users'\)/);
  assert.deepEqual(seen.fetch, [{ url: 'https://gateway.example/v1/models', auth: 'Bearer nt_test' }]);
  // Nothing secret in the response.
  const text = JSON.stringify(res.body);
  for (const secret of ['nt_test', 'db.example', 'gateway.example', 'u:p@']) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});

test('deep health check names what is wrong', async () => {
  const unpaid = [{
    id: 'gpt-5-mini', enabled: false, unavailable_reason: 'paid_plan_required',
    recovery_url: 'https://console.neon.tech/app/org-x/billing',
  }];
  let r = await deepHealth({ sql: async () => [{ has_users: false }], models: unpaid });
  assert.deepEqual(r.res.body.checks, {
    database: { ok: false, reason: 'schema_missing' },
    aiGateway: { ok: false, model: 'gpt-5-mini', reason: 'paid_plan_required' },
  });
  assert.ok(!JSON.stringify(r.res.body).includes('console.neon.tech'), 'billing link stays out of the public response');

  r = await deepHealth({
    sql: async () => { throw new Error('connect ETIMEDOUT'); },
    models: [{ id: 'claude-haiku-4-5', enabled: true }],
  });
  assert.deepEqual(r.res.body.checks, {
    database: { ok: false, reason: 'unreachable' },
    aiGateway: { ok: false, model: 'gpt-5-mini', reason: 'model_not_in_catalog' },
  });

  r = await deepHealth({ sql: async () => [{ has_users: true }], models: [], modelsStatus: 401 });
  assert.deepEqual(r.res.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'token_rejected' });

  r = await deepHealth({ sql: async () => [{ has_users: true }], models: new Error('getaddrinfo ENOTFOUND') });
  assert.deepEqual(r.res.body.checks.aiGateway, { ok: false, model: 'gpt-5-mini', reason: 'unreachable' });

  r = await deepHealth({
    sql: async () => [{ has_users: true }],
    models: [{ id: 'claude-haiku-4-5', enabled: true }],
    env: { AI_MODEL: 'claude-haiku-4-5' },
  });
  assert.deepEqual(r.res.body.checks.aiGateway, { ok: true, model: 'claude-haiku-4-5' });

  r = await deepHealth({
    sql: async () => [{ has_users: true }],
    models: [],
    env: { DATABASE_URL: undefined, NEON_AI_GATEWAY_TOKEN: undefined },
  });
  assert.deepEqual(r.res.body.checks, {
    database: { ok: false, reason: 'not_configured' },
    aiGateway: { ok: false, reason: 'not_configured' },
  });
  assert.equal(r.seen.sql.length, 0);
  assert.equal(r.seen.fetch.length, 0);
});

test('deep health check remembers its answer instead of re-probing on every request', async () => {
  process.env.DATABASE_URL = 'postgres://u:p@db.example/neondb';
  process.env.NEON_AI_GATEWAY_BASE_URL = 'https://gateway.example';
  process.env.NEON_AI_GATEWAY_TOKEN = 'nt_test';
  const realFetch = global.fetch;
  let fetched = 0;
  let queried = 0;
  global.fetch = async () => {
    fetched += 1;
    return { ok: true, status: 200, json: async () => ({ data: [{ id: 'gpt-5-mini', enabled: true }] }) };
  };
  try {
    const handler = loadHandler('api/health.js', defaultState());
    db.setClient(async () => { queried += 1; return [{ has_users: true }]; });
    for (let i = 0; i < 5; i++) {
      const { res } = await call(handler, {
        method: 'GET', url: `/api/health?deep=1&n=${i}`, query: { deep: '1' },
        headers: { 'x-forwarded-for': '203.0.113.78' },
      });
      assert.equal(res.body.checks.database.ok, true);
      assert.equal(res.body.checks.aiGateway.ok, true);
    }
    assert.equal(queried, 1);
    assert.equal(fetched, 1);
  } finally {
    global.fetch = realFetch;
    delete process.env.DATABASE_URL;
    delete process.env.NEON_AI_GATEWAY_BASE_URL;
    delete process.env.NEON_AI_GATEWAY_TOKEN;
  }
});

test('AI describe returns 503 when the gateway is not configured', async () => {
  const state = defaultState();
  const handler = loadHandler('api/ai/describe.js', state);
  const { res } = await call(handler, {
    method: 'POST', url: '/api/ai/describe',
    body: { title: 'Oak desk', kind: 'listing' },
  }, state);
  assert.equal(res.statusCode, 503);
});

// ---------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------
test('password hashing round-trips and rejects tampering', () => {
  const hash = hashPassword('secret123');
  const { verifyPassword } = require(path.join(ROOT, 'lib', 'passwords.js'));
  assert.ok(verifyPassword('secret123', hash));
  assert.ok(!verifyPassword('wrong', hash));
  assert.ok(!verifyPassword('secret123', 'garbage'));
  assert.notEqual(hash, hashPassword('secret123')); // fresh salt every time
});
