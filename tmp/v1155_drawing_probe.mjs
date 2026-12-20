import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
const errs = [];
p.on('console', m => { if (m.type() === 'error' && !/entitle|ERR_FAILED/.test(m.text())) errs.push(m.text().slice(0, 160)); });
p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 200)));
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(3200);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(400);
const before = await p.evaluate(() => {
  const ids = ['mtnDrawingPaper', 'mtnDrawingPreview', 'mtnDrawingDxf'];
  const found = {};
  ids.forEach(id => { const el = document.getElementById(id); found[id] = el ? { tag: el.tagName, visible: el.getClientRects().length > 0, disabled: !!el.disabled, text: (el.textContent || '').trim().slice(0, 20) } : null; });
  const mod = window.RyMountainDrawing;
  return { found, moduleType: typeof mod, hasBuild: !!(mod && typeof mod.build === 'function'),
    hasPreview: !!(mod && typeof mod.printHtml === 'function'), hasDxf: !!(mod && typeof mod.dxf === 'function'),
    groupLabels: [].slice.call(document.querySelectorAll('.t-mountain-group')).map(g => g.getAttribute('aria-label')) };
});
await p.evaluate(() => { document.getElementById('mtnDrawingPreview').click(); });
await p.waitForTimeout(600);
const afterPreview = await p.evaluate(() => ({ status: (document.getElementById('mtnStatus') || {}).textContent || null,
  popups: 0 }));
await p.evaluate(() => { document.getElementById('mtnDrawingDxf').click(); });
await p.waitForTimeout(500);
const afterDxf = await p.evaluate(() => ({ status: (document.getElementById('mtnStatus') || {}).textContent || null }));
console.log(JSON.stringify({ before, afterPreview, afterDxf, errs: errs.slice(0, 5) }, null, 1));
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/v1155_drawing_probe.png' });
await ctx.close(); await B.close();
