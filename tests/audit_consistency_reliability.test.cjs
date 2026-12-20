'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = process.env.RUNYE_AUDIT_TEST_ROOT || path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const plain = v => JSON.parse(JSON.stringify(v));
function storage() {
  const values = new Map();
  return { values, fail: () => false, get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(k) ?? null, removeItem(k) { if (this.fail(k, 'remove')) throw Error('quota'); values.delete(k); },
    setItem(k, v) { if (this.fail(k, 'set')) throw Error('quota'); values.set(k, String(v)); } };
}
function context(extra = {}) {
  const c = { console, localStorage: storage(), sessionStorage: storage(), ...extra };
  c.window = c; vm.createContext(c); return c;
}
function load(c, p) { vm.runInContext(read(p).replace(/^export\s+/gm, ''), c, { filename: p }); }
function uiFunctions(c, first, next) {
  const s = read('terrain/terrain-ui.js'), a = s.indexOf('  function ' + first + '('), b = s.indexOf('  function ' + next + '(', a);
  assert(a >= 0 && b > a); vm.runInContext(s.slice(a, b), c);
}
function service() { const c = context(); load(c, 'core/data-service.js'); c.data = c.createDataService(); return c; }

test('DS01 capture rejects false and stale bytes; apply requires explicit success', () => {
  const c = service(); c.localStorage.setItem('ry_plugin_capture_tmp_v1', '{"old":true}');
  c.runyeSaveProject = () => false;
  assert.equal(c.data.captureProject(), null);
  c.runyeSaveProject = (silent, key) => { c.localStorage.setItem(key, '{"new":true}'); return true; };
  assert.deepEqual(plain(c.data.captureProject()), { new: true });
  c.runyeLoadProject = () => false; assert.equal(c.data.applyProject({ test: 1 }), false);
  c.runyeLoadProject = () => true; assert.equal(c.data.applyProject({ test: 1 }), true);
  assert.equal(c.localStorage.getItem('ry_plugin_capture_tmp_v1'), null);
});

function archiveActions(c) {
  c.ctx = { data: c.data, events: { emit: () => c.emitted++ } }; c.emitted = 0; c.messages = []; c.toast = s => c.messages.push(s);
  c.renderList = () => {}; c.emitSaved = () => c.emitted++;
  const s = read('plugins/archive/main.js');
  vm.runInContext(s.slice(s.indexOf('function doSave('), s.indexOf('function emitSaved(')), c);
  vm.runInContext(s.slice(s.indexOf('function saveFeedback('), s.indexOf('/* ---------------- 生命周期')), c);
}
test('DS07 double failure never announces save or emits saved/loaded events', async () => {
  const c = service(); archiveActions(c);
  c.data.captureProject = () => ({ test: true }); c.data.readDiagram = () => null;
  c.localStorage.fail = () => true;
  c.doSave({ name: 'test' }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.emitted, 0); assert.match(c.messages.at(-1), /保存失败/);
  c.saveFeedback({ id: 'a' }, { cost: '100' }); await new Promise(resolve => setImmediate(resolve));
  assert.match(c.messages.at(-1), /保存失败/);
  c.confirm = () => true; c.data.applyProject = () => false;
  c.doOpen({ id: 'a', design: { projectSnapshot: { test: true } } }); assert.equal(c.emitted, 0);
});
test('DS08 deletion reports failed and partial copies truthfully', async () => {
  const c = service(); await c.data.saveArchive({ id: 'a' });
  c.localStorage.fail = () => true;
  assert.equal(await c.data.deleteArchive('a'), false);
  assert(await c.data.loadArchive('a'));
  c.CloudSync = { ready: true, uid: 'test', kvSet() {}, kvList() {}, kvRemove: () => true };
  const partial = await c.data.deleteArchive('a', { detailed: true });
  assert.equal(partial.ok, false); assert.equal(partial.partial, true);
  assert(await c.data.loadArchive('a', { source: 'local' }));
  c.localStorage.fail = () => false;
  assert.equal(await c.data.deleteArchive('a'), true);
});
test('DS09 cloud listing retains local-only archives and explicitly exposes conflicts', async () => {
  const c = service(); await c.data.saveArchive({ id: 'a', project: { name: 'local' } });
  c.CloudSync = { ready: true, uid: 'test', kvSet() {}, kvList: () => [] };
  assert.deepEqual(plain((await c.data.readArchives()).map(a => a.id)), ['a']);
  c.CloudSync.kvList = () => [{ value: { id: 'a', project: { name: 'cloud' } } }];
  c.CloudSync.kvGet = () => ({ id: 'a', project: { name: 'cloud' } });
  const rows = await c.data.readArchives();
  assert.equal(rows.length, 1); assert.equal(rows[0]._storage.conflict, true);
  assert.equal(rows[0].project.name, (await c.data.loadArchive('a')).project.name);
  assert.equal((await c.data.loadArchive('a', { source: 'local' })).project.name, 'local');
});

