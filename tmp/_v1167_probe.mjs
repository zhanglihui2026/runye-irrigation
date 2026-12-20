/* v1167 真机探针：沿地块边线画多边形分区（模拟手抖 ±1~2m 贴边） */
import { chromium } from 'playwright';
const base = 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 200)));

await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!(window.RyTerrainUI && window.RyTerrainUI.state), null, { timeout: 40000 });
await p.waitForTimeout(1200);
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

/* 沿地块角部贴边画：四个点分别贴两条地块边（bbox 分数坐标，故意带手抖偏移） */
const pts = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  const at = (fx, fy) => [r.left + r.width * fx, r.top + r.height * fy];
  return [at(0.02, 0.02), at(0.40, 0.03), at(0.42, 0.40), at(0.03, 0.42)];
});
for (const [x, y] of pts) { await p.mouse.click(x, y); await p.waitForTimeout(250); }
await p.keyboard.press('Enter');
await p.waitForTimeout(800);
const out = await p.evaluate(() => {
  const m = window.RyTerrainUI.state.mountain;
  const site = m.site;
  const onEdge = (v) => Math.abs(v[0] - site.boundary.outer[0][0]) < 3.5 || Math.abs(v[0] - site.boundary.outer[2][0]) < 3.5 ||
    Math.abs(v[1] - site.boundary.outer[0][1]) < 3.5 || Math.abs(v[1] - site.boundary.outer[2][1]) < 3.5;
  return {
    zones: m.zones.map(z => ({ name: z.name, n: z.polygon.outer.length,
      holes: (z.polygon.holes || []).length,
      edgeVerts: z.polygon.outer.filter(onEdge).length })),
    status: document.getElementById('mtnStatus').textContent
  };
});
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1167_edge_hug.png' });
console.log(JSON.stringify({ out, pageerrors: errs }, null, 1));
await B.close();
