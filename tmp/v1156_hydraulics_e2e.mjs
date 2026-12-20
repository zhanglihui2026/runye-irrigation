/* v1156 水力接线 · 真机 e2e：
   ① 种一份「C 自带八区样本」的草稿（已补方案外壳），验证参数卡回显；
   ② 未勾「已核实」就校核 → 必须只报缺项、需压头「未知」、不出工程图；
   ③ 勾选后再校核 → hydraulics-verified + 出图变工程图（不再带「水力未校核」）；
   ④ 改一次方案（分区轮灌组）抬 revision → 面板标「已过期」且出图退回示意图。 */
import { chromium } from 'playwright';
import fs from 'fs';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const root = 'C:/Users/AHS/runye-irrigation';
const PLOT = 'c-plot';

function slice(order) {
  const src = fs.readFileSync(root + '/tests/mountain_network_hydraulics.test.cjs', 'utf8');
  const at = src.indexOf('function sample()');
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return new Function(src.slice(at, j + 1) + '; return sample();')(); }
  }
  throw new Error('sample 不闭合');
}
const plan = slice();
/* 补方案外壳（D 要 site/frame/basemap；C 要 frame/basemap 的校准证据） */
plan.schema = 'runye-mountain-plan'; plan.version = '0.1';
plan.projectId = 'c-project'; plan.plotId = PLOT; plan.status = 'geometry-valid';
plan.frame = { id: 'f', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 37000000, 2100000], engineeringEligible: true };
plan.basemap = { kind: 'none', sourceId: null, crs: null, calibration: { status: 'calibrated', rmsMeters: 0, maxMeters: 0 } };
plan.site = { boundary: { outer: [[-50, -20], [330, -20], [330, 230], [-50, 230]], holes: [] }, features: [] };
plan.drawing = { annotations: [], visibleLayers: [] };
plan.zones.forEach(z => { z.status = 'geometry-valid'; });
const draft = JSON.parse(JSON.stringify(plan));
delete draft.schema; delete draft.version; delete draft.status;
draft.draftOf = 'runye-mountain-plan/v0.1'; draft.boundPlotId = PLOT;
/* 故意不给 confirmed：先验「未核实只能报缺项」，再勾选走成功路径 */
delete draft.operation.agronomy.confirmed;

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 240)));
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.evaluate((d) => { localStorage.setItem('runye_terrain_module_v1:mountain:unbound', JSON.stringify(d)); }, draft);
await p.reload({ waitUntil: 'load' });
await p.waitForTimeout(3000);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(300);

const boot = await p.evaluate(() => ({
  hasC: !!(window.RyMountainNetworkHydraulics && window.RyMountainNetworkHydraulics.analyze),
  hasD: !!window.RyMountainDrawing,
  inputs: ['mtnPlantDensity', 'mtnEmittersPerPlant', 'mtnPipeSeries', 'mtnSdr', 'mtnHazenC', 'mtnMaxVelocity',
    'mtnSafetyFactor', 'mtnSourceElevation', 'mtnSegmentLocalLoss', 'mtnEmitterFlow', 'mtnTargetVelocity', 'mtnOutletPressureHead']
    .reduce((o, id) => { const el = document.getElementById(id); o[id] = el ? el.value : null; return o; }, {}),
  checked: !!(document.getElementById('mtnAgronomyConfirm') || {}).checked,
  summary: (document.getElementById('mtnHydraulicSummary') || {}).textContent
}));

/* ② 未勾「已核实」→ 必须只报缺项 */
await p.click('#mtnHydraulicVerify');
await p.waitForTimeout(600);
const withoutConfirm = await p.evaluate(() => ({
  status: (document.getElementById('mtnStatus') || {}).textContent,
  summary: (document.getElementById('mtnHydraulicSummary') || {}).textContent
}));

