'use strict';
/* 出图核对：生成三级施工图 → 关弹窗 → 高倍局部裁切，看阀门/方块是否落在管线上。 */
import { chromium } from 'playwright';
const root = process.env.RY_ROOT || 'C:/Users/AHS/runye-irrigation';
const tag = process.env.RY_TAG || 'after';
const angle = Number(process.env.RY_ANGLE || 3.3);
const CLIP = process.env.RY_CLIP || '620,150,300,300';
const BROWSER = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await BROWSER.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 6 });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) { } });
await p.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(2600);
await p.evaluate(() => {
  const items = Array.from(document.querySelectorAll('a,button,li,span,div'));
  const nav = items.find(n => (n.textContent || '').trim() === '分区与管路' && n.offsetParent !== null);
  if (nav) nav.click();
});
await p.waitForTimeout(1800);
await p.evaluate((angle) => {
  window.measuredPolygon = [{ x: 0, y: 0 }, { x: 526, y: 0 }, { x: 526, y: 535 }, { x: 0, y: 535 }];
  window.measuredArea = 253467;
  window.ppLoadPolygon();
  const setVal = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  setVal('planN', 12); setVal('planTapeLaySide', 100);
  window.calcPlan();
  window.ppSetZoneAngleDeg(angle);
  window.ppRender();
}, angle);
await p.waitForTimeout(900);
await p.evaluate(() => { const b = document.getElementById('ppGenerate'); if (b) b.click(); });
await p.waitForTimeout(2600);
/* 关掉「免费开源灌溉设计工具」弹窗 */
await p.evaluate(() => {
  const cands = Array.from(document.querySelectorAll('div,span,button,a'));
  const x = cands.find(e => (e.textContent || '').trim() === '×' && e.offsetParent !== null);
  if (x) x.click();
  document.querySelectorAll('.modal-backdrop,.modal,[class*=modal]').forEach(e => { if (e.offsetParent && (e.textContent || '').includes('免费开源')) e.style.display = 'none'; });
});
await p.waitForTimeout(600);
await p.evaluate(() => {
  const g = window.__tlPlanGeo;
  if (g && window.RyTlNodes) {
    [0, 3, 6].forEach(i => { const L = g.mainPipes[i]; if (!L) return; let s = 0; for (let j = 0; j + 1 < L.length; j++) s += Math.hypot(L[j + 1].x - L[j].x, L[j + 1].y - L[j].y); window.RyTlNodes.addAt('main-' + i, s * 0.5); });
  }
});
await p.waitForTimeout(900);
await p.screenshot({ path: 'tmp/shot_' + tag + '_page.png' });
const [cx, cy, cw, ch] = CLIP.split(',').map(Number);
await p.screenshot({ path: 'tmp/shot_' + tag + '_zoom.png', clip: { x: cx, y: cy, width: cw, height: ch } });
await ctx.close(); await BROWSER.close();
console.log('saved tmp/shot_' + tag + '_page.png, _zoom.png  clip=' + CLIP);
