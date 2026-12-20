'use strict';
// 到着判定テストの中核ロジック(画面とは独立。node でテストできる)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FieldCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  function haversine(lat1, lon1, lat2, lon2) {
    const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // 設計書 §3.3 の到着ルール(テスト用に「10分外にいる」条件は外し、150m以上離れたかだけを見る)
  class Detector {
    constructor({ radius = 50, accLimit = 40, outDist = 150 } = {}) {
      Object.assign(this, { radius, accLimit, outDist });
      this.state = 'in'; // 基準点で計測を始める想定。いったん離れてから戻ると到着
    }
    // fix: {t, dist, acc} → イベントの配列
    feed(fix) {
      const ev = [];
      if (this.state === 'in' && fix.dist > this.outDist) { this.state = 'out'; ev.push({ type: 'left', ...fix }); }
      if (this.state === 'out' && fix.dist <= this.radius) {
        if (fix.acc <= this.accLimit) { this.state = 'in'; ev.push({ type: 'arrival', ...fix }); }
        else ev.push({ type: 'blocked', ...fix }); // 距離は入ったが精度が足りず見送り
      }
      return ev;
    }
  }

  const pct = (arr, p) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
  };
  const round = (x, n = 1) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);

  // session: {settings, fixes:[{t,dist,acc,speed}], marks:[{t}], arrivals:[{t,dist,acc}], blocked:[], visibility:[{t,hidden}]}
  function summarize(session, matchWindowMs = { before: 60000, after: 90000 }) {
    const { fixes, marks, arrivals, blocked = [], visibility = [] } = session;
    const acc = fixes.map((f) => f.acc);
    const gaps = [];
    for (let i = 1; i < fixes.length; i++) gaps.push((fixes[i].t - fixes[i - 1].t) / 1000);
    const used = new Set();
    const perMark = marks.map((m) => {
      // 目視の到着時刻に最も近い、まだ使っていない到着検知
      let best = -1, bestAbs = Infinity;
      arrivals.forEach((a, i) => {
        const d = a.t - m.t;
        if (used.has(i) || d < -matchWindowMs.before || d > matchWindowMs.after) return;
        if (Math.abs(d) < bestAbs) { bestAbs = Math.abs(d); best = i; }
      });
      // 目視の瞬間にいちばん近い測位 = 「着いたと思った時のGPSの見え方」
      let near = null;
      for (const f of fixes) if (!near || Math.abs(f.t - m.t) < Math.abs(near.t - m.t)) near = f;
      const r = { detected: best >= 0, delaySec: null, distAtMark: near ? round(near.dist, 0) : null, accAtMark: near ? round(near.acc, 0) : null };
      if (best >= 0) { used.add(best); r.delaySec = round((arrivals[best].t - m.t) / 1000, 0); }
      return r;
    });
    const falsePositives = arrivals.filter((_, i) => !used.has(i)).length;
    const detected = perMark.filter((m) => m.detected).length;
    const hiddenCount = visibility.filter((v) => v.hidden).length;
    return {
      settings: session.settings,
      durationSec: fixes.length ? round((fixes[fixes.length - 1].t - fixes[0].t) / 1000, 0) : 0,
      fixCount: fixes.length,
      accuracyM: { median: round(pct(acc, 50), 0), p90: round(pct(acc, 90), 0), max: round(Math.max(...acc, 0), 0),
        within20: acc.length ? round((acc.filter((a) => a <= 20).length / acc.length) * 100, 0) : null,
        within40: acc.length ? round((acc.filter((a) => a <= 40).length / acc.length) * 100, 0) : null },
      fixIntervalSec: { median: round(pct(gaps, 50), 1), p90: round(pct(gaps, 90), 1), max: round(Math.max(...gaps, 0), 1) },
      marks: marks.length, detected,
      successRatePct: marks.length ? round((detected / marks.length) * 100, 0) : null,
      falsePositives, blockedByAccuracy: blocked.length,
      distAtMarkM: { median: round(pct(perMark.map((m) => m.distAtMark).filter((x) => x != null), 50), 0), max: round(Math.max(...perMark.map((m) => m.distAtMark || 0), 0), 0) },
      delaySec: { median: round(pct(perMark.map((m) => m.delaySec).filter((x) => x != null), 50), 0), max: round(Math.max(...perMark.map((m) => m.delaySec ?? -Infinity)), 0) },
      pageHiddenCount: hiddenCount,
      perMark,
    };
  }

  return { haversine, Detector, summarize };
});
