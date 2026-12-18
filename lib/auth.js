// ============================================================
// lib/auth.js — JWT session auth backed by the users table.
//
// Tokens are HS256 JWTs signed with JWT_SECRET and carry the user
// id. Every authenticated request resolves the user row so handlers
// work with fresh profile data.
// ============================================================
const jwt = require('jsonwebtoken');
const { query } = require('./db');
const { isUuid } = require('./security');

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Missing JWT_SECRET');
  return secret;
}

function signSession(user) {
  const accessToken = jwt.sign(
    { sub: user.id, email: user.email },
    getJwtSecret(),
    { expiresIn: TOKEN_TTL_SECONDS }
  );
  return {
    accessToken,
    refreshToken: null,
    expiresIn: TOKEN_TTL_SECONDS,
  };
}

async function getUserFromRequest(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;

  const token = authHeader.split(' ')[1];
  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch (err) {
    if (process.env.DEBUG_AUTH) console.error('[auth] jwt verify failed:', err.message);
    return null;
  }

  // A token whose subject is not a user id cannot belong to anyone.
  if (!isUuid(payload.sub)) return null;

  try {
    const rows = await query`
      SELECT id, email, full_name, business_name, phone, city, avatar_url, roles,
             is_verified, is_driver, vehicle_class, created_at, updated_at,
             username, display_as, bio, (avatar_data IS NOT NULL) AS has_avatar,
             -- via to_jsonb so sign-in still works before the contact column exists
             to_jsonb(users) -> 'contact' AS contact
      FROM users WHERE id = ${payload.sub}
    `;
    return rows[0] || null;
  } catch (err) {
    console.error('[auth] user lookup failed:', err.message || err.code || err);
    return null;
  }
}

async function requireAuth(req, res) {
  const user = await getUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }
  return user;
}

module.exports = {
  getUserFromRequest,
  requireAuth,
  signSession,
  TOKEN_TTL_SECONDS,
};
