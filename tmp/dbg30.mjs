'use strict';
/* 诊断 30°：为什么一根管都没有 */
import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
const logs = [];
p.on('console', m => logs.push(m.type() + ': ' + m.text().slice(0, 200)));
p.on('pageerror', e => logs.push('pageerror: ' + e.message.slice(0, 200)));
p.on('dialog', async d => { logs.push('dialog: ' + d.message().slice(0, 200)); try { await d.dismiss(); } catch (e) { } });
await p.goto('file:///C:/Users/AHS/runye-irrigation/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(2600);
await p.evaluate(() => {
  const items = Array.from(document.querySelectorAll('a,button,li,span,div'));
  const nav = items.find(n => (n.textContent || '').trim() === '分区与管路' && n.offsetParent !== null);
  if (nav) nav.click();
});
await p.waitForTimeout(1800);
await p.evaluate(() => {
  window.measuredPolygon = [{ x: 0, y: 0 }, { x: 384, y: 0 }, { x: 384, y: 502 }, { x: 0, y: 502 }];
  window.measuredArea = 384 * 502;
  window.ppLoadPolygon();
  const setVal = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const mode = document.getElementById('planZoneMode'); if (mode) { mode.value = 'manual'; mode.dispatchEvent(new Event('change', { bubbles: true })); }
  setVal('planZoneMuManual', 17); setVal('planTapeLaySide', 100);
  window.calcPlan();
  window.ppSetZoneAngleDeg(30);
  window.ppRender();
});
await p.waitForTimeout(800);
const pre = await p.evaluate(() => {
  const c = window.RunyeBridge.getZoneCuts();
  return c ? { cols: c.cols, rows: c.rows, gd: [c.bounds.minX, c.bounds.minY, c.bounds.maxX, c.bounds.maxY].map(v => +v.toFixed(1)), angle: c.frame && c.frame.angle } : null;
});
await p.evaluate(() => { const btn = document.getElementById('ppGenerate'); if (btn) btn.click(); });
await p.waitForTimeout(2500);
const post = await p.evaluate(() => {
  const dd = window.tlDiagramData || {};
  const c = window.RunyeBridge.getZoneCuts();
  return {
    nM: (dd.mainPipes || []).length, nB: (dd.branchPipes || []).length, nV: (dd.valves || []).length,
    cuts: c ? { cols: c.cols, rows: c.rows } : null,
    stateM: (window.RunyeBridge.state.mainPipes || []).length,
    stateB: (window.RunyeBridge.state.branchPipes || []).length,
    toast: (document.getElementById('atToast') || {}).textContent || '',
    diagramMsg: (document.getElementById('tlDiagramContent') || {}).textContent ? String((document.getElementById('tlDiagramContent') || {}).textContent).slice(0, 200) : ''
  };
});
console.log('生成前 cuts = ' + JSON.stringify(pre));
console.log('生成后 = ' + JSON.stringify(post));
console.log('--- logs ---\n' + logs.filter(l => !/CORS|ERR_FAILED|signInAnonymously|ServiceWorker|tcloudbase/.test(l)).slice(0, 20).join('\n'));
await b.close();
