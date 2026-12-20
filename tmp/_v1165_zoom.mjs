/* v1165 特写：手绘主管 vs 主管编辑 两钮放大截图 */
import { chromium } from 'playwright';
const base = 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: 3, serviceWorkers: 'block' });
const p = await ctx.newPage();
await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ryJumpToSection, null, { timeout: 40000 });
await p.waitForTimeout(1500);
await p.evaluate(() => { try { window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
await p.waitForTimeout(3500);
const draw = await p.locator('#ppManualMainBtn').boundingBox();
const edit = await p.locator('#ppMainEditBtn').boundingBox();
if (draw && edit) {
  const x = Math.min(draw.x, edit.x) - 10, y = Math.min(draw.y, edit.y) - 8;
  const w = Math.max(draw.x + draw.width, edit.x + edit.width) - x + 10;
  const h = Math.max(draw.y + draw.height, edit.y + edit.height) - y + 8;
  await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1165_two_btns.png', clip: { x, y, width: w, height: h } });
}
console.log('draw', JSON.stringify(draw), 'edit', JSON.stringify(edit));
await B.close();
