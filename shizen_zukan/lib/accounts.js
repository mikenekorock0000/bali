'use strict';
const crypto = require('node:crypto');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// 匿名アカウント。メール等は持たない。トークンは端末のセキュア領域に保存する想定。
function createAccount(db, now) {
  const token = crypto.randomBytes(32).toString('base64url');
  const id = 'u_' + crypto.randomBytes(8).toString('hex');
  db.prepare('INSERT INTO accounts(id,token_hash,created_at) VALUES (?,?,?)').run(id, sha(token), now);
  return { id, token };
}
function authenticate(db, token) {
  if (typeof token !== 'string' || token.length < 20) return null;
  return db.prepare('SELECT * FROM accounts WHERE token_hash=?').get(sha(token)) || null;
}
module.exports = { createAccount, authenticate };
