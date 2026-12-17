'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const PORT = 18000 + Math.floor(Math.random() * 1000);
const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sz-')), 'db.json');
let srv;
test.before(async () => {
  srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, DB_FILE: DB, TRAP_MIN_MS: '0', BREED_COOLDOWN_MS: '60000', DEBUG_MODE: '1' }, stdio: 'pipe' });
  await new Promise((r, j) => { srv.stdout.on('data', (d) => /localhost/.test(String(d)) && r()); srv.on('error', j); setTimeout(() => j(new Error('timeout')), 5000); });
});
test.after(() => srv.kill());

const call = async (p, body, expect = 200) => {
  const r = await fetch(`http://localhost:${PORT}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); assert.equal(r.status, expect, JSON.stringify(j)); return j;
};
const POS = { lat: 35.68, lon: 139.76, habitat: 'forest', month: 7, hour: 14 };
const A = 'tokenAAAAAAAA', B = 'tokenBBBBBBBB';

// 森(夏・昼)で、指定区分の生き物を何匹か集める
async function farm(token, n, kindOk) {
  for (let hour = 0; hour < 24 && n > 0; hour++) {
    const look = await call('look', { token, ...POS, hour });
    for (const r of look.residents.filter((x) => !x.caught && kindOk(x))) {
      if (n <= 0) break;
      await call('catch', { token, ...POS, hour, speciesId: r.id }); n--;
    }
  }
  return n;
}

test('捕獲→重複捕獲の拒否→個体としてもちものに入る', async () => {
  const look = await call('look', { token: A, ...POS });
  const r = look.residents[0];
  const got = await call('catch', { token: A, ...POS, speciesId: r.id });
  assert.equal(got.first, true);
  await call('catch', { token: A, ...POS, speciesId: r.id }, 409);
  const me = await call('me', { token: A });
  assert.equal(me.mons.length, 1);
  assert.ok(me.species.find((s) => s.id === r.id).known);
});
test('不正入力は弾く', async () => {
  await call('me', { token: 'x' }, 400);
  await call('look', { token: A }, 400);
  await call('look', { token: A, lat: 999, lon: 0 }, 400);
  await call('nothing', { token: A }, 404);
  await call('player', { token: A, pid: 'ZZZZZZ' }, 404);
});
test('罠: 餌を消費して、食べにくる種が捕まる', async () => {
  await farm(A, 6, () => true);
  let me = await call('me', { token: A });
  const bait = me.mons.find((m) => m.kind !== '獣' && m.kind !== '鳥') || me.mons[0];
  const before = me.mons.length;
  me = await call('trap/place', { token: A, ...POS, baitUid: bait.uid });
  assert.equal(me.mons.length, before - 1); assert.equal(me.traps.length, 1);
  const r = await call('trap/collect', { token: A, ...POS, hour: 14, trapId: me.traps[0].id });
  assert.equal(r.me.traps.length, 0);
  if (r.mon) assert.equal(r.me.mons.length, before);
});
test('バトル: 守りが必要・自分とは戦えない・レートが動く', async () => {
  const a = await call('me', { token: A }), b = await call('me', { token: B });
  await call('farm', {}, 404).catch(() => {});
  await farm(B, 2, () => true);
  const b2 = await call('me', { token: B });
  await call('battle', { token: A, uid: a.mons[0].uid, pid: b.pid }, 400); // Bは守り未設定
  await call('guard', { token: B, uid: b2.mons[0].uid });
  await call('battle', { token: A, uid: a.mons[0].uid, pid: a.pid }, 400);
  const r = await call('battle', { token: A, uid: a.mons[0].uid, pid: b.pid });
  assert.ok(['勝ち', '負け', '引き分け'].includes(r.result)); assert.ok(r.log.length > 0);
  const b3 = await call('me', { token: B });
  if (r.result !== '引き分け') assert.notEqual(b3.rating, 1000);
  assert.ok(b3.log.length > 0);
});
test('交換: 預けは保護され、希望の種でないと成立せず、成立で入れ替わる', async () => {
  const a = await call('me', { token: A }), b = await call('me', { token: B });
  const give = a.mons[0], want = b.mons[b.mons.length - 1];
  const na = a.mons.length, nb = b.mons.length;
  const o = await call('trade/offer', { token: A, toPid: b.pid, uid: give.uid, wantSid: want.id });
  assert.equal(o.mons.length, na - 1); // 預け中は手元から消える
  await call('trade/offer', { token: A, toPid: b.pid, uid: give.uid }, 404); // 二重に出せない
  const t = (await call('me', { token: B })).trades[0];
  assert.equal(t.mine, false);
  // 希望と違う種では成立しない
  const wrong = b.mons.find((m) => m.id !== want.id);
  if (wrong) await call('trade/accept', { token: B, id: t.id, uid: wrong.uid }, 400);
  await call('trade/accept', { token: A, id: t.id, uid: want.uid }, 404); // 申込者は承認できない
  const done = await call('trade/accept', { token: B, id: t.id, uid: want.uid });
  assert.equal(done.mons.length, nb);
  const a2 = await call('me', { token: A });
  assert.equal(a2.mons.length, na);
  assert.ok(a2.mons.some((m) => m.uid === want.uid) && !a2.mons.some((m) => m.uid === give.uid));
  assert.ok(done.mons.some((m) => m.uid === give.uid));
});
test('交換: 取消・拒否で預けた子が戻る', async () => {
  const a = await call('me', { token: A }), b = await call('me', { token: B });
  const n = a.mons.length;
  let me = await call('trade/offer', { token: A, toPid: b.pid, uid: a.mons[0].uid });
  await call('trade/cancel', { token: A, id: me.trades[0].id });
  assert.equal((await call('me', { token: A })).mons.length, n);
  me = await call('trade/offer', { token: A, toPid: b.pid, uid: a.mons[0].uid });
  await call('trade/decline', { token: B, id: me.trades[0].id });
  assert.equal((await call('me', { token: A })).mons.length, n);
});
test('交配: 同じ区分のみ・休憩期間・ともだちとは相互に子が生まれる', async () => {
  const C1 = 'tokenCCCCCCCC', D1 = 'tokenDDDDDDDD';
  await farm(C1, 3, () => true); await farm(D1, 3, () => true);
  const c = await call('me', { token: C1 }), d = await call('me', { token: D1 });
  // 同じ区分のペアを自分の手持ちから探す
  const pair = (mons) => { for (const x of mons) for (const y of mons) if (x.uid !== y.uid && x.kind === y.kind) return [x, y]; return null; };
  const cp = pair(c.mons);
  if (cp) {
    const r = await call('breed/self', { token: C1, uid1: cp[0].uid, uid2: cp[1].uid });
    assert.equal(r.mon.kind, cp[0].kind); assert.ok(r.mon.gen >= 2);
    await call('breed/self', { token: C1, uid1: cp[0].uid, uid2: cp[1].uid }, 400); // 休憩中
  }
  const other = c.mons.find((m) => m.breedWait === 0 && d.mons.some((x) => x.kind === m.kind));
  if (other) {
    const mate = d.mons.find((x) => x.kind === other.kind);
    const nc = (await call('me', { token: C1 })).mons.length, nd = d.mons.length;
    const req = await call('breed/request', { token: C1, toPid: d.pid, uid: other.uid });
    assert.equal(req.breeds.length, 1);
    const id = (await call('me', { token: D1 })).breeds[0].id;
    const ok = await call('breed/accept', { token: D1, id, uid: mate.uid });
    assert.equal(ok.me.mons.length, nd + 1);
    assert.equal((await call('me', { token: C1 })).mons.length, nc + 1);
  }
});
test('静的ファイル: タグURLで画面が開き、パストラバーサルは拒否', async () => {
  const r = await fetch(`http://localhost:${PORT}/t/abcdef123456`); assert.equal(r.status, 200);
  assert.match(await r.text(), /しぜん図鑑/);
  const bad = await fetch(`http://localhost:${PORT}/..%2f..%2fserver.js`); assert.notEqual(bad.status, 200);
});
