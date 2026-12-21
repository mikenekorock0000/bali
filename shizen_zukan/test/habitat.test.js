'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../lib/habitat');

const sq = (lat, lon, d) => [[lat - d, lon - d], [lat - d, lon + d], [lat + d, lon + d], [lat + d, lon - d], [lat - d, lon - d]];
test('タグの分類', () => {
  assert.equal(H.classifyTags({ natural: 'coastline' }), 'coast');
  assert.equal(H.classifyTags({ waterway: 'stream' }), null);
  assert.equal(H.classifyTags({ waterway: 'river' }), 'river');
  assert.equal(H.classifyTags({ landuse: 'forest' }), 'forest');
  assert.equal(H.classifyTags({ landuse: 'farmland' }), 'field');
  assert.equal(H.classifyTags({ highway: 'primary' }), null);
});
test('面の内側は0m、近い線は150m以内で採用、優先度は 海>川>森', () => {
  const L = 33.6, O = 130.4;
  const mk = (habitat, geom, closed) => ({ habitat, geom, closed });
  const forest = mk('forest', sq(L, O, 0.01), true);
  assert.equal(H.habitatFor(L, O, H.buildIndex([forest])), 'forest');
  assert.equal(H.habitatFor(L + 0.05, O, H.buildIndex([forest])), 'city');
  const river = mk('river', [[L - 0.01, O + 0.0004], [L + 0.01, O + 0.0004]], false); // 約37m
  assert.equal(H.habitatFor(L, O, H.buildIndex([river])), 'river');
  const far = mk('river', [[L - 0.01, O + 0.0009], [L + 0.01, O + 0.0009]], false); // 約83m(川は60mまで)
  assert.equal(H.habitatFor(L, O, H.buildIndex([far])), 'city');
  const coast = mk('coast', [[L - 0.01, O - 0.0005], [L + 0.01, O - 0.0005]], false);
  assert.equal(H.habitatFor(L, O, H.buildIndex([forest, river, coast])), 'coast');
});
test('Overpass要素の変換', () => {
  const f = H.featuresFromOverpass([{ type: 'way', tags: { natural: 'wood' }, geometry: sq(33, 130, 0.001).map(([lat, lon]) => ({ lat, lon })) }, { type: 'way', tags: { highway: 'x' }, geometry: [] }, { type: 'node', tags: { natural: 'peak' }, lat: 33, lon: 130 }]);
  assert.equal(f.length, 2); assert.equal(f[0].closed, true);
});
