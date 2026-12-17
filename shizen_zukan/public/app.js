'use strict';
// ---- 小さなDOMヘルパー(文字列は textContent で入れるのでXSSにならない) ----
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === false || v == null) continue;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
const $app = document.getElementById('app');
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

// ---- タグ(トークン)。/t/<token> を開くと保存される ----
let token = localStorage.getItem('sz_token');
const m = location.pathname.match(/^\/t\/([A-Za-z0-9_-]{6,64})$/);
if (m) { token = m[1]; localStorage.setItem('sz_token', token); history.replaceState(null, '', '/'); }

const S = { tab: 'look', me: null, pos: null, look: null, msg: null, err: false, dbg: { lat: '35.681', lon: '139.767', hour: '', month: '', habitat: '' } };

async function api(path, body = {}) {
  const dbg = S.me && S.me.debug ? { hour: S.dbg.hour || undefined, month: S.dbg.month || undefined, habitat: S.dbg.habitat || undefined } : {};
  const pos = S.pos || (S.me && S.me.debug && S.dbg.lat ? { lat: Number(S.dbg.lat), lon: Number(S.dbg.lon) } : {});
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...pos, ...dbg, ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'エラー');
  return j;
}
function say(text, err = false) { S.msg = text; S.err = err; }
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) say(typeof okMsg === 'function' ? okMsg(r) : okMsg); return r; }
  catch (e) { say(e.message, true); }
  finally { render(); }
}
async function refresh() { S.me = await api('me'); }

// ---- 部品 ----
function monCard(mon, ...actions) {
  return h('div', { class: 'card' },
    mon.img ? h('img', { src: mon.img, alt: mon.name }) : h('div', { class: 'em' }, mon.emoji),
    h('div', { class: 'nm' }, mon.name),
    h('div', { class: 'meta' }, `${mon.kind} / 第${mon.gen}世代`),
    h('div', { class: 'stars' }, stars(mon.rarity)),
    h('div', { class: 'meta' }, `HP${mon.stats.hp} 攻${mon.stats.atk} 防${mon.stats.def} 速${mon.stats.spd}`),
    mon.breedWait > 0 ? h('div', { class: 'meta' }, `休憩中 ${Math.ceil(mon.breedWait / 1000)}秒`) : null,
    ...actions);
}
function monSelect(id, filter = () => true) {
  return h('select', { id, style: 'width:auto;max-width:100%' },
    S.me.mons.filter(filter).map((x) => h('option', { value: x.uid }, `${x.emoji}${x.name} 世${x.gen} 力${x.power}${S.me.guard === x.uid ? ' 🛡' : ''}`)));
}
const val = (id) => document.getElementById(id).value;

// ---- 各タブ ----
function tabLook() {
  const sec = h('section', null, h('h2', null, 'いまいる場所をのぞく'),
    h('div', { class: 'row' },
      h('button', { onclick: () => locate() }, '現在地で調べる(タグにタッチした想定)'),
      S.me.debug ? h('span', { class: 'meta' }, '※下のデバッグ設定の緯度経度でも調べられます') : null));
  if (S.me.debug) {
    const d = S.dbg; const inp = (k, w) => h('input', { value: d[k], style: `width:${w}`, oninput: (e) => { d[k] = e.target.value; } });
    sec.append(h('details', { open: true }, h('summary', null, 'デバッグ(開発用)'),
      h('div', { class: 'row' }, '緯度', inp('lat', '6em'), '経度', inp('lon', '6em'), '時刻', inp('hour', '3em'), '月', inp('month', '3em'),
        h('select', { onchange: (e) => { d.habitat = e.target.value; } }, h('option', { value: '' }, '土地:自動'),
          Object.entries(S.me.habitats).map(([k, v]) => h('option', { value: k, selected: d.habitat === k }, v))),
        h('button', { class: 'sub2', onclick: () => { S.pos = null; locate(true); } }, 'この設定で調べる'))));
  }
  const L = S.look;
  if (L) {
    sec.append(h('p', null, `📍 ${L.habitat} / ${({ spring: '春', summer: '夏', autumn: '秋', winter: '冬' })[L.season]} / ${L.hour}時台`),
      h('div', { class: 'grid' }, L.residents.map((r) => h('div', { class: 'card' + (r.known ? '' : ' unknown') + (r.caught ? ' done' : '') },
        h('div', { class: 'em' }, r.known ? r.emoji : '❓'),
        h('div', { class: 'nm' }, r.name), h('div', { class: 'meta' }, r.kind), h('div', { class: 'stars' }, stars(r.rarity)),
        h('button', { disabled: r.caught, onclick: () => run(async () => { const x = await api('catch', { speciesId: r.id }); await refresh(); S.look = await api('look'); return x; },
          (x) => `${x.mon.emoji}${x.mon.name} を捕まえた!${x.first ? ' (図鑑に新登録)' : ''}`) }, r.caught ? '捕まえ済み' : '捕まえる')))));
  }
  return sec;
}
async function locate(useDebug) {
  const go = async () => run(async () => { S.look = await api('look'); }, null);
  if (useDebug) return go();
  if (!navigator.geolocation) { say('この端末では位置情報が使えません', true); return render(); }
  navigator.geolocation.getCurrentPosition((p) => { S.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; go(); },
    () => { say('位置情報を許可してください', true); render(); }, { enableHighAccuracy: true, timeout: 10000 });
}

