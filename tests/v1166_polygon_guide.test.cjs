#!/usr/bin/env node
/* v1166 —— 修「画多边形分区一点反应都没有」（用户 2026-12-12 报障）
   [v1175 契约演进] 用户拍板「折线分区好用、功能少而精」，画多边形分区整条功能取消
   （按钮/处理器/mountainFinishPolygon/pointerdown 分支/专属渲染与 CSS 全删）。
   本文件 ①–⑤ 由「polygon 接线锁」改写为「polygon 不得复活 + 折线拦截闪光仍在」；
   ⑥⑦⑧ 几何层行为锁（splitByRing / validateZone 洞语义）原样保留——几何模块仍是
   纯计算层，折线分区与既有校验都在用。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ui = read('terrain/terrain-ui.js');
const css = read('terrain/terrain.css');
const html = read('terrain/index.html');

test('① 画多边形分区功能已取消：入口不得复活', () => {
  assert.ok(!html.includes('id="mtnPolygonMode"'), '工具轨不得再有画多边形分区按钮');
  assert.ok(!ui.includes('mtnPolygonMode') || !/mtnPolygonMode['"]\s*\)/.test(ui.replace(/\/\*[\s\S]*?\*\//g, '')),
    'mtnPolygonMode 不得再有任何活代码引用（注释留档除外）');
  assert.ok(!ui.includes("mountainStatus('画多边形分区前："), '无园区拦截提示不得复活');
  assert.ok(!ui.includes('画多边形分区：'), '多边形模式提示不得复活');
});

test('② 折线分区拦截闪光仍接上（原 polygon 的闪光机制移交折线）', () => {
  assert.match(ui, /function mountainFlashBtn\(id\)/, 'mountainFlashBtn 辅助函数缺失');
  assert.match(ui, /function mountainFlashStatus\(\)/, 'mountainFlashStatus 辅助函数缺失');
  assert.match(ui, /mountainStatus\('先点一下要切分的分区作为目标（这一下不落点）'\);\s*mountainFlashStatus\(\);/,
    '折线目标拦截必须闪光状态栏');
});

test('③ CSS 闪光样式到位（折线/插点等拦截类提示共用）', () => {
  assert.match(css, /#mtnStatus\.is-flash\{color:#1d7a4f;font-weight:700\}/, '状态栏闪光样式缺失');
  assert.match(css, /\.t-side \.t-btn\.is-flash\{outline:2px solid #76d2a4;outline-offset:-2px;background:#e6f2ec\}/,
    '按钮闪光样式缺失');
});

test('④ 其余工具轨模式数组保持完整（polygon 移除后不许误伤邻居）', () => {
  ['mtnRoadMode', 'mtnSplitMode', 'mtnMergeMode', 'mtnBranchMode', 'mtnMainMode',
    'mtnTrunkMode', 'mtnDeletePipeMode', 'mtnInletMode', 'mtnSourceMode', 'mtnElevationMode']
    .forEach((id) => assert.ok(ui.includes("'" + id + "'"), '模式数组缺 ' + id));
  assert.ok(!/mountainMode = mountainMode === 'polygon'/.test(ui), 'polygon 模式切换不得复活');
  assert.ok(!/if \(mountainMode === 'polygon'\)/.test(ui), 'pointerdown polygon 分支不得复活');
});

test('⑤ ★逐点点击语义保持：pointerup 抬起不提交（折线）', () => {
  /* [v1185] cut return 之后新增了逐点管路的 return（抬起同样不提交），改为非贪婪跨行匹配 */
  assert.match(ui, /if \(mountainCut\) return;[\s\S]*?mountainCaptureReleasePoint\(e\);/,
    'pointerup 不许闭合折线（逐点点击语义）');
  assert.ok(!/mountainPolygon && mountainMode !== 'polygon'/.test(ui),
    'polygon 放行守卫不得复活');
});

/* --- ⑥⑦⑧ 几何层行为锁：polygonOverlap 的洞语义（真实 UMD 跑 validateZone） --- */
globalThis.window = globalThis;
globalThis.document = { querySelectorAll: () => [], createElement: () => ({ style: {} }), addEventListener() {} };
require('../terrain/mountain-zone-geometry.js');
const G = globalThis.RyMountainZoneGeometry;

const square = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] };
const site = { boundary: square, features: [] };
const zoneOf = (id, poly) => ({ id, name: id, polygon: poly, targetAreaM2: null, locked: false, valveId: null, status: 'geometry-valid' });

test('⑥ ★切割共边不算重叠：新分区外环＝余区洞环（v1164 潜伏 bug 回归锁）', () => {
  const ring = [[32, 30], [68, 30], [50, 68]];
  const r = G.splitByRing(square, ring, {});
  assert.equal(r.ok, true, 'splitByRing 本身要过');
  const rest = r.pieces[0], tri = r.pieces[1];
  assert.equal((rest.holes || []).length, 1, '余区必须带洞');
  /* 与真实流程同构：others 传 validateZone 的返回值（v1.zone） */
  const v1 = G.validateZone(zoneOf('rest', { outer: rest.outer, holes: rest.holes || [] }), { site, others: [] });
  assert.equal(v1.ok, true, '带洞余区要过校验');
  const v2 = G.validateZone(zoneOf('tri', { outer: tri.outer, holes: [] }), { site, others: [v1.zone] });
  assert.equal(v2.ok, true, '三角形（＝洞环共边）不许被误判 interior-overlap');
});

test('⑦ 真重叠仍然拦截：新区画在余区实体面积上', () => {
  /* 余区带洞（洞=32,30/68,30/50,68），新环画在洞外的实体面积上 → 必须报 zone-overlap */
  const rest = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]],
    holes: [[[32, 30], [50, 68], [68, 30]]] };
  const intruder = { outer: [[5, 5], [20, 5], [12, 20]], holes: [] };
  const v = G.validateZone(zoneOf('intruder', intruder), { site, others: [zoneOf('rest', rest)] });
  assert.equal(v.ok, false, '洞外实体面积上的新环必须被拦');
  assert.ok((v.errors || []).some(e => e.code === 'zone-overlap'), '错误码必须是 zone-overlap');
});

test('⑧ 大环套小环仍算重叠（旧正确行为不许被洞语义改坏）', () => {
  const big = { outer: [[-50, -50], [150, -50], [150, 150], [-50, 150]], holes: [] };
  const small = { outer: [[40, 40], [60, 40], [60, 60], [40, 60]], holes: [] };
  const v = G.validateZone(zoneOf('small', small), { site, others: [zoneOf('big', big)] });
  assert.equal(v.ok, false, '被大环整体套住的小环必须判重叠');
});
