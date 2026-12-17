'use strict';
const { species, byId, HABITATS } = require('./species');

// ---- 決定論的乱数: 同じ場所・同じ時間なら、誰が見ても同じ結果になる ----
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function rng(seedStr) {
  let a = xmur3(seedStr)();
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 場所 ----
const CELL_DEG = 0.005; // 約500mのマス
function cellOf(lat, lon) {
  return `${Math.floor(lat / CELL_DEG)}_${Math.floor(lon / CELL_DEG)}`;
}

// 土地の種類。★ここは仮実装(マスのハッシュで決めるだけ)。
// 本番は国土地理院・OpenStreetMap・国土数値情報などの土地利用データに差し替える。
const HAB_KEYS = Object.keys(HABITATS);
function habitatOf(cellId, override) {
  if (override && HABITATS[override]) return override;
  // 少し広い範囲(約2km)でまとまるように、粗いブロックで決める
  const [x, y] = cellId.split('_').map(Number);
  const block = `${Math.floor(x / 4)}_${Math.floor(y / 4)}`;
  return HAB_KEYS[Math.floor(rng('hab:' + block)() * HAB_KEYS.length)];
}

// ---- 時間(日本時間) ----
const JST = 9 * 3600 * 1000;
function jst(ms) {
  const d = new Date(ms + JST);
  return { month: d.getUTCMonth() + 1, hour: d.getUTCHours(), day: Math.floor((ms + JST) / 86400000) };
}
function seasonOf(month) {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}
const isDayHour = (h) => h >= 6 && h < 18;
const BUCKET_HOURS = 2;

const WEIGHT = { 1: 8, 2: 5, 3: 3, 4: 1.5, 5: 0.6 };

function isActive(sp, hour, season) {
  if (!sp.seasons.includes(season)) return false;
  if (sp.active === 'both') return true;
  return sp.active === (isDayHour(hour) ? 'day' : 'night');
}

function pickWeighted(items, weightOf, rand) {
  const total = items.reduce((s, it) => s + weightOf(it), 0);
  if (total <= 0) return null;
  let r = rand() * total;
  for (const it of items) { r -= weightOf(it); if (r <= 0) return it; }
  return items[items.length - 1];
}

// その場所・その時間帯に「生息している」生き物
function residents(cellId, habitat, ms, n = 5) {
  const { month, hour, day } = jst(ms);
  const season = seasonOf(month);
  const bucket = `${day}:${Math.floor(hour / BUCKET_HOURS)}`;
  const rand = rng(`res:${cellId}:${habitat}:${bucket}`);
  let pool = species.filter((s) => s.habitats.includes(habitat) && isActive(s, hour, season));
  const out = [];
  while (out.length < n && pool.length) {
    const sp = pickWeighted(pool, (s) => WEIGHT[s.rarity], rand);
    out.push(sp);
    pool = pool.filter((s) => s !== sp);
  }
  return { list: out, bucket, season, hour };
}

// ---- 罠 ----
const TRAP_MIN_MS = Number(process.env.TRAP_MIN_MS || 60_000);       // これだけ待てば開けられる
const TRAP_BOOST_MS = Number(process.env.TRAP_BOOST_MS || 600_000);  // 待つほど大物が寄りやすい(最大3段階)

function trapStatus(trap, nowMs) {
  const waited = nowMs - trap.placedAt;
  return { ready: waited >= TRAP_MIN_MS, boost: Math.min(3, Math.max(0, waited / TRAP_BOOST_MS)) };
}

// 餌を食べにくる生き物。待つほどレア種が来やすくなる。
function resolveTrap(trap, nowMs) {
  const st = trapStatus(trap, nowMs);
  if (!st.ready) return { ready: false, species: null };
  const bait = byId[trap.baitId];
  const { month, hour } = jst(nowMs);
  const season = seasonOf(month);
  const pool = species.filter(
    (s) => s.eats.includes(bait.kind) && s.habitats.includes(trap.habitat) && s.id !== bait.id && isActive(s, hour, season),
  );
  const rand = rng(`trap:${trap.id}`);
  const weightOf = (s) => (s.rarity >= 3 ? WEIGHT[s.rarity] * (1 + st.boost * (s.rarity - 2)) : WEIGHT[s.rarity] / (1 + st.boost));
  return { ready: true, species: pickWeighted(pool, weightOf, rand) };
}

module.exports = { rng, cellOf, habitatOf, jst, seasonOf, residents, trapStatus, resolveTrap, isActive, TRAP_MIN_MS, TRAP_BOOST_MS };
