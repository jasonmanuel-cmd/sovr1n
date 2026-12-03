// ============================================================
// scripts/dev-api.js — DEV-ONLY mock API for `npm run dev`.
//
// Vite proxies /api to this server while developing (see
// astro.config.mjs). It is never used in production: Vercel
// deploys the real handlers in /api/ backed by Neon Postgres.
//
// Start it with:  npm run dev:api
// ============================================================
'use strict';

const http = require('node:http');

const PORT = process.env.DEV_API_PORT || 8787;

// ------------------------------------------------------------
// In-memory demo data (same spirit as seed-demo.js).
// ------------------------------------------------------------
const now = Date.now();
const ago = (mins) => new Date(now - mins * 60000).toISOString();

const db = {
  users: [
    { id: 'u-demo', full_name: 'Demo User', email: 'demo@sovr1n.app', city: 'Bakersfield', avatar_url: '', roles: ['customer', 'driver', 'service_provider', 'load_board'], created_at: ago(60 * 24 * 30) },
    { id: 'u-ana', full_name: 'Ana Delgado', email: 'ana@example.com', city: 'Lamont', avatar_url: '', roles: ['customer'], created_at: ago(60 * 24 * 12) },
    { id: 'u-marcus', full_name: 'Marcus Reed', email: 'marcus@example.com', city: 'Bakersfield', avatar_url: '', roles: ['shop_owner'], created_at: ago(60 * 24 * 6) },
  ],
  listings: [
    { id: 'l-tv', user_id: 'u-marcus', city: 'Bakersfield', type: 'market', title: 'Selling 55" Samsung TV', description: 'Works perfectly, upgrading to a bigger one. Wall mount included. Pick up only.', tags: ['electronics', 'tv', 'samsung'], price: 180, photos: [], category: 'Electronics', is_active: true, created_at: ago(90) },
    { id: 'l-recliner', user_id: 'u-ana', city: 'Lamont', type: 'market', title: 'Vintage leather recliner', description: 'Beautiful brown leather recliner, minor wear. Very comfortable. Must pick up from garage in Lamont.', tags: ['furniture', 'leather', 'vintage'], price: 95, photos: [], category: 'Furniture', is_active: true, created_at: ago(240) },
    { id: 'l-moving', user_id: 'u-demo', city: 'Bakersfield', type: 'service', title: 'Moving help needed Saturday', description: 'Need help moving a couch and desk from downtown Bakersfield to Oildale. Should take about 2 hours. Water and snacks provided.', tags: ['moving', 'furniture', 'urgent'], price: 75, photos: [], category: 'Household', is_active: true, created_at: ago(320) },
    { id: 'l-cleaning', user_id: 'u-demo', city: 'Bakersfield', type: 'service', title: 'House cleaning service', description: 'Professional house cleaning. Deep clean, regular maintenance, or move-in/move-out. Licensed and insured. Free estimates.', tags: ['cleaning', 'home', 'professional'], price: 120, photos: [], category: 'Household', is_active: true, created_at: ago(500) },
    { id: 'l-yard', user_id: 'u-ana', city: 'Arvin', type: 'service', title: 'Yard work & landscaping', description: 'Mowing, trimming, hedge cutting, debris removal. Same-day service available. Free quotes.', tags: ['landscaping', 'yard', 'outdoor'], price: 60, photos: [], category: 'Household', is_active: true, created_at: ago(900) },
    { id: 'l-tools', user_id: 'u-marcus', city: 'Bakersfield', type: 'market', title: 'DeWalt drill set', description: 'Cordless drill with two batteries and charger. Barely used.', tags: ['tools', 'dewalt', 'drill'], price: 140, photos: [], category: 'Tools', is_active: true, created_at: ago(1400) },
  ],
  loads: [
    { id: 'ld-piano', poster_id: 'u-demo', city: 'Bakersfield', title: 'Piano move to Tehachapi', description: 'Upright piano, about 400 lbs. Need a truck with ramp. Ground floor to ground floor.\n—\nDelivery timeframe: This weekend\nPrior damage: Small chip on the left leg\nVehicle needed: Car/Pickup (sedan, SUV, truck)', cargo_tier: 'heavy', weight_kg: 180, dimensions: '1.5m x 1.4m x 0.6m', pickup_address: '123 Main St, Bakersfield, CA 93301', dropoff_address: '456 Oak Ave, Tehachapi, CA 93561', offered_price: 250, status: 'open', created_at: ago(70) },
    { id: 'ld-furniture', poster_id: 'u-ana', city: 'Bakersfield', title: 'Furniture delivery to Delano', description: 'IKEA bookshelf and desk, still in boxes. Fits in a pickup.\n—\nDelivery timeframe: Within 2 hours\nVehicle needed: Car/Pickup (sedan, SUV, truck)', cargo_tier: 'large', weight_kg: 45, dimensions: null, pickup_address: '8000 Peach Ave, Rosamond, CA 93560', dropoff_address: '789 Pine St, Delano, CA 93215', offered_price: 85, status: 'open', created_at: ago(180) },
    { id: 'ld-appliance', poster_id: 'u-marcus', city: 'Bakersfield', title: 'Appliance pickup', description: 'Refrigerator from Home Depot to my house. Need help loading.\n—\nDelivery timeframe: Today before 3pm\nPrior damage: Dented door panel\nVehicle needed: Hot Shot (F250/350 + flatbed)', cargo_tier: 'large', weight_kg: 90, dimensions: null, pickup_address: '3800 Rosedale Hwy, Bakersfield, CA 93314', dropoff_address: '321 Elm St, Shafter, CA 93263', offered_price: 60, status: 'open', created_at: ago(300) },
    { id: 'ld-produce', poster_id: 'u-demo', city: 'Bakersfield', title: 'Produce run to market', description: 'Weekly produce delivery from farm to farmers market. 5-6 crates of mixed vegetables.\n—\nDelivery timeframe: Friday morning\nVehicle needed: Car/Pickup (sedan, SUV, truck)', cargo_tier: 'medium', weight_kg: 60, dimensions: null, pickup_address: '180000 Hwy 99, Bakersfield, CA 93308', dropoff_address: 'Kern County Fairgrounds, Bakersfield, CA 93305', offered_price: 45, status: 'open', created_at: ago(620) },
    { id: 'ld-boxes', poster_id: 'u-ana', city: 'Bakersfield', title: 'Multiple stops — office supplies', description: 'Pick up packages from 3 locations and deliver to office. All small boxes.\n—\nDelivery timeframe: Tomorrow before noon\nVehicle needed: Car/Pickup (sedan, SUV, truck)', cargo_tier: 'small', weight_kg: 12, dimensions: null, pickup_address: '2000 Wible Rd, Bakersfield, CA 93313', dropoff_address: '1200 Chester Ave, Bakersfield, CA 93301', offered_price: 35, status: 'open', created_at: ago(1100) },
  ],
  providers: [
    { id: 'p-hauling', user_id: 'u-demo', city: 'Bakersfield', business_name: 'Demo Hauling & Delivery', description: 'Reliable local hauling and delivery services. Same-day availability, competitive rates. Licensed, insured, and background-checked.', category: 'Delivery', photos: [], phone: '(661) 555-0134', email: 'demo@sovr1n.app', website: '', is_active: true, rating_avg: 4.5, rating_count: 2, created_at: ago(2200) },
  ],
};

