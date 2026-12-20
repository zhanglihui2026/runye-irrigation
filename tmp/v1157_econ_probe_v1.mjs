/* v1157 管径经济比选 · 真机 e2e（主程序 index.html）
   链路：在线地图（轮灌演示同源）→ 三档管径组合 → 年均总成本排序 → 应用推荐。
   步骤：建地块 + 自动分区 → 手绘一条主管 → 生成施工图 → 切在线地图 → 点「比选」→ 点「应用推荐」。 */
import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const root = 'C:/Users/AHS/runye-irrigation';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 240)));
p.on('dialog', async d => { try { await d.accept(); } catch (e) {} });

const clearAnn = () => p.evaluate(() => {
  document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
  try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {}
});

await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 40000 });
await p.waitForTimeout(1200);
await clearAnn();

await p.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
await p.waitForTimeout(1200);
await p.evaluate(() => {
  window.__runyeGeoBase = { refLat: 36.0, refLng: 117.0 };
  window.currentPlotId = 'econ-p1';
  window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
  window.measuredArea = 66000;
  try { window.ppLoadPolygon(); } catch (e) {}
});
await p.waitForTimeout(4500);
await clearAnn();

/* 阀门像素聚类 → 找可落点（同 v1140 探针口径：红点聚类） */
const valvePixels = await p.evaluate(() => {
  const cv = document.getElementById('ppCanvas');
  if (!cv) return [];
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const pts = [];
  for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) {
    const i = (y * cv.width + x) * 4;
    if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) pts.push([x, y]);
  }
  const clusters = [];
  pts.forEach(q => {
    let hit = null;
    for (const c of clusters) if (Math.hypot(c.cx - q[0], c.cy - q[1]) < 16) { hit = c; break; }
    if (hit) { hit.n++; hit.cx = (hit.cx * (hit.n - 1) + q[0]) / hit.n; hit.cy = (hit.cy * (hit.n - 1) + q[1]) / hit.n; }
    else clusters.push({ cx: q[0], cy: q[1], n: 1 });
  });
  return clusters.filter(c => c.n >= 4).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy) }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
});

const box = await p.locator('#ppCanvas').boundingBox();
const drawn = [];
if (valvePixels.length >= 3) {
  const a = valvePixels[0], b2 = valvePixels[Math.floor(valvePixels.length / 2)], c3 = valvePixels[valvePixels.length - 1];
  await p.evaluate(() => { const btn = document.getElementById('ppManualMainBtn'); if (btn) btn.click(); });
  await p.waitForTimeout(300);
  for (const q of [a, { x: (a.x + c3.x) / 2, y: (a.y + c3.y) / 2 }, c3]) {
    await clearAnn();
    await p.mouse.click(box.x + q.x, box.y + q.y);
    await p.waitForTimeout(260);
    drawn.push(q);
  }
  await p.keyboard.press('Enter');
  await p.waitForTimeout(900);
}
await clearAnn();

/* 生成施工图 → 切在线地图 → 刷新演示条 */
await p.evaluate(() => { const b = document.getElementById('tlGenerateDiagram'); if (b) b.click(); });
await p.waitForTimeout(4500);
await clearAnn();
await p.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('onlineMapSection'); } catch (e) {} });
await p.waitForTimeout(1500);
await clearAnn();
/* ★ collect() 的第一道门是 currentMapPlotId（闭包变量），只有「在地图上选中地块」才赋值。
   真实路径 = 点地块列表里的「进入」(.place-go)。探针必须走它，不能只写 window.currentPlotId。 */
const selectPlot = await p.evaluate(() => {
  const lib = window.RyPlotLibraryStore && window.RyPlotLibraryStore.read();
  const ids = lib && lib.ok ? (lib.plots || []).map(x => String(x.id)) : [];
  const btns = [...document.querySelectorAll('#myPlotList .place-go')].map(b => b.getAttribute('data-plot-id'));
  const want = ids.includes('econ-p1') ? 'econ-p1' : (btns[0] || null);
  let clicked = false;
  if (want) {
    try { window.dispatchEvent(new Event('runye-plots-updated')); } catch (e) {}
    const b = document.querySelector('.place-go[data-plot-id="' + want + '"]');
    if (b) { b.click(); clicked = true; }
  }
  return { ids, btns, want, clicked };
});
await p.waitForTimeout(1500);
await clearAnn();
const afterSelect = await p.evaluate(() => ({
  hostPlotId: (() => { try { return window.RyMapHost.currentPlotId(); } catch (e) { return 'err'; } })(),
  winPlotId: window.currentPlotId
}));
await p.evaluate(() => { try { if (window.RyMapFlowDemo && window.RyMapFlowDemo.refresh) window.RyMapFlowDemo.refresh(); } catch (e) {} });
await p.waitForTimeout(1200);

