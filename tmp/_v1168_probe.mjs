/* v1168 真机探针：主线口径——初始无自动喷淋布置；分区出面积；第②步每区显示面积徽标 */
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

/* ── 断言 A：建园区后画布上没有任何喷灌布置元素（初始只是地块+分区） ── */
await p.click('#mtnInitSite');
await p.waitForTimeout(800);
const initCheck = await p.evaluate(() => ({
  spOverlayChecked: document.getElementById('spOverlay').checked,
  spHeads: document.querySelectorAll('.t-sp-head').length,
  spMains: document.querySelectorAll('.t-sp-main').length,
  spLaterals: document.querySelectorAll('.t-sp-lateral').length,
  spCircles: document.querySelectorAll('.t-sp-circle').length,
  zones: document.querySelectorAll('[data-mtn-zone]').length
}));

/* ── 画一个内部多边形分区（不贴边，纯内部三角形）验证分区出面积链路 ── */
await p.click('#mtnPolygonMode');
await p.waitForTimeout(300);
const pts = await p.evaluate(() => {
  const z = document.querySelector('[data-mtn-zone]');
  const r = z.getBoundingClientRect();
  const at = (fx, fy) => [r.left + r.width * fx, r.top + r.height * fy];
  return [at(0.5, 0.5), at(0.8, 0.52), at(0.55, 0.8)];
});
for (const [x, y] of pts) { await p.mouse.click(x, y); await p.waitForTimeout(250); }
await p.keyboard.press('Enter');
await p.waitForTimeout(800);

/* ── 断言 B：真实点击导航切第②步，每区行有面积徽标且为「亩」── */
await p.click('button[data-mtn-goto="2"]');
await p.waitForTimeout(800);
const step2 = await p.evaluate(() => {
  const box = document.getElementById('mtnZoneParamList');
  const card = box && box.closest('[data-mtn-step]');
  const rows = Array.from(box.querySelectorAll('.t-zone-param-row'));
  return {
    cardHidden: card ? card.hidden : null,
    rowCount: rows.length,
    areas: rows.map(r => { const a = r.querySelector('.t-zp-area'); return a ? a.textContent.trim() : null; }),
    sample: rows[0] ? rows[0].querySelector('.t-zp-head').textContent.trim() : '',
    status: document.getElementById('mtnStatus').textContent
  };
});
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1168_zone_first.png' });
console.log(JSON.stringify({ initCheck, step2, pageerrors: errs }, null, 1));
await B.close();
