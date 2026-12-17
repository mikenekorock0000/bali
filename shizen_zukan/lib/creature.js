'use strict';
// 個体・バトル・交配の純粋ロジック(サーバー状態に依存しない)
const { species, byId } = require('./species');
const { rng } = require('./world');

const STAT_KEYS = ['hp', 'atk', 'def', 'spd'];
// 区分ごとの能力の傾向 [hp, atk, def, spd]
const PROFILE = {
  植物: [1.5, 0.3, 1.4, 0.3], 虫: [0.8, 1, 0.8, 1.3], 貝: [1, 0.7, 1.6, 0.4], 魚: [0.9, 1, 0.7, 1.4],
  両生: [1, 1, 0.9, 1.1], 爬虫: [1, 1.2, 1.1, 0.8], 鳥: [0.8, 1.1, 0.7, 1.5], 獣: [1.3, 1.3, 1, 0.9],
};

function baseStats(sp) {
  const w = PROFILE[sp.kind]; const sum = w.reduce((a, b) => a + b, 0);
  const total = 40 + sp.rarity * 16;
  return Object.fromEntries(STAT_KEYS.map((k, i) => [k, (total * w[i]) / sum * (k === 'hp' ? 3 : 1)]));
}
const MAX_FACTOR = 1.5; // 交配で伸びても、種ごとの上限は基準値の1.5倍

function rollStats(sp, seed) {
  const r = rng('stat:' + seed); const base = baseStats(sp);
  return Object.fromEntries(STAT_KEYS.map((k) => [k, Math.max(1, Math.round(base[k] * (0.8 + r() * 0.4)))]));
}
function makeMon(sid, uid, now, gen = 1, stats) {
  const sp = byId[sid];
  return { uid, sid, gen, stats: stats || rollStats(sp, uid), born: now, breedReadyAt: 0 };
}
const power = (m) => Math.round(m.stats.hp / 3 + m.stats.atk + m.stats.def + m.stats.spd);

// ---- バトル: 食物連鎖の相性つき自動戦闘 ----
// 相手の区分を食べる種なら有利(×1.5)、食べられる側なら不利(×0.75)
function matchup(atkSp, defSp) {
  if (atkSp.eats.includes(defSp.kind)) return 1.5;
  if (defSp.eats.includes(atkSp.kind)) return 0.75;
  return 1;
}
function battle(a, b, seed) {
  const r = rng('battle:' + seed);
  const A = { ...a, hp: a.mon.stats.hp }, B = { ...b, hp: b.mon.stats.hp };
  const spA = byId[a.mon.sid], spB = byId[b.mon.sid];
  const log = [];
  const nameOf = (side) => (side === A ? a.label : b.label);
  const first = a.mon.stats.spd === b.mon.stats.spd ? (r() < 0.5 ? A : B) : (a.mon.stats.spd > b.mon.stats.spd ? A : B);
  const order = first === A ? [A, B] : [B, A];
  for (let round = 1; round <= 30 && A.hp > 0 && B.hp > 0; round++) {
    for (const att of order) {
      const def = att === A ? B : A;
      if (att.hp <= 0 || def.hp <= 0) continue;
      const m = att === A ? matchup(spA, spB) : matchup(spB, spA);
      const dmg = Math.max(1, Math.round(att.mon.stats.atk * m * (0.85 + r() * 0.3) - def.mon.stats.def * 0.5));
      def.hp -= dmg;
      log.push(`${round}R ${nameOf(att)}の攻撃 ${dmg}ダメージ${m > 1 ? '(相性◎)' : m < 1 ? '(相性△)' : ''}`);
      if (def.hp <= 0) break;
    }
  }
  let winner = 'draw';
  if (A.hp <= 0 && B.hp > 0) winner = 'b'; else if (B.hp <= 0 && A.hp > 0) winner = 'a';
  else if (A.hp > 0 && B.hp > 0) winner = A.hp / a.mon.stats.hp === B.hp / b.mon.stats.hp ? 'draw' : (A.hp / a.mon.stats.hp > B.hp / b.mon.stats.hp ? 'a' : 'b');
  return { winner, log, hpLeft: { a: Math.max(0, A.hp), b: Math.max(0, B.hp) } };
}
function elo(ra, rb, scoreA, k = 24) {
  const ea = 1 / (1 + 10 ** ((rb - ra) / 400));
  return [Math.round(ra + k * (scoreA - ea)), Math.round(rb + k * ((1 - scoreA) - (1 - ea)))];
}

// ---- 交配 ----
function canBreed(m1, m2, now) {
  if (!m1 || !m2 || m1.uid === m2.uid) return 'ふたつの別の個体が必要です';
  if (byId[m1.sid].kind !== byId[m2.sid].kind) return '同じ仲間(区分)どうしでないと交配できません';
  if (m1.breedReadyAt > now || m2.breedReadyAt > now) return 'まだ休んでいます';
  return null;
}
// 親と同じ種が出やすいが、同じ仲間の別の種(まだ見ぬ親戚)が生まれることもある
function offspring(m1, m2, uid, now) {
  const r = rng('breed:' + uid);
  const s1 = byId[m1.sid], s2 = byId[m2.sid];
  const habs = new Set([...s1.habitats, ...s2.habitats]);
  const rel = species.filter((s) => s.kind === s1.kind && s.habitats.some((h) => habs.has(h)));
  const parentIds = new Set([m1.sid, m2.sid]);
  const w = (s) => (parentIds.has(s.id) ? 10 : 1.5 / s.rarity);
  let total = rel.reduce((t, s) => t + w(s), 0), x = r() * total, pick = rel[rel.length - 1];
  for (const s of rel) { x -= w(s); if (x <= 0) { pick = s; break; } }
  const base = baseStats(pick), stats = {};
  for (const k of STAT_KEYS) {
    const avg = (m1.stats[k] + m2.stats[k]) / 2;
    const mixed = avg * (0.9 + r() * 0.25);
    stats[k] = Math.max(1, Math.round(Math.min(mixed, base[k] * MAX_FACTOR)));
  }
  return makeMon(pick.id, uid, now, Math.max(m1.gen, m2.gen) + 1, stats);
}

module.exports = { makeMon, rollStats, baseStats, power, matchup, battle, elo, canBreed, offspring, STAT_KEYS };
