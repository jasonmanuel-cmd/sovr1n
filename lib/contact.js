// Optional contact details on a member's profile (Dec 17 call): a website,
// up to three social pages, a business email and phone, and the way they
// prefer to be reached. Stored in users.contact (JSONB).
//
// Nothing here is public until the member ticks "Show on my public profile"
// (contact.public). Until then only they see it, on their own dashboard.

const { sanitizeText, isValidPhone } = require('./security');

const PREFERRED = new Set(['message', 'email', 'phone', 'website', 'social']);
const MAX_SOCIAL = 3;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// "mysite.com" -> "https://mysite.com/". Only http(s) addresses with a real
// host name; anything else (javascript:, data:, a bare word) is refused.
function cleanUrl(value) {
  let text = sanitizeText(value, 200);
  if (!text) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
  let url;
  try { url = new URL(text); } catch (_) { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return null;
  if (url.username || url.password) return null;
  return url.href;
}

// Returns { contact } or { error } for the profile PUT.
function cleanContact(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Contact details are not in the right format' };
  const contact = {};

  const website = cleanUrl(input.website);
  if (website === null) return { error: 'Enter your website as a web address, like mysite.com' };
  if (website) contact.website = website;

  const social = [];
  for (const raw of Array.isArray(input.social) ? input.social.slice(0, MAX_SOCIAL) : []) {
    const link = cleanUrl(raw);
    if (link === null) return { error: 'Enter each social page as a web address, like instagram.com/yourshop' };
    if (link && !social.includes(link)) social.push(link);
  }
  if (social.length) contact.social = social;

  const email = sanitizeText(input.email, 120);
  if (email && !EMAIL.test(email)) return { error: 'Enter a valid business email' };
  if (email) contact.email = email;

  const phone = sanitizeText(input.phone, 40);
  if (phone && !isValidPhone(phone)) return { error: 'Enter a valid business phone number' };
  if (phone) contact.phone = phone;

  const preferred = PREFERRED.has(input.preferred) ? input.preferred : 'message';
  const available = { message: true, email: !!contact.email, phone: !!contact.phone, website: !!contact.website, social: !!contact.social };
  if (!available[preferred]) return { error: 'Add the contact you prefer, or choose SOVR1N messages' };
  contact.preferred = preferred;

  contact.public = input.public === true;
  return { contact };
}

// What other people may see: nothing unless the member chose to show it.
function publicContact(contact) {
  if (!contact || contact.public !== true) return null;
  const shown = {};
  for (const key of ['website', 'social', 'email', 'phone', 'preferred']) {
    if (contact[key]) shown[key] = contact[key];
  }
  return shown;
}

module.exports = { cleanUrl, cleanContact, publicContact, PREFERRED };