function terrain() { const c = context(); load(c, 'terrain/terrain-core.js'); c.D = c.RyTerrainData; return c; }
test('DS10 save/load preserves all 201 authored boundaries and fails on quota', () => {
  const c = terrain(), plots = Array.from({ length: 201 }, (_, i) => ({ id: 'plot-' + i, poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }));
  assert.equal(c.D.saveState({ plots }).ok, true);
  assert.equal(c.D.loadState().plots.length, 201);
  c.localStorage.fail = () => true; assert.equal(c.D.saveState({ plots }).ok, false);
  assert.equal(c.D.loadState().plots.length, 201);
});
test('DS11 terrain pre-read/ack protects replaced payloads and other tab tokens', () => {
  const c = context(); load(c, 'core/terrain-bridge-store.js'); const b = c.RyTerrainBridgeStore;
  assert.equal(b.writeIncoming({ name: 'A' }), true); const old = b.readIncoming();
  assert.equal(b.readIncoming().raw, old.raw);
  b.writeIncoming({ name: 'B' }); assert.equal(b.acknowledgeIncoming(old), false);
  const current = b.readIncoming(); assert.equal(current.value.name, 'B');
  c.localStorage.values.set(current.key, JSON.stringify({ changed: true }));
  assert.equal(b.acknowledgeIncoming(current), false);
  assert(c.sessionStorage.getItem(b.tabTokenKey));
});
test('DS11 quota restores prior plots and unit, retains handoff, then same receipt retries', () => {
  const c = terrain(); load(c, 'core/terrain-bridge-store.js'); const b = c.RyTerrainBridgeStore;
  const prior = [{ id: 'old', source: '在线地图', poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }];
  c.state = { plots: prior, _unit: 'sqm' }; assert.equal(c.D.saveState(c.state).ok, true);
  b.writeIncoming({ name: 'A', poly: [[18, 109], [18, 109.001], [18.001, 109.001], [18.001, 109]] });
  const before = b.readIncoming(); c.messages = []; c.banner = (kind, s) => c.messages.push(s); c.esc = String;
  c.setUnit = () => {}; c.persistAndRender = () => {};
  uiFunctions(c, 'consumeIncoming', 'terrainAccess');
  c.localStorage.fail = (key, op) => op === 'set'; c.consumeIncoming();
  assert.deepEqual(plain(c.state.plots), prior); assert.equal(c.state._unit, 'sqm');
  assert.equal(b.readIncoming().raw, before.raw); assert.match(c.messages.at(-1), /未保存/);
  c.localStorage.fail = () => false; c.consumeIncoming();
  assert.equal(c.D.loadState().plots.length, 1); assert.notEqual(c.D.loadState().plots[0].id, 'old');
  assert.equal(b.readIncoming(), null); assert.match(c.messages.at(-1), /已导入/);
});
test('DS12 startup does not delete same-name/same-area plots in different coordinate frames', () => {
  const c = terrain();
  c.state = { plots: ['local-wgs84@18,109', 'local-wgs84@19,110'].map((cs, i) => ({ id: 'p' + i, source: '在线地图', name: '同名', _cs: cs,
    poly: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] })) };
  const s = read('terrain/terrain-ui.js');
  if (s.includes('  function dedupePlots(')) { uiFunctions(c, 'dedupePlots', 'terrainAccess'); c.dedupePlots(); }
  assert.equal(c.state.plots.length, 2);
  c.D.saveState(c.state); assert.equal(c.D.loadState().plots.length, 2);
});
function demContext() {
  const c = terrain(); load(c, 'terrain/mountain-network-draft.js');
  const draft = c.D.createMountainDraft(); draft.revision = 1;
  const route = c.RyMountainNetworkDraft.addRoute(draft.network, 'trunk', [[0, 0], [10, 0]], { id: 't1' });
  assert.equal(route.ok, true); draft.network = route.network;
  c.state = { mountain: draft }; c.D.saveMountainDraft('unbound', draft, 0);
  Object.assign(c, { activeMountainPlotId: null, mountainUndo: [], mountainRedo: [], MountainG: null,
    mountainClone: plain, mountainSyncGroupInput() {}, drawCanvas() {}, mountainActiveParkIdSafe: () => 'unbound',
    messages: [], mountainStatus(s) { c.messages.push(s); } });
  uiFunctions(c, 'mountainSaveMutation', 'mountainInitSite'); uiFunctions(c, 'mountainSampleZ', 'mountainGenParkId'); return c;
}
test('DS13 actual route array points receive finite sampled heights and survive JSON', () => {
  const c = demContext(); c.usableElevPoints = () => [{ x: 0, y: 0, z: 100 }, { x: 10, y: 0, z: 110 }];
  c.mountainDemSampleFill(); const saved = c.D.loadMountainDraft('unbound');
  assert.deepEqual(plain(saved.network.nodes.map(n => n.elevationM)), [100, 110]); assert.equal(saved.revision, 2);
  saved.network.nodes[0].elevationM = 999; c.state.mountain = saved; c.mountainDemSampleFill();
  assert.equal(c.state.mountain.network.nodes[0].elevationM, 999);
});
test('DS13 invalid and distant samples do not save, advance revision or clear review flags', () => {
  for (const pts of [[{ x: 0, y: 0, z: NaN }], [{ x: 999, y: 999, z: 100 }]]) {
    const c = demContext(); c.state.mountain.network.nodes[0].elevationNeedsReview = true;
    c.usableElevPoints = () => pts; c.mountainDemSampleFill();
    assert.equal(c.D.loadMountainDraft('unbound').revision, 1); assert.equal(c.state.mountain.network.nodes[0].elevationNeedsReview, true);
    assert.equal(c.messages.some(s => s.includes('已按高程数据填充')), false);
  }
});
test('DS13 calibrated local nodes sample world-space RTK using the engineering frame', () => {
  const c = demContext(); load(c, 'terrain/mountain-basemap.js'); c.MountainA = c.RyMountainBasemap;
  c.state.mountain.frame = { units: 'm', localToSource: [1,0,0,1,37000000,2100000] };
  c.usableElevPoints = () => [{ x:37000000, y:2100000, z:100 }, { x:37000010, y:2100000, z:110 }];
  c.mountainDemSampleFill();
  assert.deepEqual(plain(c.D.loadMountainDraft('unbound').network.nodes.map(n=>n.elevationM)), [100,110]);
});
test('DS14 create/copy keeps saved new draft but never announces failed activation as switched', () => {
  const c = terrain(); c.D.setActiveParkId('park-old');
  c.state = { mountain: c.D.createMountainDraft() }; c.mountainClone = plain; c.messages = [];
  c.mountainStatus = s => c.messages.push(s); c.loaded = 0; c.loadMountainPlan = () => c.loaded++;
  c.localStorage.fail = (key, op) => op === 'set' && key.endsWith(':activePark');
  uiFunctions(c, 'mountainGenParkId', 'mountainParkDialog');
  assert.equal(c.mountainCreatePark('new'), null); assert.equal(c.mountainDuplicatePark(), null);
  assert.equal(c.D.listMountainDrafts().length, 2); assert.equal(c.D.getActiveParkId(), 'park-old'); assert.equal(c.loaded, 0);
  assert.match(c.messages.at(-1), /切换失败/); assert.equal(c.mountainSwitchPark('other'), false);
});

