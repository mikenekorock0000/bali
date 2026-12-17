'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'db.json');
let db = { users: {}, pids: {}, trades: [], breeds: [] };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* 初回 */ }

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}
const PID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newPid() {
  for (;;) {
    let p = ''; for (const b of crypto.randomBytes(6)) p += PID_CHARS[b % PID_CHARS.length];
    if (!db.pids[p]) return p;
  }
}
// token は本人だけが知る秘密(タグのURL)、pid は他人に教える公開コード(フレンドコード)。
// プロトタイプ: 未知のトークンは新規ユーザーとして作る。本番は出荷時にタグごとに事前登録する。
function user(token) {
  if (!db.users[token]) {
    const pid = newPid();
    db.users[token] = { pid, name: 'なまえなし', created: Date.now(), dex: {}, mons: [], traps: [], caught: {}, guard: null, rating: 1000, wins: 0, losses: 0, log: [] };
    db.pids[pid] = token;
    save();
  }
  return db.users[token];
}
const byPid = (pid) => (db.pids[pid] ? db.users[db.pids[pid]] : null);
function note(u, text) { u.log.unshift({ t: Date.now(), text }); u.log.length = Math.min(u.log.length, 30); }

module.exports = { db, user, byPid, save, note };
