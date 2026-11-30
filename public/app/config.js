// ============================================================
// PUBLIC (browser) CONFIG — served as /config.js and compiled
// into src via public/app/config.js. Contains only values that
// are safe to expose to the browser. Supabase keys are gone:
// the backend is now Neon Postgres + JWT auth (see lib/db.js).
// ============================================================

window.APP_CONFIG = {
  API_BASE: '/api',
  MARKETPLACE_NAME: 'Sovr1n',
  MARKETPLACE_LOCATION: 'Bakersfield & Kern County',
  CURRENCY: 'USD',
  SUPPORT_PHONE: '(661) 555-0199',
  SUPPORT_EMAIL: 'support@sovr1n.com',
  STRIPE_PUBLISHABLE_KEY: ''
};
