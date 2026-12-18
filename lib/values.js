// ============================================================
// lib/values.js — turn loosely-typed request input into values
// Postgres will accept for the column they are headed to.
// ============================================================
const { sanitizeText } = require('./security');

// A TEXT[] column: keep only non-empty strings, trimmed and capped.
function stringList(value, maxLength = 200, maxItems = 50) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => sanitizeText(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

// A DECIMAL(10,2) price column: a non-negative number, or NULL when the
// field is empty or is not a number ("", "free", undefined).
function priceOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number >= 1e8) return null;
  return number;
}

// listings.details (JSONB): the extra Market / Service form fields.
// PLACEHOLDER FIELD SET until Frank's form specs arrive; unknown keys
// are dropped so the column only ever holds these.
const CONDITIONS = new Set(['new', 'like-new', 'good', 'fair', 'for-parts']);
const DELIVERY = new Set(['pickup', 'meetup', 'seller-delivers']);
// Where a listing is: a ZIP code and how far the seller goes from it (Dec 17
// call). Public listings never carry a street address.
const RADIUS_MILES = new Set([20, 30]);
const ZIP = /^\d{5}$/;

function listingDetails(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const details = {};
  const quantity = Number.parseInt(input.quantity, 10);
  if (Number.isFinite(quantity) && quantity > 0 && quantity <= 100000) details.quantity = quantity;
  if (CONDITIONS.has(input.condition)) details.condition = input.condition;
  const delivery = Array.isArray(input.delivery) ? input.delivery.filter(option => DELIVERY.has(option)) : [];
  if (delivery.length) details.delivery = [...new Set(delivery)];
  for (const [key, max] of [['availability', 300], ['leadTime', 120], ['priceUnit', 40], ['serviceArea', 120]]) {
    const text = sanitizeText(input[key], max);
    if (text) details[key] = text;
  }
  // Dec 17 call: the seller takes cash. SOVR1N does not process it.
  if (input.cash === true || input.cash === 'true' || input.cash === 'on') details.cash = true;
  const zip = String(input.zip ?? '').trim();
  if (ZIP.test(zip)) {
    details.zip = zip;
    const radius = Number.parseInt(input.radiusMiles, 10);
    if (RADIUS_MILES.has(radius)) details.radiusMiles = radius;
  }
  return details;
}

module.exports = { stringList, priceOrNull, listingDetails };
