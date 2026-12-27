'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { calculate } = require('../hydraulic-calc/pipe-path-loss.js');
const H = require('../hydraulic-calc/hc-core.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const base = {
  zones: [{ zi: 0, run: 100, main: 200, branch: 50, flow: 60 },
    { zi: 1, run: 200, main: 200, branch: 50, flow: 30 }],
  groups: [[0, 1]], calibers: {}, frontOd: 225, mainOd: 160, branchOd: 110,
  branchCount: 2, branchF: 0.4, innerDiam: H.innerDiam, hazen: H.hazen
};
const loss = (L, Q, od) => H.hazen(L, Q, H.innerDiam(od));
const original = calculate(base);
near(original.paths[0].mainLoss, 1.6326760596746448);
near(original.paths[1].frontPipeLoss, loss(100, 90, 225) + loss(100, 30, 225));
near(original.paths[0].branchLoss, loss(50, 30, 110) * 0.4);
const doubleSide = calculate({ ...base, branchCount: 4 });
near(doubleSide.paths[0].branchFlow * 4, base.zones[0].flow);
near(doubleSide.paths[1].branchFlow * 4, base.zones[1].flow);
near(doubleSide.paths[0].branchLoss, loss(50, 15, 110) * 0.4);
const changed = calculate({ ...base, calibers: { 'main-0': 200 } });
near(changed.paths[0].mainLoss, loss(200, 60, 200));
assert.deepEqual(changed.paths[1], original.paths[1], '另一根主管的计算不得随改径改变');
const branch140 = calculate({ ...base, branchOd: 140, calibers: { 'branch-0': 140, 'branch-1': 140 } });
const branch110 = calculate({ ...base, branchOd: 140, calibers: { 'branch-0': 110, 'branch-1': 110 } });
assert.ok(branch110.worst.total > branch140.worst.total, '同一流量/路径下支管变细必须增加最不利路径损失');
assert.ok(branch110.paths.every((p, i) => p.branchLoss > branch140.paths[i].branchLoss), '每条路径的支管损失均随管径减小而增加');
// [v1020 待办③] 链式主管逐段组合流量：mainSegs 非空 ⇒ 逐段 hazen（过境段按下游组合流量）；
// 无 mainSegs 的分区走旧口径（上方 original 已锁定逐位一致）。
const segged = calculate({ ...base, zones: [{ zi: 0, run: 100, main: 200, branch: 50, flow: 60,
  mainSegs: [{ len: 100, flow: 60 }, { len: 50, flow: 90 }, { len: 50, flow: 30 }] },
  { zi: 1, run: 200, main: 200, branch: 50, flow: 30 }] });
near(segged.paths[0].mainLoss, loss(100, 60, 160) + loss(50, 90, 160) + loss(50, 30, 160));
assert.equal(segged.paths[0].main, 200, 'mainSegs 段长合计应回填 row.main（mainLenUsed 显示口径）');
near(segged.paths[1].mainLoss, original.paths[1].mainLoss);
assert.equal(segged.paths[0].mainSegFlowMax, 90, 'mainSegFlowMax 应为逐段流量最大值');
// [v1023 深挖] mainSegs 带 downZi：段流量按「本轮实际同开的组内分区」重算——
// downZi 里属于别组的过境区不计入（地图单区/跨组演示复算的口径修正）。
const downZiCase = calculate({ ...base, zones: [
  { zi: 0, run: 100, main: 200, branch: 50, flow: 60,
    mainSegs: [{ len: 100, downZi: [0, 1] }, { len: 100, downZi: [0, 5] }] },
  { zi: 1, run: 200, main: 200, branch: 50, flow: 30 }] });
near(downZiCase.paths[0].mainLoss, loss(100, 90, 160) + loss(100, 60, 160),
  '段1=组内 0+1 区，段2 的 downZi 含区 5（别组）不计 ⇒ 60');
assert.equal(downZiCase.paths[0].mainSegFlowMax, 90);
assert.equal(downZiCase.paths[0].main, 200, '段长合计仍回填 row.main');
// 单区演示组（groups=[[0]]）：过境段只走本区流量，与设计联合分组口径分离
const soloCase = calculate({ ...base, groups: [[0]], zones: [
  { zi: 0, run: 100, main: 200, branch: 50, flow: 60,
    mainSegs: [{ len: 100, downZi: [0, 1] }, { len: 100, downZi: [0, 5] }] },
  { zi: 1, run: 200, main: 200, branch: 50, flow: 30 }] });
