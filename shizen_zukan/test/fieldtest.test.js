'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { haversine, Detector, summarize } = require('../fieldtest/core.js');

test('haversine: 緯度0.001度は約111m', () => {
  const d = haversine(33.59, 130.40, 33.591, 130.40);
  assert.ok(d > 110 && d < 112, d);
  assert.equal(haversine(33, 130, 33, 130), 0);
});
test('Detector: 離れて戻ると到着、精度が悪いと見送り、その場にいるだけでは出ない', () => {
  const d = new Detector({ radius: 50, accLimit: 40, outDist: 150 });
  assert.deepEqual(d.feed({ t: 0, dist: 10, acc: 10 }), []);          // その場: 何も起きない
  assert.deepEqual(d.feed({ t: 1, dist: 100, acc: 10 }), []);          // 100mは「離れた」に入らない
  assert.equal(d.feed({ t: 2, dist: 200, acc: 10 })[0].type, 'left');
  assert.deepEqual(d.feed({ t: 3, dist: 120, acc: 10 }), []);
  assert.equal(d.feed({ t: 4, dist: 45, acc: 60 })[0].type, 'blocked'); // 精度が足りない
  assert.equal(d.feed({ t: 5, dist: 40, acc: 30 })[0].type, 'arrival');
  assert.deepEqual(d.feed({ t: 6, dist: 30, acc: 10 }), []);           // 続けて入っていても重ねて出ない
});
test('summarize: 目視の到着と検知を対応づけ、遅延・見逃し・誤検知を数える', () => {
  const s = {
    settings: { radius: 50 },
    fixes: [{ t: 0, dist: 5, acc: 10 }, { t: 5000, dist: 220, acc: 12 }, { t: 10000, dist: 60, acc: 25 }, { t: 15000, dist: 30, acc: 20 }, { t: 20000, dist: 210, acc: 50 }, { t: 25000, dist: 35, acc: 80 }],
    marks: [{ t: 12000 }, { t: 40000 }],
    arrivals: [{ t: 15000, dist: 30, acc: 20 }, { t: 200000, dist: 20, acc: 10 }],
    blocked: [{ t: 25000 }], visibility: [{ t: 18000, hidden: true }, { t: 19000, hidden: false }],
  };
  const r = summarize(s);
  assert.equal(r.marks, 2); assert.equal(r.detected, 1); assert.equal(r.successRatePct, 50);
  assert.equal(r.perMark[0].delaySec, 3); assert.equal(r.perMark[1].detected, false);
  assert.equal(r.falsePositives, 1); assert.equal(r.blockedByAccuracy, 1); assert.equal(r.pageHiddenCount, 1);
  assert.equal(r.accuracyM.max, 80); assert.equal(r.accuracyM.within40, 67);
  assert.equal(r.perMark[0].distAtMark, 60); // 目視12秒に最も近い測位(10秒)は60m離れて見えていた
});
test('summarize: データなしでも落ちない', () => {
  const r = summarize({ settings: {}, fixes: [], marks: [], arrivals: [] });
  assert.equal(r.fixCount, 0); assert.equal(r.successRatePct, null);
});
