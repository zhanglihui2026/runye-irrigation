#!/usr/bin/env node
/* 探针：同一份状态分别跑「布管内核」和「分区框内核算」，量两者到底差多少米。
 * 目的：回答「管线本身生成的位置是不是就不对」。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod', 'plot-editor.js'), 'utf8');
const zg = require(path.join(ROOT, 'mod', 'zone-geometry.js'));

function src(name) {
  const start = pe.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  for (let end = pe.indexOf('}', start); end >= 0; end = pe.indexOf('}', end + 1)) {
    const text = pe.slice(start, end + 1);
    try { new vm.Script(text); return text; } catch (e) { }
  }
  throw new Error('unbalanced ' + name);
}

const NEED = ['ppZoneAngle', 'ppGetBounds', 'ppGridFrame', 'ppGetPlanDims', 'ppGetZoneLayout',
  'ppSplitLength', 'ppCutSig', 'ppResetCutSnap', 'ppApplyCutSnap', 'ppGetZoneCutSignature',
  'ppGetZoneCuts', 'ppClipSegsToPlot', 'ppClipPolylineToRing', 'ppRingIn', 'ppOnRingEdge',
  'ppSegXt', 'ppPolyCentroid', 'ppClipPolyToRect', 'ppPolyArea', 'ppPointInPlot', 'ppBuildAutoPipes'];

function build(cfg) {
  const inputs = {
    planN: { value: String(cfg.planN || 12) },
    planA: { textContent: String(cfg.A) },
    planB: { textContent: String(cfg.B) },
    planTapeLaySide: { value: '100' }
  };
  const win = {
    addEventListener() { }, RyZoneGeometry: zg,
    runyePlanDims: { A: cfg.A, B: cfg.B },
    atPointInPolygon: null
  };
  const doc = { getElementById: id => inputs[id] || null, querySelector: () => null, querySelectorAll: () => [], addEventListener() { } };
  const box = { window: win, document: doc, console, Math, JSON, Object, Array, Number, String, isFinite, parseFloat, parseInt, Infinity, NaN, Set };
  win.document = doc;
  vm.createContext(box);
  box.MAX_MANUAL_ZONE_COUNT = 500;
  box.atPointInPolygon = function (p, ring) {
    if (!ring || ring.length < 3) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].x, yi = ring[i].y, xj = ring[j].x, yj = ring[j].y;
      if (((yi > p.y) !== (yj > p.y)) && (p.x < (xj - xi) * (p.y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };
  win.atPointInPolygon = box.atPointInPolygon;
  box.ppState = {
    polyPts: cfg.poly.map(p => ({ x: p.x, y: p.y })),
    zoneAngleDeg: cfg.angle || 0, zoneRotated: false,
    cutSnap: null, cutOverrides: { x: {}, y: {} }, transform: null, pipeLevel: 'two'
  };
  box.ppOwnDimOverride = !!cfg.useOwnDims;
  box.ppZoneMergeLastOn = () => false;
  box.ppZoneAutoOn = () => true;
  box.ppGetSubPlotRings = () => null;
  box.getManualPlanZoneMu = () => 0;
  box.ppSyncManualZoneWarning = () => { };
  box.planZoneFixedSide = () => 200;
  box.MAX_MANUAL_ZONE_COUNT = 500;
  /* 布局：直接给「按目标行列数」的设计边长，几何变换部分仍走真代码 */
  box.calcPlanZoneLayout = (gw, gh) => {
    const cols = cfg.cols || 3, rows = cfg.rows || 4;
    const designW = gw / cols, designH = gh / rows;
    return { cols, rows, N: cols * rows, zoneW: designW, zoneH: designH, drawZoneW: designW, drawZoneH: designH, zoneArea: designW * designH, designW, designH };
  };
  for (const n of NEED) vm.runInContext(src(n), box);
  return box;
}

/* 场景：3 列 × 4 行，世界矩形（左下角带偏移），可选分区角度、可选设计尺寸≠实测尺寸 */
function rect(W, H, ox, oy) { return [{ x: ox, y: oy }, { x: ox + W, y: oy }, { x: ox + W, y: oy + H }, { x: ox, y: oy + H }]; }

