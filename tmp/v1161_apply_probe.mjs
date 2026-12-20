/* v1161 应用 → 演示卡切换 · 真机 e2e（主程序 index.html）
   链路（按真实用户顺序，只把「鼠标画总管」换成按主管端点写库，其余全走公开接口）：
     ① 种一块已入库地块（poly/polyLatLng/geo/水源）→ 点「我的地块」的进入 ⇒ currentMapPlotId
     ② 分区与管路：载入同一多边形 → 手绘主管 → 生成施工图
     ③ 用 projectDesignPointForPlot 把主管端点投成经纬度 → 写一条穿过各主管端点的总管入库
     ④ 再生成一次施工图（出图与演示都吃 mapTrunk 口径）→ 回在线地图
     ⑤ whyNot() 过 collect 门 → 点「比选」→ 点「应用推荐」
   目的：验 advice 枚举/排序、apply 写回与回滚，以及 UI 两个按钮的文案。 */
import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const root = 'C:/Users/AHS/runye-irrigation';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 240)));
p.on('dialog', async d => { try { await d.accept(); } catch (e) {} });

const clearAnn = () => p.evaluate(() => {
  document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
  try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {}
});

/* ── 几何约定（设计画布 y 向下；地块库 y 向北）────────────────────────── */
const POLY_CV = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
const REF = { lat: 36.0, lng: 117.0 };

await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 40000 });
await p.waitForTimeout(1200);
await clearAnn();

await p.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('onlineMapSection'); } catch (e) {} });
await p.waitForTimeout(1500);
await clearAnn();

/* ① 种地块（真实地块记录形状：poly 米制 y 北 + polyLatLng + geo + 水源） */
const seeded = await p.evaluate(({ POLY_CV, REF }) => {
  /* ★ 必须是 {refLat, refLng}：p2ll 与 projectDesignPointForPlot 都读这两个字段，
     写成 {lat,lng} 会让反投整段抛「地图坐标基准缺失」，表现为「没有可核验的管路快照」。 */
  window.__runyeGeoBase = { refLat: REF.lat, refLng: REF.lng };
  window.currentPlotId = 'econ-p1';
  const mlat = 6378137 * Math.PI / 180, cosLat = Math.cos(REF.lat * Math.PI / 180);
  const ll = POLY_CV.map(q => [REF.lat + (-q.y) / mlat, REF.lng + q.x / (mlat * cosLat)]);
  const polyM = POLY_CV.map(q => ({ x: q.x, y: -q.y }));
  window.__runyeMapFramePoly = polyM;
  const src = { lat: REF.lat + 110 / mlat, lng: REF.lng - 60 / (mlat * cosLat) };
  const plot = {
    id: 'econ-p1', name: 'E2E 大田', mu: 99, sqm: 66000, source: 'map', ts: Date.now(),
    poly: polyM, polyLatLng: ll, center: { lat: REF.lat + 110 / mlat, lng: REF.lng + 150 / (mlat * cosLat) },
    geo: { refLat: REF.lat, refLng: REF.lng, proj: 'mercatorLocal', ts: Date.now() },
    crs: 'GCJ-02', waterSource: src, mapFramePoly: polyM
  };
  const store = window.RyPlotLibraryStore, snap = store.read();
  const kept = (snap.ok ? snap.plots : []).filter(x => x && String(x.id) !== 'econ-p1' && !String(x.id).startsWith('auto-current:'));
  const res = store.replace(kept.concat([plot]), snap.revision);
  try { window.dispatchEvent(new Event('runye-plots-updated')); } catch (e) {}
  try { if (window.RyMapHost && window.RyMapHost.refresh) window.RyMapHost.refresh(); } catch (e) {}
  return { write: res && res.ok, plots: (store.read().plots || []).map(x => String(x.id)) };
}, { POLY_CV, REF });