function tabBag() {
  const sec = h('section', null, h('h2', null, `もちもの (${S.me.mons.length}匹)`));
  if (!S.me.mons.length) sec.append(h('p', { class: 'meta' }, 'まだ何も捕まえていません。'));
  sec.append(h('div', { class: 'grid' }, S.me.mons.map((x) => monCard(x,
    h('button', { class: 'sub2', onclick: () => run(() => api('trap/place', { baitUid: x.uid }).then((me) => { S.me = me; }), '罠をしかけた(いまの場所に)') }, '餌にして罠'),
    h('button', { class: 'sub2', disabled: S.me.guard === x.uid, onclick: () => run(() => api('guard', { uid: x.uid }).then((me) => { S.me = me; }), `${x.name}を守りにした`) }, S.me.guard === x.uid ? '🛡守り中' : '守りにする')))));
  sec.append(h('h2', null, '罠'));
  if (!S.me.traps.length) sec.append(h('p', { class: 'meta' }, '罠はありません。もちものの生き物を餌にしかけられます。'));
  for (const t of S.me.traps) sec.append(h('div', { class: 'trap' },
    h('span', null, `${t.bait.emoji}${t.bait.name}(${t.habitat}) `, t.ready ? '何かが来ている…' : '待機中…', ` 大物度${'●'.repeat(Math.round(t.boost)) || '○'}`),
    h('button', { disabled: !t.ready, onclick: () => run(async () => { const r = await api('trap/collect', { trapId: t.id }); S.me = r.me; return r; },
      (r) => r.mon ? `${r.mon.emoji}${r.mon.name} が罠にかかっていた!${r.first ? ' (新登録)' : ''}` : '餌だけ食べられてしまった…') }, '回収する')));
  sec.append(h('p', { class: 'meta' }, '待つほど大物(レア)が来やすくなります。回収はどこからでもできます。'));
  return sec;
}

