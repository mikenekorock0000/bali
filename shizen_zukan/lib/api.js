'use strict';
// 新サーバー中核のHTTP API。生座標は受け取らない(§3.6)。
const http = require('node:http');
const { createAccount, authenticate } = require('./accounts');
const { submitArrival } = require('./arrival_server');
const { spawnFor } = require('./spawn');
const { pointStatus } = require('./safety');
const { jst } = require('./world');
const { byId } = require('./species');

const SPAWN_VALID_MS = 30 * 60e3; // 到着してから30分は、その場の生き物を見られる
const MAX_BODY = 8 * 1024;

function createApi({ db, secret, now = () => Date.now(), weatherFresh = () => true }) {
  const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const readBody = (req) => new Promise((ok, ng) => {
    let n = 0, big = false; const ch = [];
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) big = true; else ch.push(c); });
    req.on('end', () => { if (big) return ng(Object.assign(new Error('big'), { code: 413 })); try { ok(ch.length ? JSON.parse(Buffer.concat(ch).toString()) : {}); } catch { ng(Object.assign(new Error('json'), { code: 400 })); } });
  });
  const pub = (p, st) => ({ id: p.id, name: p.name, kind: p.kind, lat: p.lat, lon: p.lon, open: st.open, reason: st.reason });

  async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://x'); const t = now();
      if (req.method === 'POST' && url.pathname === '/api/account') return send(res, 200, createAccount(db, t));
      const m = (req.headers.authorization || '').match(/^Bearer (.+)$/);
      const acc = m && authenticate(db, m[1]);
      if (!acc) return send(res, 401, { error: 'unauthorized' });

      // 付近のポイント一覧(ポイントは公共の場所なので座標を返してよい。ユーザーの座標は受け取らない=範囲はクライアントが指定)
      if (req.method === 'GET' && url.pathname === '/api/points') {
        const [s, w, n, e] = ['s', 'w', 'n', 'e'].map((k) => Number(url.searchParams.get(k)));
        if ([s, w, n, e].some((x) => !Number.isFinite(x)) || n <= s || e <= w || (n - s) > 0.05 || (e - w) > 0.05) return send(res, 400, { error: 'bad-bbox' });
        const rows = db.prepare('SELECT * FROM points WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? AND active=1 LIMIT 300').all(s, n, w, e);
        const hour = jst(t).hour, fresh = weatherFresh(t);
        return send(res, 200, { points: rows.map((p) => pub(p, pointStatus(db, p, t, { hour, weatherFresh: fresh }))) });
      }
      if (req.method === 'POST' && url.pathname === '/api/arrival') {
        const b = await readBody(req);
        const r = submitArrival(db, acc.id, { pointId: String(b.pointId), at: Number(b.at), acc: Number(b.acc), speedKmh: Number(b.speedKmh ?? 0), walkSinceLastM: Number(b.walkSinceLastM ?? 0) }, t,
          { mockLocation: b.mockLocation === true, weatherFresh: weatherFresh(t) });
        if (!r.ok) return send(res, 422, r);
        // 保留(held)の理由は本人に詳しく返さない(攻略されにくくする)
        return send(res, 200, { ok: true, reward: r.reward, held: r.held });
      }
      // 到着直後の「いま居る生き物」。到着が受理されていない場所では見られない
      const sp = url.pathname.match(/^\/api\/point\/([\w-]+)\/spawn$/);
      if (req.method === 'GET' && sp) {
        const a = db.prepare('SELECT at, reward FROM arrivals WHERE account_id=? AND point_id=? ORDER BY at DESC LIMIT 1').get(acc.id, sp[1]);
        if (!a || t - a.at > SPAWN_VALID_MS) return send(res, 403, { error: 'not-arrived' });
        if (a.reward <= 0) return send(res, 200, { held: true, creatures: [] });
        const p = db.prepare('SELECT * FROM points WHERE id=?').get(sp[1]);
        const r = spawnFor({ secret, point: { id: p.id, habitat: p.habitat || 'city' }, ms: a.at });
        return send(res, 200, { creatures: r.ids.map((id) => ({ id, name: byId[id].name, rarity: byId[id].rarity })) });
      }
      send(res, 404, { error: 'not-found' });
    } catch (e) { send(res, e.code === 413 || e.code === 400 ? e.code : 500, { error: e.code === 413 ? 'too-large' : e.code === 400 ? 'bad-json' : 'internal' }); }
  }
  return { handler, server: () => http.createServer(handler) };
}
module.exports = { createApi };
