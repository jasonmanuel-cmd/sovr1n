// ============================================================
// Unit tests for the Neon wiring helpers: connection-string
// handling (lib/db.js), the AI Gateway client (lib/ai-gateway.js),
// and the local setup scripts' env-file helpers.
// ============================================================
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { normalizeConnectionString, toDirectUrl } = require(path.join(ROOT, 'lib', 'db.js'));
const gateway = require(path.join(ROOT, 'lib', 'ai-gateway.js'));
const { env } = require(path.join(ROOT, 'lib', 'env.js'));
const { parseEnv, describeTarget, describeError, isNetworkError } = require(path.join(ROOT, 'scripts', '_env.js'));

const POOLED = 'postgresql://app_user:s3cr3t@ep-quiet-sky-12345678-pooler.c-2.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const DIRECT = 'postgresql://app_user:s3cr3t@ep-quiet-sky-12345678.c-2.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';

// ---------------------------------------------------------------
// Connection strings
// ---------------------------------------------------------------
test('normalizeConnectionString asks pg for verify-full instead of require', () => {
  assert.equal(
    normalizeConnectionString(DIRECT),
    DIRECT.replace('sslmode=require', 'sslmode=verify-full')
  );
  // channel_binding=require must be left alone
  assert.match(normalizeConnectionString(DIRECT), /channel_binding=require$/);
  // sslmode as the last parameter
  assert.equal(
    normalizeConnectionString('postgres://u:p@h/db?application_name=x&sslmode=require'),
    'postgres://u:p@h/db?application_name=x&sslmode=verify-full'
  );
  // nothing to change
  assert.equal(normalizeConnectionString('postgres://u:p@localhost:5433/db'), 'postgres://u:p@localhost:5433/db');
  assert.equal(
    normalizeConnectionString('postgres://u:p@h/db?sslmode=verify-full'),
    'postgres://u:p@h/db?sslmode=verify-full'
  );
});

test('toDirectUrl strips the -pooler suffix from the endpoint host only', () => {
  assert.equal(toDirectUrl(POOLED), DIRECT);
  assert.equal(toDirectUrl(DIRECT), DIRECT);
  assert.equal(toDirectUrl('postgres://u:p@localhost:5433/db'), 'postgres://u:p@localhost:5433/db');
  // a database or user that merely contains "-pooler." is not a host
  assert.equal(
    toDirectUrl('postgres://my-pooler.user:p@ep-a-1.aws.neon.tech/x-pooler.db'),
    'postgres://my-pooler.user:p@ep-a-1.aws.neon.tech/x-pooler.db'
  );
});

test('describeTarget hides credentials and the endpoint id', () => {
  const pooled = describeTarget(POOLED);
  assert.equal(pooled, '*.c-2.us-east-1.aws.neon.tech / neondb (pooled connection)');
  assert.equal(describeTarget(DIRECT), '*.c-2.us-east-1.aws.neon.tech / neondb (direct connection)');
  for (const secret of ['s3cr3t', 'app_user', 'ep-quiet-sky']) {
    assert.ok(!pooled.includes(secret), `leaked ${secret}`);
  }
  assert.equal(describeTarget('not a url'), '(unrecognised connection string)');
});

test('env() forgives whitespace and pasted quotes, and nothing else', () => {
  const cases = {
    T_PLAIN: ['postgresql://u:p@h/db?sslmode=require', 'postgresql://u:p@h/db?sslmode=require'],
    T_DQUOTE: ['"postgresql://u:p@h/db?sslmode=require"', 'postgresql://u:p@h/db?sslmode=require'],
    T_SQUOTE: ["'nt_live_abc'", 'nt_live_abc'],
    T_SPACE: ['  nt_live_abc \r\n', 'nt_live_abc'],
    T_BOTH: [' "https://br-x-api.ai.aws.neon.tech" \n', 'https://br-x-api.ai.aws.neon.tech'],
    T_INNER: ['pa"ss\'word', 'pa"ss\'word'],
    T_MISMATCH: ['"abc\'', '"abc\''],
    T_ONE_QUOTE: ['"', '"'],
    T_EMPTY_QUOTES: ['""', ''],
    T_EMPTY: ['', ''],
  };
  try {
    for (const [name, [raw, expected]] of Object.entries(cases)) {
      process.env[name] = raw;
      assert.equal(env(name), expected, name);
    }
    assert.equal(env('T_NOT_SET_ANYWHERE'), '');
  } finally {
    for (const name of Object.keys(cases)) delete process.env[name];
  }
});