/* ③ 勾选「已核实」→ 再校核 */
await p.check('#mtnAgronomyConfirm');
await p.click('#mtnHydraulicVerify');
await p.waitForTimeout(800);
const verified = await p.evaluate(() => ({
  status: (document.getElementById('mtnStatus') || {}).textContent,
  summary: (document.getElementById('mtnHydraulicSummary') || {}).textContent,
  revision: (window.RyTerrainData && window.RyTerrainData.loadMountainDraft(null) || {}).revision
}));

/* 出图：已校核 ⇒ 工程图（不带「水力未校核」） */
const popup1Promise = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
await p.evaluate(() => { document.getElementById('mtnDrawingPaper').value = 'A3'; document.getElementById('mtnDrawingPreview').click(); });
const popup1 = await popup1Promise;
let eng = null;
if (popup1) {
  await popup1.waitForTimeout(900);
  eng = await popup1.evaluate(() => {
    const html = document.documentElement.outerHTML;
    return { unverified: html.indexOf('水力未校核') >= 0, schematic: html.indexOf('规划示意图') >= 0,
      hasPipe: /建Φ/.test(html) || html.indexOf('Ø') >= 0, pageSize: (html.match(/@page\{size:([^}]*)\}/) || [])[1] || null, len: html.length };
  });
  await popup1.screenshot({ path: root + '/tmp/v1156_engineering_A3.png', fullPage: true }).catch(() => {});
  await popup1.close();
}

/* 已校核状态下的 DXF：必须带管径标注（工程图而不是示意图） */
const dlPromise = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
await p.evaluate(() => { document.getElementById('mtnDrawingPaper').value = 'A1'; document.getElementById('mtnDrawingDxf').click(); });
const dl = await dlPromise;
let dxf = null;
if (dl) {
  const file = root + '/tmp/v1156_export_' + dl.suggestedFilename();
  await dl.saveAs(file);
  const text = fs.readFileSync(file, 'utf8');
  dxf = { name: dl.suggestedFilename(), bytes: text.length, ac1018: text.indexOf('AC1018') >= 0,
    insunits: /\$INSUNITS\s*\n\s*70\s*\n\s*6/.test(text),
    lines: (text.match(/\nLWPOLYLINE\n/g) || []).length, texts: (text.match(/\nTEXT\n/g) || []).length,
    hasDiameter: text.indexOf('\\U+03A6') >= 0 || /\u00d8|Φ/.test(text) };
}

/* ④ 改一次方案（把选中分区换组）→ 结果应过期 */
const mutate = await p.evaluate(() => {
  /* 撤销一次（两次校核都会入撤销栈）⇒ 方案修订 +1，已校核结果必须立刻标过期 */
  const undo = document.getElementById('mtnUndo');
  if (!undo || undo.disabled) return 'undisabled';
  undo.click();
  return 'clicked';
});
await p.waitForTimeout(700);
const stale = await p.evaluate(() => ({
  status: (document.getElementById('mtnStatus') || {}).textContent,
  summary: (document.getElementById('mtnHydraulicSummary') || {}).textContent,
  revision: (window.RyTerrainData && window.RyTerrainData.loadMountainDraft(null) || {}).revision
}));

const popup2Promise = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
await p.evaluate(() => { document.getElementById('mtnDrawingPreview').click(); });
const popup2 = await popup2Promise;
let schematic = null;
if (popup2) {
  await popup2.waitForTimeout(900);
  schematic = await popup2.evaluate(() => {
    const html = document.documentElement.outerHTML;
    return { unverified: html.indexOf('水力未校核') >= 0, schematic: html.indexOf('规划示意图') >= 0, len: html.length };
  });
  await popup2.close();
}

await p.screenshot({ path: root + '/tmp/v1156_hydraulics_panel.png', fullPage: false });
console.log(JSON.stringify({ boot, withoutConfirm, verified, eng, dxf, mutate, stale, schematic, errs }, null, 1));
await ctx.close(); await B.close();