const boot = await p.evaluate(() => {
  const bar = document.getElementById('mapDemoBar');
  const run = document.getElementById('mapEconRun');
  return {
    hasEB: !!(window.RyEconBalance && window.RyEconBalance.combos),
    hasAdvice: typeof window.tlEconBalanceAdvice === 'function',
    hasApply: typeof window.tlApplyEconCombo === 'function',
    barDisplay: bar ? bar.style.display : null,
    runExists: !!run,
    applyDisabled: (document.getElementById('mapEconApply') || {}).disabled,
    diagram: !!(window.tlDiagramData),
    manualCals: JSON.stringify(window.tlManualCals || null),
    trunkSaved: (() => { try { return !!(window.RyMapHost && window.RyMapHost.trunkState && window.RyMapHost.trunkState().items); } catch (e) { return 'err'; } })(),
    result: (document.getElementById('mapEconResult') || {}).textContent
  };
});

/* collect() 为什么空？whyNot() 是模块自己给的人话出口 */
const whyNot = await p.evaluate(() => {
  try {
    const w = window.RyMapFlowDemo && window.RyMapFlowDemo.whyNot();
    return w ? { gate: w.gate, code: w.code, hint: w.hint, counts: w.counts, coverage: w.coverage, broken: w.brokenGroups } : 'no whyNot';
  } catch (e) { return 'err: ' + String(e.message).slice(0, 200); }
});
const diag = await p.evaluate(() => {
  try {
    const g = window.RyMapFlowDemo && window.RyMapFlowDemo.debugGraph && window.RyMapFlowDemo.__lastGraph;
    const d = window.RyMapFlowDemo && window.RyMapFlowDemo.lastDiagnostics();
    return d ? { blocked: d.blocked, active: d.active, missing: d.missing, zones: (d.zones || []).slice(0, 12) } : 'no diag';
  } catch (e) { return 'err: ' + String(e.message).slice(0, 200); }
});

/* 直接调引擎（比等 UI 状态机可靠）：先看 advice 返回什么 */
const direct = await p.evaluate(() => {
  try {
    const t0 = performance.now();
    const res = window.tlEconBalanceAdvice([/* 空 = 用演示 groups？不传就报错，这里显式构造 */]);
    return { call: 'empty', ms: Math.round(performance.now() - t0), out: res };
  } catch (e) { return { err: String(e.message).slice(0, 200) }; }
});

/* 用真实图面数据（computeThreeLevel）构造一个「全区一组」，验引擎本体：
   tlMapGroupHydraulicsOf 吃的是 r.wp.zones，与地图演示同源，不需要地图快照。 */
const engineReal = await p.evaluate(() => {
  try {
    const r = window.computeThreeLevel ? window.computeThreeLevel() : null;
    if (!r) return { err: 'no computeThreeLevel' };
    const n = (r.zoneAreas || []).length;
    const wp = (r.wp && r.wp.zones) || [];
    const base = { zones: n, wpZones: wp.length, fromRoutes: !!(r.wp && r.wp.fromRoutes),
      fromFigure: !!(r.wp && r.wp.fromFigure), frontOd: r.frontPipe && r.frontPipe.od,
      mainOd: r.mainPipe && r.mainPipe.od, branchOd: r.branchPipe && r.branchPipe.od,
      pumpHead: r.pumpHead, efficiency: r.efficiency };
    if (!n) return { base, err: 'no zones' };
    const groups = [Array.from({ length: n }, (_, i) => i)];
    const t0 = performance.now();
    const a = window.tlEconBalanceAdvice(groups);
    const ms = Math.round(performance.now() - t0);
    if (!a || !a.ok) return { base, ms, out: a };
    return { base, ms, ok: a.ok, design: a.design, best: a.best, designRow: a.designRow,
      saving: a.saving, savingPct: a.savingPct, total: a.total, skipped: a.skipped,
      rowCount: (a.rows || []).length, top3: (a.rows || []).slice(0, 3).map(x => ({
        f: x.front, m: x.main, b: x.branch, head: +x.head.toFixed(2), kw: +x.kw.toFixed(2),
        mat: Math.round(x.materialCost), ann: Math.round(x.annual) })),
      perZone: (a.perZone || []).length, broken: a.broken, tierLen: a.tierLen, pipeLen: a.pipeLen };
  } catch (e) { return { err: String(e.message).slice(0, 300) }; }
});

/* 点界面上的「比选」 */
let runClick = null;
if (boot.runExists) {
  await p.evaluate(() => { document.getElementById('mapEconRun').click(); });
  await p.waitForTimeout(6000);
  runClick = await p.evaluate(() => ({
    result: (document.getElementById('mapEconResult') || {}).textContent,
    applyDisabled: (document.getElementById('mapEconApply') || {}).disabled
  }));
  await p.evaluate(() => { const b = document.getElementById('mapEconApply'); if (b && !b.disabled) b.click(); });
  await p.waitForTimeout(2500);
}
const applied = await p.evaluate(() => ({
  result: (document.getElementById('mapEconResult') || {}).textContent,
  manualCals: JSON.stringify(window.tlManualCals || null)
}));

await p.screenshot({ path: root + '/tmp/v1157_econ_panel.png', fullPage: false });
console.log(JSON.stringify({ valvePixels: valvePixels.length, drawn: drawn.length, selectPlot, afterSelect, boot, whyNot, diag, direct, engineReal, runClick, applied, errs }, null, 1));
await ctx.close(); await B.close();
