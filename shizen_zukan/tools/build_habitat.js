'use strict';
// 使い方: node tools/build_habitat.js <points.json> <S> <W> <N> <E>   points.json の各点に habitat を書き足す(ODbL派生。コミットしない)
const fs = require('node:fs');
const { featuresFromOverpass, buildIndex, habitatFor } = require('../lib/habitat');
const [file, s, w, n, e] = process.argv.slice(2);
if (!e) { console.error('usage: node tools/build_habitat.js points.json S W N E'); process.exit(1); }
const S = +s, W = +w, N = +n, E = +e, ROWS = 2, COLS = 2, feats = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchTile(bb) {
  const q = `[out:json][timeout:120];(way["natural"~"^(coastline|water|wood|beach|cliff|grassland|ridge)$"](${bb});way["waterway"~"^(river|stream|canal|riverbank)$"](${bb});way["landuse"~"^(forest|farmland|meadow|orchard|grass)$"](${bb});node["natural"="peak"](${bb}););out geom;`;
  for (let t = 0; t < 4; t++) {
    try {
      const r = await fetch(process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'shizen-zukan-dev/0.1' }, body: 'data=' + encodeURIComponent(q) });
      if (r.ok) return (await r.json()).elements;
      console.error('tile', bb, 'status', r.status);
    } catch (err) { console.error('tile', bb, err.cause ? err.cause.code : err.message); }
    await sleep(15000 * (t + 1));
  }
  throw new Error('tile failed: ' + bb);
}
const CACHE = file.replace(/\.json$/, '.features.json');
(async () => {
  if (fs.existsSync(CACHE)) feats.push(...JSON.parse(fs.readFileSync(CACHE, 'utf8')));
  else {
  for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
    const bb = [S + ((N - S) * i) / ROWS, W + ((E - W) * j) / COLS, S + ((N - S) * (i + 1)) / ROWS, W + ((E - W) * (j + 1)) / COLS].map((x) => x.toFixed(4)).join(',');
    feats.push(...featuresFromOverpass(await fetchTile(bb)));
  }
  fs.writeFileSync(CACHE, JSON.stringify(feats));
  }
  const index = buildIndex(feats);
  const data = JSON.parse(fs.readFileSync(file, 'utf8')); const count = {};
  for (const p of data.points) { p.habitat = habitatFor(p.lat, p.lon, index); count[p.habitat] = (count[p.habitat] || 0) + 1; }
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(JSON.stringify({ features: feats.length, count }));
})();
