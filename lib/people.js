// ============================================================
// lib/people.js — how a person appears to other people.
//
// Each user picks the name shown on their posts (display_as):
//   'name'     -> full name (default)
//   'business' -> business name
//   'username' -> username
// falling back to whichever one they actually have.
// ============================================================
const { query } = require('./db');

const DISPLAY_AS = new Set(['name', 'business', 'username']);
const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,23}$/;

function displayName(user) {
  if (!user) return '';
  const byChoice = { name: user.full_name, business: user.business_name, username: user.username };
  const chosen = byChoice[user.display_as] || '';
  return (chosen || user.full_name || user.business_name || user.username || 'SOVR1N member').trim();
}

// A profile picture uploaded to SOVR1N is served by /api/users/avatar;
// an older avatar_url is used only when it is an https address.
function avatarUrl(user) {
  if (!user) return null;
  if (user.has_avatar || user.avatar_data) {
    const version = user.updated_at ? new Date(user.updated_at).getTime() : 0;
    return `/api/users/avatar?id=${user.id}&v=${version}`;
  }
  return /^https:\/\//i.test(user.avatar_url || '') ? user.avatar_url : null;
}

function poster(user) {
  return user ? { id: user.id, name: displayName(user), avatarUrl: avatarUrl(user) } : null;
}

async function loadPeople(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await query`
    SELECT id, full_name, business_name, username, display_as, avatar_url,
      (avatar_data IS NOT NULL) AS has_avatar, updated_at, city, created_at
    FROM users WHERE id = ANY(${unique}::uuid[])
  `;
  return new Map(rows.map(row => [row.id, row]));
}

// Adds `poster: { id, name, avatarUrl }` to each row, next to whatever
// the route already returns.
async function attachPosters(rows, foreignKey) {
  const people = await loadPeople(rows.map(row => row[foreignKey]));
  return rows.map(row => ({ ...row, poster: poster(people.get(row[foreignKey])) }));
}

module.exports = { DISPLAY_AS, USERNAME_PATTERN, displayName, avatarUrl, poster, loadPeople, attachPosters };
