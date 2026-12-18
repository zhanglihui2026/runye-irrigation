'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');

const RECT = [[0, 0], [10, 0], [10, 5], [0, 5]];
/* A=(0,0) B=(10,0) C=(10,5) D=(0,5)，按 A,C,B,D 连接 ⇒ 自交 bow-tie。
   四角与合法矩形点集完全相同，结构契约与 matchesSiteBoundary 都看不出来。 */
const BOWTIE = [[0, 0], [10, 5], [10, 0], [0, 5]];

function makePlan(over = {}) {
  return Object.assign({
    schema: 'runye-mountain-plan', version: '0.1', projectId: 'project-1', plotId: 'plot-1', revision: 0, status: 'draft',
    frame: { id: 'local', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: false },
    basemap: { kind: 'none', sourceId: null, crs: null, calibration: { status: 'not-calibrated', rmsMeters: null, maxMeters: null } },
    site: { id: 'site-1', name: 'site', boundary: { outer: RECT, holes: [] }, features: [] },
    zones: [{ id: 'zone-1', name: 'zone', polygon: { outer: RECT, holes: [] }, targetAreaM2: null, locked: false, valveId: null }],
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { groups: [], agronomy: null, designLimits: null }, drawing: { annotations: [], visibleLayers: [] }
  }, over);
}

/* 4 个等权点对 + 单位矩阵：令第 1 个点的 world 偏移 2*rms，则
   verifyFrame 的 rms = sqrt((2*rms)^2 / 4) = rms（精确构造边界值）。 */
test('receiver accepts a calibrated plot in outlet mode without requiring fake zones', () => {
  const plan = engineeringPlan(0);
  plan.zones = [];
  plan.operation.flowMode = 'outlets';
  const result = runConsumer(plan);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.persisted,true);
  assert.equal(result.removed,true);
  const invalid = structuredClone(plan); invalid.site.boundary.outer = BOWTIE;
  const rejected = runConsumer(invalid);
  assert.equal(rejected.persisted,false);
  assert.equal(rejected.removed,false);
});

function controlPairsFor(rms) {
  const pairs = RECT.map((p, i) => ({
    id: 'cp' + (i + 1), local: [p[0], p[1]], world: [p[0], p[1]], weight: 1
  }));
  pairs[0].world = [pairs[0].world[0] + 2 * rms, pairs[0].world[1]];
  return pairs;
}

/* 已校准方案夹具。options:
     omitPairs   不写 controlPointPairs
     pairRms     点对实际算出的 RMS（可与载荷自报 rmsMeters 不同）
     declaredRms 载荷自报 rmsMeters（伪造用）
     breakPairs  把点对 world 整体平移，制造「矩阵与点对不匹配」 */
function engineeringPlan(rmsMeters, status = 'geometry-valid', options = {}) {
  const pairs = controlPairsFor(options.pairRms === undefined ? rmsMeters : options.pairRms);
  if (options.breakPairs) for (const p of pairs) p.world = [p.world[0] + 10, p.world[1]];
  const calibration = {
    status: 'calibrated',
    rmsMeters: options.declaredRms === undefined ? rmsMeters : options.declaredRms,
    maxMeters: rmsMeters
  };
  if (!options.omitPairs) calibration.controlPointPairs = pairs;
  return makePlan({
    status,
    frame: { id: 'calibrated', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: true },
    basemap: { kind: 'calibrated-image', sourceId: null, crs: null, calibration },
    zones: [{ id: 'zone-1', name: 'zone', status: 'geometry-valid', polygon: { outer: RECT, holes: [] }, targetAreaM2: null, locked: false, valveId: null }]
  });
}

