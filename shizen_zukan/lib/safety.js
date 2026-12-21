'use strict';
// セーフティレイヤー(設計書 §10.1)。判定は「安全側に倒す」。
const WATER_KINDS = new Set(['waterside', 'coast', 'river']); // habitat キー(river=川・池, coast=海辺)
function setFlag(db, scope, reason, now, until = null) {
  db.prepare('INSERT OR REPLACE INTO safety_flags(scope,reason,set_at,until) VALUES (?,?,?,?)').run(scope, reason, now, until);
}
function clearFlag(db, scope, reason) { db.prepare('DELETE FROM safety_flags WHERE scope=? AND reason=?').run(scope, reason); }
function activeFlags(db, now) {
  return db.prepare('SELECT * FROM safety_flags WHERE until IS NULL OR until > ?').all(now);
}
// 気象データが古い/無い時間は null として扱う(=取得失敗)
function weatherAt(db, area, hour) {
  const r = db.prepare('SELECT state FROM weather WHERE area=? AND hour=?').get(area, hour);
  return r ? r.state : null;
}
// 戻り値: {open:boolean, reason?:string}
function pointStatus(db, point, now, { hour, weatherFresh = true } = {}) {
  if (!point.active) return { open: false, reason: 'removed' };
  for (const f of activeFlags(db, now)) {
    if (f.scope === 'all' || f.scope === `area:${point.area}` || f.scope === `point:${point.id}`) return { open: false, reason: f.reason };
  }
  const night = hour < 6 || hour >= 18;
  const risky = night || WATER_KINDS.has(point.habitat) || point.habitat === 'mountain';
  // 取得失敗時: 夜間・水辺・山のポイントを止め、街中は継続
  if (!weatherFresh && risky) return { open: false, reason: 'data-unavailable' };
  // 夜間は「街灯のある開けた場所」のみ。情報が無ければ停止
  if (night && !point.night_ok) return { open: false, reason: 'night-unlit' };
  return { open: true };
}
module.exports = { setFlag, clearFlag, activeFlags, weatherAt, pointStatus };
