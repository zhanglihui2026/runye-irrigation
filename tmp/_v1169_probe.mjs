/* v1169 真机探针：Esc 取消 / Backspace 撤点 / 实时面积 / 出界红警示 / 状态栏进度 */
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
const entryMsg = await p.evaluate(() => document.getElementById('mtnStatus').textContent);

/* 画布 bbox 工具 */
const box = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  return { left: r.left, top: r.top, w: r.width, h: r.height };
});
const at = (fx, fy) => [box.left + box.w * fx, box.top + box.h * fy];

/* A. 界外移动：1 点已落，光标移出 → 状态栏出界警告 + 橡皮筋红 */
const [ax, ay] = at(0.3, 0.3);
await p.mouse.click(ax, ay); await p.waitForTimeout(200);
await p.mouse.move(at(1.15, 0.5)[0], at(1.15, 0.5)[1]); await p.waitForTimeout(400);
const outOfBounds = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  badLine: !!document.querySelector('.t-mountain-cut-bad'),
  areaTip: (document.querySelector('.t-mountain-area-tip') || {}).textContent || null
}));

/* B. 移回界内：状态栏实时面积 + 绿橡皮筋 */
await p.mouse.move(at(0.6, 0.6)[0], at(0.6, 0.6)[1]); await p.waitForTimeout(400);
const inBounds = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  okLine: !!document.querySelector('.t-mountain-cut-ok'),
  badLine: !!document.querySelector('.t-mountain-cut-bad'),
  areaTip: (document.querySelector('.t-mountain-area-tip') || {}).textContent || null
}));

/* C. 再点 2 点（共 3 点）→ 光标移动看实时面积 → Backspace 撤掉一个 → 剩 2 点 */
await p.mouse.click(at(0.7, 0.35)[0], at(0.7, 0.35)[1]); await p.waitForTimeout(200);
await p.mouse.click(at(0.5, 0.75)[0], at(0.5, 0.75)[1]); await p.waitForTimeout(200);
await p.mouse.move(at(0.52, 0.55)[0], at(0.52, 0.55)[1]); await p.waitForTimeout(400);
const areaPreview = await p.evaluate(() => ({
  areaTip: (document.querySelector('.t-mountain-area-tip') || {}).textContent || null,
  status: document.getElementById('mtnStatus').textContent
}));
await p.keyboard.press('Backspace'); await p.waitForTimeout(300);
const afterBackspace = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  vertexCount: document.querySelectorAll('.t-mountain-vertex').length
}));

/* D. Esc 取消 → 绘制清空，zones 仍 1 */
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
const afterEsc = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  zones: window.RyTerrainUI.state.mountain.zones.length,
  cutPreview: !!document.querySelector('.t-mountain-cut')
}));

/* E. 重新画完：3 点 + Enter 闭合 → zones 2 */
await p.mouse.click(at(0.5, 0.5)[0], at(0.5, 0.5)[1]); await p.waitForTimeout(200);
await p.mouse.click(at(0.8, 0.52)[0], at(0.8, 0.52)[1]); await p.waitForTimeout(200);
await p.mouse.click(at(0.55, 0.8)[0], at(0.55, 0.8)[1]); await p.waitForTimeout(200);
await p.keyboard.press('Enter'); await p.waitForTimeout(800);
const final = await p.evaluate(() => ({
  status: document.getElementById('mtnStatus').textContent,
  zones: window.RyTerrainUI.state.mountain.zones.map(z => z.name)
}));
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1169_draw_ease.png' });
console.log(JSON.stringify({ entryMsg, outOfBounds, inBounds, areaPreview, afterBackspace, afterEsc, final, pageerrors: errs }, null, 1));
await B.close();