await p.waitForTimeout(1200);
await clearAnn();
const clicked = await p.evaluate(() => {
  const b = document.querySelector('.place-go[data-plot-id="econ-p1"]');
  if (b) { b.click(); return true; }
  return false;
});
await p.waitForTimeout(1500);
await clearAnn();
const sel = await p.evaluate(() => ({
  clickedBtn: !!document.querySelector('.place-go[data-plot-id="econ-p1"]'),
  hostPlotId: (() => { try { return window.RyMapHost.currentPlotId(); } catch (e) { return 'err'; } })(),
  trunkState: (() => { try { const t = window.RyMapHost.trunkState();
    return { mode: t.mode, plotId: t.plotId, ownerPlotId: t.ownerPlotId, targetPlotId: t.targetPlotId,
      draftPoints: t.draftPoints, trunkCount: t.trunkCount, schema: t.schema, mainId: t.mainId, trunkIds: t.trunkIds }; }
    catch (e) { return 'err'; } })()
}));

/* ② 分区与管路：载入同一多边形 + 手绘主管 */
await p.evaluate(() => { try { window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
await p.waitForTimeout(1200);
await clearAnn();
await p.evaluate(({ POLY_CV }) => {
  window.measuredPolygon = POLY_CV.map(q => ({ x: q.x, y: q.y }));
  window.measuredArea = 66000;
  try { window.ppLoadPolygon(); } catch (e) {}
}, { POLY_CV });
await p.waitForTimeout(4000);
await clearAnn();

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
  const a = valvePixels[0], c3 = valvePixels[valvePixels.length - 1];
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

/* 生成第一次施工图（拿 dd 主管几何） */
await p.evaluate(() => { const b = document.getElementById('tlGenerateDiagram'); if (b) b.click(); });
await p.waitForTimeout(4500);
await clearAnn();

const ddInfo = await p.evaluate(() => {
  const d = window.tlDiagramData;
  if (!d) return { err: 'no dd' };
  const pick = (arr, i) => {
    const pts = arr[i] || [];
    if (pts.length < 2) return null;
    const s = pts[0], e = pts[pts.length - 1];
    return { i, start: { x: +s.x.toFixed(2), y: +s.y.toFixed(2) }, end: { x: +e.x.toFixed(2), y: +e.y.toFixed(2) }, n: pts.length };
  };
  const mains = (d.mainPipes || []).map((_, i) => pick(d.mainPipes, i)).filter(Boolean);
  return { maintCount: (d.mainPipes || []).length, branchCount: (d.branchPipes || []).length,
    polyN: (d.poly || []).length, mains,
    wp: (() => { try { const w = window.computeThreeLevel(); return { fromFig: !!(w.wp && w.wp.fromFigure), zones: ((w.wp && w.wp.zones) || []).length }; } catch (e) { return 'err'; } })() };
});

/* ③ 主管端点 → 经纬度 → 一条穿过所有端点的总管写入库 */
const trunkWrite = await p.evaluate(({ ddMains }) => {
  const host = window.RyMapHost;
  if (!host || typeof host.projectDesignPointForPlot !== 'function') return { err: 'no projectDesignPointForPlot' };
  const store = window.RyPlotLibraryStore, snap = store.read();
  const ids = (snap.plots || []).map(x => x && String(x.id));
  const dbg = {
    ids, cur: String(window.currentPlotId || ''), world: window.tlDiagramData && window.tlDiagramData.world,
    polyN: (window.tlDiagramData && window.tlDiagramData.poly || []).length,
    geoBase: !!window.__runyeGeoBase, frame: !!window.__runyeMapFramePoly,
    plotLL: (() => { const p0 = (snap.plots || []).filter(x => x && String(x.id) === 'econ-p1')[0]; return p0 ? (p0.polyLatLng || []).length : 'no-plot'; })(),
    sample: null,
    ddPoly: (window.tlDiagramData && window.tlDiagramData.poly || []).slice(0, 4).map(q => ({ x: +q.x.toFixed(1), y: +q.y.toFixed(1) })),
    plotFrame: (() => { const p0 = (snap.plots || []).filter(x => x && String(x.id) === 'econ-p1')[0]; return p0 && p0.mapFramePoly ? p0.mapFramePoly.map(q => ({ x: q.x, y: q.y })) : null; })()
  };
  const pts = [];
  try {
    dbg.fnLen = String(host.projectDesignPointForPlot).length;
    dbg.fnHasFrame = String(host.projectDesignPointForPlot).indexOf('mapFramePoly') >= 0;
    dbg.one = host.projectDesignPointForPlot('econ-p1', { x: 30, y: -110 });
    dbg.oneNum = host.projectDesignPointForPlot('econ-p1', { x: 30.5, y: -110.5 });
  } catch (e) { dbg.fnErr = String(e.message).slice(0, 200); }
  for (const m of ddMains) {
    for (const q of [m.start, m.end]) {
      const ll = host.projectDesignPointForPlot('econ-p1', q);
      /* ★ projectDesignPointForPlot 返回的是 [lat,lng] 数组，不是 {lat,lng}：
         写成 ll.lat 会静默得到 NaN ⇒ JSON 存成 null ⇒ 总管整条被 schema 判废（no-trunk）。 */
      if (ll && isFinite(ll[0]) && isFinite(ll[1])) pts.push({ lat: +ll[0], lng: +ll[1] });
      else if (!dbg.sample) dbg.sample = q;
    }
  }
  if (pts.length < 2) return { err: 'no projected endpoints', dbg };
  const plot = (snap.plots || []).filter(x => x && String(x.id) === 'econ-p1')[0];
  if (!plot) return { err: 'plot gone', dbg };
  const src = plot.waterSource ? [{ lat: plot.waterSource.lat, lng: plot.waterSource.lng }] : [];
  const line = src.concat(pts);
  plot.trunk = {
    schema: 2, source: 'map', coordinateSystem: 'GCJ-02', revision: 1,
    trunks: [{ id: 'T1', main: true, points: line, params: { material: 'PE', dn: 110, designFlow: null } }]
  };
  const res = store.replace(snap.plots, snap.revision);
  try { host.refresh(); } catch (e) {}
  try { window.dispatchEvent(new Event('runye-plots-updated')); } catch (e) {}
  return { write: res && res.ok, writeErr: res && res.error, points: line.length, dbg };
}, { ddMains: (ddInfo.mains || []) });

await p.waitForTimeout(800);
/* 重选地块让 trunkSaved 载入（trunkState 从库读） */
await p.evaluate(() => { const b = document.querySelector('.place-go[data-plot-id="econ-p1"]'); if (b) b.click(); });
await p.waitForTimeout(1200);
await clearAnn();

/* ④ 再生成一次（出图/演示都吃 mapTrunk 口径） */
await p.evaluate(() => { const b = document.getElementById('tlGenerateDiagram'); if (b) b.click(); });
await p.waitForTimeout(4500);
await clearAnn();

const afterTrunk = await p.evaluate(() => {
  try {
    const r = window.computeThreeLevel();
    const t = window.RyMapHost.trunkState();
    const store = window.RyPlotLibraryStore.read();
    const plot = (store.plots || []).filter(x => x && String(x.id) === 'econ-p1')[0];
    const S = window.RyTrunkSchema, G = window.RyTrunkGeo;
    const doc = plot && plot.trunk && S ? S.normalize(plot.trunk) : null;
    let trunkLen = null, trunkLenErr = null;
    try { trunkLen = doc && G ? G.trunkLen(doc.trunks) : null; } catch (e) { trunkLenErr = String(e.message).slice(0, 120); }
    return { trunk: { mode: t.mode, plotId: t.plotId, targetPlotId: t.targetPlotId, trunkCount: t.trunkCount,
        schema: t.schema, mainId: t.mainId },
      rawTrunk: plot && plot.trunk ? { n: (plot.trunk.trunks || []).length, pts: ((plot.trunk.trunks || [])[0] || {}).points ? ((plot.trunk.trunks[0]).points.length) : 0,
        sample: ((plot.trunk.trunks || [])[0] || {}).points || null,
        probe: (() => { try { return window.RyTrunkSchema.normalize({ schema: 2, trunks: [{ id: 'T1', main: true, points: [{ lat: 36, lng: 117 }, { lat: 36.001, lng: 117.001 }], params: { dn: 110 } }] }); } catch (e) { return 'throw ' + e.message; } })() } : null,
      docOk: !!doc, docTrunks: doc ? doc.trunks.length : 0, trunkLen, trunkLenErr,
      schemaApi: { S: typeof window.RyTrunkSchema, norm: !!(S && S.normalize), pick: !!(S && S.pickMainTrunk),
        G: typeof window.RyTrunkGeo, len: !!(G && G.trunkLen), err: (() => { try { return S ? S.normalize(plot.trunk) : 'no S'; } catch (e) { return 'throw ' + e.message; } })() },
      mapTrunkLen: (() => { try { return window.tlMapTrunkLen ? window.tlMapTrunkLen() : 'no fn'; } catch (e) { return 'err ' + e.message; } })(),
      frontLenSrc: r && r.frontLenSrc, frontOd: r && r.frontPipe && r.frontPipe.od,
      wp: { fromFig: !!(r.wp && r.wp.fromFigure), fromRoutes: !!(r.wp && r.wp.fromRoutes), zones: ((r.wp && r.wp.zones) || []).length },
      pumpHead: r && r.pumpHead };
  } catch (e) { return { err: String(e.message).slice(0, 200) }; }
});

/* ⑤ 回在线地图 → 演示门 → 比选 */
await p.evaluate(() => { try { window.ryJumpToSection('onlineMapSection'); } catch (e) {} });
await p.waitForTimeout(1500);
await clearAnn();
await p.evaluate(() => { try { window.RyMapFlowDemo.refresh(); } catch (e) {} });
await p.waitForTimeout(1200);

const whyNot = await p.evaluate(() => {
  try {
    const w = window.RyMapFlowDemo.whyNot();
    return w ? { gate: w.gate, code: w.code, hint: w.hint, counts: w.counts, coverage: w.coverage } : 'no whyNot';
  } catch (e) { return 'err: ' + String(e.message).slice(0, 200); }
});
const diag = await p.evaluate(() => {
  try { const d = window.RyMapFlowDemo.lastDiagnostics(); return d ? { blocked: d.blocked, active: d.active, missing: d.missing } : 'no diag'; }
  catch (e) { return 'err'; }
});

/* 引擎明细（直调，不经 UI）：看 overVelocity 与推荐行的真实字段 */
const detail = await p.evaluate(() => {
  try {
    const w = window.RyMapFlowDemo.whyNot();
    if (!w || w.gate !== 'pass') return { gate: w && w.gate };
    const d = window.RyMapFlowDemo.__lastCollect;
    /* 与演示同一分组口径：whyNot().zones 带每区所在组号，按组号归并 */
    const wz = (w.zones || []);
    const byG = {};
    wz.forEach(z => { const g = z.group == null ? 0 : z.group; (byG[g] = byG[g] || []).push(z.zi); });
    const groups = Object.keys(byG).sort((x, y) => x - y).map(k => byG[k]);
    const a = window.tlEconBalanceAdvice(groups);
    if (!a || !a.ok) return { out: a };
    return { ok: a.ok, rows: (a.rows || []).length, total: a.total, overVelocity: a.overVelocity,
      widened: a.widened, noFeasible: a.noFeasible, cap: a.velocityCap,
      best: a.best && { f: a.best.front, m: a.best.main, b: a.best.branch, vF: a.best.velocityFront,
        vM: a.best.velocityMain, vB: a.best.velocityBranch, mm: a.best.maxFrontMainV, ann: a.best.annual },
      groups, design: a.design, saving: a.saving, savingPct: a.savingPct,
      designRow: a.designRow && { f: a.designRow.front, m: a.designRow.main, b: a.designRow.branch, ann: Math.round(a.designRow.annual), mm: a.designRow.maxFrontMainV },
      designOverVelocity: a.designOverVelocity, designRowAll: a.designRowAll,
      head3: (a.rows || []).slice(0, 3).map(x => ({ f: x.front, m: x.main, b: x.branch, vF: x.velocityFront, vM: x.velocityMain, mm: x.maxFrontMainV, ann: Math.round(x.annual) })),
      mmStats: (() => { const arr = (a.rows || []).map(x => Number(x.maxFrontMainV)); const over = arr.filter(v => v > 2.001).length;
        return { n: arr.length, over, min: Math.min.apply(null, arr), max: Math.max.apply(null, arr), nan: arr.filter(v => !isFinite(v)).length }; })() };
  } catch (e) { return { err: String(e.message).slice(0, 240) }; }
});

/* ── ⑤ [v1161] 应用 → 演示卡必须切换（这是用户报的那条）────────────────────
   验四件事：
     a. 点「当前图面口径」那一行「用」⇒ 回执说「口径无需改动、已重算」，不是失败；
     b. 紧接着点**另一行**「用」⇒ 仍然生效（旧实现应用一次就把 advice 清空，第二次静默失效）；
     c. 每次应用后，演示卡（#mapFlowGroupInfo）的文本必须随之变化（口径/流速/扬程）；
     d. 回滚红线仍在：50/50/50 强应用 → 整笔回滚且口径复原。 */
let probe1 = null, probe2 = null, drawer = null, applySeq = null, rollback = null;

const probeClick = async (waitMs) => {
  await p.evaluate(() => { const b = document.getElementById('mapOdProbeRun'); if (b) b.click(); });
  await p.waitForTimeout(waitMs);
};

const readProbe = async () => p.evaluate(() => {
  const v = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
  const panel = document.getElementById('mapEconDetailPanel');
  return {
    result: ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' '),
    inputs: { front: v('mapOdFront'), main: v('mapOdMain'), branch: v('mapOdBranch') },
    applyDisabled: (document.getElementById('mapOdProbeApply') || {}).disabled,
    hasData: panel ? panel.getAttribute('data-ry-has-data') : null
  };
});

await probeClick(16000);
probe1 = await readProbe();

await p.evaluate(() => {
  document.getElementById('mapOdFront').value = '160,200';
  document.getElementById('mapOdMain').value = '140,160';
  document.getElementById('mapOdBranch').value = '90,110,125,140';
});
await probeClick(22000);
probe2 = await readProbe();

/* 先把演示卡打开（选一个组），让 #mapFlowGroupInfo 有内容 —— 用户看到的就是这张卡 */
const demoOpen = await p.evaluate(() => {
  const chips = [...document.querySelectorAll('#mapDemoChips button, #mapDemoChips [data-g]')];
  if (chips.length) { chips[0].click(); return { clicked: chips.length, kind: 'chip' }; }
  try { if (window.RyMapFlowDemo && window.RyMapFlowDemo.play) { window.RyMapFlowDemo.play(0); return { clicked: 1, kind: 'play' }; } } catch (e) { }
  return { clicked: 0 };
});
await p.waitForTimeout(2500);

/* c. 连续应用两行，每次记录演示卡文本 */
applySeq = await p.evaluate(() => {
  const cardOf = () => {
    const el = document.getElementById('mapFlowGroupInfo');
    if (!el || el.hidden) return null;
    return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 260);
  };
  const receipt = () => ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' ');
  const snap = () => ({
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front,
    pumpHead: (() => { try { return window.computeThreeLevel().pumpHead; } catch (e) { return 'err'; } })()
  });
  const panel = document.getElementById('mapEconDetailPanel');
  if (!panel) return { err: 'no panel' };
  const rows = [...panel.querySelectorAll('[data-od-apply]')];
  if (!rows.length) return { err: 'no rows' };
  const designBtn = panel.querySelector('tr.is-design [data-od-apply]');
  const out = { nRows: rows.length, steps: [] };

  const doApply = (btn, label) => {
    const key = btn.getAttribute('data-od-apply');
    const before = { card: cardOf(), ...snap() };
    btn.click();
    const after = { card: cardOf(), ...snap(), receipt: receipt().slice(0, 180) };
    out.steps.push({ label, key, before, after,
      cardChanged: before.card !== after.card,
      odChanged: before.trunkOd !== after.trunkOd });
  };

  /* a. 先点「当前图面口径」那一行（用户实际点的就是它） */
  if (designBtn) doApply(designBtn, 'current-row');
  else out.steps.push({ label: 'current-row', skipped: 'no is-design row' });

  /* b. 再点一行不同口径（要能连续生效）：先取最大口径那行，再取最小口径那行 */
  const byOd = rows.slice().sort((a, b) => {
    const va = Number(a.getAttribute('data-od-apply').split('/')[0]);
    const vb = Number(b.getAttribute('data-od-apply').split('/')[0]);
    return vb - va;
  });
  const first = byOd[0], last = byOd[byOd.length - 1];
  if (first && first !== designBtn) doApply(first, 'row-max');
  if (last && last !== first) doApply(last, 'row-min');
  return out;
});
await p.waitForTimeout(2500);

