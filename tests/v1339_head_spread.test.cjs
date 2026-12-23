/* v1339 阶段 1：轮灌分区扬程均衡（区际扬程差上限）+ 演示卡发布快照闭环 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const s27 = fs.readFileSync(path.join(ROOT, 'mod/inline-27.js'), 'utf8');
const sPanel = fs.readFileSync(path.join(ROOT, 'mod/pp-trunk-panel.js'), 'utf8');

function spreadSlice() {
  const start = s09.indexOf('window.tlHeadSpreadAdvice = function');
  const end = s09.indexOf('window.tlTrunkOdAdvice = function', start);
  assert.ok(start >= 0 && end > start, 'tlHeadSpreadAdvice 切片存在且位于 [v945] 锚点之后');
  assert.ok(s09.indexOf('/* [v945] 总管口径反推') < start, '新函数不得挤进 head_cap_hierarchy 旧切片');
  /* [v1346] 函数体引用 tlSegRoutesOf/tlSegPathOfZone（段级化依赖）——一并切片。
     本文件 fixture 的 mainSegs 无 seg 字段 ⇒ segMode=false ⇒ 引擎回落阶段 1 整管
     行为，以下断言语义不变（同时验证旧快照回落路径）。 */
  const segStart = s09.indexOf('window.tlSegRoutesOf = function (wpZones)');
  const segEnd = s09.indexOf('/* ── [v1339] 分区扬程均衡', segStart);
  assert.ok(segStart >= 0 && segEnd > segStart, '段清单函数切片存在');
  return s09.slice(segStart, segEnd) + '\n' + s09.slice(start, end);
}

function applySlice() {
  const start = s09.indexOf('window.tlApplyHeadCapAdvice = function');
  const end = s09.indexOf('/* ── [v1157] 管径经济比选', start);
  assert.ok(start >= 0 && end > start, 'tlApplyHeadCapAdvice 切片存在');
  return s09.slice(start, end);
}

const OD_SERIES = [110, 140, 160, 180, 200, 225, 250, 280];
const BASE = { front: 200, 'main-0': 160, 'main-1': 160, 'main-2': 160,
  'branch-0': 110, 'branch-1': 110, 'branch-2': 110 };
const ROUTES = [
  { zi: 0, mainSegs: [{ key: 'main:0' }] },
  { zi: 1, mainSegs: [{ key: 'main:1' }] },
  { zi: 2, mainSegs: [{ key: 'main:2' }] }
];
const GROUPS = [[0], [1], [2]];
const BASE_HEAD = [10, 10, 14];
const LOSS_K = 200000;

function lossOf(od) { return LOSS_K / (od * od); }