function undoContext() {
  const c = context({ document: { querySelector: () => ({ id: 'pipePlanSection' }), getElementById: () => null,
    addEventListener() {}, body: { appendChild() {} }, createElement: () => ({ style: {} }) },
    addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    MutationObserver: class { observe() {} } });
  c.primary = 2; c.private = 2;
  c.runyeSaveProject = (silent, key) => { c.localStorage.setItem(key, JSON.stringify({ value: c.primary })); return true; };
  c.runyeLoadProject = key => { c.primary = JSON.parse(c.localStorage.getItem(typeof key === 'string' ? key : key.key)).value; return true; };
  vm.runInContext(read('runye-undo.js').replace('  global.RyUndo = {', '  global.auditSnapshot = snapshotAll; global.auditSlot = curSlot;\n  global.RyUndo = {'), c);
  c.RyUndo.registerSource({ id: 'private', snapshot: () => String(c.private), restore(value) {
    c.private = Number(value);
    if (c.failPrivate && Number(value) === 1) throw Error('restore failed');
    return !c.returnFalse;
  } });
  c.primary = c.private = 1; const before = c.auditSnapshot();
  c.primary = c.private = 2; const after = c.auditSnapshot();
  const slot = c.auditSlot(); slot.stack = [before, after]; slot.top = 1; return c;
}
test('DS02 source throw rolls primary and private state back without moving undo cursor', () => {
  const c = undoContext(); c.failPrivate = true;
  assert.equal(c.RyUndo.undo(), false); assert.equal(c.primary, 2); assert.equal(c.private, 2); assert.equal(c.RyUndo.depth(), 1);
  c.failPrivate = false; assert.equal(c.RyUndo.undo(), true); assert.equal(c.primary, 1); assert.equal(c.private, 1);
  assert.equal(c.RyUndo.redo(), true); assert.equal(c.primary, 2); assert.equal(c.private, 2);
});
test('DS02 explicit false or missing source rejects composite restore', () => {
  const c = undoContext(); c.returnFalse = true; assert.equal(c.RyUndo.undo(), false); assert.equal(c.RyUndo.depth(), 1);
  c.returnFalse = false; c.auditSlot().stack[0] = JSON.stringify({ __composite: 1, p: '{"value":1}', src: { unavailable: '1' } });
  assert.equal(c.RyUndo.undo(), false); assert.equal(c.primary, 2);
});

