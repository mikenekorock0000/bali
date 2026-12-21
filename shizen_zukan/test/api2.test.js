'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../lib/db');
const { createApi } = require('../lib/api');

const NOON = Date.UTC(2026, 5, 10, 3, 0, 0);
async function boot() {
  const db = open();
  db.prepare('INSERT INTO points(id,name,kind,lat,lon,habitat,area) VALUES (?,?,?,?,?,?,?)').run('p_a', 'A公園', 'park', 33.59, 130.40, 'city', 'fukuoka');
  let clock = NOON;
  const srv = createApi({ db, secret: 'k', now: () => clock }).server();
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(base + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  return { call, srv, tick: (ms) => { clock += ms; }, now: () => clock };
}
test('API: 認証→付近→到着→スポーン', async () => {
  const { call, srv, tick, now } = await boot();
  try {
    assert.equal((await call('GET', '/api/points?s=33.58&w=130.39&n=33.60&e=130.41')).status, 401);
    const { body: acc } = await call('POST', '/api/account');
    const T = acc.token;
    const pts = await call('GET', '/api/points?s=33.58&w=130.39&n=33.60&e=130.41', T);
    assert.equal(pts.body.points.length, 1); assert.equal(pts.body.points[0].open, true);
    assert.equal((await call('GET', '/api/points?s=30&w=130&n=34&e=131', T)).status, 400);
    assert.equal((await call('GET', '/api/point/p_a/spawn', T)).status, 403); // 未到着では見られない
    const arr = await call('POST', '/api/arrival', T, { pointId: 'p_a', at: now(), acc: 12, speedKmh: 3 });
    assert.equal(arr.status, 200); assert.equal(arr.body.reward, 1);
    const sp = await call('GET', '/api/point/p_a/spawn', T);
    assert.ok(sp.body.creatures.length >= 2);
    assert.deepEqual((await call('GET', '/api/point/p_a/spawn', T)).body, sp.body); // 同じ結果
    tick(31 * 60e3);
    assert.equal((await call('GET', '/api/point/p_a/spawn', T)).status, 403);
    assert.equal((await call('POST', '/api/arrival', T, { pointId: 'p_a', at: now(), acc: 12 })).body.code, 'cooldown');
  } finally { srv.close(); }
});
test('API: 別アカウントは他人の到着でスポーンを見られない/巨大ボディは拒否', async () => {
  const { call, srv, now } = await boot();
  try {
    const a = (await call('POST', '/api/account')).body, b = (await call('POST', '/api/account')).body;
    await call('POST', '/api/arrival', a.token, { pointId: 'p_a', at: now(), acc: 5 });
    assert.equal((await call('GET', '/api/point/p_a/spawn', b.token)).status, 403);
    const big = await call('POST', '/api/arrival', a.token, { pointId: 'x'.repeat(20000) });
    assert.equal(big.status, 413);
  } finally { srv.close(); }
});
