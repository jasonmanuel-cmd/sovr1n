const windows = new Map();

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://sovr1n.com https://vitals.vercel-insights.com; img-src 'self' data: https:; frame-ancestors 'none'");
}

// In-memory, per-instance request limiter.
//   scope — which bucket to count in. Defaults to the request URL (path and
//           query string). Pass a fixed name for endpoints where changing
//           the query string must not start a fresh count.
//   id    — who is being counted. Defaults to the client IP; pass a user id
//           to limit per account.
function rateLimit(req, res, { limit = 60, windowMs = 60_000, scope, id } = {}) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const key = `${scope || req.url}:${id || ip}`;
  const now = Date.now();
  const entry = windows.get(key);
  const active = entry && now - entry.startedAt < windowMs ? entry : { startedAt: now, count: 0 };
  active.count += 1;
  windows.set(key, active);

  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - active.count)));
  if (active.count > limit) {
    res.setHeader('Retry-After', String(Math.ceil((windowMs - (now - active.startedAt)) / 1000)));
    res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    return false;
  }
  return true;
}

function sanitizeText(value, maxLength = 5000) {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLength);
}

function isValidPhone(value) {
  return typeof value === 'string' && /^\+?[\d\s().-]{7,20}$/.test(value.trim());
}

// Row ids are UUIDs. Anything else can never match a row, and Postgres
// refuses to compare it ("invalid input syntax for type uuid"), so check
// before querying and treat a malformed id as "not found".
function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

module.exports = { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone, isUuid };