test('a connection string or gateway value pasted with quotes still works', async () => {
  // Gateway: quoted base URL and token, trailing newline.
  await withGateway(async () => okResponse('ok'), async calls => {
    assert.equal(gateway.isConfigured(), true);
    await gateway.chatComplete({ messages: [] });
    assert.equal(calls[0].url, 'https://gateway.example/v1/chat/completions');
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer nt_test');
  }, { NEON_AI_GATEWAY_BASE_URL: '"https://gateway.example/"\n', NEON_AI_GATEWAY_TOKEN: " 'nt_test' " });

  // Database: the pool must be built from the unquoted, normalised URL.
  const dbPath = require.resolve(path.join(ROOT, 'lib', 'db.js'));
  const pgPath = require.resolve('pg');
  const savedDb = require.cache[dbPath];
  const savedPg = require.cache[pgPath];
  const savedUrl = process.env.DATABASE_URL;
  const seen = [];
  class FakePool {
    constructor(options) { seen.push(options); this.options = { idleTimeoutMillis: 10000 }; }
    on() { return this; }
    connect() { return Promise.resolve({}); }
    async query() { return { rows: [{ ok: 1 }] }; }
    async end() {}
  }
  try {
    delete require.cache[dbPath];
    require.cache[pgPath] = { id: pgPath, filename: pgPath, loaded: true, exports: { Pool: FakePool } };
    process.env.DATABASE_URL = '"postgresql://u:p@ep-x-pooler.aws.neon.tech/neondb?sslmode=require&channel_binding=require"\r\n';
    const db = require(dbPath);
    assert.deepEqual(await db.query`SELECT 1 AS ok`, [{ ok: 1 }]);
    assert.equal(seen.length, 1);
    assert.equal(
      seen[0].connectionString,
      'postgresql://u:p@ep-x-pooler.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require'
    );
    assert.equal(seen[0].max, 5);
    assert.equal(seen[0].connectionTimeoutMillis, 10000);
    await db.closePool();
  } finally {
    if (savedUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = savedUrl;
    if (savedPg) require.cache[pgPath] = savedPg; else delete require.cache[pgPath];
    if (savedDb) require.cache[dbPath] = savedDb; else delete require.cache[dbPath];
  }
});

test('describeError and isNetworkError read Node connection failures', () => {
  // What Node throws when every address of a host refuses the connection.
  const refused = new AggregateError(
    [new Error('connect ECONNREFUSED ::1:5432'), new Error('connect ECONNREFUSED 127.0.0.1:5432')],
    ''
  );
  refused.code = 'ECONNREFUSED';
  assert.equal(describeError(refused), 'connect ECONNREFUSED ::1:5432; connect ECONNREFUSED 127.0.0.1:5432');
  assert.equal(isNetworkError(refused), true);

  assert.equal(describeError(new Error('getaddrinfo ENOTFOUND ep-x.aws.neon.tech')), 'getaddrinfo ENOTFOUND ep-x.aws.neon.tech');
  assert.equal(isNetworkError(new Error('getaddrinfo ENOTFOUND ep-x.aws.neon.tech')), true);
  assert.equal(isNetworkError(new Error('timeout expired')), true);

  const auth = Object.assign(new Error('password authentication failed for user "neondb_owner"'), { code: '28P01' });
  assert.equal(isNetworkError(auth), false);
  assert.equal(isNetworkError(new Error('relation "users" does not exist')), false);

  assert.equal(describeError(Object.assign(new Error(''), { code: 'EPIPE' })), 'EPIPE');
  assert.equal(describeError(null), 'unknown error');
});

// ---------------------------------------------------------------
// Env files
// ---------------------------------------------------------------
test('parseEnv reads what the Neon CLI and Windows editors produce', () => {
  const text = [
    '\uFEFF# Neon',
    'DATABASE_URL="postgresql://u:p@h/db?sslmode=require&x=1"',
    "DATABASE_URL_UNPOOLED='postgresql://u:p@h2/db'",
    'export NEON_AI_GATEWAY_BASE_URL=https://br-x-api.ai.us-east-1.aws.neon.tech',
    '  NEON_AI_GATEWAY_TOKEN = nt_live_abc=def  ',
    '',
    'not a pair',
    'EMPTY=',
    // the CLI escapes inner quotes and backslashes inside double quotes
    'ESCAPED="pa\\"ss\\\\word=1"',
  ].join('\r\n');
  assert.deepEqual(parseEnv(text), [
    ['DATABASE_URL', 'postgresql://u:p@h/db?sslmode=require&x=1'],
    ['DATABASE_URL_UNPOOLED', 'postgresql://u:p@h2/db'],
    ['NEON_AI_GATEWAY_BASE_URL', 'https://br-x-api.ai.us-east-1.aws.neon.tech'],
    ['NEON_AI_GATEWAY_TOKEN', 'nt_live_abc=def'],
    ['EMPTY', ''],
    ['ESCAPED', 'pa"ss\\word=1'],
  ]);
});

test('parseEnv round-trips values exactly as the Neon CLI writes them', () => {
  // Same rule as the CLI's formatLine (neon 9.10.0, dist/env_file.js).
  const formatLine = (key, value) =>
    (!/[\s#"'=]/.test(value)
      ? `${key}=${value}`
      : `${key}="${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
  const values = [
    'postgresql://neondb_owner:npg_AbC123@ep-x-pooler.c-2.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
    'https://br-quiet-sky-12345678-api.ai.c-2.us-east-1.aws.neon.tech',
    'nt_live_0123456789abcdef',
    'has space',
    'back\\slash and "quote" = #hash',
    'ends with backslash\\',
    "it's",
  ];
  const text = values.map((v, i) => formatLine(`K${i}`, v)).join('\n') + '\n';
  assert.deepEqual(parseEnv(text).map(([, v]) => v), values);
});

// Run a copy of the script in a scratch folder so the repo's own env
// files are never touched.
function runAddJwtSecret(initial, fileName = '.env.local') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jwt-secret-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['_env.js', 'add-jwt-secret.js']) {
    fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(dir, 'scripts', f));
  }
  const file = path.join(dir, fileName);
  if (initial !== null) fs.writeFileSync(file, initial);
  const run = () => spawnSync(process.execPath, [path.join(dir, 'scripts', 'add-jwt-secret.js')], { encoding: 'utf8' });
  const read = () => fs.readFileSync(path.join(dir, '.env.local'), 'utf8');
  return { dir, file, run, read };
}

test('add-jwt-secret appends a secret once, keeps other lines, never prints it', () => {
  const initial = 'DATABASE_URL=postgresql://u:p@h/db\r\nNEON_AI_GATEWAY_TOKEN=nt_live_x\r\n';
  const { dir, run, read } = runAddJwtSecret(initial);
  try {
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const after = read();
    assert.ok(after.startsWith(initial), 'existing lines must be preserved');
    const pairs = parseEnv(after);
    const secrets = pairs.filter(([k]) => k === 'JWT_SECRET');
    assert.equal(secrets.length, 1);
    assert.match(secrets[0][1], /^[0-9a-f]{64}$/);
    assert.ok(!first.stdout.includes(secrets[0][1]), 'secret must not be printed');
    assert.ok(!/[^\r]\n/.test(after), 'Windows line endings are kept');

    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /already set/);
    assert.equal(read(), after, 'a second run must not change the file');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('add-jwt-secret fills an empty JWT_SECRET line and creates the file when missing', () => {
  const filled = runAddJwtSecret('DATABASE_URL=x\nJWT_SECRET=\nOTHER=1\n');
  try {
    assert.equal(filled.run().status, 0);
    const pairs = parseEnv(filled.read());
    assert.deepEqual(pairs.map(([k]) => k), ['DATABASE_URL', 'JWT_SECRET', 'OTHER']);
    assert.match(pairs[1][1], /^[0-9a-f]{64}$/);
  } finally {
    fs.rmSync(filled.dir, { recursive: true, force: true });
  }

  const created = runAddJwtSecret(null);
  try {
    assert.equal(created.run().status, 0);
    assert.match(parseEnv(created.read()).find(([k]) => k === 'JWT_SECRET')[1], /^[0-9a-f]{64}$/);
  } finally {
    fs.rmSync(created.dir, { recursive: true, force: true });
  }
});

test('setup scripts print plain ASCII (Windows PowerShell mangles anything else when output is piped)', () => {
  for (const file of ['_env.js', 'db-push.js', 'add-jwt-secret.js', 'verify-wiring.js']) {
    const code = fs.readFileSync(path.join(ROOT, 'scripts', file), 'utf8')
      .split('\n')
      .filter(line => !/^\s*\/\//.test(line)) // comments are never printed
      .join('\n');
    const odd = code.match(/[^\x00-\x7F]/g);
    assert.equal(odd, null, `${file} contains ${odd && [...new Set(odd)].join(' ')}`);
  }
});

// ---------------------------------------------------------------
// AI Gateway client
// ---------------------------------------------------------------
async function withGateway(fetchImpl, fn, env = {}) {
  const realFetch = global.fetch;
  const saved = {};
  const vars = {
    NEON_AI_GATEWAY_BASE_URL: 'https://gateway.example',
    NEON_AI_GATEWAY_TOKEN: 'nt_test',
    AI_MODEL: undefined,
    ...env,
  };
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url, opts, body: opts.body === undefined ? undefined : JSON.parse(opts.body) });
    return fetchImpl(url, opts);
  };
  try {
    return await fn(calls);
  } finally {
    global.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const okResponse = content => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }),
});

test('chatComplete sends the documented request shape with no output cap by default', async () => {
  await withGateway(async () => okResponse('  Hello there.  '), async calls => {
    const text = await gateway.chatComplete({ messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(text, 'Hello there.');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://gateway.example/v1/chat/completions');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer nt_test');
    assert.deepEqual(calls[0].body, { model: 'gpt-5-mini', messages: [{ role: 'user', content: 'hi' }] });
    assert.ok(calls[0].opts.signal, 'requests must carry a timeout signal');
  });
});

test('chatComplete honours AI_MODEL, an explicit model, and an explicit cap', async () => {
  await withGateway(async () => okResponse('ok'), async calls => {
    await gateway.chatComplete({ messages: [] });
    await gateway.chatComplete({ messages: [], model: 'gemini-3-flash', maxTokens: 64 });
    assert.equal(calls[0].body.model, 'claude-haiku-4-5');
    assert.ok(!('max_tokens' in calls[0].body));
    assert.equal(calls[1].body.model, 'gemini-3-flash');
    assert.equal(calls[1].body.max_tokens, 64);
  }, { AI_MODEL: 'claude-haiku-4-5' });
});

test('chatComplete reads list-of-parts content and ignores reasoning parts', async () => {
  const parts = [
    { type: 'reasoning', summary: [{ type: 'summary_text', text: 'thinking…' }] },
    { type: 'text', text: 'A sturdy oak desk.' },
    { type: 'text', text: ' Lightly used.' },
  ];
  await withGateway(async () => okResponse(parts), async () => {
    assert.equal(await gateway.chatComplete({ messages: [] }), 'A sturdy oak desk. Lightly used.');
  });
});

test('chatComplete reports gateway refusals with status and detail', async () => {
  const refusal = {
    ok: false,
    status: 403,
    text: async () => JSON.stringify({ error: { unavailable_reason: 'paid_plan_required' } }),
  };
  await withGateway(async () => refusal, async () => {
    await assert.rejects(gateway.chatComplete({ messages: [] }), err => {
      assert.equal(err.code, 'ai_gateway_error');
      assert.equal(err.status, 403);
      assert.match(err.message, /403/);
      assert.match(err.detail, /paid_plan_required/);
      assert.ok(!err.detail.includes('nt_test'));
      return true;
    });
  });
});

test('chatComplete turns an empty answer, a timeout, and a network failure into gateway errors', async () => {
  await withGateway(async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }),
  }), async () => {
    await assert.rejects(gateway.chatComplete({ messages: [] }), err =>
      err.code === 'ai_gateway_error' && /empty message \(finish_reason: length\)/.test(err.message));
  });

  await withGateway(async () => {
    throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  }, async () => {
    await assert.rejects(gateway.chatComplete({ messages: [] }), err =>
      err.code === 'ai_gateway_error' && err.message === 'AI gateway timed out');
  });

  await withGateway(async () => { throw new Error('getaddrinfo ENOTFOUND gateway.example'); }, async () => {
    await assert.rejects(gateway.chatComplete({ messages: [] }), err =>
      err.code === 'ai_gateway_error' && /request failed: getaddrinfo ENOTFOUND/.test(err.message));
  });
});

test('listModels reads the live catalog and tolerates a trailing slash on the base URL', async () => {
  const catalog = [
    { id: 'gpt-5-mini', enabled: true },
    { id: 'claude-opus-4-8', enabled: false, unavailable_reason: 'paid_plan_required', recovery_url: 'https://console.neon.tech/app/org-x/billing' },
  ];
  await withGateway(async () => ({ ok: true, status: 200, json: async () => ({ object: 'list', data: catalog }) }), async calls => {
    assert.deepEqual(await gateway.listModels(), catalog);
    assert.equal(calls[0].url, 'https://gateway.example/v1/models');
    assert.equal(calls[0].opts.method, 'GET');
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer nt_test');
    assert.equal(calls[0].body, undefined);
  }, { NEON_AI_GATEWAY_BASE_URL: 'https://gateway.example/' });

  // an unexpected body is an empty catalog, not a crash
  await withGateway(async () => ({ ok: true, status: 200, json: async () => ({}) }), async () => {
    assert.deepEqual(await gateway.listModels(), []);
  });

  await withGateway(async () => ({ ok: false, status: 401, text: async () => 'unauthorized' }), async () => {
    await assert.rejects(gateway.listModels(), err => err.code === 'ai_gateway_error' && err.status === 401);
  });
});

test('chatComplete refuses to run when the gateway is not configured', async () => {
  await withGateway(async () => okResponse('x'), async calls => {
    await assert.rejects(gateway.chatComplete({ messages: [] }), err => err.code === 'ai_not_configured');
    assert.equal(calls.length, 0);
    assert.equal(gateway.isConfigured(), false);
  }, { NEON_AI_GATEWAY_TOKEN: undefined });
});
