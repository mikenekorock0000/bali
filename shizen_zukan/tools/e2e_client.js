const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const base = { lat: 33.59, lon: 130.40 };
const pts = { points: [{ id: 'p_t1', osm: 'x', name: 'テスト公園', kind: 'park', lat: base.lat, lon: base.lon, nightOk: true, habitat: 'city' }] };
fs.writeFileSync(''+require('node:os').tmpdir()+'/e2e_points.json', JSON.stringify(pts));
(async () => {
  const srv = spawn('node', ['server2.js', ''+require('node:os').tmpdir()+'/e2e_points.json'], { env: { ...process.env, PORT: '3198', DB_FILE: ':memory:', SPAWN_SECRET: 'k' }, cwd: process.cwd() });
  await new Promise((r) => setTimeout(r, 1500));
  const b = await chromium.launch(); const ctx = await b.newContext(); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.addInitScript(() => {
    window.__t = 1e12; let cb;
    navigator.geolocation.watchPosition = (f) => { cb = f; return 1; };
    window.__fix = (lat, lon, dtSec, speed = 1.2) => { window.__t += dtSec * 1000; return cb({ coords: { latitude: lat, longitude: lon, accuracy: 10, speed }, timestamp: window.__t }); };
  });
  await pg.goto('http://localhost:3198/'); await pg.click('#go'); await pg.waitForTimeout(500);
  for (const [dlat, dt] of [[0.003, 60], [0.0012, 60], [0.0004, 30], [0.0001, 20]]) { await pg.evaluate(([l, d]) => window.__fix(33.59 + l, 130.40, d), [dlat, dt]); await pg.waitForTimeout(500); }
  await pg.waitForTimeout(1200);
  console.log('near:', await pg.textContent('#near')); console.log('log:', await pg.textContent('#log')); console.log('creatures:', await pg.textContent('#creatures')); console.log('errs', errs);
  await b.close(); srv.kill();
})();