near(soloCase.paths[0].mainLoss, loss(100, 60, 160) + loss(100, 60, 160),
  '单区轮灌时两段都只走区 0 的流量');
assert.equal(soloCase.paths[0].mainSegFlowMax, 60);
const withSource = calculate({ ...base, sourceDistance: 25 });
near(withSource.worst.frontPipeLoss, original.worst.frontPipeLoss + loss(25, 90, 225));
const separate = calculate({ ...base, groups: [[0], [1]] });
near(separate.paths[1].frontPipeLoss, loss(200, 30, 225));
const nearWorst = calculate({ ...base, calibers: { 'main-0': 63, 'main-1': 315 } });
assert.equal(nearWorst.worst.zoneIndex, 0, '最不利路径应按损失而非距离确定');
const off = calculate({ ...base, zones: base.zones.map(z => ({ ...z, flow: 0 })) });
assert.equal(off.worst, null);
assert.equal(off.paths.length, 0);
// 直接测试宿主的快照校验，而非复制另一份实现。
const html = require('../expand_index.cjs')(path.join(__dirname, '..', 'index.html'));
const ctx = { Number, window: { tlDiagramData: {}, RyTlAutoEdits: { geometryKey: () => 'A' } } };
vm.createContext(ctx);
for (const name of ['tlNormalizePipeOverride', 'tlAppliedPipeOverride']) {
  vm.runInContext(html.match(new RegExp('function ' + name + '\\([^]*?\\n\\}'))[0], ctx);
}
ctx.tlPipeOdOverride = { version: 1, geoKey: 'A', calibers: { 'main-0': 160, 'main-1': NaN, bad: 110 } };
assert.equal(JSON.stringify(ctx.tlAppliedPipeOverride().calibers), '{"main-0":160}');
ctx.tlPipeOdOverride = JSON.parse(JSON.stringify(ctx.tlAppliedPipeOverride()));
assert.equal(ctx.tlAppliedPipeOverride().calibers['main-0'], 160);
ctx.window.RyTlAutoEdits.geometryKey = () => 'B';
assert.equal(ctx.tlAppliedPipeOverride(), null, '不同几何不套用覆盖');
assert.equal(ctx.tlNormalizePipeOverride({ front: 160 }), null, '不复用旧平均口径');
assert.equal(ctx.tlNormalizePipeOverride(null), null);
// 每个 branch-* 在图面上代表一个分区的并联支管组；材料总长应为满跨，不能再除敷设边数。
require('../runye-material-audit.js');
const oldDocument = global.document;
const oldSpanInfo = global.tlBranchSpanInfo;
try {
  global.document = { querySelector: () => ({ dataset: { sides: '2' } }) };
  global.tlBranchSpanInfo = () => ({ full: 60, base: 52 });
  const material = global.RyMaterialAudit.buckets(
    { frontPipe: [{ x: 0, y: 0 }, { x: 60, y: 0 }], mainPipes: [], branchPipes: [[{ x: 0, y: 0 }, { x: 0, y: 62 }]] },
    { frontPipe: { od: 225 }, mainPipe: { od: 160 }, branchPipe: { od: 110 } },
    { calibersMap: () => ({}), effPts: (_id, d) => d.branchPipes[0] },
    () => false, null, []
  );
  near(material.branch[0].len, 70); // 60m full span + one 10m manual extension
} finally {
  if (oldDocument === undefined) delete global.document; else global.document = oldDocument;
  if (oldSpanInfo === undefined) delete global.tlBranchSpanInfo; else global.tlBranchSpanInfo = oldSpanInfo;
}
const stubMaterial = global.RyMaterialAudit.buckets(
  { frontPipe: [{ x: 0, y: 0 }, { x: 60, y: 0 }], mainPipes: [[{ x: 20, y: 5 }, { x: 20, y: 35 }]], branchPipes: [] },
  { frontPipe: { od: 225 }, mainPipe: { od: 160 }, branchPipe: { od: 110 }, inversePath: { zones: [{ zi: 0, main: 35 }] } },
  { calibersMap: () => ({}), effPts: (_id, d) => d.mainPipes[0] },
  () => false, null, []
);
near(stubMaterial.main[0].len, 30); // [v1393] 材料清单与左下角完全一致：主管取图面可见 30m（设计值 35 含 5m 总管接入短管，仅水力口径使用）
console.log('PASS: 逐段内径、流量递减、轮灌隔离、改径隔离、最不利路径、快照兼容与几何校验');
