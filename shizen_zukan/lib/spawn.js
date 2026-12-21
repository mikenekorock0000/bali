'use strict';
// サーバー側スポーン生成(設計書 §5.8)。種 = HMAC(秘密, ポイントID|時間帯)。
const crypto = require('node:crypto');
const { species } = require('./species');
const { jst, seasonOf, isActive } = require('./world');

const WEIGHT = { 1: 8, 2: 5, 3: 3, 4: 1.5, 5: 0.6 };
const CLAMP = [0.4, 2.5];
const BUCKET_HOURS = 2;

function seededRand(secret, key) {
  let counter = 0;
  return () => {
    const h = crypto.createHmac('sha256', secret).update(`${key}|${counter++}`).digest();
    return h.readUInt32BE(0) / 4294967296;
  };
}
const clamp = (x) => Math.min(CLAMP[1], Math.max(CLAMP[0], x));

// ctx: {secret, point:{id,habitat}, ms, mods?:(sp)=>number[] , eventPool?:[species], weather?}
function spawnFor(ctx, n = 5) {
  const { month, hour, day } = jst(ctx.ms);
  const season = seasonOf(month);
  const bucket = `${day}:${Math.floor(hour / BUCKET_HOURS)}`;
  const rand = seededRand(ctx.secret, `${ctx.point.id}|${bucket}`);
  // ★4/★5は広域プール(県・島)から。ポイントに紐づけない → ここでは★1〜3のみ。
  let pool = species.filter((s) => s.rarity <= 3 && s.habitats.includes(ctx.point.habitat) && isActive(s, hour, season));
  const weightOf = (s) => WEIGHT[s.rarity] * clamp((ctx.mods ? ctx.mods(s) : [1]).reduce((a, b) => a * b, 1));
  const slots = ctx.eventPool && ctx.eventPool.length ? n - 1 : n;  // イベント枠は1/5
  const out = [];
  while (out.length < slots && pool.length) {
    const total = pool.reduce((a, s) => a + weightOf(s), 0);
    let r = rand() * total, pick = pool[pool.length - 1];
    for (const s of pool) { r -= weightOf(s); if (r <= 0) { pick = s; break; } }
    out.push(pick); pool = pool.filter((s) => s !== pick);
  }
  if (slots < n) out.push(ctx.eventPool[Math.floor(rand() * ctx.eventPool.length)]);
  return { bucket, season, hour, ids: out.map((s) => s.id) };
}
module.exports = { spawnFor, seededRand, WEIGHT };
