#!/usr/bin/env node
/* v1167 —— 画多边形分区「贴地块边线」支持（用户 2026-12-13
   「多边形分区 遇到与地块线重合的边线怎么解决」）
   v1164~v1166 的 splitByRing 要求环的所有顶点严格在父区内部、任何边不许碰边界
   ——山地分区一边贴地块线（山脊线往往就是地块边）这个常态场景整个被堵死。
   修：顶点距父区边界 ≤ hugToleranceM（默认 3m）投影吸附到边界；「两端都落在
   父区同一条边界段上」的贴边共线段放行；余区改由「边袋扣减 + 沿边界缝合」
   得到实心环（不再以洞表达），与新分区互为精确补集，面积守恒天然成立。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* --- 最小 window/document 桩，真实加载 UMD --- */
globalThis.window = globalThis;
globalThis.document = {
  querySelectorAll: () => [],
  createElement: () => ({ style: {} }),
  addEventListener() {}
};
require('../terrain/mountain-zone-geometry.js');
const G = globalThis.RyMountainZoneGeometry;

const square = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] };
const site = { boundary: square, features: [] };
const zoneOf = (id, poly) => ({ id, name: id, polygon: poly, targetAreaM2: null, locked: false, valveId: null, status: 'geometry-valid' });

test('① ★切角：环贴着两条地块边（共用一个地块角点）→ 余区为 L 形实心环', () => {
  const r = G.splitByRing(square, [[0, 0], [40, 0], [40, 40], [0, 40]], {});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.pieces.length, 2);
  const [rest, tri] = r.pieces;
  assert.equal(tri.areaM2, 1600, '新分区面积');
  assert.equal(rest.areaM2, 8400, '余区面积（L 形）');
  assert.equal((rest.holes || []).length, 0, '贴边切割的余区不再带洞');
  assert.equal(rest.outer.length, 6, 'L 形余区 6 个顶点');
  assert.equal(r.metrics.mode, 'boundary-hug');
  assert.equal(r.metrics.areaDeltaM2, 0, '面积守恒');
});

test('② 手画抖动：顶点偏出地块线 1.5m（±3m 容差内）吸附回边界', () => {
  /* [[20,1.5],[80,-1],...]：-1 在地块外但距边线 1m ≤ 3m 容差 → 吸附到 y=0 */
  const r = G.splitByRing(square, [[20, 1.5], [80, -1], [80, 30], [20, 30]], {});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.metrics.snappedVertices, 2, '两个贴边顶点被吸附');
  const [rest, strip] = r.pieces;
  assert.equal(strip.areaM2, 1800, '60×30 条带');
  assert.equal(rest.areaM2, 8200);
  assert.equal(r.metrics.mode, 'boundary-hug');
});

test('③ 凸出地块边的「半岛」环：两端贴同一条边 → 余区单环缝合', () => {
  const r = G.splitByRing(square, [[20, 0], [30, 15], [40, 0]], {});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.pieces[1].areaM2, 150, '三角形半岛 150㎡');
  assert.equal(r.pieces[0].areaM2, 9850);
});

test('④ 完全在内部的环仍走洞路径（v1166 行为不变）', () => {
  const r = G.splitByRing(square, [[32, 30], [68, 30], [50, 68]], {});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.metrics.mode, 'hole');
  const rest = r.pieces[0];
  assert.equal((rest.holes || []).length, 1, '余区以洞表达');
  assert.equal(rest.areaM2, 9316);
});

test('⑤ 与边界只一点相触（捏点）→ 拒绝，余区不是简单面', () => {
  /* 环只有一个顶点落在地块边上、没有任何贴边共线段——余区在该点被捏住 */
  const r = G.splitByRing(square, [[20, 0], [50, 30], [35, 45]], {});
  assert.equal(r.ok, false, '单点相触必须拒绝');
  assert.ok((r.errors || []).some((e) => e.code === 'ring-hug-failed' || e.code === 'invalid-ring'),
    '错误码要可归因：' + JSON.stringify(r.errors));
});

test('⑥ 环吃光父区仍拒绝；越界超容差仍拒绝', () => {
  const full = G.splitByRing(square, [[0, 0], [100, 0], [100, 100], [0, 100]], {});
  assert.equal(full.ok, false, '整圈贴边＝吃光父区');
  assert.ok((full.errors || []).some((e) => e.code === 'ring-consumes-parent'));
  const out = G.splitByRing(square, [[-5, 20], [60, 20], [60, 60], [-5, 60]], {});
  assert.equal(out.ok, false, '顶点越界 5m > 3m 容差');
});

test('⑦ 真实链路：贴边切出的两块都过 validateZone（与园区/彼此都不冲突）', () => {
  const r = G.splitByRing(square, [[0, 0], [40, 0], [40, 40], [0, 40]], {});
  assert.equal(r.ok, true);
  const [restP, triP] = r.pieces;
  const v1 = G.validateZone(zoneOf('rest', { outer: restP.outer, holes: restP.holes || [] }), { site, others: [] });
  assert.equal(v1.ok, true, JSON.stringify(v1.errors));
  const v2 = G.validateZone(zoneOf('tri', { outer: triP.outer, holes: [] }), { site, others: [v1.zone] });
  assert.equal(v2.ok, true, JSON.stringify(v2.errors));
  /* 新分区两条边贴着园区边界——geometryOutside 只把 locate==='outside' 算越界 */
  assert.ok(true);
});

test('⑧ UI 提示口径更新：贴边自动吸附写进模式提示（v1169 起文案并入 Backspace/Esc 提示）', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.ok(ui.includes('画多边形分区：在当前分区内逐点点击角点，双击/Enter/点回起点闭合，Backspace 撤销上一点，Esc 取消；贴边线会自动吸附，画在分区外会被拒绝'),
    '模式提示未更新贴边口径（v1169 文案）');
});
