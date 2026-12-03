const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');
const handler = () => require('../api/city-requests');
let key = 0;
function run(fn, method, body, headers = {}, query = {}) {
  const res = { code: 0, body: null, headers: {}, setHeader(k,v) { this.headers[k]=v; }, status(n) { this.code=n; return this; }, json(v) { this.body=v; return this; }, end() { return this; } };
  return Promise.resolve(fn({ method, body, headers, query, socket:{remoteAddress:'test-'+(++key)} }, res)).then(() => res);
}
test('homepage follows the supplied sketch and does not load a map or trending feed', () => {
  const page = read('src/pages/index.astro');
  assert.doesNotMatch(page, /id="(?:city-map|trending-grid)"|leaflet@/);
  const home = read('src/components/LaunchHome.astro');
  assert.match(home, /sovr1n-launch-wordmark\.png[\s\S]+mission[\s\S]+Public beta/);
  for (const label of ['Market', 'Transportation', 'Services', 'Rentals', 'Community Calendar', 'Request Your City']) assert.ok(home.includes(label), label);
  assert.match(home, /id="launch-state"[\s\S]+id="launch-city"/);
});
test('a prior or programmatic inactive selection cannot set a marketplace city', () => {
  const app = read('public/app.js');
  assert.match(app, /loadCity\(\)\s*\{\s*this\.currentCity = CONFIG\.DEFAULT_CITY/);
  assert.match(app, /setCity\(city\)\s*\{\s*if \(city !== CONFIG\.DEFAULT_CITY\) return false/);
  assert.match(read('public/app/home.js'), /if \(name !== CONFIG\.DEFAULT_CITY\) return/);
});
test('city requests validate and normalize, reject the open market, and dedupe', async () => {
  const calls = [];
  const route = handler().createHandler(async (s, ...v) => { calls.push([s.join('?'),v]); return []; });
  assert.equal((await run(route, 'POST', {state:'XX',city:'Austin',email:'a@example.com'})).code, 400);
  assert.equal((await run(route, 'POST', {state:'CA',city:'Bakersfield',email:'a@example.com'})).code, 400);
  const res = await run(route, 'POST', {state:'tx',city:'  Fort   Worth ',email:'A@example.com '});
  assert.equal(res.code, 200);
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /ON CONFLICT \(state, city_key, email\) DO NOTHING/);
  assert.deepEqual(calls[0][1], ['TX','Fort Worth','fort worth','a@example.com']);
  assert.deepEqual(res.body, {success:true});
});
test('counts need the existing admin header and never include contact information', async t => {
  const prior = process.env.ADMIN_SECRET;
  process.env.ADMIN_SECRET = 'test-fixture-admin';
  t.after(() => { if(prior === undefined) delete process.env.ADMIN_SECRET; else process.env.ADMIN_SECRET=prior; });
  let calls=0;
  const route = handler().createHandler(async () => { calls++; return [{state:'TX',city:'Austin',count:2}]; });
  assert.equal((await run(route, 'GET', null, {}, {key:'test-fixture-admin'})).code, 401);
  assert.equal(calls,0);
  const res=await run(route,'GET',null,{'x-admin-secret':'test-fixture-admin'});
  assert.equal(res.code,200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.deepEqual(res.body,{cities:[{state:'TX',city:'Austin',count:2}]});
});
test('storage failure does not return a false confirmation', async () => {
  const route=handler().createHandler(async () => {throw new Error('fixture storage unavailable');});
  assert.equal((await run(route,'POST',{state:'CA',city:'Fresno',email:'a@example.com'})).code,500);
});
test('the approved mission is used without rewriting and the launch table is part of regular schema setup', () => {
  const copy=read('src/content/sovr1n-mission.txt').trim();
  assert.equal(copy,'Empowering communities by connecting neighbors with local resources. By creating a secure, transparent marketplace where anyone can shop local markets or service providers. Find freelance opportunities, hire reliable transportation, and grow together through calendars and alerts. We believe prosperity flows strongest when people invest in each other.');
  assert.ok(read('neon/schema.sql').includes(read('neon/city-requests.sql').trim()));
});
test('normal sign-in routes to the private profile without a posting intent', () => {
  const auth = read('public/app/auth.js');
  const route = auth.match(/routeAfterAuth\(\) \{[\s\S]*?\n  \},/)?.[0];
  assert.ok(route);
  assert.doesNotMatch(route, /if \(!intent\) return/);
  assert.match(route, /Marketplace\.openProfile\(\)/);
});
test('public readiness only reports whether storage is ready, without exposing records', async () => {
  const missing=handler().createHandler(async () => [{ready:false,email:'never-shown@example.com'}]);
  const ready=handler().createHandler(async (sql) => {
    assert.match(sql.join('?'), /to_regclass/);
    return [{ready:true}];
  });
  assert.equal((await run(missing,'HEAD')).code,503);
  assert.equal((await run(ready,'HEAD')).code,204);
  assert.equal((await run(ready,'HEAD')).body,null);
});
