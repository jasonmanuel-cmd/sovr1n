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

module.exports = { stringList, priceOrNull };