function fixture(opts = {}) {
  const cals = Object.assign({}, BASE);
  const events = [];
  const ae = {
    allPids: () => Object.keys(BASE),
    effPts: () => [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    pipePts: () => [{ x: 0, y: 0 }, { x: 10, y: 0 }],
    polylineLen: () => 10,
    geometryKey: () => 'geometry-1',
    caliberOf: pid => cals[pid] || null,
    beginBatch() {}, endBatch() {},
    setCaliber(pid, od) { cals[pid] = od; events.push('set:' + pid + '=' + od); return true; },
    clearCaliber(pid) { delete cals[pid]; events.push('clear:' + pid); return true; }
  };
  const win = {
    RyTlAutoEdits: ae, tlDiagramData: {}, tlManualCals: { front: null },
    tlMapGroupHydraulicsOf(group, o) {
      const trial = Object.assign({}, BASE, (o && o.calibers) || {});
      const zi = group[0];
      const h = BASE_HEAD[zi] + lossOf(trial.front) + lossOf(trial['main-' + zi]) + lossOf(trial['branch-' + zi]);
      const vmain = opts.forceVelocityOnMain2 && zi === 2 && trial['main-2'] > 160 ? 2.4 : 1.2;
      return {
        head: h, estimated: false, zones: [{ zi, head: h, flow: 10 }],
        pipes: { mainOd: trial['main-' + zi], branchOd: trial['branch-' + zi],
          velocitiesByPipe: { front: 1.1, 'main-0': 1.1, 'main-1': 1.1,
            'main-2': vmain, 'branch-0': 1.0, 'branch-1': 1.0, 'branch-2': 1.0 } }
      };
    }
  };
  const ctx = {
    window: win,
    computeThreeLevel: () => ({ wp: { fromFigure: true, zones: ROUTES },
      inversePath: { calibers: Object.assign({}, BASE) }, zoneAreas: [1, 1, 1],
      frontLenSrc: 'mapTrunk', frontLenMap: 100,
      frontPipe: { od: 200 }, mainPipe: { od: 160 }, branchPipe: { od: 110 } }),
    tlMapTrunkLen: () => ({ ok: true, od: 200, len: 100, plotId: 'plot-1', revision: 3, dnById: { t1: 200 } }),
    tlSharedTrunkPick: () => ({ od: 200 }),
    tlPipePriceByOd: od => od * od,
    PE_OD_SERIES: OD_SERIES,
    tlBuildPipeOverride() {},
    tlTrunkOdHost: () => ({ setTrunkOd() { return { ok: true }; } })
  };
  return { ctx, win, ae, cals, events };
}

test('① UI 与三处快照闭环契约', () => {
  assert.ok(html.includes('id="mapHeadSpread" type="number" min="0.5" max="10" step="0.5" value="3"'), '区际扬程差上限默认 3 m、范围 0.5–10 m');
  assert.ok(html.includes('id="mapHeadSpreadApply"'), '均衡管径按钮存在');
  assert.ok(html.includes('id="mapHeadSpreadResult"'), '结果输出存在');
  assert.ok(sPanel.includes('setupHeadSpread()'), '面板绑定 setupHeadSpread');
  assert.ok(sPanel.includes('refreshPublishedHead: refreshPublishedHead'), '导出统一发布快照收口');
  assert.equal((s09.match(/RyPpTrunkPanel\.refreshPublishedHead\(\)/g) || []).length, 1, '扬程上限应用后重建快照');
  assert.equal((s27.match(/RyPpTrunkPanel\.refreshPublishedHead\(\)/g) || []).length, 1, '右键改径应用后重建快照');
  assert.ok(s09.includes('if (!velocityOk(measured)) return;'), '流速硬约束必须在候选步上生效');
  assert.ok(s09.includes('appliedZoneHeads.length < 2 ||'), '应用后必须实测区际差而非只信预测');
  assert.ok(s09.includes('snapshotRebuilt = window.tlAutoGenerate('), '后验前先重建发布快照，避免 routesAll 失配退估算链');
  assert.ok(s09.includes('if (snapshotRebuilt && typeof window.tlAutoGenerate'), '失败回滚同步恢复发布快照，不留半写状态');
});

test('② 只加粗高扬程区独有链路，共享总管不参与', () => {
  const { ctx, win } = fixture();
  vm.runInNewContext(spreadSlice(), ctx);
  const advice = win.tlHeadSpreadAdvice(3, GROUPS);
  assert.equal(advice.ok, true, 'Δ=3 m 可达');
  assert.ok(advice.spreadBefore > 3 && advice.spreadAfter <= 3.001, '区际差压到上限内');
  assert.ok(advice.changes.length > 0, '确有加粗建议');
  assert.ok(advice.changes.every(c => c.to > c.from), '只加粗不缩径');
  assert.ok(!advice.changes.some(c => c.pid === 'front'), '共享上游段等额降损，不应选中总管');
  assert.ok(advice.changes.every(c => c.pid === 'main-2' || c.pid === 'branch-2'), '只动高扬程 3 区独有链路');
});

test('③ 不可达上限诚实报失败，且不缩低扬程区', () => {
  const { ctx, win } = fixture();
  vm.runInNewContext(spreadSlice(), ctx);
  const advice = win.tlHeadSpreadAdvice(0.1, GROUPS);
  assert.equal(advice.ok, false, '标准档位内无法压到 0.1 m');
  assert.ok(/最优可达区际差/.test(advice.reason), '给出可达差与失败原因');
  assert.ok(advice.changes.every(c => c.to > c.from), '仍严格只加粗');
});

test('④ 流速硬约束：候选步超 2.0 m/s 直接排除', () => {
  const { ctx, win } = fixture({ forceVelocityOnMain2: true });
  vm.runInNewContext(spreadSlice(), ctx);
  const advice = win.tlHeadSpreadAdvice(3, GROUPS);
  assert.ok(!advice.changes.some(c => c.pid === 'main-2' && c.to > 160), '超流速档被排除');
});

test('⑤ 应用后验：实测区际差未达标必须整笔回滚', () => {
  const f = fixture();
  vm.runInNewContext(applySlice(), f.ctx);
  const advice = {
    ok: true, limit: 100, delta: 3, groups: GROUPS,
    changes: [{ pid: 'main-2', from: 160, to: 200, length: 10, extraCost: 100 }],
    velocityBaselineByGroup: GROUPS.map(() => ({ front: 1.1, 'main-0': 1.1, 'main-1': 1.1, 'main-2': 1.2, 'branch-0': 1.0, 'branch-1': 1.0, 'branch-2': 1.0 })),
    geometryKey: 'geometry-1', areasKey: JSON.stringify([1, 1, 1]),
    trunkPlotId: 'plot-1', trunkRevision: 3
  };
  const ok = f.win.tlApplyHeadCapAdvice(advice);
  assert.equal(ok, false, 'mock 水力未随改径变化 ⇒ spread 仍为 4 > 3，必须判失败');
  assert.ok(f.events.some(e => e === 'set:main-2=200'), '尝试应用');
  assert.ok(f.events.some(e => e === 'clear:main-2' || e === 'set:main-2=160'), '失败后完整回滚');
});

test('⑥ 右键改径应用 toast 三态如实反映发布快照成败', () => {
  assert.ok(s27.includes('已按新管径重算扬程，轮灌演示与损失卡已同步刷新'), '成功态');
  assert.ok(s27.includes('扬程已重算，但演示快照未重建（水路未闭环，请检查总管连接）'), '半成功态');
  assert.ok(s27.includes('无图面路径，未能重算（请先生成管线图）'), '失败态');
});