let idCounter = 1000;
const nextId = (prefix) => `${prefix}-${++idCounter}`;

const withUser = (row, key = 'user_id') => ({
  ...row,
  users: db.users.find((u) => u.id === row[key]) || null,
});

// ------------------------------------------------------------
// Tiny router
// ------------------------------------------------------------
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

const requests = new Map();
const cityRequests = require('../api/city-requests').createHandler(async (_sql, ...values) => {
  if (_sql.join('').includes('to_regclass')) return [{ready: process.env.DEV_CITY_REQUESTS_READY !== 'false'}];
  if (values.length) { const [state,city,cityKey,email] = values; requests.set(JSON.stringify([state,cityKey,email]),{state,city,cityKey}); return []; }
  const counts = new Map();
  for (const row of requests.values()) {
    const key=JSON.stringify([row.state,row.cityKey]);
    const item=counts.get(key) || {state:row.state,city:row.city,count:0};
    item.count++; counts.set(key,item);
  }
  return Array.from(counts.values()).sort((a,b) => b.count-a.count);
});
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method;
  const q = Object.fromEntries(url.searchParams.entries());
  console.log(`[dev-api] ${method} ${req.url}`);

  if (path === '/api/city-requests') {
    req.body = method === 'POST' ? await readBody(req) : {};
    res.status = status => { res.statusCode = status; return res; };
    res.json = body => json(res,res.statusCode,body);
    return cityRequests(req,res);
  }

  if (path === '/api/health') {
    const body = { ok: true, mock: true, env: { hasDatabaseUrl: true, hasJwtSecret: true, hasAiGateway: true } };
    if (q.deep === '1') body.checks = { database: { ok: true }, aiGateway: { ok: true, model: 'mock' } };
    return json(res, 200, body);
  }

  if (path === '/api/ai/describe' && method === 'POST') {
    const body = await readBody(req);
    return json(res, 200, { description: `${body.title || 'This posting'} is available locally in ${body.city || 'Bakersfield'} — good condition, ready for pickup. (Mock AI draft — the real Neon AI Gateway writes this in production.)` });
  }

  if (path === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req);
    const fullName = body.fullName || [body.firstName, body.lastName].filter(Boolean).join(' ');
    return json(res, 201, { user: { id: nextId('u'), email: body.email, fullName, businessName: body.businessName || '', city: body.city || 'Bakersfield', vehicleClass: body.vehicleClass || null } });
  }
  if (path === '/api/auth/login' && method === 'POST') {
    return json(res, 200, { session: { accessToken: 'dev-token' }, user: db.users[0] });
  }
  if (path === '/api/auth/logout' && method === 'POST') return json(res, 200, { ok: true });
  if (path === '/api/auth/profile') {
    if (method === 'PUT') return json(res, 200, { ok: true });
    return json(res, 200, {
      ...db.users[0],
      fullName: db.users[0].full_name,
      business: null,
      listings: db.listings.filter((l) => l.user_id === 'u-demo'),
      loads: db.loads.filter((l) => l.poster_id === 'u-demo'),
    });
  }

  if (path === '/api/listings/search' && method === 'GET') {
    const needle = (q.q || '').toLowerCase();
    const listings = db.listings
      .filter((l) => (!q.city || l.city === q.city) && (!q.type || l.type === q.type))
      .filter((l) => [l.title, l.description, (l.tags || []).join(' ')].join(' ').toLowerCase().includes(needle))
      .map((l) => withUser(l));
    return json(res, 200, { listings, total: listings.length, query: q.q, page: 1, limit: 50 });
  }
  if (path === '/api/listings' && method === 'GET') {
    const listings = db.listings
      .filter((l) => l.is_active && (!q.city || l.city === q.city) && (!q.type || l.type === q.type) && (!q.category || l.category === q.category))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((l) => withUser(l));
    return json(res, 200, { listings, total: listings.length, page: 1, limit: 50 });
  }
  if (path === '/api/listings' && method === 'POST') {
    const body = await readBody(req);
    const listing = { id: nextId('l'), user_id: 'u-demo', is_active: true, photos: [], tags: body.tags || [], created_at: new Date().toISOString(), ...body };
    db.listings.unshift(listing);
    return json(res, 201, { listing: withUser(listing) });
  }
  const listingMatch = path.match(/^\/api\/listings\/([^/]+)$/);
  if (listingMatch) {
    const idx = db.listings.findIndex((l) => l.id === listingMatch[1]);
    if (idx === -1) return json(res, 404, { error: 'Listing not found' });
    if (method === 'PUT') {
      const body = await readBody(req);
      db.listings[idx] = { ...db.listings[idx], ...body };
      return json(res, 200, { listing: withUser(db.listings[idx]) });
    }
    if (method === 'DELETE') {
      db.listings.splice(idx, 1);
      return json(res, 200, { ok: true });
    }
  }

  if (path === '/api/providers' && method === 'GET') {
    const providers = db.providers.filter((p) => p.is_active && (!q.city || p.city === q.city));
    return json(res, 200, { providers, total: providers.length, page: 1, limit: 50 });
  }

  if (path === '/api/loads' && method === 'GET') {
    const loads = db.loads
      .filter((l) => (!q.city || l.city === q.city) && (!q.status || l.status === q.status) && (!q.cargoTier || l.cargo_tier === q.cargoTier))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((l) => withUser(l, 'poster_id'));
    return json(res, 200, { loads, total: loads.length, page: 1, limit: 50 });
  }
  if (path === '/api/loads' && method === 'POST') {
    const body = await readBody(req);
    const details = [
      body.description,
      '—',
      body.timeframe && `Delivery timeframe: ${body.timeframe}`,
      body.priorDamage && `Prior damage: ${body.priorDamage}`,
      body.vehicleType && `Vehicle needed: ${body.vehicleType}`,
    ].filter(Boolean).join('\n');
    const load = {
      id: nextId('ld'), poster_id: 'u-demo', status: 'open', created_at: new Date().toISOString(),
      ...body,
      cargo_tier: body.cargoTier || 'medium',
      weight_kg: body.weightKg ?? null,
      pickup_address: body.pickupAddress, dropoff_address: body.dropoffAddress,
      offered_price: Number(body.offeredPrice),
      description: details,
    };
    db.loads.unshift(load);
    return json(res, 201, { load: withUser(load, 'poster_id') });
  }
  const loadMatch = path.match(/^\/api\/loads\/([^/]+)$/);
  if (loadMatch) {
    const idx = db.loads.findIndex((l) => l.id === loadMatch[1]);
    if (idx === -1) return json(res, 404, { error: 'Load not found' });
    if (method === 'GET') return json(res, 200, { load: withUser(db.loads[idx], 'poster_id') });
    if (method === 'PUT') {
      const body = await readBody(req);
      db.loads[idx] = { ...db.loads[idx], ...body };
      return json(res, 200, { load: withUser(db.loads[idx], 'poster_id') });
    }
    if (method === 'DELETE') {
      db.loads[idx] = { ...db.loads[idx], status: 'cancelled' };
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`[dev-api] mock API listening on http://localhost:${PORT} (dev only — production uses /api on Vercel)`);
});
