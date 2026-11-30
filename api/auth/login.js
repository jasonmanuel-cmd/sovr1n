const { query } = require('../../lib/db');
const { verifyPassword } = require('../../lib/passwords');
const { signSession } = require('../../lib/auth');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 20 })) return;
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const { password } = req.body || {};

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  try {
    const rows = await query`
      SELECT id, email, password_hash, full_name, business_name, phone, city,
             avatar_url, roles, is_verified, vehicle_class
      FROM users WHERE email = ${email}
    `;
    const user = rows[0];

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    return res.status(200).json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name || '',
        businessName: user.business_name || '',
        phone: user.phone || '',
        city: user.city || 'Bakersfield',
        roles: user.roles || [],
        avatarUrl: user.avatar_url || null,
        isVerified: user.is_verified || false,
        vehicleClass: user.vehicle_class || null,
      },
      session: signSession(user),
    });
  } catch (err) {
    console.error('[Login] Server error:', err.message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};
