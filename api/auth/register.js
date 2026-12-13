const { query } = require('../../lib/db');
const { hashPassword } = require('../../lib/passwords');
const { badRequest, conflict, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isValidPhone } = require('../../lib/security');
const { isProfane } = require('../../lib/profanity');
const { DISPLAY_AS, USERNAME_PATTERN, displayName } = require('../../lib/people');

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
  const username = sanitizeText(req.body?.username, 24);
  const requestedDisplay = sanitizeText(req.body?.displayAs, 20);

  // Dec 12 meeting: at least one identifier (full name, business name, or
  // username) and at least one contact method. Email is the sign-in, so
  // it is always the contact; a phone number can be added beside it.
  const hasFullName = Boolean(firstName && lastName);
  if (!email || !password) {
    return badRequest(res, 'Email and password are required');
  }
  if (!hasFullName && !businessName && !username) {
    return badRequest(res, 'Add your first and last name, a business name, or a username (at least one is required)');
  }
  if (username && !USERNAME_PATTERN.test(username)) {
    return badRequest(res, 'Usernames are 3 to 24 letters, numbers, dots, dashes, or underscores');
  }
  if ((username && isProfane(username)) || (businessName && isProfane(businessName))) {
    return badRequest(res, 'Please choose a name without offensive words');
  }
  if (requestedDisplay && !DISPLAY_AS.has(requestedDisplay)) {
    return badRequest(res, 'Choose how your name appears: name, business, or username');
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return badRequest(res, 'Enter a valid email');
  }
  if (phone && !isValidPhone(phone)) {
    return badRequest(res, 'Enter a valid phone number');
  }
  // Passwords: at least 6 characters and one capital letter.
  if (typeof password !== 'string' || password.length < 6 || !/[A-Z]/.test(password)) {
    return badRequest(res, 'Password must be at least 6 characters and include at least one capital letter');
  }
  if (vehicleClass && !VALID_VEHICLE_CLASSES.has(vehicleClass)) {
    return badRequest(res, "Invalid driver's class");
  }

  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  // Show what the person asked for, else the first identifier they gave.
  const displayAs = requestedDisplay || (hasFullName ? 'name' : businessName ? 'business' : 'username');

  try {
    const passwordHash = hashPassword(password);
    const rows = await query`
      INSERT INTO users (email, password_hash, full_name, business_name, phone, city, vehicle_class, username, display_as)
      VALUES (${email}, ${passwordHash}, ${fullName}, ${businessName || null}, ${phone || null}, ${city}, ${vehicleClass || null}, ${username || null}, ${displayAs})
      RETURNING *
    `;
    const user = rows[0];

    // Mirror the old Supabase signup trigger: keep a profiles row in sync.
    await query`
      INSERT INTO profiles (id, display_name, user_type)
      VALUES (${user.id}, ${displayName(user)}, 'individual')
    `;

    return res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        fullName,
        businessName: user.business_name,
        username: user.username,
        displayAs: user.display_as,
        city,
        vehicleClass: user.vehicle_class,
      },
    });
  } catch (error) {
    // Unique violation on users.email
    const isDuplicate =
      error?.code === '23505' ||
      /duplicate|unique|already registered/i.test(String(error?.message || ''));
    if (isDuplicate && /username/.test(String(error?.constraint || error?.message || ''))) {
      return conflict(res, 'That username is taken');
    }
    if (isDuplicate) return conflict(res, 'Email already registered');
    console.error('[Register] Server error:', error);
    return serverError(res);
  }
};