function tabSocial() {
  const me = S.me;
  const sec = h('section', null,
    h('h2', null, 'じぶんのプロフィール'),
    h('p', null, 'フレンドコード: ', h('b', null, me.pid), '  /  レート ', h('b', null, me.rating), `  (${me.wins}勝 ${me.losses}敗)`),
    h('div', { class: 'row' }, h('input', { id: 'nm', value: me.name, maxlength: 12 }),
      h('button', { class: 'sub2', onclick: () => run(() => api('profile', { name: val('nm') }).then((x) => { S.me = x; }), 'なまえを変えました') }, 'なまえ変更')),
    h('p', { class: 'meta' }, 'フレンドコードを教えあうと、バトル・交換・交配ができます。'));
  if (me.log.length) sec.append(h('h2', null, 'おしらせ'), ...me.log.slice(0, 6).map((l) => h('div', { class: 'meta' }, `・${l.text}`)));

  const friend = h('input', { id: 'fp', placeholder: 'ともだちのコード', style: 'width:11em', value: S.friend || '', oninput: (e) => { S.friend = e.target.value.toUpperCase(); } });
  sec.append(h('h2', null, 'あいてを選ぶ'), h('div', { class: 'row' }, friend,
    h('button', { class: 'sub2', onclick: () => run(async () => { S.foe = await api('player', { pid: val('fp') }); }, null) }, '調べる')));
  if (S.foe) {
    const f = S.foe;
    sec.append(h('div', { class: 'msg' }, `${f.name} (レート${f.rating} ${f.wins}勝${f.losses}敗) 守り: `, f.guard ? `${f.guard.emoji}${f.guard.name} 力${f.guard.power}` : 'なし'));
    if (me.mons.length) {
      sec.append(h('h2', null, '⚔ バトル'), h('div', { class: 'row' }, monSelect('bu'),
        h('button', { disabled: !f.guard, onclick: () => run(async () => { const r = await api('battle', { uid: val('bu'), pid: f.pid }); S.me = r.me; S.battle = r; S.foe = await api('player', { pid: f.pid }); }, null) }, '挑戦する')),
        h('p', { class: 'meta' }, '食物連鎖の相性あり(捕食する側が有利)。負けても生き物は失いません。'));
      sec.append(h('h2', null, '🔁 交換を申し込む'), h('div', { class: 'row' }, '出す:', monSelect('tu'), '欲しい種:',
        h('select', { id: 'tw' }, h('option', { value: '' }, '何でもよい'), me.species.filter((s) => s.known || true).map((s) => h('option', { value: s.id }, s.known ? `${s.emoji}${s.name}` : `？(${s.kind})`))),
        h('button', { onclick: () => run(() => api('trade/offer', { toPid: f.pid, uid: val('tu'), wantSid: val('tw') || undefined }).then((x) => { S.me = x; }), '交換を申し込みました(相手が承認するまで預けた子は戻りません)') }, '申し込む')));
      sec.append(h('h2', null, '💞 交配を申請する'), h('div', { class: 'row' }, monSelect('bu2', (x) => x.breedWait === 0),
        h('button', { onclick: () => run(() => api('breed/request', { toPid: f.pid, uid: val('bu2') }).then((x) => { S.me = x; }), '交配を申請しました') }, '申請する')),
        h('p', { class: 'meta' }, '相手が同じ仲間(区分)の子を出して承認すると、おたがいに1匹ずつ子が生まれます。'));
    }
  }
  if (S.battle) sec.append(h('h2', null, `前回のバトル: ${S.battle.result}`), h('div', { class: 'msg' }, ...S.battle.log.map((l) => h('div', { class: 'meta' }, l))));

  // 受信箱
  sec.append(h('h2', null, '交換'));
  if (!me.trades.length) sec.append(h('p', { class: 'meta' }, '交換の申し込みはありません。'));
  for (const t of me.trades) {
    const row = h('div', { class: 'trap' });
    if (t.mine) row.append(h('span', null, `→ ${t.otherName}へ: ${t.give.emoji}${t.give.name}を出す / 希望: ${t.want ? t.want.emoji + t.want.name : '何でも'}`),
      h('button', { class: 'sub2', onclick: () => run(() => api('trade/cancel', { id: t.id }).then((x) => { S.me = x; }), '取り消しました') }, '取り消す'));
    else {
      const sel = monSelect('ta' + t.id, (x) => !t.want || x.id === t.want.id);
      row.append(h('span', null, `← ${t.otherName}: ${t.give.emoji}${t.give.name} 力${t.give.power} / 希望: ${t.want ? t.want.emoji + t.want.name : '何でも'}`), sel,
        h('button', { onclick: () => run(() => api('trade/accept', { id: t.id, uid: val('ta' + t.id) }).then((x) => { S.me = x; }), '交換しました') }, '交換する'),
        h('button', { class: 'sub2', onclick: () => run(() => api('trade/decline', { id: t.id }).then((x) => { S.me = x; }), '断りました') }, '断る'));
    }
    sec.append(row);
  }
  sec.append(h('h2', null, '交配'));
  if (!me.breeds.length) sec.append(h('p', { class: 'meta' }, '交配の申請はありません。'));
  for (const r of me.breeds) {
    const row = h('div', { class: 'trap' });
    if (r.mine) row.append(h('span', null, `→ ${r.otherName}へ申請中(${r.theirs.emoji}${r.theirs.name})`),
      h('button', { class: 'sub2', onclick: () => run(() => api('breed/cancel', { id: r.id }).then((x) => { S.me = x; }), '取り消しました') }, '取り消す'));
    else row.append(h('span', null, `← ${r.otherName}: ${r.theirs.emoji}${r.theirs.name}(${r.kind}) と交配`), monSelect('ba' + r.id, (x) => x.kind === r.kind && x.breedWait === 0),
      h('button', { onclick: () => run(async () => { const x = await api('breed/accept', { id: r.id, uid: val('ba' + r.id) }); S.me = x.me; return x; }, (x) => `${x.mon.emoji}${x.mon.name}が生まれた!`) }, '承認'),
      h('button', { class: 'sub2', onclick: () => run(() => api('breed/decline', { id: r.id }).then((x) => { S.me = x; }), '断りました') }, '断る'));
    sec.append(row);
  }
  // 自分の2匹で交配
  if (me.mons.length >= 2) sec.append(h('h2', null, '💞 じぶんで交配'), h('div', { class: 'row' }, monSelect('s1'), '×', monSelect('s2'),
    h('button', { onclick: () => run(async () => { const x = await api('breed/self', { uid1: val('s1'), uid2: val('s2') }); S.me = x.me; return x; },
      (x) => `${x.mon.emoji}${x.mon.name}が生まれた!(第${x.mon.gen}世代)${x.first ? ' 新種!' : ''}`) }, '交配する')),
    h('p', { class: 'meta' }, '同じ仲間(区分)の2匹で。親と同じ種のほか、まだ見ぬ親戚の種が生まれることも。'));
  return sec;
}

