/* v1170 真机探针：折线切分按住拖画 → 拖画中状态栏实时提示 → 松开提交 → zones 2 */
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
/* 单分区自动选中（v1166），直接进折线模式 */
await p.click('#mtnSplitMode');
await p.waitForTimeout(300);

const box = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  return { left: r.left, top: r.top, w: r.width, h: r.height };
});
const at = (fx, fy) => [box.left + box.w * fx, box.top + box.h * fy];

/* 按住左键从分区左边界外（SVG 空白区）拖到右边界外（两端穿出），拖画中读状态栏 */
await p.mouse.move(at(-0.15, 0.5)[0], at(-0.15, 0.5)[1]);
await p.mouse.down();
await p.mouse.move(at(0.2, 0.52)[0], at(0.2, 0.52)[1], { steps: 8 });
await p.waitForTimeout(150);
const duringDrag = await p.evaluate(() => document.getElementById('mtnStatus').textContent);
await p.mouse.move(at(0.6, 0.56)[0], at(0.6, 0.56)[1], { steps: 8 });
await p.mouse.move(at(1.15, 0.6)[0], at(1.15, 0.6)[1], { steps: 8 });
await p.waitForTimeout(150);
const duringDrag2 = await p.evaluate(() => document.getElementById('mtnStatus').textContent);
await p.mouse.up();
await p.waitForTimeout(800);
const after = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  zones: window.RyTerrainUI.state.mountain.zones.map(z => z.name)
}));
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1170_cut_hint.png' });
console.log(JSON.stringify({ duringDrag, duringDrag2, after, pageerrors: errs }, null, 1));
await B.close();
