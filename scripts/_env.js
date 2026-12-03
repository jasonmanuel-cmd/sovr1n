// ============================================================
// scripts/_env.js — shared helpers for the local setup scripts
// (db-push, add-jwt-secret, verify-wiring).
//
// The Neon CLI writes the branch's variables to .env.local (or to
// .env when that file already exists). These helpers read those
// files so the scripts work the same on Windows, macOS, and Linux
// without exporting anything by hand.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ENV_FILES = ['.env.local', '.env'];

// Undo the quoting the Neon CLI applies when it writes a value: values
// containing spaces, "#", quotes, or "=" (every connection string) are
// wrapped in double quotes with inner `"` and `\` backslash-escaped.
function unquote(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }
  return value;
}

// Parse dotenv text into [key, value] pairs. Handles Windows line
// endings, a UTF-8 byte-order mark, `export KEY=...`, comments, and
// quoted values.
function parseEnv(text) {
  const pairs = [];
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    pairs.push([m[1], unquote(m[2].trim())]);
  }
  return pairs;
}

// Load .env.local, then .env. Variables already set in the real
// environment win, and .env.local wins over .env. Returns a short
// description of what was read (never the values).
function loadEnvFiles(root = ROOT) {
  const loaded = [];
  for (const file of ENV_FILES) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) continue;
    let count = 0;
    for (const [key, value] of parseEnv(fs.readFileSync(full, 'utf8'))) {
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = value;
        count += 1;
      }
    }
    loaded.push(`${file} (${count} variable${count === 1 ? '' : 's'})`);
  }
  return loaded;
}

// The file the Neon CLI writes to: an existing .env, otherwise .env.local.
function envFilePath(root = ROOT) {
  const dotEnv = path.join(root, '.env');
  return fs.existsSync(dotEnv) ? dotEnv : path.join(root, '.env.local');
}

// Describe a connection string without revealing credentials or the
// endpoint id: "*.c-2.us-east-1.aws.neon.tech / neondb (direct)".
function describeTarget(url) {
  try {
    const u = new URL(url);
    const labels = u.hostname.split('.');
    const host = labels.length > 2 ? `*.${labels.slice(1).join('.')}` : u.hostname;
    const kind = /-pooler$/.test(labels[0]) ? 'pooled' : 'direct';
    const database = decodeURIComponent(u.pathname.replace(/^\//, '')) || '(default database)';
    return `${host} / ${database} (${kind} connection)`;
  } catch {
    return '(unrecognised connection string)';
  }
}

// A readable one-line reason for a failure. Node reports a refused or
// timed-out connection to a host with several addresses as an AggregateError
// whose own message is empty, so look inside it.
function describeError(err) {
  if (!err) return 'unknown error';
  if (err.message) return err.message;
  if (Array.isArray(err.errors) && err.errors.length) {
    return [...new Set(err.errors.map(e => (e && e.message) || String(e)))].join('; ');
  }
  return err.code || String(err);
}

// True when a failure means "could not get to the server at all".
function isNetworkError(err) {
  const text = `${(err && err.code) || ''} ${describeError(err)}`;
  return /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|timeout expired/i.test(text);
}

module.exports = {
  ROOT,
  ENV_FILES,
  parseEnv,
  loadEnvFiles,
  envFilePath,
  describeTarget,
  describeError,
  isNetworkError,
};
