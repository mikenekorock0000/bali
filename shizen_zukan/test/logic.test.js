'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { species, byId } = require('../lib/species');
const W = require('../lib/world');
const C = require('../lib/creature');

test('生き物データの整合性', () => {
  const ids = new Set();
  for (const s of species) {
    assert.ok(!ids.has(s.id), 'id重複 ' + s.id); ids.add(s.id);
    assert.ok(s.habitats.length && s.rarity >= 1 && s.rarity <= 5, s.id);
  }
  // どの土地にも、昼夜どちらでも住人がいる
  for (const h of ['forest', 'river', 'coast', 'field', 'city', 'mountain']) {
    for (const hour of [3, 12]) for (const month of [1, 4, 7, 10]) {
      const ms = Date.UTC(2026, month - 1, 15, hour - 9);
      assert.ok(W.residents('1_1', h, ms).list.length >= 2, `${h} ${month}月${hour}時`);
    }
  }
});
test('同じ場所・同じ時間帯なら全員が同じ住人を見る', () => {
  const ms = Date.UTC(2026, 6, 1, 3);
  const a = W.residents('7_9', 'forest', ms).list.map((s) => s.id);
  const b = W.residents('7_9', 'forest', ms + 60_000).list.map((s) => s.id);
  assert.deepEqual(a, b);
});
test('昼夜で住人が変わる', () => {
  const day = W.residents('7_9', 'forest', Date.UTC(2026, 6, 1, 3)).list.every((s) => s.active !== 'night');
  const night = W.residents('7_9', 'forest', Date.UTC(2026, 6, 1, 15)).list.every((s) => s.active !== 'day');
  assert.ok(day && night);
});
test('罠は餌を食べる種だけが来る/待つほど大物が増える', () => {
  const now = Date.UTC(2026, 6, 1, 3);
  const trap = { id: 'x', placedAt: now, habitat: 'forest', baitId: 'nezumi' }; // 森でアカネズミ(獣)を餌に
  assert.equal(W.resolveTrap(trap, now).ready, false);
  const n = (ms) => { let rare = 0, any = 0; for (let i = 0; i < 600; i++) { const r = W.resolveTrap({ ...trap, id: 't' + i }, now + ms); if (r.species) { any++; assert.ok(r.species.eats.includes('獣')); if (r.species.rarity >= 3) rare++; } } return { rare, any }; };
  const short = n(W.TRAP_MIN_MS), long = n(W.TRAP_BOOST_MS * 3);
  assert.ok(short.any > 0 && long.any > 0);
  assert.ok(long.rare / long.any > short.rare / short.any, `${long.rare}/${long.any} vs ${short.rare}/${short.any}`);
});
test('バトル: 同じ入力なら同じ結果・相性が効く', () => {
  const mk = (sid, uid) => C.makeMon(sid, uid, 0);
  const a = { mon: mk('kitsune', 'a1'), label: 'A' }, b = { mon: mk('nezumi', 'b1'), label: 'B' };
  assert.deepEqual(C.battle(a, b, 's'), C.battle(a, b, 's'));
  assert.equal(C.matchup(byId.kitsune, byId.nezumi), 1.5);
  assert.equal(C.matchup(byId.nezumi, byId.kitsune), 0.75);
  assert.equal(C.battle(a, b, 's').winner, 'a'); // キツネ(レア3・捕食側) vs アカネズミ(レア1)
});
test('レーティング', () => {
  const [w, l] = C.elo(1000, 1000, 1); assert.ok(w > 1000 && l < 1000 && w + l === 2000);
});
test('交配: 同じ区分のみ・能力は上限内・世代が進む', () => {
  const m1 = C.makeMon('suzume', 'p1', 0), m2 = C.makeMon('kawasemi', 'p2', 0);
  assert.equal(C.canBreed(m1, m2, 0), null);
  assert.ok(C.canBreed(m1, C.makeMon('tanuki', 'p3', 0), 0));
  assert.ok(C.canBreed(m1, m1, 0));
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const k = C.offspring(m1, m2, 'k' + i, 0);
    assert.equal(byId[k.sid].kind, '鳥'); assert.equal(k.gen, 2); seen.add(k.sid);
    const base = C.baseStats(byId[k.sid]);
    for (const s of C.STAT_KEYS) assert.ok(k.stats[s] <= Math.ceil(base[s] * 1.5) && k.stats[s] >= 1);
  }
  assert.ok(seen.has('suzume') && seen.has('kawasemi'));
  assert.ok(seen.size > 2, '親戚の種も生まれる');
});
