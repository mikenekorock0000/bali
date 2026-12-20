'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPoints, excludeReason } = require('../lib/points');
const { haversine } = require('../fieldtest/core.js');

const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });
test('除外: 私有・学校・墓地・有料・対象外の種類', () => {
  assert.equal(excludeReason({ leisure: 'park', access: 'private' }), 'access');
  assert.equal(excludeReason({ leisure: 'park', name: '◯◯小学校 校庭' }), 'blocked-name');
  assert.equal(excludeReason({ leisure: 'park', landuse: 'cemetery' }), 'cemetery');
  assert.equal(excludeReason({ leisure: 'park', fee: 'yes' }), 'fee');
  assert.equal(excludeReason({ shop: 'mall' }), 'kind');
  assert.equal(excludeReason({ leisure: 'park', name: '大濠公園' }), null);
});
test('間隔: どの2点も120m以上、名前ありを優先、決定論的', () => {
  const els = [node(1, 33.5900, 130.4000, { leisure: 'park' }), node(2, 33.5904, 130.4000, { leisure: 'park', name: '名前つき公園' }), // 44m
    node(3, 33.5950, 130.4000, { tourism: 'viewpoint' }), node(4, 33.6000, 130.4000, { leisure: 'park', access: 'private' })];
  const a = buildPoints(els), b = buildPoints([...els].reverse());
  assert.deepEqual(a.points, b.points);
  assert.equal(a.points.length, 2); assert.ok(a.points.some((p) => p.name === '名前つき公園')); assert.equal(a.stats.droppedBySpacing, 1);
  for (const p of a.points) for (const q of a.points) if (p !== q) assert.ok(haversine(p.lat, p.lon, q.lat, q.lon) >= 120);
  assert.match(a.points[0].id, /^p_[0-9a-f]{12}$/);
});
test('way は center を使い、中心がなければ除外', () => {
  const r = buildPoints([{ type: 'way', id: 9, center: { lat: 33.6, lon: 130.4 }, tags: { leisure: 'park' } }, { type: 'way', id: 10, tags: { leisure: 'park' } }]);
  assert.equal(r.points.length, 1); assert.equal(r.stats.excluded.nocenter, 1);
});
