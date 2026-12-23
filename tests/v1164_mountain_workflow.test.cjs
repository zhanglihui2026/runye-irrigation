#!/usr/bin/env node
/* v1164 —— 山地模块流程重排（用户 2026-12-12）
   用户口径：在线地图取地块 → 山地规划里做多边形划分 → 逐区给喷灌/滴灌参数 →
   画完整水路 → 对完整水路算水力。左侧参数不能混成一堆。
   这里锁三件事：①自由多边形切区（含洞的剩余区 + 面积守恒）②逐区灌溉方式流量
   ③左栏四步向导与新控件确实存在且接线。老口径（全局滴灌）必须逐字节不变。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const G = require('../terrain/mountain-zone-geometry.js');
const F = require('../terrain/mountain-flow-demand.js');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const page = read('index.html');
const ui = read('terrain/terrain-ui.js');
const css = read('terrain/terrain.css');

const square = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] };

test('① 闭合多边形真能切区：环内成新区、剩余区带洞、面积守恒', () => {
  assert.equal(typeof G.splitByRing, 'function', '几何模块未导出 splitByRing');
  const ring = [[20, 20], [60, 20], [60, 60], [20, 60]];
  const r = G.splitByRing(square, ring, {});
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.pieces.length, 2);
  const inside = r.pieces.find((p) => G.areaM2({ outer: p.outer, holes: p.holes }) === 1600 || p.areaM2 === 1600);
  const rest = r.pieces.find((p) => p.holes && p.holes.length === 1);
  assert.ok(inside, '没有环内新分区');
  assert.ok(rest, '剩余分区没有把环作为洞');
  assert.ok(Math.abs(r.metrics.areaAfterM2 - 10000) < 1e-6, '面积不守恒');
  assert.deepEqual(square.holes, [], '入参被修改');
});

test('② 越界 / 自交 / 吃光父区的闭合环必须拒绝，不产出伪分区', () => {
  /* [v1167 口径移交] 原第三例 [[0,20],[60,20],[60,60],[0,60]]（顶点压在左边界上）
     自 v1167 起为合法「贴边切割」：顶点吸附到边界 + 余区沿边界缝合，
     见 tests/v1167_edge_hug。越界（>容差）与自交仍拒绝。 */
  const cases = [
    [[-5, 20], [60, 20], [60, 60], [-5, 60]],
    [[20, 20], [80, 20], [80, 80], [20, 80], [20, 20], [50, 50]]
  ];
  cases.forEach((ring) => {
    const r = G.splitByRing(square, ring, {});
    assert.equal(r.ok, false, '越界环不该通过：' + JSON.stringify(ring));
    assert.equal(r.pieces, null);
  });
  const ok = G.splitByRing(square, [[20, 20], [20, 60], [60, 60], [60, 20]], {});
  assert.equal(ok.ok, true, '顺时针环也要能切（内部规范化方向）');
});

function zonePoly(w, h) { return { outer: [[0, 0], [w, 0], [w, h], [0, h]], holes: [] }; }

test('③ 逐区滴灌/喷灌混合：按每区参数算流量，轮灌组按区累加', () => {
  const zones = [{ id: 'z1', polygon: zonePoly(10, 10) }, { id: 'z2', polygon: zonePoly(20, 20) }];
  const params = {
    z1: { mode: 'drip', tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 1000 }, // 100 ㎡ → 100 m³/h
    z2: { mode: 'sprinkler', spacingM: 10, headFlowM3h: 2, layout: 'square' }   // 400 ㎡ /100 ×2 = 8 m³/h
  };
  const r = F.calculate(zones, {}, [{ id: 'G1', zoneIds: ['z1', 'z2'] }], params);
  assert.equal(r.ok, true, JSON.stringify(r));
  const z1 = r.zoneFlows.find((z) => z.zoneId === 'z1'), z2 = r.zoneFlows.find((z) => z.zoneId === 'z2');
  assert.equal(z1.mode, 'drip');
  assert.equal(z1.flowM3h, 100);
  assert.equal(z2.mode, 'sprinkler');
  assert.equal(z2.flowM3h, 8);
  assert.equal(r.designFlowM3h, 108, '轮灌组必须逐区累加');
});

test('④ 老口径逐字节兼容：无 zoneParams 时仍走全局滴灌，错误码也不变', () => {
  const zones = [{ id: 'z1', polygon: zonePoly(10, 10) }];
  const drip = { tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 1000 };
  const old = F.calculate(zones, drip, null);
  const next = F.calculate(zones, drip, null, null);
  assert.deepEqual(old, next);
  assert.equal(next.zoneFlows[0].flowM3h, 100);
  assert.equal(F.calculate(zones, {}, null).error, 'design-inputs-missing');
  const spr = { z1: { mode: 'sprinkler', spacingM: 10 } };
  const bad = F.calculate(zones, drip, null, spr);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'zone-params-missing');
  assert.equal(bad.zoneId, 'z1');
});

test('⑤ 左栏四步向导 + 灌溉参数控件都接上了（[v1175] 多边形入口 / [v1255] 逐区参数表均已取消不得复活）', () => {
  ['data-mtn-goto="1"', 'data-mtn-goto="2"', 'data-mtn-goto="3"', 'data-mtn-goto="4"'].forEach((s) => assert.ok(page.includes(s), '缺步骤按钮 ' + s));
  ['data-mtn-step="1"', 'data-mtn-step="2"', 'data-mtn-step="3"', 'data-mtn-step="4"'].forEach((s) => assert.ok(page.includes(s), '缺步骤卡片 ' + s));
  assert.ok(!page.includes('id="mtnPolygonMode"'), '画多边形分区按钮必须已取消（用户拍板：折线分区好用，功能少而精）');
  assert.ok(!ui.includes('function mountainFinishPolygon('), 'polygon 提交链路不得复活');
  assert.ok(page.includes('id="mtnZoneParamApply"'), '缺灌溉参数应用按钮');
  assert.ok(!page.includes('id="mtnZoneParamList"'), '逐区参数表已随 [v1255] 彻底精简取消不得回流');
  assert.match(ui, /function mountainGotoStep\(/);
  assert.ok(!ui.includes('function mountainRenderZoneParams('), '逐区渲染已随 [v1255] 精简取消不得复活');
  assert.match(ui, /function mountainZoneParamsFromUI\(/);
  /* 几何模块保留 splitByRing（纯计算层，几何行为锁继续守护）；UI 层不再调用。 */
  assert.match(ui, /MountainG\.splitCommit\(target\.polygon/, '折线分区必须仍走 splitCommit');
  const netFlow = read('terrain/mountain-network-flow.js');
  assert.match(netFlow, /Demand\.calculate\(draft\.zones, operation\.agronomy, operation\.groups, operation\.zoneParams, draft\.site\)/, '网络流量必须同时读取逐区参数与扣除区域');
  assert.match(css, /\.t-stepnav button[^{]*\{[^}]*font-size:11px!important/, '步骤按钮字号必须自带 !important（[v1220] 10.5px 收敛进 11px 统一口径）');
  assert.ok(!css.includes('t-zp-fields'), '逐区参数样式已随 [v1255] 删除不得回流');
});
