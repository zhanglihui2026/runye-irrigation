/* v1166 真机探针：画多边形分区全流程（playwright + Edge headless）
   A. 未建园区点「画多边形分区」→ 状态栏指路 + #mtnInitSite 闪光
   B. 点「当前地块设为园区」→ 再点「画多边形分区」→ 单分区自动选中、按钮点亮
   C. 在分区内点 3 个点 + Enter 闭合 → zones 变 2 个 */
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

/* 注入一个「在线地图传来的地块」（与 v1164 探针同款 100×100 m） */
await p.evaluate(() => {
  const S = window.RyTerrainUI.state;
  S.plots = [{ id: 'p1', name: '在线地图地块', source: '在线地图',
    poly: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 }] }];
  window.RyTerrainUI.refresh();
});
await p.waitForTimeout(500);

/* A. 未建园区直接点「画多边形分区」 */
await p.click('#mtnPolygonMode');
await p.waitForTimeout(300);
const A = await p.evaluate(() => ({
  status: (document.getElementById('mtnStatus') || {}).textContent,
  initFlash: document.getElementById('mtnInitSite').classList.contains('is-flash'),
  polygonBtnOn: document.getElementById('mtnPolygonMode').classList.contains('on')
}));

/* B. 建立园区 → 再点「画多边形分区」 */
await p.click('#mtnInitSite');
await p.waitForTimeout(600);
const afterInit = await p.evaluate(() => ({
  zones: window.RyTerrainUI.state.mountain.zones.length,
  siteOk: !!window.RyTerrainUI.state.mountain.site,
  selected: window.RyTerrainUI.state.mountain.selectedZoneId
}));
await p.click('#mtnPolygonMode');
await p.waitForTimeout(300);
const B2 = await p.evaluate(() => ({
  status: (document.getElementById('mtnStatus') || {}).textContent,
  polygonBtnOn: document.getElementById('mtnPolygonMode').classList.contains('on'),
  selected: window.RyTerrainUI.state.mountain.selectedZoneId
}));

/* C. 在分区内点 3 个点（分区元素 bbox 内缩点）+ Enter 闭合 */
const pts = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  const at = (fx, fy) => [r.left + r.width * fx, r.top + r.height * fy];
  return [at(0.32, 0.30), at(0.68, 0.30), at(0.50, 0.68)];
});
for (const [x, y] of pts) { await p.mouse.click(x, y); await p.waitForTimeout(250); }
await p.keyboard.press('Enter');
await p.waitForTimeout(800);
const C = await p.evaluate(() => ({
  zones: window.RyTerrainUI.state.mountain.zones.map(z => z.name),
  status: (document.getElementById('mtnStatus') || {}).textContent,
  selected: window.RyTerrainUI.state.mountain.selectedZoneId
}));

await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1166_polygon_result.png' });
console.log(JSON.stringify({ A, afterInit, B2, C, pageerrors: errs }, null, 1));
await B.close();
