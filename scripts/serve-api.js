#!/usr/bin/env node
// ============================================================
// scripts/serve-api.js — run the real /api handlers on this machine.
//
//   node scripts/serve-api.js            (or: npm run dev:api:real)
//
// `npm run dev:api` serves canned answers for design work. This serves
// the same handlers Vercel runs, against the database and AI Gateway in
// .env.local (or .env), so the whole app can be tried locally:
//
//   terminal 1:  node scripts/serve-api.js
//   terminal 2:  npm run dev            (Windows PowerShell: set
//                $env:DEV_API_PORT = "8788" first; elsewhere prefix the
//                command with DEV_API_PORT=8788)
//
// Routing follows Vercel's file rules: /api/loads -> api/loads/index.js,
// /api/loads/update-status -> api/loads/update-status.js, and
// /api/loads/<anything else> -> api/loads/[id].js with query.id set.
// ============================================================
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { ROOT, loadEnvFiles, describeError } = require('./_env');

const API_DIR = path.join(ROOT, 'api');
const MAX_BODY_BYTES = 1024 * 1024;

// Find the handler file for a request path, plus any dynamic segment.
function resolveRoute(pathname) {
  const segments = pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  // Segments come from the URL: never let one step outside api/.
  if (!segments.length || segments.some(s => s === '..' || s === '.' || /[\\\0]/.test(s))) return null;

  const direct = path.join(API_DIR, ...segments);
  for (const candidate of [`${direct}.js`, path.join(direct, 'index.js')]) {
    if (fs.existsSync(candidate)) return { file: candidate, params: {} };
  }
  const dynamic = path.join(API_DIR, ...segments.slice(0, -1), '[id].js');
  if (fs.existsSync(dynamic)) {
    return { file: dynamic, params: { id: decodeURIComponent(segments[segments.length - 1]) } };
  }
  return null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = resolveRoute(url.pathname);

  // The response helpers Vercel adds.
  res.status = code => { res.statusCode = code; return res; };
  res.json = payload => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
    return res;
  };
  res.send = payload => (typeof payload === 'object' && payload !== null ? res.json(payload) : (res.end(payload), res));

  if (!route) return res.status(404).json({ error: 'Not found' });

  req.query = { ...Object.fromEntries(url.searchParams.entries()), ...route.params };
  const raw = ['GET', 'HEAD'].includes(req.method) ? '' : await readBody(req);
  if (raw && /json/i.test(req.headers['content-type'] || '')) {
    try {
      req.body = JSON.parse(raw);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
  } else {
    req.body = raw || undefined;
  }

  const handler = require(route.file);
  await handler(req, res);
  if (!res.writableEnded) res.end();
  return undefined;
}

function start({ port = Number(process.env.PORT) || 8788, host = '127.0.0.1', quiet = false } = {}) {
  const server = http.createServer((req, res) => {
    const started = Date.now();
    handle(req, res)
      .catch(err => {
        console.error(`[api] ${req.method} ${req.url} crashed: ${describeError(err)}`);
        if (!res.headersSent) {
          res.statusCode = err.statusCode || 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err.statusCode === 413 ? 'Request body too large' : 'Something went wrong. Please try again.' }));
        } else if (!res.writableEnded) {
          res.end();
        }
      })
      .finally(() => {
        if (!quiet) console.log(`[api] ${req.method} ${req.url} -> ${res.statusCode} (${Date.now() - started}ms)`);
      });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (require.main === module) {
  const loaded = loadEnvFiles();
  console.log(`Env files: ${loaded.length ? loaded.join(', ') : 'none found (.env.local / .env)'}`);
  for (const name of ['DATABASE_URL', 'JWT_SECRET']) {
    if (!process.env[name]) console.log(`  note: ${name} is not set - requests that need it will fail`);
  }
  start().then(
    server => console.log(`Real API listening on http://127.0.0.1:${server.address().port}/api  (Ctrl+C to stop)`),
    err => { console.error(`Could not start: ${describeError(err)}`); process.exit(1); }
  );
}

module.exports = { start, resolveRoute };