function runConsumer(plan, options = {}) {
  const transferId = 'mountain-consumer-transfer';
  const payload = {
    ryPlotRef: { id: 'plot-1', geometryKey: JSON.stringify([[[18.2, 109.5], [18.2, 109.501], [18.201, 109.501]]]), areaM2: 1000 },
    sourceCrs: 'EPSG:4525', mountainPlan: plan
  };
  const plot = {
    id: 'plot-1', name: 'plot', polyLatLng: [[18.2, 109.5], [18.2, 109.501], [18.201, 109.501]],
    poly: RECT.map(([x, y]) => ({ x, y })), sqm: 1000, mu: 1.5,
    sourceCrs: options.omitPlotCrs ? undefined : 'EPSG:4525'
  };
  const result = { persisted: false, removed: false, errors: [] };
  const ctx = {
    document: { readyState: 'loading', addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; } },
    location: { search: '?ryPlotTransfer=' + transferId, hash: '', pathname: '/index.html' },
    URLSearchParams, URL, console: {
      error(_label, e) { result.errors.push((e && e.message) || String(e)); }, warn() {}
    }, alert() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    RyPlotLibraryStore: { read: () => ({ ok: true, plots: [plot] }) },
    RyMeasuredAreaBridgeStore: {
      currentTransferId: () => transferId,
      readRaw: () => JSON.stringify(payload),
      remove() { result.removed = true; }
    },
    RyMountainPlanAssembly: require('../core/mountain-plan-assembly.js'),
    runyePersistMeasuredPlot() { result.persisted = true; },
    showMapBanner() {}, toast() {}, updatePlan() {}, ppLoadPolygon() {}, ryJumpToSection() {},
    RyMapPartition: null
  };
  if (!options.omitGeometryModules) {
    ctx.RyMountainBasemap = require('../terrain/mountain-basemap.js');
    ctx.RyMountainZoneGeometry = require('../terrain/mountain-zone-geometry.js');
  }
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'core/mountain-plan-contract.js'), 'utf8'), ctx, { filename: 'core/mountain-plan-contract.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'mod/inline-16.js'), 'utf8'), ctx, { filename: 'mod/inline-16.js' });
  result.ok = ctx.runyeApplyMapPayload();
  /* 模拟真实重试：拒绝后载荷仍留在同一 transfer ID 下，修正数据后可再次调用。 */
  result.retry = function (nextPlan) {
    payload.mountainPlan = nextPlan;
    result.errors.length = 0;
    result.ok = ctx.runyeApplyMapPayload();
    return result;
  };
  return result;
}

test('map consumer refuses sender CRS when referenced library plot has no authoritative CRS', () => {
  const res = runConsumer(makePlan(), { omitPlotCrs: true });
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false, 'receiver must reject before mutating the plot library');
  assert.equal(res.removed, false, 'failed CRS verification keeps the handoff available for recovery');
});

test('a structurally valid draft is still accepted after receiver-side geometry checks', () => {
  const res = runConsumer(makePlan());
  assert.equal(res.ok, true, res.errors.join(' | '));
  assert.equal(res.persisted, true);
});

test('map consumer rejects an A,C,B,D bow-tie site ring that passes the structural contract', () => {
  const plan = makePlan({ site: { id: 'site-1', name: 'site', boundary: { outer: BOWTIE, holes: [] }, features: [] } });
  const res = runConsumer(plan);
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false, 'self-intersecting site ring must not be written into the plot library');
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /园区几何校验失败/);
});

test('map consumer rejects an A,C,B,D bow-tie zone ring that passes the structural contract', () => {
  const plan = makePlan({
    zones: [{ id: 'zone-1', name: 'zone', polygon: { outer: BOWTIE, holes: [] }, targetAreaM2: null, locked: false, valveId: null }]
  });
  const res = runConsumer(plan);
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false, 'self-intersecting zone ring must not be written into the plot library');
  assert.match(res.errors.join(' | '), /分区 .*几何校验失败/);
});

test('map consumer fails closed when geometry validators are not loaded', () => {
  const res = runConsumer(makePlan(), { omitGeometryModules: true });
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.match(res.errors.join(' | '), /几何校验模块未加载/);
});

test('map consumer rejects self-reported status that contradicts frame/calibration evidence', () => {
  for (const status of ['geometry-valid', 'network-valid', 'hydraulics-verified']) {
    const res = runConsumer(makePlan({ status }));
    assert.equal(res.ok, false, status + ' must be rejected without engineering evidence');
    assert.equal(res.persisted, false, status + ' must not be written into the plot library');
  }
});

test('map consumer rejects geometry-valid claim with calibrated rms but no engineering frame', () => {
  const pairs = controlPairsFor(0.2);
  const plan = makePlan({
    status: 'geometry-valid',
    basemap: { kind: 'calibrated-image', sourceId: null, crs: null,
      calibration: { status: 'calibrated', rmsMeters: 0.2, maxMeters: 0.4, controlPointPairs: pairs } },
    zones: [{ id: 'zone-1', name: 'zone', status: 'geometry-valid', polygon: { outer: RECT, holes: [] }, targetAreaM2: null, locked: false, valveId: null }]
  });
  const res = runConsumer(plan);
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.match(res.errors.join(' | '), /自报 geometry-valid 与工程资格/);
});

test('map consumer accepts geometry-valid with valid control pairs and rms 0.2', () => {
  const res = runConsumer(engineeringPlan(0.2));
  assert.equal(res.ok, true, res.errors.join(' | '));
  assert.equal(res.persisted, true);
});