function tabDex() {
  const known = S.me.species.filter((s) => s.known).length;
  return h('section', null, h('h2', null, `図鑑 ${known} / ${S.me.species.length}`),
    h('div', { class: 'grid' }, S.me.species.map((s) => h('div', { class: 'card' + (s.known ? '' : ' unknown') },
      s.img && s.known ? h('img', { src: s.img, alt: s.name }) : h('div', { class: 'em' }, s.known ? s.emoji : '❓'),
      h('div', { class: 'nm' }, s.name), h('div', { class: 'meta' }, `${s.kind} / ${s.habitats.join('・')}`), h('div', { class: 'stars' }, stars(s.rarity)),
      s.known ? h('div', { class: 'meta' }, s.note) : null))));
}

function render() {
  $app.replaceChildren();
  if (!token) {
    $app.append(h('div', { class: 'msg' }, 'タグにスマホをタッチして開いてください。'),
      h('button', { onclick: () => { const a = new Uint8Array(12); crypto.getRandomValues(a); token = [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('sz_token', token); boot(); } }, '開発用: 新しいタグを作る'));
    return;
  }
  if (!S.me) { $app.append(h('p', null, '読み込み中…')); return; }
  const tabs = [['look', 'さがす'], ['bag', 'もちもの・罠'], ['social', '交流'], ['dex', '図鑑']];
  $app.append(h('nav', { class: 'row' }, tabs.map(([k, v]) => h('button', { class: S.tab === k ? '' : 'sub2', onclick: () => { S.tab = k; S.msg = null; render(); } }, v))));
  if (S.msg) $app.append(h('div', { class: 'msg' + (S.err ? ' err' : '') }, S.msg));
  $app.append({ look: tabLook, bag: tabBag, social: tabSocial, dex: tabDex }[S.tab]());
}
async function boot() { S.msg = null; render(); if (!token) return; try { await refresh(); } catch (e) { say(e.message, true); } render(); }
boot();