function run(label, cfg) {
  const box = build(cfg);
  const out = box.ppBuildAutoPipes(box.ppState.polyPts.map(p => ({ x: p.x, y: p.y })), cfg.planN || 12, false, !!cfg.useOwnDims);
  /* 分区框：capture() 的 equivalent —— 重新取一次 cuts，逐格 toWorld */
  box.ppState.polyPts = cfg.poly.map(p => ({ x: p.x, y: p.y }));
  box.ppState.cutSnap = null;
  const b = box.ppGetBounds(), layout = box.ppGetZoneLayout(b, cfg.planN || 12);
  const cuts = box.ppGetZoneCuts(b, layout);
  const cells = [];
  for (let r = 0; r < cuts.rows; r++) for (let c = 0; c < cuts.cols; c++) {
    const x0 = cuts.xPos[c], x1 = cuts.xPos[c + 1], y0 = cuts.yPos[r], y1 = cuts.yPos[r + 1];
    const p0 = cuts.frame.toWorld({ x: x0, y: y0 }), p1 = cuts.frame.toWorld({ x: x1, y: y1 });
    cells.push({ c, r, box: p0, box1: p1 });
  }
  /* 每格找最近的竖管（支管=主管同线） */
  const rows = [];
  cells.forEach(cell => {
    const cx = (cell.box.x + cell.box1.x) / 2, cy = (cell.box.y + cell.box1.y) / 2;
    let best = null, bd = Infinity;
    (out.branch || []).forEach((ln, i) => {
      const a = ln[0], z = ln[ln.length - 1];
      const d = Math.hypot((a.x + z.x) / 2 - cx, (a.y + z.y) / 2 - cy);
      if (d < bd) { bd = d; best = { i, a, z }; }
    });
    if (!best) return;
    const len = Math.hypot(best.z.x - best.a.x, best.z.y - best.a.y);
    rows.push({
      zone: cell.r * cuts.cols + cell.c + 1,
      pipeLen: len, boxW: cell.box1.x - cell.box.x, boxH: cell.box1.y - cell.box.y,
      dxStart: best.a.x - cell.box.x, dyStart: best.a.y - cell.box.y,
      dxEnd: best.z.x - cell.box1.x, dyEnd: best.z.y - cell.box1.y
    });
  });
  console.log('\n===== ' + label + ' =====');
  console.log('cuts: cols=' + cuts.cols + ' rows=' + cuts.rows + ' xPos0=' + cuts.xPos[0].toFixed(2) + ' yPos0=' + cuts.yPos[0].toFixed(2) +
    ' xPosEnd=' + cuts.xPos[cuts.xPos.length - 1].toFixed(2) + ' yPosEnd=' + cuts.yPos[cuts.yPos.length - 1].toFixed(2));
  console.log('frame: sx=' + (cuts.frame && cuts.frame.scaleX).toFixed(4) + ' sy=' + (cuts.frame && cuts.frame.scaleY).toFixed(4) +
    ' gd=(' + cuts.bounds.minX.toFixed(2) + ',' + cuts.bounds.minY.toFixed(2) + ')-(' + cuts.bounds.maxX.toFixed(2) + ',' + cuts.bounds.maxY.toFixed(2) + ')');
  rows.slice(0, 4).forEach(r => console.log('  区' + String(r.zone).padStart(2) +
    ' 管长=' + r.pipeLen.toFixed(2) + ' 框=' + r.boxW.toFixed(2) + '×' + r.boxH.toFixed(2) +
    ' 起点差=(' + r.dxStart.toFixed(2) + ',' + r.dyStart.toFixed(2) + ')' +
    ' 终点差=(' + r.dxEnd.toFixed(2) + ',' + r.dyEnd.toFixed(2) + ')'));
  return rows;
}

const CFG_BASE = { planN: 12, cols: 3, rows: 4, A: 219, B: 501.6 };
run('① 0° 世界原点 0,0，设计尺寸=实测', Object.assign({}, CFG_BASE, { poly: rect(219, 501.6, 0, 0) }));
run('② 0° 世界原点偏移 (300,700)', Object.assign({}, CFG_BASE, { poly: rect(219, 501.6, 300, 700) }));
run('③ 0° 设计尺寸≠实测（A,B 沿用旧的 260×480）', Object.assign({}, CFG_BASE, { A: 260, B: 480, poly: rect(219, 501.6, 300, 700) }));
run('④ 8° 旋转，ownDims', Object.assign({}, CFG_BASE, { poly: rect(219, 501.6, 300, 700), angle: 8, useOwnDims: true }));
run('⑤ 8° 旋转，非 ownDims（走 runyePlanDims）', Object.assign({}, CFG_BASE, { poly: rect(219, 501.6, 300, 700), angle: 8, useOwnDims: false }));