test('有效点对且 RMS 恰等于 0.5 m 的 geometry-valid 方案通过复核并落库', () => {
  const res = runConsumer(engineeringPlan(0.5));
  assert.equal(res.ok, true, res.errors.join(' | '));
  assert.equal(res.persisted, true);
});

test('draft 与 geometry-valid 走同一校准门槛：RMS=0.5 的 draft 同样通过', () => {
  const res = runConsumer(engineeringPlan(0.5, 'draft'));
  assert.equal(res.ok, true, res.errors.join(' | '));
  assert.equal(res.persisted, true);
});

test('载荷自报 RMS 超过 0.5 m：拒绝、不落库、保留 transfer ID', () => {
  const res = runConsumer(engineeringPlan(0.51));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /0\.5 m 工程门槛/);
});

test('计算 RMS 超过 0.5 m（载荷自报 0.4）：由控制点复核拒绝', () => {
  const res = runConsumer(engineeringPlan(0.4, 'geometry-valid', { pairRms: 0.6 }));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /复核 RMS 超过 0\.5 m|不一致/);
});

test('声明 calibrated 但缺 controlPointPairs：拒绝、不落库、保留 transfer ID', () => {
  const res = runConsumer(engineeringPlan(0.2, 'geometry-valid', { omitPairs: true }));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /缺少有效的校准控制点/);
});

test('矩阵与点对不匹配（点对 world 整体平移）：复核拒绝、不落库', () => {
  const res = runConsumer(engineeringPlan(0.2, 'geometry-valid', { breakPairs: true }));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /复核 RMS 超过 0\.5 m|不一致/);
});

test('伪造载荷 RMS（自报 0.1 / 实际 0.5）：一致性比较拒绝、不落库', () => {
  const res = runConsumer(engineeringPlan(0.5, 'geometry-valid', { declaredRms: 0.1 }));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
  assert.match(res.errors.join(' | '), /rmsMeters 与控制点复核结果不一致/);
});

test('校准复核模块缺失时 fail-closed', () => {
  const res = runConsumer(engineeringPlan(0.2), { omitGeometryModules: true });
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false);
});

test('拒绝后可重试：transfer ID 保留，修正载荷后同一编号成功落库', () => {
  const res = runConsumer(engineeringPlan(0.5, 'geometry-valid', { omitPairs: true }));
  assert.equal(res.ok, false);
  assert.equal(res.persisted, false);
  assert.equal(res.removed, false, '拒绝后必须保留回传载荷供重试');

  const retried = res.retry(engineeringPlan(0.5));
  assert.equal(retried.ok, true, retried.errors.join(' | '));
  assert.equal(retried.persisted, true);
});

test('校准证据 v2 分别复核帧矩阵和图像定位矩阵', () => {
  const plan = engineeringPlan(0);
  const cal = plan.basemap.calibration;
  cal.evidenceSchema = 'runye-basemap-calibration/v2';
  cal.frameRmsMeters = 0;
  cal.imageToLocal = [1, 0, 0, 1, 0, 0];
  cal.imageControlPointPairs = RECT.map((point, i) => ({ id: 'img-' + i, image: point, local: point, weight: 1 }));
  const good = runConsumer(plan);
  assert.equal(good.ok, true, good.errors.join('; '));
  assert.equal(good.persisted, true);
});

test('校准证据 v2 拒绝伪造 imageToLocal 或 frameRmsMeters', () => {
  const badImage = engineeringPlan(0);
  Object.assign(badImage.basemap.calibration, {
    evidenceSchema: 'runye-basemap-calibration/v2', frameRmsMeters: 0,
    imageToLocal: [1, 0, 0, 1, 1, 0],
    imageControlPointPairs: RECT.map((point, i) => ({ id: 'img-' + i, image: point, local: point, weight: 1 }))
  });
  const imgResult = runConsumer(badImage);
  assert.equal(imgResult.ok, false);
  assert.equal(imgResult.persisted, false);
  assert.match(imgResult.errors.join('; '), /图像定位控制点复核失败/);

  const badFrame = engineeringPlan(0);
  Object.assign(badFrame.basemap.calibration, {
    evidenceSchema: 'runye-basemap-calibration/v2', frameRmsMeters: 0.1,
    imageToLocal: [1, 0, 0, 1, 0, 0],
    imageControlPointPairs: RECT.map((point, i) => ({ id: 'img-' + i, image: point, local: point, weight: 1 }))
  });
  const frameResult = runConsumer(badFrame);
  assert.equal(frameResult.ok, false);
  assert.equal(frameResult.persisted, false);
  assert.match(frameResult.errors.join('; '), /帧控制点 RMS 与声明值不一致/);
});
