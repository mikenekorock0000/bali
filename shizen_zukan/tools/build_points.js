'use strict';
// 使い方: node tools/build_points.js <南> <西> <北> <東> <出力.json>   例: 福岡市周辺
// OpenStreetMap(ODbL)から取得。出力は派生データベースなので**リポジトリにコミットしない**(.gitignore済み)。
const fs = require('node:fs');
const { buildPoints } = require('../lib/points');

const [s, w, n, e, outFile] = process.argv.slice(2);
if (!outFile) { console.error('usage: node tools/build_points.js S W N E out.json'); process.exit(1); }
const bbox = [s, w, n, e].map(Number);
if (bbox.some((x) => !Number.isFinite(x)) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) { console.error('bbox が不正です'); process.exit(1); }
const b = bbox.join(',');
const query = `[out:json][timeout:90];(nwr["leisure"="park"](${b});nwr["tourism"="viewpoint"](${b});nwr["place"="square"](${b}););out center tags;`;

(async () => {
  const r = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'shizen-zukan-dev/0.1' }, body: 'data=' + encodeURIComponent(query),
  });
  if (!r.ok) { console.error('Overpass error', r.status, (await r.text()).slice(0, 200)); process.exit(2); }
  const j = await r.json();
  const { points, stats } = buildPoints(j.elements);
  fs.mkdirSync(require('node:path').dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ source: 'OpenStreetMap contributors (ODbL)', bbox, generated: new Date().toISOString().slice(0, 10), points }));
  const areaKm2 = ((bbox[2] - bbox[0]) * 111) * ((bbox[3] - bbox[1]) * 111 * Math.cos((bbox[0] * Math.PI) / 180));
  console.log(JSON.stringify({ ...stats, areaKm2: Math.round(areaKm2), perKm2: +(points.length / areaKm2).toFixed(2), named: points.filter((p) => p.name).length, nightOk: points.filter((p) => p.nightOk).length }, null, 1));
})();
