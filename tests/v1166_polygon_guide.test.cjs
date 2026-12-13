#!/usr/bin/env node
/* v1166 —— 修「画多边形分区一点反应都没有」（用户 2026-12-12 报障）
   病根：v1164 的 mtnPolygonMode 激活守卫（没建园区 / 没选中分区）只往底部
   11px 状态栏写一句小字，按钮不亮、画布不动——用户视角＝毫无反应；
   且「当前地块设为园区」后只生成 1 个初始分区但不自动选中，用户不知道
   还要先点一下地块才能画。
   修：①无园区 → 提示 + 闪光「当前地块设为园区」按钮；
       ②单分区未选中 → 自动选中再进模式；多分区未选中 → 提示 + 状态栏闪光；
       ③画布内无目标分区时同样闪光状态栏。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ui = read('terrain/terrain-ui.js');
const css = read('terrain/terrain.css');

test('① 无园区时：提示指向「当前地块设为园区」并闪光 #mtnInitSite', () => {
  assert.ok(ui.includes("mountainStatus('画多边形分区前：先点「当前地块设为园区」，把地图传来的地块变成园区与初始分区')"),
    'mtnPolygonMode 无园区提示文案缺失');
  assert.match(ui, /mountainFlashBtn\('mtnInitSite'\)/, '没有闪光「当前地块设为园区」按钮');
  assert.match(ui, /function mountainFlashBtn\(id\)/, 'mountainFlashBtn 辅助函数缺失');
  assert.match(ui, /function mountainFlashStatus\(\)/, 'mountainFlashStatus 辅助函数缺失');
});

test('② 单分区未选中自动选中；多分区未选中才拦截并闪光状态栏', () => {
  assert.match(ui, /state\.mountain\.zones\.length === 1\)\s*\{\s*state\.mountain\.selectedZoneId = state\.mountain\.zones\[0\]\.id;\s*mountainSyncGroupInput\(\);/,
    '单分区自动选中逻辑缺失');
  assert.ok(ui.includes("mountainStatus('先在画布上点击一个分区作为划分目标，再画多边形分区')"),
    '多分区未选中的拦截提示缺失');
  /* 旧守卫「没选分区一律拦」必须已删除（那是用户报障的直接原因） */
  assert.ok(!ui.includes("if (!state.mountain.selectedZoneId) { mountainStatus('先点击一个分区作为划分目标'); return; }"),
    '旧的「未选中一律拦」守卫还在');
  assert.match(ui, /if \(!selId \|\| !state\.mountain\.zones\.some\(function \(z\) \{ return z\.id === selId; \}\)\)/,
    '失效 selectedZoneId（分区已删）也要兜底重选');
});

test('③ 画布内无目标分区时闪光状态栏；CSS 闪光样式到位', () => {
  assert.match(ui, /mountainStatus\('先点击一个分区作为划分目标'\); mountainFlashStatus\(\);/,
    'pointerdown polygon 分支没闪光状态栏');
  assert.match(css, /#mtnStatus\.is-flash\{color:#1d7a4f;font-weight:700\}/, '状态栏闪光样式缺失');
  assert.match(css, /\.t-side \.t-btn\.is-flash\{outline:2px solid #76d2a4;outline-offset:-2px;background:#e6f2ec\}/,
    '按钮闪光样式缺失');
});

test('④ v1164 多边形分区接线不被破坏', () => {
  assert.match(ui, /'mtnPolygonMode', 'mtnMergeMode', 'mtnBranchMode', 'mtnMainMode', 'mtnTrunkMode',/,
    'v1164 工具轨模式按钮数组被破坏');
  assert.match(ui, /mountainMode = mountainMode === 'polygon' \? 'select' : 'polygon';/, 'polygon 模式切换缺失');
  assert.match(ui, /if \(mountainMode === 'polygon'\)/, 'pointerdown polygon 分支缺失');
});

test('⑤ ★真凶修复：多边形逐点点击不被 pointerdown 入口守卫拦死', () => {
  /* 旧守卫 `if (mountainCut || mountainPolygon || mountainRoad || ...) return;`
     在第一个点落库后把后续所有 pointerdown 拦死——第二个点永远加不上，
     v1164 探针只验按钮接线没验真实画图所以漏网。新守卫必须在
     mountainPolygon 激活且 mode==='polygon' 时放行。 */
  assert.ok(!ui.includes('if (mountainCut || mountainPolygon || mountainRoad || mountainPipe || mountainVertexDrag) return;'),
    '旧的全拦守卫还在 pointerdown 入口');
  assert.match(ui, /if \(mountainPolygon && mountainMode !== 'polygon'\) return;/,
    '多边形激活时的放行守卫缺失');
  /* [v1171 口径移交] pointerup 保持「逐点点击、抬起不闭合」；折线也加入同一放行语义。 */
  assert.match(ui, /if \(mountainPolygon \|\| mountainCut\) return;\s*mountainCaptureReleasePoint\(e\);/,
    'pointerup 不许闭合多边形/折线（逐点点击语义）');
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