function geometryContext() {
  const c = terrain();
  for (const p of ['terrain/mountain-basemap.js', 'terrain/mountain-zone-geometry.js', 'core/mountain-plan-contract.js', 'core/mountain-plan-assembly.js']) load(c, p);
  c.MountainA = c.RyMountainBasemap; c.MountainG = c.RyMountainZoneGeometry; c.MountainPlan = c.RyMountainPlanContract;
  return c;
}
function draftFixture(c) {
  const d = c.D.createMountainDraft();
  d.site = { boundary: { outer: [[0, 0], [100, 0], [100, 100], [0, 100]], holes: [] }, features: [] };
  d.zones = [{ id: 'z1', name: 'A', polygon: plain(d.site.boundary), locked: false, status: 'geometry-valid' }];
  return d;
}
test('DS03 restore rejects site/zone bow-ties, overlap and outside while preserving current draft and active identity', () => {
  for (const kind of ['site', 'zone', 'overlap', 'outside']) {
    const c = geometryContext(), draft = draftFixture(c);
    if (kind === 'site') draft.site.boundary.outer = [[0, 0], [100, 100], [100, 0], [0, 100]];
    if (kind === 'zone') draft.zones[0].polygon.outer = [[0, 0], [100, 100], [100, 0], [0, 100]];
    if (kind === 'overlap') draft.zones.push({ ...plain(draft.zones[0]), id: 'z2' });
    if (kind === 'outside') draft.zones[0].polygon.outer = [[90, 90], [110, 90], [110, 110], [90, 110]];
    const plan = c.RyMountainPlanAssembly.mountainPlanFromDraft(draft, 'B');
    c.state = { mountain: { sentinel: 'current' } }; c.activeMountainPlotId = 'A'; c.mountainClone = plain;
    c.mountainDraftFromPlan = plain; c.messages = []; c.mountainStatus = s => c.messages.push(s);
    uiFunctions(c, 'loadMountainPlan', 'mountainParkBtnSync');
    assert.equal(c.loadMountainPlan(plan, 'B'), null, kind);
    assert.equal(c.state.mountain.sentinel, 'current', kind); assert.equal(c.activeMountainPlotId, 'A', kind);
    assert.match(c.messages.at(-1), /恢复拒绝/);
  }
});
test('DS04 legacy engineering eligibility needs independently matching control pairs', () => {
  const c = geometryContext(), draft = draftFixture(c);
  draft.frame = { id: 'frame', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: true };
  draft.basemap = { kind: 'calibrated-image', calibration: { status: 'calibrated', rmsMeters: 0, controlPoints: 4 } };
  const a = c.RyMountainPlanAssembly;
  assert.equal(a.isCalibrationReady(draft), false); assert.equal(a.planReadiness(draft, 'A').ok, false);
  draft.basemap.calibration.controlPointPairs = [[0, 0], [100, 0], [0, 100], [100, 100]].map(p => ({ local: p, world: p, weight: 1 }));
  assert.equal(a.isCalibrationReady(draft), true); assert.equal(a.planReadiness(draft, 'A').ok, true);
  draft.basemap.calibration.controlPointPairs[0].world = [5, 5]; assert.equal(a.isCalibrationReady(draft), false);
});
test('DS03 local restore rejects corrupt stored geometry and status contradictions without replacing the open draft', () => {
  const c = geometryContext(), draft = draftFixture(c);
  draft.zones[0].polygon.outer = [[0,0],[100,100],[100,0],[0,100]];
  draft.revision = 1; c.D.saveMountainDraft('unbound', draft, 0);
  c.state = { mountain: { sentinel:true } }; c.activeMountainPlotId = null;
  c.mountainClone = plain; c.mountainActiveParkIdSafe = () => 'unbound'; c.mountainStatus = () => {};
  uiFunctions(c, 'loadMountainPlan', 'mountainParkBtnSync');
  assert.equal(c.loadMountainPlan(null, null), null); assert.equal(c.state.mountain.sentinel, true);
  const plan = c.RyMountainPlanAssembly.mountainPlanFromDraft(draftFixture(c), 'A');
  plan.status = 'geometry-valid'; c.mountainDraftFromPlan = plain;
  assert.equal(c.loadMountainPlan(plan, 'A'), null); assert.equal(c.state.mountain.sentinel, true);
});

