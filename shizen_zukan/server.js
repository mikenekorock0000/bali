'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { species, byId, HABITATS } = require('./lib/species');
const W = require('./lib/world');
const C = require('./lib/creature');
const store = require('./lib/store');

const PORT = Number(process.env.PORT || 8787);
const DEBUG = process.env.DEBUG_MODE ? process.env.DEBUG_MODE === '1' : process.env.NODE_ENV !== 'production';
const BREED_COOLDOWN_MS = Number(process.env.BREED_COOLDOWN_MS || 120_000);
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const LIMITS = { traps: 5, mons: 200, pendingTrades: 10, pendingBreeds: 10 };
const uuid = () => crypto.randomUUID();

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpError(code, msg); };

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 10_000) { reject(new HttpError(413, 'too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new HttpError(400, 'bad json')); } });
  });
}

// ---- リクエスト文脈。デバッグ時のみ 時刻・季節・土地 を上書きできる ----
function ctx(b) {
  const token = String(b.token || '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(token)) fail(400, 'タグが不正です');
  const lat = Number(b.lat), lon = Number(b.lon);
  const hasPos = b.lat != null && b.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  let now = Date.now(), habOverride;
  if (DEBUG) {
    if (b.hour != null && Number.isFinite(Number(b.hour))) now += (Math.min(23, Math.max(0, Math.floor(Number(b.hour)))) - W.jst(now).hour) * 3600000;
    if (b.month != null && Number(b.month) >= 1 && Number(b.month) <= 12) now += (Number(b.month) - W.jst(now).month) * 30.4 * 86400000;
    if (HABITATS[b.habitat]) habOverride = b.habitat;
  }
  return { u: store.user(token), lat, lon, hasPos, now, habOverride };
}
function place(c) {
  if (!c.hasPos) fail(400, '位置情報が必要です');
  const cell = W.cellOf(c.lat, c.lon);
  const habitat = W.habitatOf(cell, c.habOverride);
  return { cell, habitat, res: W.residents(cell, habitat, c.now) };
}

// ---- 表示用 ----
const card = (sp, known = true) => known
  ? { id: sp.id, name: sp.name, emoji: sp.emoji, img: sp.img, kind: sp.kind, rarity: sp.rarity, note: sp.note, known: true }
  : { id: sp.id, name: '？？？', kind: sp.kind, rarity: sp.rarity, known: false };
const monView = (m, now) => ({ uid: m.uid, ...card(byId[m.sid]), gen: m.gen, stats: m.stats, power: C.power(m), breedWait: Math.max(0, m.breedReadyAt - (now || 0)) });
const publicPlayer = (u) => ({ pid: u.pid, name: u.name, rating: u.rating, wins: u.wins, losses: u.losses, guard: u.guard ? monView(u.mons.find((m) => m.uid === u.guard) || fail(404, 'x'), 0) : null });

function me(u, now) {
  const { db } = store;
  const nameOf = (pid) => (store.byPid(pid) || {}).name || '?';
  return {
    pid: u.pid, name: u.name, rating: u.rating, wins: u.wins, losses: u.losses, guard: u.guard,
    mons: u.mons.map((m) => monView(m, now)),
    dex: u.dex,
    species: species.map((s) => ({ ...card(s, !!u.dex[s.id]), habitats: s.habitats.map((h) => HABITATS[h]) })),
    traps: u.traps.map((t) => ({ id: t.id, bait: monView(t.bait, now), habitat: HABITATS[t.habitat], ...W.trapStatus(t, now) })),
    trades: db.trades.filter((t) => t.from === u.pid || t.to === u.pid).map((t) => ({
      id: t.id, mine: t.from === u.pid, other: t.from === u.pid ? t.to : t.from, otherName: nameOf(t.from === u.pid ? t.to : t.from),
      give: monView(t.give, now), want: t.wantSid ? { id: t.wantSid, name: byId[t.wantSid].name, emoji: byId[t.wantSid].emoji } : null,
    })),
    breeds: db.breeds.filter((r) => r.from === u.pid || r.to === u.pid).map((r) => ({
      id: r.id, mine: r.from === u.pid, other: r.from === u.pid ? r.to : r.from, otherName: nameOf(r.from === u.pid ? r.to : r.from), kind: byId[r.fromMon.sid].kind,
      theirs: monView(r.fromMon, now), // 相手(申請側)の親
    })),
    log: u.log, debug: DEBUG, habitats: HABITATS, breedCooldownMs: BREED_COOLDOWN_MS,
  };
}
function gain(u, mon, now) {
  if (u.mons.length >= LIMITS.mons) fail(400, `生き物は${LIMITS.mons}匹までです`);
  u.mons.push(mon);
  const first = !u.dex[mon.sid];
  if (first) u.dex[mon.sid] = { first: now, count: 0 };
  u.dex[mon.sid].count++;
  return first;
}
function take(u, uid) {
  const i = u.mons.findIndex((m) => m.uid === uid);
  if (i < 0) fail(404, '生き物が見つかりません');
  if (u.guard === uid) u.guard = null;
  return u.mons.splice(i, 1)[0];
}
const find = (u, uid) => u.mons.find((m) => m.uid === uid) || fail(404, '生き物が見つかりません');
const other = (pid) => store.byPid(String(pid || '').toUpperCase()) || fail(404, 'そのフレンドコードのひとは見つかりません');

const routes = {
  me: (c) => me(c.u, c.now),

  profile: (c, b) => {
    const name = String(b.name || '').trim().slice(0, 12);
    if (!name) fail(400, 'なまえを入力してください');
    c.u.name = name; store.save(); return me(c.u, c.now);
  },

  look: (c) => {
    const p = place(c);
    return {
      cell: p.cell, habitat: HABITATS[p.habitat], season: p.res.season, hour: p.res.hour,
      residents: p.res.list.map((s) => ({ ...card(s, !!c.u.dex[s.id]), caught: !!c.u.caught[`${p.cell}|${p.res.bucket}|${s.id}`] })),
    };
  },

  catch: (c, b) => {
    const p = place(c);
    const sp = p.res.list.find((s) => s.id === b.speciesId) || fail(404, 'もう見えなくなった…');
    const key = `${p.cell}|${p.res.bucket}|${sp.id}`;
    if (c.u.caught[key]) fail(409, 'この時間帯はもう捕まえた。時間をおいてまた来よう。');
    const mon = C.makeMon(sp.id, uuid(), c.now);
    const first = gain(c.u, mon, c.now);
    c.u.caught[key] = 1;
    const keys = Object.keys(c.u.caught); if (keys.length > 500) for (const k of keys.slice(0, 250)) delete c.u.caught[k];
    store.save(); return { mon: monView(mon, c.now), first };
  },

  'trap/place': (c, b) => {
    const p = place(c);
    if (c.u.traps.length >= LIMITS.traps) fail(400, `罠は${LIMITS.traps}個まで`);
    const bait = take(c.u, b.baitUid);
    c.u.traps.push({ id: uuid(), cell: p.cell, habitat: p.habitat, bait, placedAt: c.now });
    store.save(); return me(c.u, c.now);
  },
  // 回収はどこからでもできる(位置不要)
  'trap/collect': (c, b) => {
    const i = c.u.traps.findIndex((t) => t.id === b.trapId);
    if (i < 0) fail(404, '罠が見つかりません');
    const trap = c.u.traps[i];
    const r = W.resolveTrap({ id: trap.id, placedAt: trap.placedAt, habitat: trap.habitat, baitId: trap.bait.sid }, c.now);
    if (!r.ready) fail(400, 'まだ何も来ていない');
    let mon = null, first = false;
    if (r.species) { mon = C.makeMon(r.species.id, uuid(), c.now); first = gain(c.u, mon, c.now); }
    c.u.traps.splice(i, 1); store.save();
    return { mon: mon && monView(mon, c.now), first, me: me(c.u, c.now) };
  },

  // ---- バトル: 自分の生き物 vs 相手の「守り」 ----
  guard: (c, b) => { find(c.u, b.uid); c.u.guard = b.uid; store.save(); return me(c.u, c.now); },
  player: (c, b) => publicPlayer(other(b.pid)),
  battle: (c, b) => {
    const foe = other(b.pid);
    if (foe === c.u) fail(400, '自分とは戦えません');
    const mine = find(c.u, b.uid);
    const theirs = foe.mons.find((m) => m.uid === foe.guard) || fail(400, '相手はまだ守りの生き物を決めていません');
    const id = uuid();
    const res = C.battle({ mon: mine, label: `${c.u.name}の${byId[mine.sid].name}` }, { mon: theirs, label: `${foe.name}の${byId[theirs.sid].name}` }, id);
    const score = res.winner === 'a' ? 1 : res.winner === 'b' ? 0 : 0.5;
    const [ra, rb] = C.elo(c.u.rating, foe.rating, score);
    c.u.rating = ra; foe.rating = rb;
    if (score === 1) { c.u.wins++; foe.losses++; } else if (score === 0) { c.u.losses++; foe.wins++; }
    const verdict = score === 1 ? '勝ち' : score === 0 ? '負け' : '引き分け';
    store.note(c.u, `${foe.name}の${byId[theirs.sid].name}に${verdict} (レート ${ra})`);
    store.note(foe, `${c.u.name}の${byId[mine.sid].name}が挑戦。${score === 1 ? '負け' : score === 0 ? '勝ち' : '引き分け'} (レート ${rb})`);
    store.save();
    return { result: verdict, log: res.log, mine: monView(mine, c.now), theirs: monView(theirs, c.now), rating: ra, me: me(c.u, c.now) };
  },

  // ---- 交換: 預けた個体は申し込み中ロックされる ----
  'trade/offer': (c, b) => {
    const to = other(b.toPid);
    if (to === c.u) fail(400, '自分とは交換できません');
    if (store.db.trades.filter((t) => t.from === c.u.pid).length >= LIMITS.pendingTrades) fail(400, '申し込み中の交換が多すぎます');
    const wantSid = b.wantSid ? (byId[b.wantSid] ? b.wantSid : fail(400, '種が不正です')) : null;
    const give = take(c.u, b.uid);
    store.db.trades.push({ id: uuid(), from: c.u.pid, to: to.pid, give, wantSid, created: c.now });
    store.note(to, `${c.u.name}から交換の申し込みが届いています`);
    store.save(); return me(c.u, c.now);
  },
  'trade/cancel': (c, b) => {
    const i = store.db.trades.findIndex((t) => t.id === b.id && t.from === c.u.pid);
    if (i < 0) fail(404, '申し込みが見つかりません');
    c.u.mons.push(store.db.trades.splice(i, 1)[0].give); store.save(); return me(c.u, c.now);
  },
  'trade/decline': (c, b) => {
    const i = store.db.trades.findIndex((t) => t.id === b.id && t.to === c.u.pid);
    if (i < 0) fail(404, '申し込みが見つかりません');
    const t = store.db.trades.splice(i, 1)[0]; const from = store.byPid(t.from);
    from.mons.push(t.give); store.note(from, `${c.u.name}に交換を断られました。生き物は戻りました`); store.save(); return me(c.u, c.now);
  },
  'trade/accept': (c, b) => {
    const i = store.db.trades.findIndex((t) => t.id === b.id && t.to === c.u.pid);
    if (i < 0) fail(404, '申し込みが見つかりません');
    const t = store.db.trades[i]; const from = store.byPid(t.from);
    const mine = find(c.u, b.uid);
    if (t.wantSid && mine.sid !== t.wantSid) fail(400, `相手は ${byId[t.wantSid].name} を希望しています`);
    take(c.u, mine.uid);
    store.db.trades.splice(i, 1);
    gain(c.u, t.give, c.now); gain(from, mine, c.now);
    store.note(from, `${c.u.name}と交換成立: ${byId[mine.sid].name}を受け取りました`);
    store.save(); return me(c.u, c.now);
  },

  // ---- 交配 ----
  // 自分の2匹で交配(子は自分に)
  'breed/self': (c, b) => {
    const m1 = find(c.u, b.uid1), m2 = find(c.u, b.uid2);
    const err = C.canBreed(m1, m2, c.now); if (err) fail(400, err);
    const kid = C.offspring(m1, m2, uuid(), c.now);
    const first = gain(c.u, kid, c.now);
    m1.breedReadyAt = m2.breedReadyAt = c.now + BREED_COOLDOWN_MS;
    store.save(); return { mon: monView(kid, c.now), first, me: me(c.u, c.now) };
  },
  // ともだちと交配: 申請→承認で、おたがいに1匹ずつ子が生まれる
  'breed/request': (c, b) => {
    const to = other(b.toPid);
    if (to === c.u) fail(400, '自分には申請できません(自分の2匹なら「じぶんで交配」へ)');
    const mine = find(c.u, b.uid);
    if (mine.breedReadyAt > c.now) fail(400, 'まだ休んでいます');
    if (store.db.breeds.filter((r) => r.from === c.u.pid).length >= LIMITS.pendingBreeds) fail(400, '申請中が多すぎます');
    store.db.breeds.push({ id: uuid(), from: c.u.pid, to: to.pid, fromMonUid: mine.uid, fromMon: mine, created: c.now });
    store.note(to, `${c.u.name}から交配の申請が届いています`);
    store.save(); return me(c.u, c.now);
  },
  'breed/cancel': (c, b) => {
    const i = store.db.breeds.findIndex((r) => r.id === b.id && r.from === c.u.pid);
    if (i < 0) fail(404, '申請が見つかりません'); store.db.breeds.splice(i, 1); store.save(); return me(c.u, c.now);
  },
  'breed/decline': (c, b) => {
    const i = store.db.breeds.findIndex((r) => r.id === b.id && r.to === c.u.pid);
    if (i < 0) fail(404, '申請が見つかりません'); store.db.breeds.splice(i, 1); store.save(); return me(c.u, c.now);
  },
  'breed/accept': (c, b) => {
    const i = store.db.breeds.findIndex((r) => r.id === b.id && r.to === c.u.pid);
    if (i < 0) fail(404, '申請が見つかりません');
    const r = store.db.breeds[i]; const from = store.byPid(r.from);
    const theirs = from.mons.find((m) => m.uid === r.fromMonUid) || fail(409, '相手の生き物がもういません');
    const mine = find(c.u, b.uid);
    const err = C.canBreed(theirs, mine, c.now); if (err) fail(400, err);
    const kidFrom = C.offspring(theirs, mine, uuid(), c.now), kidMe = C.offspring(theirs, mine, uuid(), c.now);
    gain(from, kidFrom, c.now); gain(c.u, kidMe, c.now);
    theirs.breedReadyAt = mine.breedReadyAt = c.now + BREED_COOLDOWN_MS;
    store.db.breeds.splice(i, 1);
    store.note(from, `${c.u.name}との交配成立: ${byId[kidFrom.sid].name}が生まれました`);
    store.save(); return { mon: monView(kidMe, c.now), me: me(c.u, c.now) };
  },
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const fn = routes[url.pathname.slice(5)] || fail(404, 'not found');
      const b = await readBody(req);
      return json(res, 200, fn(ctx(b), b));
    }
    if (req.method !== 'GET') fail(404, 'not found');
    const rel = url.pathname.startsWith('/t/') || url.pathname === '/' ? '/index.html' : url.pathname; // タグのURLも同じ画面
    const file = path.resolve(PUBLIC, '.' + decodeURIComponent(rel));
    if (!file.startsWith(PUBLIC + path.sep)) fail(403, 'forbidden');
    const data = fs.readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.code, { error: e.message });
    if (e.code === 'ENOENT') return json(res, 404, { error: 'not found' });
    console.error(e); json(res, 500, { error: 'server error' });
  }
}).listen(PORT, () => console.log(`しぜん図鑑 http://localhost:${PORT}  (debug=${DEBUG})`));
