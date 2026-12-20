/* v1166 调试探针：直接调 splitByRing + validateZone 看错误码 */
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
const out = await p.evaluate(() => {
  const m = window.RyTerrainUI.state.mountain;
  const G = window.RyMountainZoneGeometry || window.MountainZoneGeometry;
  const target = m.zones[0];
  const ring = [[32, 30], [68, 30], [50, 68]];
  const r = G && G.splitByRing ? G.splitByRing(target.polygon, ring, {}) : null;
  const rest = r && r.ok ? r.pieces[0] : null;
  const tri = r && r.ok ? r.pieces[1] : null;
  const mk = (piece) => ({ id: 'tmp', name: 'tmp', polygon: { outer: piece.outer, holes: piece.holes || [] },
    targetAreaM2: null, locked: false, valveId: null, status: 'geometry-valid' });
  const vRest = rest ? (G.validateZone(mk(rest), { site: m.site, others: [mk(tri)] })) : null;
  const vTri = tri ? (G.validateZone(mk(tri), { site: m.site, others: [mk(rest)] })) : null;
  return {
    hasG: !!G, GName: G && G.name,
    splitOk: !!(r && r.ok),
    splitErrors: r && r.errors || null,
    restArea: rest && rest.areaM2, triArea: tri && tri.areaM2,
    restHoles: rest ? (rest.holes || []).length : null,
    vRest: vRest && { ok: vRest.ok, errors: (vRest.errors || []).map(e => e.code + (e.detail ? ':' + JSON.stringify(e.detail).slice(0, 120) : '')) },
    vTri: vTri && { ok: vTri.ok, errors: (vTri.errors || []).map(e => e.code + (e.detail ? ':' + JSON.stringify(e.detail).slice(0, 120) : '')) }
  };
});
console.log(JSON.stringify(out, null, 1));
await B.close();
