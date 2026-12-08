'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Assembly = require('../core/mountain-plan-assembly.js');
const ROOT = path.resolve(__dirname, '..');

function plan(plotId, matrix) {
  return {
    plotId,
    frame: { units: 'm', sourceCrs: 'EPSG:4525', localToSource: matrix || [1, 0, 0, 1, 0, 0] },
    basemap: { calibration: { status: 'calibrated', rmsMeters: 0.01 } },
    site: { boundary: { outer: [[0, 0], [10, 0], [10, 5], [0, 5]], holes: [] } }
  };
}

test('boundary match transforms only the plan-local ring into source XY', () => {
  const sourceRing = [
    { x: 500, y: 200 }, { x: 500, y: 210 },
    { x: 495, y: 210 }, { x: 495, y: 200 }, { x: 500, y: 200 }
  ];
  const calibrated = plan('plot-7', [0, 1, -1, 0, 500, 200]);
  assert.equal(Assembly.matchesSiteBoundary(calibrated, sourceRing, 'EPSG:4525'), true);
  assert.equal(Assembly.matchesSiteBoundary(calibrated, sourceRing.map(p => ({ x: p.x + 1, y: p.y })), 'EPSG:4525'), false);
  assert.equal(Assembly.matchesSiteBoundary(calibrated, sourceRing, 'EPSG:4491'), false);
  assert.equal(Assembly.matchesSiteBoundary(calibrated, sourceRing, null), false);
});

test('placeholder binding requires explicit confirmation and a matching boundary', () => {
  const sourceRing = [[500, 200], [500, 210], [495, 210], [495, 200]];
  const demo = plan('demo-plot-1', [0, 1, -1, 0, 500, 200]);
  assert.equal(Assembly.bindPlanToPlot(demo, 'plot-7', sourceRing, 'EPSG:4525').error, 'placeholder-binding-not-confirmed');
  const bound = Assembly.bindPlanToPlot(demo, 'plot-7', sourceRing, 'EPSG:4525', () => true);
  assert.equal(bound.ok, true);
  assert.equal(bound.plan.plotId, 'plot-7');
  assert.equal(bound.reboundFrom, 'demo-plot-1');
  assert.equal(demo.plotId, 'demo-plot-1');
  assert.equal(Assembly.bindPlanToPlot(demo, 'plot-7', sourceRing.map(p => [p[0] + 1, p[1]]), 'EPSG:4525', () => true).error,
    'site-boundary-mismatch');
  assert.equal(Assembly.bindPlanToPlot(demo, 'plot-7', sourceRing, null, () => true).error, 'target-crs-unknown');
  assert.equal(Assembly.bindPlanToPlot(demo, 'plot-7', sourceRing, 'EPSG:4491', () => true).error, 'target-crs-mismatch');
});

test('ordinary mismatched plot identity stays blocked; identity frame accepts XY rings', () => {
  const ordinary = plan('plot-other');
  const ring = [[0, 0], [10, 0], [10, 5], [0, 5]];
  assert.equal(Assembly.bindPlanToPlot(ordinary, 'plot-7', ring, 'EPSG:4525').error, 'plot-id-mismatch');
  assert.equal(Assembly.bindPlanToPlot(plan('plot-7'), 'plot-7', ring, 'EPSG:4525').ok, true);
});

test('uncalibrated drafts may match the raw plot boundary but cannot bind a different shape', () => {
  const rawPlot = { schema: 'runye-mountain-plan', site: { boundary: { outer: [[0, 0], [10, 0], [10, 5], [0, 5]], holes: [] } } };
  const sameRingDifferentStartAndDirection = [{ x: 10, y: 5 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 }];
  assert.equal(Assembly.matchesUncalibratedSiteBoundary(rawPlot, sameRingDifferentStartAndDirection), true);
  assert.equal(Assembly.matchesUncalibratedSiteBoundary(rawPlot, sameRingDifferentStartAndDirection.map(p => ({ x: p.x + 1, y: p.y }))), false);
  assert.equal(Assembly.matchesUncalibratedSiteBoundary(Object.assign({}, rawPlot, { site: { boundary: { outer: [[0.02, 0], [10.02, 0], [10.02, 5], [0.02, 5]], holes: [] } } }), sameRingDifferentStartAndDirection), false);
});

