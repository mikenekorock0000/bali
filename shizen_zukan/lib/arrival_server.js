'use strict';
// サーバー側の到着検証(設計書 §3.3 / §3.6 / §10.2)。座標は受け取らない。
const { haversine } = require('../fieldtest/core.js');
const { jst } = require('./world');
const { pointStatus } = require('./safety');

const RULES = { accLimit: 40, maxSpeedKmh: 10, cooldownMs: 6 * 3600e3, dailyFull: 8, minWalkM: 200, lateMs: 24 * 3600e3, maxTravelKmh: 60 };

// ev: {pointId, at, acc, speedKmh, walkSinceLastM}  (端末が出す要約。生座標なし)
function submitArrival(db, accountId, ev, now, opts = {}) {
  const r = { ...RULES, ...(opts.rules || {}) };
  const reject = (code) => ({ ok: false, code });
  const pt = db.prepare('SELECT * FROM points WHERE id=?').get(ev.pointId);
  if (!pt) return reject('unknown-point');
  if (!Number.isFinite(ev.at) || ev.at > now + 60e3) return reject('bad-time');
  if (now - ev.at > r.lateMs) return reject('too-late');
  if (!(ev.acc >= 0) || ev.acc > r.accLimit) return reject('low-accuracy');
  const hold = [];
  if (ev.speedKmh > r.maxSpeedKmh) return reject('too-fast');
  if (opts.mockLocation) hold.push('mock-location');

  const st = pointStatus(db, pt, ev.at, { hour: jst(ev.at).hour, weatherFresh: opts.weatherFresh !== false });
  if (!st.open) return reject('point-closed:' + st.reason);

  const last = db.prepare('SELECT at FROM arrivals WHERE account_id=? AND point_id=? ORDER BY at DESC LIMIT 1').get(accountId, pt.id);
  if (last && ev.at - last.at < r.cooldownMs) return reject('cooldown');

  // 前回到着との移動の整合(点の座標はサーバーが持つ。ユーザーの座標ではない)
  const prev = db.prepare('SELECT a.at, p.lat, p.lon FROM arrivals a JOIN points p ON p.id=a.point_id WHERE a.account_id=? AND a.at<=? ORDER BY a.at DESC LIMIT 1').get(accountId, ev.at);
  if (prev) {
    const d = haversine(prev.lat, prev.lon, pt.lat, pt.lon);
    const hours = Math.max((ev.at - prev.at) / 3600e3, 1 / 3600);
    if (d / 1000 / hours > r.maxTravelKmh) hold.push('impossible-travel');
  }

  // 満額は1日8回まで(JST日)。超過は図鑑のみ(1/4)。歩行200m未満は一部報酬が出ない(ここでは満額→1/4に)
  const day = jst(ev.at).day;
  const today = db.prepare('SELECT at FROM arrivals WHERE account_id=? AND reward>=1').all(accountId).filter((x) => jst(x.at).day === day).length;
  let reward = 1; const notes = [];
  if (today >= r.dailyFull) { reward = 0.25; notes.push('daily-cap'); }
  if (prev && !(ev.walkSinceLastM >= r.minWalkM)) { reward = Math.min(reward, 0.25); notes.push('walk-short'); }
  if (hold.length) { reward = 0; }
  db.prepare('INSERT INTO arrivals(account_id,point_id,at,acc,speed,reward,hold_reason) VALUES (?,?,?,?,?,?,?)')
    .run(accountId, pt.id, ev.at, ev.acc, ev.speedKmh ?? null, reward, hold.join(',') || null);
  return { ok: true, reward, held: hold.length > 0, flags: hold, notes, flagged: hold.length > 0 };
}
module.exports = { submitArrival, RULES };
