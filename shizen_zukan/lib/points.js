'use strict';
// OSM の要素から「ポイント」を作る純粋ロジック(設計書 §3.5)。ネットワークには触れない。
const crypto = require('node:crypto');
const { haversine } = require('../fieldtest/core.js');

const MIN_SPACING_M = 120; // 50m円が重ならず余白20m
const BLOCK_NAME = /(学校|小学|中学|高校|大学|幼稚園|保育|こども園|病院|医院|クリニック|墓地|霊園|墓)/;
const BAD_ACCESS = new Set(['private', 'no', 'customers', 'permit', 'delivery']);
const KIND_RANK = { park: 0, viewpoint: 1, square: 2 };

function center(el) {
  if (el.type === 'node') return { lat: el.lat, lon: el.lon };
  if (el.center) return { lat: el.center.lat, lon: el.center.lon };
  return null;
}
function kindOf(tags) {
  if (tags.leisure === 'park') return 'park';
  if (tags.tourism === 'viewpoint') return 'viewpoint';
  if (tags.place === 'square') return 'square';
  return null;
}
// 除外の理由を返す(通すなら null)
function excludeReason(tags) {
  if (!kindOf(tags)) return 'kind';
  if (BAD_ACCESS.has(tags.access)) return 'access';
  if (tags.landuse === 'cemetery' || tags.amenity === 'grave_yard') return 'cemetery';
  if (tags.name && BLOCK_NAME.test(tags.name)) return 'blocked-name';
  if (tags.leisure === 'park' && tags.fee === 'yes') return 'fee';
  return null;
}
// 自前の安定ID(本番はUUIDを払い出し、OSM IDとの対応表で管理する。ここでは決定論的に作る)
const stableId = (el) => 'p_' + crypto.createHash('sha1').update(`osm:${el.type}:${el.id}`).digest('hex').slice(0, 12);

function buildPoints(elements, { minSpacing = MIN_SPACING_M } = {}) {
  const stats = { input: elements.length, excluded: {}, kept: 0, droppedBySpacing: 0 };
  const cand = [];
  for (const el of elements) {
    const tags = el.tags || {};
    const why = excludeReason(tags);
    if (why) { stats.excluded[why] = (stats.excluded[why] || 0) + 1; continue; }
    const c = center(el);
    if (!c) { stats.excluded.nocenter = (stats.excluded.nocenter || 0) + 1; continue; }
    cand.push({
      id: stableId(el), osm: `${el.type}/${el.id}`, name: tags.name || null, kind: kindOf(tags),
      lat: Math.round(c.lat * 1e5) / 1e5, lon: Math.round(c.lon * 1e5) / 1e5,
      nightOk: tags.lit === 'yes' || tags.opening_hours === '24/7',
    });
  }
  // 優先順: 名前あり > 種類 > ID(決定論のため)
  cand.sort((a, b) => (!!b.name - !!a.name) || (KIND_RANK[a.kind] - KIND_RANK[b.kind]) || (a.id < b.id ? -1 : 1));
  // 空間グリッドで最小間隔を貪欲に守る
  const cell = (p) => [Math.floor(p.lat / 0.002), Math.floor(p.lon / 0.002)]; // 約200m
  const grid = new Map(), out = [];
  for (const p of cand) {
    const [cx, cy] = cell(p); let ok = true;
    for (let dx = -1; dx <= 1 && ok; dx++) for (let dy = -1; dy <= 1 && ok; dy++) {
      for (const q of grid.get(`${cx + dx}_${cy + dy}`) || []) if (haversine(p.lat, p.lon, q.lat, q.lon) < minSpacing) { ok = false; break; }
    }
    if (!ok) { stats.droppedBySpacing++; continue; }
    const k = `${cx}_${cy}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); out.push(p);
  }
  stats.kept = out.length;
  return { points: out.sort((a, b) => (a.id < b.id ? -1 : 1)), stats };
}
module.exports = { buildPoints, excludeReason, kindOf, MIN_SPACING_M };
