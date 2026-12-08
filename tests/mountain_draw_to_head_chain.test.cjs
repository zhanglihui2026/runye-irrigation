'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Routes = require('../terrain/mountain-network-draft.js');
const Flow = require('../terrain/mountain-network-flow.js');
const Size = require('../terrain/mountain-pipe-sizing.js');
const Loss = require('../terrain/mountain-head-loss.js');
const Assembly = require('../core/mountain-plan-assembly.js');
require('../core/mountain-plan-contract.js');

test('drawn routes carry irregular zone demand through branch, main and trunk into a saved head trial', () => {
  const draft = {
    projectId: 'mountain-chain', revision: 0,
    site: { id: 'site', boundary: { outer: [[-20,-10],[40,-10],[40,30],[-20,30]], holes: [] }, features: [] },
    zones: [
      { id: 'a', name: '北坡', status: 'geometry-valid', locked: false, polygon: { outer: [[0,0],[20,0],[20,20],[10,18],[0,20]], holes: [] } },
      { id: 'b', name: '东坡', status: 'geometry-valid', locked: false, polygon: { outer: [[20,0],[30,0],[30,20],[25,18],[20,20]], holes: [] } }
    ],
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { agronomy: { tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 2 },
      groups: [{ id: 'both', zoneIds: ['a', 'b'] }], designLimits: { targetVelocity: 1.5 } },
    drawing: { annotations: [], visibleLayers: [] }
  };
  for (const [kind, vertices, id] of [
    ['trunk', [[-10,0],[0,0]], 'trunk'],
    ['main', [[0,0],[30,0]], 'main'],
    ['branch', [[10,0],[10,10]], 'branch-a'],
    ['branch', [[25,0],[25,10]], 'branch-b']
  ]) {
    const added = Routes.addRoute(draft.network, kind, vertices, { id, snapToleranceM: 0.5 });
    assert.equal(added.ok, true, id);
    draft.network = added.network;
  }
  for (const [zoneId, segmentId] of [['a','branch-a'], ['b','branch-b']]) {
    const segment = draft.network.segments.find(s => s.id === segmentId);
    const linked = Routes.linkZoneInlet(draft, zoneId, segmentId, segment.toNodeId);
    assert.equal(linked.ok, true, zoneId);
    draft.zones = linked.draft.zones;
    draft.devices = linked.draft.devices;
    draft.network = linked.draft.network;
  }
  const sourceNode = draft.network.segments.find(s => s.id === 'trunk').fromNodeId;
  const source = Routes.markSource(draft, sourceNode);
  assert.equal(source.ok, true);
  draft.devices = source.draft.devices;
  draft.network = source.draft.network;
  for (const [nodeId, elevationM] of [
    [sourceNode, 100],
    [draft.network.segments.find(s => s.id === 'branch-a').toNodeId, 105],
    [draft.network.segments.find(s => s.id === 'branch-b').toNodeId, 110]
  ]) {
    const entered = Routes.setNodeElevation(draft, nodeId, elevationM);
    assert.equal(entered.ok, true);
    draft.network = entered.network;
  }
  const flow = Flow.calculate(draft);
  assert.equal(flow.ok, true);
  const byPipe = Object.fromEntries(flow.segmentFlows.map(s => [s.segmentId, s.peakFlowM3h]));
  assert.ok(byPipe.trunk > byPipe['branch-a']);
  assert.ok(byPipe.trunk > byPipe['branch-b']);
  assert.equal(byPipe.trunk, flow.designFlowM3h);
  assert.equal(byPipe['branch-a'] + byPipe['branch-b'], byPipe.trunk);
  const sizing = Size.calculate(flow, draft.operation.designLimits.targetVelocity);
  const friction = Loss.calculate(draft, flow, sizing);
  const elevated = Loss.withElevation(draft, friction);
  assert.equal(sizing.ok, true);
  assert.equal(friction.ok, true);
  assert.equal(elevated.ok, true);
  assert.equal(elevated.paths.length, 2);
  const localLossAllowanceM = 2, outletPressureHeadM = 10;
  const required = elevated.worst.frictionAndRiseM + localLossAllowanceM + outletPressureHeadM;
  draft.operation.designLimits = Object.assign({}, draft.operation.designLimits,
    { sourcePressureHeadM: required - 0.1, outletPressureHeadM, localLossAllowanceM });
  const plan = JSON.parse(JSON.stringify(Assembly.mountainPlanFromDraft(draft, 'plot-chain')));
  assert.deepEqual(globalThis.RyMountainPlanContract.validate(plan).errors, []);
  const savedFlow = Flow.calculate(plan);
  const savedSize = Size.calculate(savedFlow, plan.operation.designLimits.targetVelocity);
  const savedLoss = Loss.calculate(plan, savedFlow, savedSize);
  const savedHead = Loss.checkSupply(Loss.withElevation(plan, savedLoss), plan.operation.designLimits);
  assert.equal(savedHead.ok, true);
  assert.equal(savedHead.allPathsSufficient, false);
  assert.ok(Math.abs(savedHead.worst.marginM + 0.1) < 1e-8);
  assert.equal(savedHead.headVerified, false);
  assert.equal(plan.status, 'draft', 'uncalibrated geometry cannot become an engineering plan');
});
