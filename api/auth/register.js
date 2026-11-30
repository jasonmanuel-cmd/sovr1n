const { query } = require('../../lib/db');
const { hashPassword } = require('../../lib/passwords');
const { badRequest, conflict, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 10 })) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = req.body?.password;
  const fullName = sanitizeText(req.body?.fullName, 120);
  const phone = sanitizeText(req.body?.phone, 40);
  const city = sanitizeText(req.body?.city, 100) || 'Bakersfield';

  if (!email || !password || !fullName) return badRequest(res, 'Email, password, and full name are required');
  if (!/^\S+@\S+\.\S+$/.test(email) || typeof password !== 'string' || password.length < 6) {
    return badRequest(res, 'Enter a valid email and a password of at least 6 characters');
  }

  try {
    const passwordHash = hashPassword(password);
    const rows = await query`
      INSERT INTO users (email, password_hash, full_name, phone, city)
      VALUES (${email}, ${passwordHash}, ${fullName}, ${phone}, ${city})
      RETURNING id, email
    `;
    const user = rows[0];

    // Mirror the old Supabase signup trigger: keep a profiles row in sync.
    await query`
      INSERT INTO profiles (id, display_name, user_type)
      VALUES (${user.id}, ${fullName}, 'individual')
    `;

    return res.status(201).json({
      user: { id: user.id, email: user.email, fullName, city },
    });
  } catch (error) {
    // Unique violation on users.email
    const isDuplicate =
      error?.code === '23505' ||
      /duplicate|unique|already registered/i.test(String(error?.message || ''));
    if (isDuplicate) return conflict(res, 'Email already registered');
    console.error('[Register] Server error:', error);
    return serverError(res);
  }
};