/* a2. 用户报障的那条路径：当前口径**已经在图上**，再点一次「应用这组」。
   期望 = 不报失败，而是「口径无需改动；水泵扬程与演示已按它重算」，且演示卡被重画一次。 */
const sameApply = await p.evaluate(() => {
  const cardOf = () => {
    const el = document.getElementById('mapFlowGroupInfo');
    return (!el || el.hidden) ? null : el.textContent.replace(/\s+/g, ' ').trim().slice(0, 160);
  };
  const pumpOf = () => { try { return window.computeThreeLevel().pumpHead; } catch (e) { return 'err'; } };
  const btn = document.getElementById('mapOdProbeApply');
  if (!btn) return { err: 'no apply button' };
  const before = { card: cardOf(), pump: pumpOf(), disabled: btn.disabled };
  btn.click();
  const after = {
    card: cardOf(), pump: pumpOf(), disabled: btn.disabled,
    receipt: ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' ').slice(0, 200)
  };
  /* 再做一次「引擎层 unchanged」：口径已经是这组，changes 必然为空 */
  const w = window.RyMapFlowDemo.whyNot();
  const byG = {};
  (w.zones || []).forEach(z => { const g = z.group == null ? 0 : z.group; (byG[g] = byG[g] || []).push(z.zi); });
  const groups = Object.keys(byG).sort((x, y) => x - y).map(k => byG[k]);
  const adv = window.tlEconBalanceAdvice(groups, { orderBy: 'head' });
  const t = (() => { try { const x = window.tlMapTrunkLen(); return x && x.od; } catch (e) { return 'err'; } })();
  const same = adv && adv.ok ? window.tlApplyEconCombo(adv, { front: t, main: adv.design.main, branch: adv.design.branch }) : null;
  return { before, after, unchangedRes: same && { ok: same.ok, unchanged: same.unchanged, n: (same.changes || []).length, reason: same.reason } };
});

