'use strict';
// 新サーバー起動: node server2.js [points.json]   環境変数: PORT, DB_FILE, SPAWN_SECRET
const fs = require('node:fs');
const crypto = require('node:crypto');
const { open } = require('./lib/db');
const { createApi } = require('./lib/api');
const { cellOf, habitatOf } = require('./lib/world');

const db = open(process.env.DB_FILE || 'data/game.sqlite');
const secret = process.env.SPAWN_SECRET || (console.warn('SPAWN_SECRET 未設定: 起動ごとに変わる一時鍵を使います(本番では必ず固定)'), crypto.randomBytes(32).toString('hex'));
const file = process.argv[2];
if (file) {
  const { points } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ins = db.prepare('INSERT OR IGNORE INTO points(id,osm,name,kind,lat,lon,night_ok,habitat,area) VALUES (?,?,?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  // habitat は tools/build_habitat.js で付与。無い点だけ仮のハッシュ
  for (const p of points) ins.run(p.id, p.osm, p.name, p.kind, p.lat, p.lon, p.nightOk ? 1 : 0, p.habitat || habitatOf(cellOf(p.lat, p.lon)), 'fukuoka');
  db.exec('COMMIT');
  console.log(`points: ${points.length}`);
}
const port = Number(process.env.PORT || 3100);
const api = createApi({ db, secret });
const path = require('node:path');
const STATIC = { '/': ['client/index.html', 'text/html; charset=utf-8'], '/core.js': ['fieldtest/core.js', 'text/javascript'] };
require('node:http').createServer((req, res) => {
  const f = STATIC[req.url.split('?')[0]];
  if (req.method === 'GET' && f) { res.writeHead(200, { 'content-type': f[1] }); return res.end(fs.readFileSync(path.join(__dirname, f[0]))); }
  api.handler(req, res);
}).listen(port, () => console.log(`http://localhost:${port}`));
