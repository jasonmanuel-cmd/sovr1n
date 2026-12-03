const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/city-requests');

function invoke(handler, url = '/api/city-requests', secret = 'city-test-secret') {
  const req = { method: 'GET', url, headers: secret ? {'x-admin-secret':secret} : {}, socket: {remoteAddress:'127.0.0.1'} };
  const res = { headers: {}, setHeader(key,value){ this.headers[key] = value; },
    status(code){this.code = code; return this;}, json(data){this.data = data; return this;} };
  return handler(req, res).then(() => res);
}

test('city CRM aggregate excludes contacts and includes latest activity', async () => {
  process.env.ADMIN_SECRET = 'city-test-secret';
  const handler = createHandler(async chunks => {
    assert.match(chunks.join(''), /MAX\(requested_at\) AS latest_requested_at/i);
    assert.doesNotMatch(chunks.join(''), /\bemail\b/i);
    return [{state:'CA',city:'Tehachapi',city_key:'tehachapi',count:2,latest_requested_at:'2026-11-30T00:00:00Z',email:'not-for-aggregate@example.com'}];
  });
  const res = await invoke(handler);
  assert.equal(res.code,200);
  assert.equal(res.headers['Cache-Control'],'no-store');
  assert.equal(res.data.cities[0].count,2);
  assert.equal('email' in res.data.cities[0],false);
  assert.equal(res.data.cities[0].latest_requested_at,'2026-11-30T00:00:00Z');
});

test('city CRM gates detail access and paginates only the selected market', async () => {
  process.env.ADMIN_SECRET = 'city-test-secret';
  let calls = 0;
  const handler = createHandler(async (chunks, ...args) => {
    calls++;
    assert.match(chunks.join(''), /WHERE state =\s+AND city_key = /i);
    assert.match(chunks.join(''), /ORDER BY requested_at DESC NULLS LAST, email ASC/i);
    assert.deepEqual(args,['CA','tehachapi',26,25]);
    return Array.from({length:26}, (_,i) => ({email:'test'+i+'@example.com',requested_at:'2026-11-30T00:00:00Z'}));
  });
  const url = '/api/city-requests?state=CA&city_key=tehachapi&page=2';
  assert.equal((await invoke(handler,url,null)).code, 401);
  assert.equal((await invoke(handler,url,'incorrect')).code, 401);
  assert.equal((await invoke(handler,'/api/city-requests?state=CA')).code, 400);
  assert.equal((await invoke(handler,url+'0x')).code, 400);
  assert.equal((await invoke(handler,url+'&city_key=bakersfield')).code, 400);
  const res = await invoke(handler,url);
  assert.equal(calls,1);
  assert.equal(res.code,200);
  assert.equal(res.data.requests.length,25);
  assert.equal(res.data.has_next_page,true);
  assert.equal(res.data.page,2);
});