test('release assertion accepts newer releases while rejecting missing or older versions', () => {
  const { assertReleaseAtLeast } = require('./_verhash_lib.cjs');
  assert.doesNotThrow(() => assertReleaseAtLeast("const VERSION = 'v1242-consistency-reliability';",1241));
  assert.throws(() => assertReleaseAtLeast("const VERSION = 'v1240-test';",1241));
  assert.throws(() => assertReleaseAtLeast('',1241));
});
test('DS05 caliber explanation matches actual material audit use of session overrides', () => {
  const c = context(); load(c, 'runye-material-audit.js');
  const geometry = { frontPipe: [], mainPipes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]], branchPipes: [] };
  const audit = c.RyMaterialAudit;
  const bucket = audit.buckets(geometry, { frontPipe: { od: 200 }, mainPipe: { od: 110 }, branchPipe: { od: 63 } }, { calibersMap: () => ({ 'main-0': 160 }) }, () => false);
  assert.deepEqual(plain(bucket.main), [{ od: 160, len: 100 }]);
  assert.doesNotMatch(read('mod/inline-27.js'), /改径只影响图面标注与估算，不进材料清单与正式水力计算/);
});
test('DS06 drawing labels and hydraulic evidence use the same exclusion-net area', () => {
  const c = geometryContext(); load(c, 'terrain/mountain-drawing.js');
  const fixtureSource = fs.readFileSync(path.join(__dirname, 'mountain_drawing.test.cjs'), 'utf8');
  vm.runInContext(fixtureSource.slice(fixtureSource.indexOf('function fixture()'), fixtureSource.indexOf("test('")), c);
  const plan = c.fixture(), hyd = c.hydraulics();
  plan.site.features.push({ id: 'exclusion', kind: 'exclude', source: 'manual', locked: false, excludeFromIrrigation: true,
    geometry: { type: 'polygon', outer: [[10, 60], [20, 60], [20, 70], [10, 70]], holes: [] } });
  hyd.zoneRows.forEach(row => { row.areaM2 = c.MountainG.irrigationArea(plan.zones.find(z => z.id === row.zoneId).polygon, plan.site); });
  const result = c.RyMountainDrawing.build(plan, hyd);
  assert.equal(result.ok, true); assert.equal(result.warnings.some(w => w.code === 'hydraulics-incomplete'), false);
  const z = plan.zones.find(z => z.id === 'z5');
  assert(result.labels.some(label => label.targetId === z.id && label.text.includes((c.MountainG.irrigationArea(z.polygon, plan.site) / 666.67).toFixed(1) + '亩')));
});