await p.screenshot({ path: root + '/tmp/v1161_apply_demo.png' });

/* d. 回滚红线 */
rollback = await p.evaluate(() => {
  const w = window.RyMapFlowDemo.whyNot();
  if (!w || w.gate !== 'pass') return { gate: w && w.gate };
  const byG = {};
  (w.zones || []).forEach(z => { const g = z.group == null ? 0 : z.group; (byG[g] = byG[g] || []).push(z.zi); });
  const groups = Object.keys(byG).sort((x, y) => x - y).map(k => byG[k]);
  const adv = window.tlEconBalanceAdvice(groups, { orderBy: 'head' });
  if (!adv || !adv.ok) return { err: 'advice not ok', adv };
  const snap = () => ({
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front
  });
  const before = snap();
  const res = window.tlApplyEconCombo(adv, { front: 50, main: 50, branch: 50 });
  const after = snap();
  return { res, before, after, restored: before.trunkOd === after.trunkOd && before.manualFront === after.manualFront };
});

drawer = await p.evaluate(() => {
  const panel = document.getElementById('mapEconDetailPanel');
  const tab = document.querySelector('#onlineMapSection .ry-map-rail-tab[data-ry-rail="econ"]');
  if (panel && panel.hidden && tab) tab.click();
  if (!panel) return { noPanel: true };
  return {
    label: (tab || {}).textContent, hidden: panel.hidden, title: (panel.querySelector('.ep-title') || {}).textContent,
    heads: [...panel.querySelectorAll('.ep-tbl thead th')].map(t => t.textContent),
    nRows: panel.querySelectorAll('.ep-tbl tbody tr').length
  };
});

console.log(JSON.stringify({
  seeded, clicked, sel, valvePixels: valvePixels.length, drawn: drawn.length,
  dd: { maintCount: ddInfo.maintCount, branchCount: ddInfo.branchCount, wp: ddInfo.wp },
  trunkWrite: { write: trunkWrite.write, points: trunkWrite.points },
  whyNot: { gate: (whyNot || {}).gate, code: (whyNot || {}).code },
  probe1, probe2, demoOpen, applySeq, sameApply, rollback, drawer, errs
}, null, 1));
await ctx.close(); await B.close();
