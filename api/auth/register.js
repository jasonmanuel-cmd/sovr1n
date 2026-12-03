const { query } = require('../../lib/db');
const { hashPassword } = require('../../lib/passwords');
const { badRequest, conflict, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');

const VALID_VEHICLE_CLASSES = new Set(['car-pickup', 'hotshot', 'class-b', 'class-a']);

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 10 })) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const firstName = sanitizeText(req.body?.firstName, 60);
  const lastName = sanitizeText(req.body?.lastName, 60);
  const businessName = sanitizeText(req.body?.businessName, 120);
  const phone = sanitizeText(req.body?.phone, 40);
  const email = sanitizeText(req.body?.email, 254).toLowerCase();
  const password = req.body?.password;
  const city = sanitizeText(req.body?.city, 100) || 'Bakersfield';
  const vehicleClass = sanitizeText(req.body?.vehicleClass, 20);

  if (!firstName || !lastName || !businessName || !phone || !email || !password) {
    return badRequest(res, 'First name, last name, business name, phone, email, and password are required');
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return badRequest(res, 'Enter a valid email');
  }
  if (!isValidPhone(phone)) {
    return badRequest(res, 'Enter a valid phone number');
  }
  // Passwords: at least 6 characters and one capital letter.
  if (typeof password !== 'string' || password.length < 6 || !/[A-Z]/.test(password)) {
    return badRequest(res, 'Password must be at least 6 characters and include at least one capital letter');
  }
  if (vehicleClass && !VALID_VEHICLE_CLASSES.has(vehicleClass)) {
    return badRequest(res, "Invalid driver's class");
  }

  const fullName = `${firstName} ${lastName}`;

  try {
    const passwordHash = hashPassword(password);
    const rows = await query`
      INSERT INTO users (email, password_hash, full_name, business_name, phone, city, vehicle_class)
      VALUES (${email}, ${passwordHash}, ${fullName}, ${businessName}, ${phone}, ${city}, ${vehicleClass || null})
      RETURNING id, email, business_name, vehicle_class
    `;
    const user = rows[0];

    // Mirror the old Supabase signup trigger: keep a profiles row in sync.
    await query`
      INSERT INTO profiles (id, display_name, user_type)
      VALUES (${user.id}, ${fullName}, 'individual')
    `;

    return res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        fullName,
        businessName: user.business_name,
        city,
        vehicleClass: user.vehicle_class,
      },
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