test('draft import binds both saved plot identity and raw uncalibrated boundary', () => {
  const draft = { projectId: 'project-1', draftOf: 'runye-mountain-plan/v0.1', boundPlotId: 'plot-1',
    site: { boundary: { outer: [[0, 0], [10, 0], [10, 5], [0, 5]], holes: [] } } };
  const plot = { id: 'plot-1', poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }] };
  assert.equal(Assembly.matchesDraftToPlot(draft, 'plot-1', plot), true);
  assert.equal(Assembly.matchesDraftToPlot(Object.assign({}, draft, { boundPlotId: 'plot-other' }), 'plot-1', plot), false);
  assert.equal(Assembly.matchesDraftToPlot(Object.assign({}, draft, { site: { boundary: { outer: [[0, 0], [11, 0], [11, 5], [0, 5]], holes: [] } } }), 'plot-1', plot), false);
});

function validPlan(overrides = {}) {
  return Object.assign({
    schema: 'runye-mountain-plan', version: '0.1', projectId: 'project-1', plotId: 'plot-1', revision: 1, status: 'draft',
    frame: { id: 'local', units: 'm', sourceCrs: 'LOCAL_TEST_METERS', localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: false },
    basemap: { kind: 'none', sourceId: null, crs: null, calibration: { status: 'not-calibrated', rmsMeters: null, maxMeters: null } },
    site: { id: 'site-1', name: 'site', boundary: { outer: [[0, 0], [10, 0], [10, 5], [0, 5]], holes: [] }, features: [] },
    zones: [{ id: 'zone-1', name: 'zone', polygon: { outer: [[0, 0], [10, 0], [10, 5], [0, 5]], holes: [] }, targetAreaM2: null, locked: false, valveId: null }],
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { groups: [], agronomy: null, designLimits: null }, drawing: { annotations: [], visibleLayers: [] }
  }, overrides);
}

function persistFixture(plot, candidate) {
  const entries = new Map([['runye_plot_library', JSON.stringify([plot])]]);
  const localStorage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, String(value)), removeItem: key => entries.delete(key) };
  const document = { getElementById: () => null, addEventListener() {} };
  const ctx = { window: null, document, localStorage, console, JSON, Math, Date, URL, URLSearchParams, alert() {} };
  ctx.window = ctx; vm.createContext(ctx);
  for (const file of ['core/plot-library-store.js', 'core/mountain-plan-contract.js', 'core/mountain-plan-assembly.js', 'mod/inline-13.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return { result: ctx.runyePersistMountainPlan(candidate, 0), entries };
}

test('authoritative mountain-plan persistence rejects raw boundary mismatch without writing', () => {
  const original = { id: 'plot-1', poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }] };
  const changed = validPlan({ site: { id: 'site-1', name: 'site', boundary: { outer: [[1, 0], [11, 0], [11, 5], [1, 5]], holes: [] }, features: [] } });
  const fixture = persistFixture(original, changed);
  assert.equal(fixture.result.ok, false);
  assert.equal(fixture.result.error, 'site-boundary-or-crs-mismatch');
  assert.deepEqual(JSON.parse(fixture.entries.get('runye_plot_library'))[0], original);
});

test('authoritative mountain-plan persistence accepts matching raw draft boundary', () => {
  const original = { id: 'plot-1', poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }] };
  const fixture = persistFixture(original, validPlan());
  assert.equal(fixture.result.ok, true);
  assert.equal(JSON.parse(fixture.entries.get('runye_plot_library'))[0].mountainPlan.plotId, 'plot-1');
});

test('authoritative persistence requires stored CRS for an engineering frame', () => {
  const original = { id: 'plot-1', poly: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }, { x: 0, y: 5 }] };
  const engineered = validPlan({
    frame: { id: 'surveyed', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: true },
    basemap: { kind: 'calibrated-image', sourceId: 'survey', crs: 'EPSG:4525', calibration: { status: 'calibrated', rmsMeters: 0.01, maxMeters: 0.01 } }
  });
  const fixture = persistFixture(original, engineered);
  assert.equal(fixture.result.ok, false);
  assert.equal(fixture.result.error, 'site-boundary-or-crs-mismatch');
});
