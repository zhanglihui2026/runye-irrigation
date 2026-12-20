/* v1166 调试探针2：真实点击流程 + 钩 splitByRing/validateZone 抓实际参数 */
import { chromium } from 'playwright';
const base = 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', e => console.log('PAGEERR', String(e).slice(0, 200)));
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!(window.RyTerrainUI && window.RyTerrainUI.state), null, { timeout: 40000 });
await p.waitForTimeout(1000);
await p.evaluate(() => {
  const S = window.RyTerrainUI.state;
  S.plots = [{ id: 'p1', name: '在线地图地块', source: '在线地图',
    poly: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }] }];
  window.RyTerrainUI.refresh();
});
await p.waitForTimeout(400);
await p.click('#mtnInitSite');
await p.waitForTimeout(600);
await p.click('#mtnPolygonMode');
await p.waitForTimeout(300);
await p.evaluate(() => {
  const G = window.RyMountainZoneGeometry;
  window.__cap = { split: [], vz: [] };
  const sOrig = G.splitByRing, vOrig = G.validateZone;
  G.splitByRing = function (poly, ring, opt) {
    window.__cap.split.push({ poly: JSON.parse(JSON.stringify(poly)), ring: JSON.parse(JSON.stringify(ring)) });
    return sOrig.call(G, poly, ring, opt);
  };
  G.validateZone = function (z, opt) {
    const r = vOrig.call(G, z, opt);
    window.__cap.vz.push({ name: z.name, ok: r.ok,
      errors: (r.errors || []).map(e => e.code + (e.detail ? ':' + JSON.stringify(e.detail).slice(0, 200) : '')),
      outerLen: z.polygon && z.polygon.outer && z.polygon.outer.length,
      holes: z.polygon && z.polygon.holes && z.polygon.holes.length });
    return r;
  };
});
const pts = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  const at = (fx, fy) => [r.left + r.width * fx, r.top + r.height * fy];
  return [at(0.32, 0.30), at(0.68, 0.30), at(0.50, 0.68)];
});
for (const [x, y] of pts) { await p.mouse.click(x, y); await p.waitForTimeout(250); }
await p.keyboard.press('Enter');
await p.waitForTimeout(800);
const cap = await p.evaluate(() => ({ cap: window.__cap,
  status: document.getElementById('mtnStatus').textContent,
  zones: window.RyTerrainUI.state.mountain.zones.length }));
console.log(JSON.stringify(cap, null, 1));
await B.close();
