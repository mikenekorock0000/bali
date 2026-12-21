'use strict';
// SQLite(Node標準の node:sqlite)。設計書 §3.6:サーバーに生座標の列は持たない。
// 例外は flagged_traces(疑い時のみ・暗号文・72時間で削除)だけ。
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,      -- 端末の秘密トークンのSHA-256。平文は持たない
  created_at INTEGER NOT NULL,
  device_attested INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS points (
  id TEXT PRIMARY KEY, osm TEXT, name TEXT, kind TEXT,
  lat REAL NOT NULL, lon REAL NOT NULL, night_ok INTEGER NOT NULL DEFAULT 0,
  habitat TEXT, area TEXT, active INTEGER NOT NULL DEFAULT 1   -- 削除依頼は active=0
);
CREATE TABLE IF NOT EXISTS arrivals (          -- 受理した到着だけを記録(座標なし)
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL, point_id TEXT NOT NULL,
  at INTEGER NOT NULL, acc REAL NOT NULL, speed REAL,
  reward REAL NOT NULL,                        -- 1=満額, 0.25=図鑑のみ, 0=保留
  hold_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_arr_acc ON arrivals(account_id, at);
CREATE INDEX IF NOT EXISTS ix_arr_pt ON arrivals(account_id, point_id, at);
CREATE TABLE IF NOT EXISTS walk_daily (account_id TEXT, day INTEGER, meters REAL NOT NULL, PRIMARY KEY(account_id, day));
CREATE TABLE IF NOT EXISTS flagged_traces (    -- 疑い時のみ。暗号文。expires_at後に削除
  id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL,
  blob BLOB NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS safety_flags (      -- 動的停止(警報等)。scope: all / area:<id> / point:<id>
  scope TEXT NOT NULL, reason TEXT NOT NULL, set_at INTEGER NOT NULL, until INTEGER, PRIMARY KEY(scope, reason)
);
CREATE TABLE IF NOT EXISTS weather (area TEXT, hour INTEGER, state TEXT NOT NULL, PRIMARY KEY(area, hour));
`;
function open(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  return db;
}
const TRACE_TTL_MS = 72 * 3600 * 1000;
function purgeExpiredTraces(db, now) {
  return Number(db.prepare('DELETE FROM flagged_traces WHERE expires_at <= ?').run(now).changes);
}
module.exports = { open, purgeExpiredTraces, TRACE_TTL_MS };
