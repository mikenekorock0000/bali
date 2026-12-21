'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { open, purgeExpiredTraces, TRACE_TTL_MS } = require('../lib/db');
const { createAccount, authenticate } = require('../lib/accounts');
const { submitArrival } = require('../lib/arrival_server');
const { spawnFor } = require('../lib/spawn');
const safety = require('../lib/safety');

const NOON = Date.UTC(2026, 5, 10, 3, 0, 0); // JST 12:00
function setup() {
  const db = open();
  const ins = db.prepare('INSERT INTO points(id,name,kind,lat,lon,night_ok,habitat,area) VALUES (?,?,?,?,?,?,?,?)');
  ins.run('p_a', 'A公園', 'park', 33.59, 130.40, 0, 'city', 'fukuoka');
  ins.run('p_b', 'B公園', 'park', 33.60, 130.41, 0, 'city', 'fukuoka');
  ins.run('p_far', '遠い', 'park', 34.50, 131.40, 0, 'city', 'fukuoka');
  return { db, acc: createAccount(db, NOON) };
}
const ev = (o) => ({ pointId: 'p_a', at: NOON, acc: 10, speedKmh: 3, walkSinceLastM: 500, ...o });

test('匿名アカウント: トークンは平文で保存されない', () => {
  const { db, acc } = setup();
  assert.equal(authenticate(db, acc.token).id, acc.id);
  assert.equal(authenticate(db, 'x'.repeat(30)), null);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM accounts WHERE token_hash=?').get(acc.token).c, 0);
});
test('到着: 受理・精度/速度/未知点の拒否・クールダウン', () => {
  const { db, acc } = setup();
  assert.equal(submitArrival(db, acc.id, ev(), NOON).reward, 1);
  assert.equal(submitArrival(db, acc.id, ev({ at: NOON + 3600e3 }), NOON + 3600e3).code, 'cooldown');
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'p_b', acc: 80 }), NOON).code, 'low-accuracy');
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'p_b', speedKmh: 30 }), NOON).code, 'too-fast');
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'nope' }), NOON).code, 'unknown-point');
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'p_b', at: NOON - 30 * 3600e3 }), NOON).code, 'too-late');
});
test('到着: 歩行200m未満は1/4、1日9回目は1/4、ありえない移動は報酬保留', () => {
  const { db, acc } = setup();
  submitArrival(db, acc.id, ev(), NOON);
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'p_b', at: NOON + 1800e3, walkSinceLastM: 50 }), NOON + 1800e3).reward, 0.25);
  const r = submitArrival(db, acc.id, ev({ pointId: 'p_far', at: NOON + 3600e3 }), NOON + 3600e3); // 約140km/30分未満
  assert.equal(r.reward, 0); assert.deepEqual(r.flags, ['impossible-travel']);
  const { db: d2, acc: a2 } = setup();
  for (let i = 0; i < 10; i++) { d2.prepare('INSERT INTO points(id,lat,lon,habitat,area) VALUES (?,?,?,?,?)').run('q' + i, 33.5 + i * 0.002, 130.4, 'city', 'fukuoka'); }
  const rs = []; for (let i = 0; i < 10; i++) { const t = NOON + i * 600e3; rs.push(submitArrival(d2, a2.id, ev({ pointId: 'q' + i, at: t }), t).reward); }
  assert.deepEqual(rs, [1, 1, 1, 1, 1, 1, 1, 1, 0.25, 0.25]);
});
test('セーフティ: 緊急停止・夜間の街灯なし・取得失敗時の安全側', () => {
  const { db, acc } = setup();
  safety.setFlag(db, 'area:fukuoka', 'heavy-rain', NOON, NOON + 3600e3);
  assert.equal(submitArrival(db, acc.id, ev(), NOON).code, 'point-closed:heavy-rain');
  safety.clearFlag(db, 'area:fukuoka', 'heavy-rain');
  const night = Date.UTC(2026, 5, 10, 14, 0, 0); // JST 23:00
  assert.equal(submitArrival(db, acc.id, ev({ at: night }), night).code, 'point-closed:night-unlit');
  safety.setFlag(db, 'all', 'emergency', NOON);
  assert.equal(submitArrival(db, acc.id, ev(), NOON).code, 'point-closed:emergency');
  safety.clearFlag(db, 'all', 'emergency');
  db.prepare("UPDATE points SET habitat='waterside' WHERE id='p_a'").run();
  assert.equal(submitArrival(db, acc.id, ev(), NOON, { weatherFresh: false }).code, 'point-closed:data-unavailable');
  assert.equal(submitArrival(db, acc.id, ev({ pointId: 'p_b' }), NOON, { weatherFresh: false }).ok, true); // 街中は継続
});
test('疑い時の座標は72時間で自動削除', () => {
  const { db, acc } = setup();
  db.prepare('INSERT INTO flagged_traces(account_id,blob,created_at,expires_at) VALUES (?,?,?,?)').run(acc.id, Buffer.from('enc'), NOON, NOON + TRACE_TTL_MS);
  assert.equal(purgeExpiredTraces(db, NOON + TRACE_TTL_MS - 1), 0);
  assert.equal(purgeExpiredTraces(db, NOON + TRACE_TTL_MS), 1);
});
test('スポーン: 秘密が同じなら再現、違えば変わる。★4/5は含まない。イベント枠1', () => {
  const ctx = { secret: 's1', point: { id: 'p_a', habitat: 'city' }, ms: NOON };
  const a = spawnFor(ctx), b = spawnFor(ctx);
  assert.deepEqual(a.ids, b.ids);
  assert.ok(a.ids.length >= 2);
  const diff = ['s2', 's3', 's4', 's5'].some((s) => spawnFor({ ...ctx, secret: s }).ids.join() !== a.ids.join());
  assert.ok(diff);
  const { species } = require('../lib/species');
  const ev1 = species.find((s) => s.rarity === 3);
  const e = spawnFor({ ...ctx, eventPool: [ev1] });
  assert.equal(e.ids[e.ids.length - 1], ev1.id);
});
