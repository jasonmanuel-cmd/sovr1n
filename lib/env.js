// ============================================================
// lib/env.js — read configuration from the environment.
//
// Values typed or pasted into a dashboard pick up two common slips:
// stray whitespace (a trailing newline, a space) and the quotes that
// surround the value in a .env file. Either one turns a valid
// connection string or token into one that fails at request time, so
// both are removed here.
// ============================================================
function env(name) {
  const raw = process.env[name];
  if (typeof raw !== 'string') return '';
  const value = raw.trim();
  const quoted = value.match(/^(["'])([\s\S]*)\1$/);
  return (quoted ? quoted[2] : value).trim();
}

module.exports = { env };
