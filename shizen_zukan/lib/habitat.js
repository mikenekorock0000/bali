'use strict';
// OSMの土地利用から生息地(forest/river/coast/field/city/mountain)を決める(設計書 §5.3)。
const NEAR_M = 150;
const NEAR_BY = { river: 60 }; // 水辺は狭く(水路・池が街中に多く、広いと川ばかりになる)
const PRIORITY = ['coast', 'river', 'mountain', 'forest', 'field']; // どれも近くに無ければ city
const KM_LAT = 111320;

function classifyTags(t) {
  if (t.natural === 'coastline' || t.natural === 'beach') return 'coast';
  if (t.natural === 'water' || t.waterway === 'river' || t.waterway === 'riverbank' || (t.water && t.water !== 'basin' && t.water !== 'reflecting_pool' && t.water !== 'wastewater')) return 'river';
  if (t.natural === 'peak' || t.natural === 'ridge' || t.natural === 'cliff') return 'mountain';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.landuse === 'farmland' || t.landuse === 'meadow' || t.landuse === 'orchard' || t.landuse === 'paddy' || t.natural === 'grassland' || t.landuse === 'grass') return 'field';
  return null;
}
// 点→線分の距離(m)。数kmの範囲なので平面近似
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function inPoly(px, py, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i][1] > py) !== (pts[j][1] > py) && px < ((pts[j][0] - pts[i][0]) * (py - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  }
  return c;
}
// feature: {habitat, geom:[[lat,lon],...], closed:boolean}
function distanceTo(lat, lon, f) {
  const k = Math.cos((lat * Math.PI) / 180) * KM_LAT;
  const P = f.geom.map(([a, o]) => [(o - lon) * k, (a - lat) * KM_LAT]); // 点を原点に
  if (P.length === 1) return Math.hypot(P[0][0], P[0][1]);
  if (f.closed && P.length > 3 && inPoly(0, 0, P)) return 0;
  let d = Infinity;
  for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segDist(0, 0, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]));
  return d;
}
function featuresFromOverpass(elements) {
  const out = [];
  for (const e of elements) {
    const h = classifyTags(e.tags || {}); if (!h) continue;
    if (e.type === 'node' && e.lat != null) out.push({ habitat: h, geom: [[e.lat, e.lon]], closed: false });
    else if (e.type === 'way' && e.geometry && e.geometry.length > 1) {
      const g = e.geometry.map((p) => [p.lat, p.lon]);
      out.push({ habitat: h, geom: g, closed: g.length > 3 && g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1] });
    }
  }
  return out;
}
// 近い順の優先度で決める。 features は粗いグリッドで索引化して高速化
function buildIndex(features) {
  const idx = new Map(), C = 0.005;
  for (const f of features) {
    const keys = new Set();
    // 線分は途中のマスも登録する(C/2刻みでサンプリング)
    for (let i = 0; i < f.geom.length; i++) {
      const [a, o] = f.geom[i]; keys.add(`${Math.floor(a / C)}_${Math.floor(o / C)}`);
      if (i === 0) continue;
      const [a0, o0] = f.geom[i - 1], steps = Math.min(2000, Math.ceil(Math.max(Math.abs(a - a0), Math.abs(o - o0)) / (C / 2)));
      for (let k = 1; k < steps; k++) keys.add(`${Math.floor((a0 + ((a - a0) * k) / steps) / C)}_${Math.floor((o0 + ((o - o0) * k) / steps) / C)}`);
    }
    // 面の内部は頂点のマスだけでは拾えないので、外接矩形のマスも登録(大きな面は上限あり)
    const lats = f.geom.map((g) => g[0]), lons = f.geom.map((g) => g[1]);
    if (f.closed) {
      const a0 = Math.floor(Math.min(...lats) / C), a1 = Math.floor(Math.max(...lats) / C), o0 = Math.floor(Math.min(...lons) / C), o1 = Math.floor(Math.max(...lons) / C);
      if ((a1 - a0 + 1) * (o1 - o0 + 1) <= 4000) for (let a = a0; a <= a1; a++) for (let o = o0; o <= o1; o++) keys.add(`${a}_${o}`);
    }
    for (const k of keys) { if (!idx.has(k)) idx.set(k, new Set()); idx.get(k).add(f); }
  }
  return { idx, C };
}
function habitatFor(lat, lon, index, { near = NEAR_M } = {}) {
  const { idx, C } = index; const a = Math.floor(lat / C), o = Math.floor(lon / C);
  const best = {};
  for (let da = -1; da <= 1; da++) for (let dob = -1; dob <= 1; dob++) {
    for (const f of idx.get(`${a + da}_${o + dob}`) || []) {
      const d = distanceTo(lat, lon, f);
      if (d <= (NEAR_BY[f.habitat] ?? near) && (best[f.habitat] == null || d < best[f.habitat])) best[f.habitat] = d;
    }
  }
  for (const h of PRIORITY) if (best[h] != null) return h;
  return 'city';
}
module.exports = { classifyTags, featuresFromOverpass, buildIndex, habitatFor, distanceTo, NEAR_M };
