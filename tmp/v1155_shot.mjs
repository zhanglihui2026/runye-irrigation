/* v1155 出图接线 · 成功路径 e2e：
   往 localStorage 种一份「已就绪」草稿（八区 + 已校准底图 + geometry-valid），
   点「出图预览」抓新窗口 HTML、点「导出 DXF」抓下载文件，两条链路都验到真实产物。 */
import { chromium } from 'playwright';
import fs from 'fs';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const root = 'C:/Users/AHS/runye-irrigation';

/* 用模块测试的夹具造草稿（分区状态改 geometry-valid 才够 planReadiness 门槛） */
const srcText = fs.readFileSync(root + '/tests/mountain_drawing.test.cjs', 'utf8');
const at = srcText.indexOf('function fixture()');
let i = srcText.indexOf('{', at), depth = 0, body = null;
for (let j = i; j < srcText.length; j++) {
  if (srcText[j] === '{') depth++;
  else if (srcText[j] === '}') { depth--; if (!depth) { body = srcText.slice(at, j + 1); break; } }
}
const plan = new Function(body + '; return fixture();')();
const draft = JSON.parse(JSON.stringify(plan));
delete draft.schema; delete draft.version; delete draft.status;
draft.zones.forEach(z => { z.status = 'geometry-valid'; });
draft.boundPlotId = 'drawing-plot';
draft.draftOf = 'runye-mountain-plan/v0.1';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
await p.addInitScript(() => { window.currentPlotId = 'drawing-plot'; });
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.evaluate((d) => { localStorage.setItem('runye_terrain_module_v1:mountain:drawing-plot', JSON.stringify(d)); }, draft);
await p.reload({ waitUntil: 'load' });
await p.waitForTimeout(3000);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(400);

const ready = await p.evaluate(() => {
  const A = window.RyMountainPlanAssembly;
  const m = window.RyMountainPlanAssembly && A.planReadiness ? null : null;
  return { hasAssembly: !!A };
});

/* 出图预览 → 新窗口 */
const popupPromise = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
await p.evaluate(() => { document.getElementById('mtnDrawingPaper').value = 'A3'; document.getElementById('mtnDrawingPreview').click(); });
const popup = await popupPromise;
let preview = null;
if (popup) { await popup.screenshot({ path: root + '/tmp/v1155_drawing_A3.png', fullPage: true });
  await popup.waitForTimeout(900);
  preview = await popup.evaluate(() => {
    const svg = document.querySelector('svg');
    const html = document.documentElement.outerHTML;
    return { hasSvg: !!svg, svgW: svg ? Math.round(svg.getBoundingClientRect().width) : null,
      title: document.title, unverified: html.indexOf('水力未校核') >= 0,
      pageSize: (html.match(/@page\{size:([^}]*)\}/) || [])[1] || null,
      textLen: html.length };
  });
}
const statusAfterPreview = await p.evaluate(() => (document.getElementById('mtnStatus') || {}).textContent);

/* 导出 DXF → 下载 */
const dlPromise = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
await p.evaluate(() => { document.getElementById('mtnDrawingPaper').value = 'A1'; document.getElementById('mtnDrawingDxf').click(); });
const dl = await dlPromise;
let dxf = null;
if (dl) {
  const file = root + '/tmp/v1155_sample_' + dl.suggestedFilename();
  await dl.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  dxf = { name: dl.suggestedFilename(), bytes: text.length, head: text.slice(0, 30).replace(/\n/g, '|'),
    ac1018: text.indexOf('AC1018') >= 0, insunits: /\$INSUNITS\s*\n\s*70\s*\n\s*6/.test(text),
    entities: (text.match(/\nLWPOLYLINE\n/g) || []).length, texts: (text.match(/\nTEXT\n/g) || []).length };
}
const statusAfterDxf = await p.evaluate(() => (document.getElementById('mtnStatus') || {}).textContent);
console.log(JSON.stringify({ ready, preview, statusAfterPreview, dxf, statusAfterDxf, errs }, null, 1));
await ctx.close(); await B.close();
