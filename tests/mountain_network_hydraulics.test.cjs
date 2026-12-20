const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../terrain/mountain-network-hydraulics.js');
const hc = require('../hydraulic-calc/hc-core.js');

function sample() {
  const nodes = [{ id: 'source', point: [-30, 100], kind: 'source' },
    { id: 'split', point: [0, 100], kind: 'junction' }];
  const segments = [{ id: 'trunk', kind: 'trunk', fromNodeId: 'source', toNodeId: 'split',
    vertices: [[-30, 100], [0, 100]], material: 'PE' }];
  const devices = [{ id: 'reservoir', kind: 'reservoir', nodeId: 'source', properties: {} }];
  const zones = [], zoneInlets = [];
  [150, 50].forEach((y, row) => {
    let upstream = 'split';
    let previous = [0, 100];
    for (let col = 0; col < 4; col++) {
      const n = row * 4 + col + 1;
      const x = col * 75 + 37.5;
      const valveNode = `valve-node-${n}`;
      const endNode = `end-${n}`;
      nodes.push({ id: valveNode, point: [x, y], kind: 'valve' });
      nodes.push({ id: endNode, point: [x, y + (row === 0 ? 25 : -25)], kind: 'outlet' });
      segments.push({ id: `main-${n}`, kind: 'main', fromNodeId: upstream,
        toNodeId: valveNode, vertices: [previous, [x, y]], material: 'PE' });
      segments.push({ id: `branch-${n}`, kind: 'branch', fromNodeId: valveNode,
        toNodeId: endNode, vertices: [[x, y], [x, y + (row === 0 ? 25 : -25)]], material: 'PE' });
      devices.push({ id: `valve-${n}`, kind: 'valve', nodeId: valveNode, properties: {} });
      zoneInlets.push({ zoneId: `z-${n}`, valveDeviceId: `valve-${n}`, segmentId: `branch-${n}` });
      const x0 = col * 75;
      const y0 = row === 0 ? 100 : 0;
      zones.push({ id: `z-${n}`, name: `zone ${n}`, valveId: `valve-${n}`, locked: false,
        polygon: { outer: [[x0, y0], [x0 + 75, y0], [x0 + 75, y0 + 100], [x0, y0 + 100]], holes: [] } });
      upstream = valveNode;
      previous = [x, y];
    }
  });
  const localLossMBySegmentId = Object.fromEntries(segments.map(s => [s.id, 0]));
  const zoneElevationMById = Object.fromEntries(zones.map(z => [z.id, 10]));
  return { revision: 4, frame: { engineeringEligible: true, localToSource: [1,0,0,1,0,0] },
    basemap: { calibration: { status: 'calibrated', rmsMeters: 0,
      controlPointPairs: [[0,0],[100,0],[0,100],[100,100]].map(local => ({local, world:local.slice(), weight:1})) } }, zones, devices,
    network: { nodes, segments, zoneInlets }, operation: {
      groups: [{ id: 'upper', name: 'upper', zoneIds: ['z-1', 'z-2', 'z-3', 'z-4'] },
        { id: 'lower', name: 'lower', zoneIds: ['z-5', 'z-6', 'z-7', 'z-8'] }],
      agronomy: { confirmed: true, plantingDensityPerM2: 0.1, emittersPerPlant: 2, emitterFlowLph: 2 },
      designLimits: { pipeSeriesMm: [50, 63, 75, 90], sdr: 13.6, hazenC: 150,
        targetVelocityMps: 1.2, maxVelocityMps: 2, requiredInletPressureM: 10,
        sourceElevationM: 0, zoneElevationMById, localLossMBySegmentId, safetyFactor: 1.1 }
    } };
}

test('G3: eight zones form two group paths with downstream segment flows', () => {
  const plan = sample();
  const before = JSON.stringify(plan);
  const out = M.analyze(plan, { currentRevision: 4 });
  assert.equal(JSON.stringify(plan), before);
  assert.equal(out.status, 'hydraulics-verified');
  assert.equal(out.errors.length, 0);
  assert.deepEqual(out.groupRows.map(r => r.flowM3h), [12, 12]);
  assert.equal(out.zoneRows.length, 8);
  assert(out.zoneRows.every(r => r.connected && r.flowM3h === 3 && r.requiredHeadM > 0));
  assert.equal(out.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk').flowM3h, 12);
  assert.equal(out.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'main-4').flowM3h, 3);
  const trunk = out.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk');
  assert.equal(trunk.units.flowM3h, 'm3/h');
  assert.equal(trunk.inputEvidence.geometry, 'network.segments.trunk.vertices');
  assert.equal(trunk.missingInputs.length, 0);
});

test('mixed irrigation uses the same zone and group flows as step 2', () => {
  const plan = sample();
  plan.operation.designLimits.pipeSeriesMm = [50, 63, 75, 90, 110, 160, 200];
  plan.network.segments.find(s => s.id === 'trunk').chosenOuterDiameterMm = 200;
  plan.network.segments.find(s => s.id === 'trunk').manualOverrideReason = 'fixed pipe for comparison';
  const Demand = require('../terrain/mountain-flow-demand.js');
  Object.assign(plan.operation.agronomy, { tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 1 });
  plan.operation.zoneParams = { 'z-1': { mode: 'sprinkler', spacingM: 10, headFlowM3h: 0.2, layout: 'square' } };
  const expected = Demand.calculate(plan.zones, plan.operation.agronomy, plan.operation.groups, plan.operation.zoneParams);
  const before = JSON.stringify(plan);
  const out = M.analyze(plan);
  assert.equal(out.status, 'hydraulics-verified');
  assert.equal(JSON.stringify(plan), before);
  assert.deepEqual(out.groupRows.map(r => r.flowM3h), expected.groupFlows.map(r => r.flowM3h));
  for (const zone of expected.zoneFlows) assert.equal(out.zoneRows.find(r => r.zoneId === zone.zoneId).flowM3h, zone.flowM3h);
  assert.equal(out.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk').flowM3h, 60);
  plan.operation.zoneParams['z-1'].headFlowM3h = 0.4;
  const changed = M.analyze(plan);
  assert.equal(changed.groupRows[0].flowM3h, 75);
  const trunkLoss = result => result.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk').frictionLossM;
  assert(trunkLoss(changed) > trunkLoss(out));
});

test('per-zone inputs do not fall back to obsolete density values when incomplete', () => {
  const plan = sample();
  plan.operation.zoneParams = { 'z-1': { mode: 'sprinkler', spacingM: 10 } };
  const out = M.analyze(plan);
  assert.notEqual(out.status, 'hydraulics-verified');
  assert.equal(out.requiredHeadM, null);
  assert(out.errors.some(e => e.code === 'zone-params-missing' && e.objectId === 'z-1'));
  assert(out.zoneRows.every(r => r.flowM3h === null));
});

test('spacing-based demand defaults ungrouped zones to independent irrigation', () => {
  const plan = sample();
  plan.operation.agronomy = { confirmed: true, tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 1 };
  plan.operation.groups = [];
  const out = M.analyze(plan);
  assert.equal(out.status, 'hydraulics-verified');
  assert.equal(out.groupRows.length, 8);
  assert(out.groupRows.every(r => r.flowM3h === 15 && r.zoneIds.length === 1));
});

test('one physical pipe keeps the same diameter in every irrigation group', () => {
  const plan = sample();
  plan.operation.groups = [{ id: 'one', zoneIds: ['z-1'] }, { id: 'seven', zoneIds: plan.zones.slice(1).map(z => z.id) }];
  const result = M.analyze(plan);
  assert.equal(result.status, 'hydraulics-verified');
  const trunk = result.segmentRows.filter(r => r.segmentId === 'trunk');
  assert.equal(trunk[0].appliedOuterDiameterMm, trunk[1].appliedOuterDiameterMm);
  assert.equal(trunk[0].peakFlowM3h, 21);
  for (const row of trunk) assert.equal(row.frictionLossM,
    hc.hazen(row.lengthM, row.flowM3h, hc.innerDiamForSdr(row.appliedOuterDiameterMm, 13.6), 150));
  const Flow = { ok: true, segmentFlows: [{ segmentId: 'trunk', kind: 'trunk', peakFlowM3h: 21 }] };
  const Size = require('../terrain/mountain-pipe-sizing.js');
  const sized = Size.calculate(Flow, 1.2, { designLimits: plan.operation.designLimits, network: plan.network });
  assert.equal(sized.pipePicks[0].outerDiameterMm, trunk[0].appliedOuterDiameterMm);
});

test('safety factor below one and duplicate IDs cannot be verified', () => {
  const plan = sample();
  plan.operation.designLimits.safetyFactor = 0.1;
  assert.notEqual(M.analyze(plan).status, 'hydraulics-verified');
  for (const domain of ['nodes', 'segments']) {
    const broken = sample();
    broken.network[domain].push(JSON.parse(JSON.stringify(broken.network[domain][0])));
    const result = M.analyze(broken);
    assert.equal(result.status, 'unverified');
    assert(result.errors.some(e => e.code === 'duplicate-or-invalid-id'));
  }
});

test('available supply head reduces added pump head and per-zone pressure is applied', () => {
  const plan = sample();
  const before = M.analyze(plan);
  plan.operation.designLimits.sourcePressureHeadM = 5;
  const after = M.analyze(plan);
  assert.equal(after.requiredHeadM, before.requiredHeadM - 5);
  assert.equal(after.groupRows[0].totalRequiredHeadM, before.groupRows[0].requiredHeadM);
  plan.operation.designLimits.sourcePressureHeadM = 1000;
  assert.equal(M.analyze(plan).requiredHeadM, 0);
  plan.operation.designLimits.sourcePressureHeadM = 0;
  plan.operation.agronomy = { confirmed: true, tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 0.4 };
  plan.operation.zoneParams = Object.fromEntries(plan.zones.map(z => [z.id,
    { mode: 'drip', tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 0.4, requiredInletPressureM: 10 }]));
  const base = M.analyze(plan);
  plan.operation.zoneParams['z-1'].requiredInletPressureM = 30;
  const raised = M.analyze(plan);
  assert.equal(raised.status, 'hydraulics-verified');
  assert(Math.abs(raised.zoneRows[0].requiredHeadM - base.zoneRows[0].requiredHeadM - 22) < 1e-9);
});

test('a broken main isolates only the downstream zones', () => {
  const plan = sample();
  plan.network.nodes.find(n => n.id === 'valve-node-5').point = [40, 50];
  const out = M.analyze(plan);
  assert.equal(out.status, 'unverified');
  assert(out.errors.some(e => e.code === 'segment-endpoint-mismatch'));
  assert(out.errors.some(e => ['network-island', 'unbound-zone-inlet'].includes(e.code) && e.objectId === 'z-5'));
  assert(out.zoneRows.filter(r => r.groupId === 'upper').every(r => r.connected));
  assert(out.groupRows.find(r => r.groupId === 'upper').requiredHeadM > 0);
  assert(out.zoneRows.filter(r => r.groupId === 'lower').some(r => !r.connected));
});

test('missing emitter evidence preserves topology but gives no invented flow or head', () => {
  const plan = sample();
  delete plan.operation.agronomy.emitterFlowLph;
  const out = M.analyze(plan);
  assert.equal(out.status, 'network-valid');
  assert(out.missingInputs.includes('operation.agronomy.emitterFlowLph'));
  assert.equal(out.requiredHeadM, null);
  assert(out.groupRows.every(r => r.flowM3h === null));
});

test('revision mismatch makes old results stale', () => {
  const out = M.analyze(sample(), { currentRevision: 5 });
  assert.equal(out.status, 'stale');
  assert.equal(out.requiredHeadM, null);
  assert.equal(out.segmentRows.length, 0);
});

test('more emitter demand can increase suggested trunk diameter', () => {
  const plan = sample();
  const low = M.analyze(plan).segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk');
  plan.operation.agronomy.emitterFlowLph *= 2;
  const high = M.analyze(plan).segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk');
  assert(high.suggestedOuterDiameterMm > low.suggestedOuterDiameterMm);
});

test('a recorded manual diameter stays separate from the recommendation', () => {
  const plan = sample();
  const trunk = plan.network.segments.find(s => s.id === 'trunk');
  trunk.chosenOuterDiameterMm = 90;
  trunk.manualOverrideReason = 'existing stock';
  const row = M.analyze(plan).segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk');
  assert.equal(row.chosenOuterDiameterMm, 90);
  assert.equal(row.appliedOuterDiameterMm, 90);
  assert.equal(row.manualOverrideReason, 'existing stock');
});

test('friction uses the existing hydraulic core and a longer path raises required head', () => {
  const plan = sample();
  const first = M.analyze(plan);
  const row = first.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk');
  assert.equal(row.frictionLossM, hc.hazen(row.lengthM, row.flowM3h,
    hc.innerDiamForSdr(row.appliedOuterDiameterMm, 13.6), 150));
  const oldHead = first.groupRows.find(r => r.groupId === 'upper').requiredHeadM;
  plan.network.segments.find(s => s.id === 'trunk').vertices = [[-30, 100], [-15, 130], [0, 100]];
  const longer = M.analyze(plan);
  assert(longer.groupRows.find(r => r.groupId === 'upper').requiredHeadM > oldHead);
});

test('a missing elevation or uncalibrated basemap never yields a verified head', () => {
  const plan = sample();
  delete plan.operation.designLimits.zoneElevationMById['z-2'];
  let out = M.analyze(plan);
  assert.equal(out.requiredHeadM, null);
  assert(out.missingInputs.includes('operation.designLimits.zoneElevationMById.z-2'));
  assert(out.zoneRows.find(r => r.zoneId === 'z-3').requiredHeadM > 0);
  assert.equal(out.zoneRows.find(r => r.zoneId === 'z-2').requiredHeadM, null);
  plan.operation.designLimits.zoneElevationMById['z-2'] = 10;
  plan.basemap.calibration.status = 'not-calibrated';
  out = M.analyze(plan);
  assert.equal(out.requiredHeadM, null);
  assert(out.missingInputs.includes('basemap.calibration'));
});

test('wrong valve and undocumented manual diameter fail without replacing input', () => {
  const plan = sample();
  plan.network.zoneInlets[0].valveDeviceId = 'reservoir';
  plan.network.segments.find(s => s.id === 'trunk').chosenOuterDiameterMm = 90;
  const before = JSON.stringify(plan);
  const out = M.analyze(plan);
  assert.equal(JSON.stringify(plan), before);
  assert(out.errors.some(e => e.code === 'unbound-zone-inlet' && e.objectId === 'z-1'));
  assert(out.errors.some(e => e.code === 'invalid-manual-diameter' && e.objectId === 'trunk'));
});

test('a path cycle and duplicate group zone cannot claim a hydraulic result', () => {
  const plan = sample();
  plan.operation.groups[0].zoneIds.push('z-1');
  const out = M.analyze(plan);
  assert(out.errors.some(e => e.code === 'duplicate-group-zone'));
  assert.notEqual(out.status, 'hydraulics-verified');
  const cycle = sample();
  cycle.network.segments.push({ id: 'back-edge', kind: 'main', fromNodeId: 'valve-node-2',
    toNodeId: 'valve-node-1', vertices: [[112.5, 150], [37.5, 150]] });
  const cycled = M.analyze(cycle);
  assert(cycled.errors.some(e => e.code === 'duplicate-junction' || e.code === 'network-cycle'));
  assert.notEqual(cycled.status, 'hydraulics-verified');
});

test('a geometrically invalid branch is excluded from connectivity and flow paths', () => {
  const plan = sample();
  plan.network.segments.find(s => s.id === 'branch-1').vertices[1] = [999, 999];
  const out = M.analyze(plan);
  assert(out.errors.some(e => e.code === 'segment-endpoint-mismatch' && e.objectId === 'branch-1'));
  assert(out.errors.some(e => e.code === 'unbound-zone-inlet' && e.objectId === 'z-1'));
  assert.equal(out.zoneRows.find(r => r.zoneId === 'z-1').connected, false);
  assert.equal(out.requiredHeadM, null);
});

test('a directed island cycle and reversed main cannot be presented as connected', () => {
  const cycle = sample();
  const main1 = cycle.network.segments.find(s => s.id === 'main-1');
  main1.fromNodeId = 'valve-node-2';
  main1.vertices = [[112.5, 150], [37.5, 150]];
  const cycled = M.analyze(cycle);
  assert(cycled.errors.some(e => e.code === 'network-cycle' && e.objectId === 'z-1'));
  assert.equal(cycled.zoneRows.find(r => r.zoneId === 'z-1').connected, false);

  const reverse = sample();
  const seg = reverse.network.segments.find(s => s.id === 'main-5');
  [seg.fromNodeId, seg.toNodeId] = [seg.toNodeId, seg.fromNodeId];
  seg.vertices.reverse();
  const reversed = M.analyze(reverse);
  assert(reversed.errors.some(e => e.code === 'network-island' && e.objectId === 'z-5'));
  assert.equal(reversed.zoneRows.find(r => r.zoneId === 'z-5').connected, false);
});

test('missing local loss in one group does not erase the other group head regardless of order', () => {
  const plan = sample();
  delete plan.operation.designLimits.localLossMBySegmentId['branch-5'];
  plan.operation.groups.reverse();
  const out = M.analyze(plan);
  assert.equal(out.status, 'network-valid');
  assert.equal(out.groupRows.find(r => r.groupId === 'lower').requiredHeadM, null);
  assert(out.groupRows.find(r => r.groupId === 'upper').requiredHeadM > 0);
  assert.equal(out.groupRows.find(r => r.groupId === 'upper').missingInputs.length, 0);
  assert(out.groupRows.find(r => r.groupId === 'lower').missingInputs.includes('operation.designLimits.localLossMBySegmentId.branch-5'));
  assert.equal(out.requiredHeadM, null);
});

test('invalid node coordinates and nonpositive manual diameter fail closed', () => {
  const plan = sample();
  plan.network.nodes.find(n => n.id === 'valve-node-1').point = null;
  plan.network.segments.find(s => s.id === 'trunk').chosenOuterDiameterMm = 0;
  plan.network.segments.find(s => s.id === 'trunk').manualOverrideReason = 'incorrect entry';
  const out = M.analyze(plan);
  assert(out.errors.some(e => e.code === 'segment-endpoint-mismatch'));
  assert(out.errors.some(e => e.code === 'invalid-manual-diameter' && e.objectId === 'trunk'));
  assert.equal(out.requiredHeadM, null);
});

test('an unassigned zone remains visible with its missing group assignment', () => {
  const plan = sample();
  plan.operation.groups[1].zoneIds.pop();
  const out = M.analyze(plan);
  const unassigned = out.zoneRows.find(r => r.zoneId === 'z-8');
  assert.equal(unassigned.groupId, null);
  assert.equal(unassigned.flowM3h, 3);
  assert(unassigned.missingInputs.includes('operation.groups.zoneIds.z-8'));
  assert(out.groupRows.find(r => r.groupId === 'upper').requiredHeadM > 0);
  assert.equal(out.groupRows.find(r => r.groupId === 'upper').missingInputs.length, 0);
  assert.equal(out.status, 'network-valid');
  assert.equal(out.requiredHeadM, null);
});

test('SDR at or below two cannot yield a physical bore or verified head', () => {
  for (const sdr of [1.5, 2]) {
    const plan = sample();
    plan.operation.designLimits.sdr = sdr;
    const out = M.analyze(plan);
    assert.equal(out.status, 'network-valid');
    assert.equal(out.requiredHeadM, null);
    assert(out.missingInputs.includes('operation.designLimits.sdr'));
    assert(out.segmentRows.every(r => r.candidateDiameters.length === 0));
  }
});

test('detached cycle and duplicate terminal connection are rejected globally', () => {
  const cycle = sample();
  cycle.network.nodes.push({ id: 'island-a', point: [500, 500], kind: 'junction' });
  cycle.network.nodes.push({ id: 'island-b', point: [550, 500], kind: 'junction' });
  cycle.network.segments.push({ id: 'island-ab', kind: 'main', fromNodeId: 'island-a',
    toNodeId: 'island-b', vertices: [[500, 500], [550, 500]] });
  cycle.network.segments.push({ id: 'island-ba', kind: 'main', fromNodeId: 'island-b',
    toNodeId: 'island-a', vertices: [[550, 500], [500, 500]] });
  const cycled = M.analyze(cycle);
  assert(cycled.errors.some(e => e.code === 'network-cycle'));
  assert(cycled.errors.some(e => e.code === 'network-island' && e.objectId === 'island-ab'));
  assert.equal(cycled.status, 'unverified');
  assert.equal(cycled.requiredHeadM, null);

  const duplicate = sample();
  duplicate.network.segments.push({ id: 'branch-extra', kind: 'branch',
    fromNodeId: 'valve-node-2', toNodeId: 'end-1',
    vertices: [[112.5, 150], [37.5, 175]] });
  const doubled = M.analyze(duplicate);
  assert(doubled.errors.some(e => e.code === 'duplicate-junction' && e.objectId === 'end-1'));
  assert.equal(doubled.status, 'unverified');
  assert.equal(doubled.requiredHeadM, null);
});

test('G4: missing emitter flow and elevation retains topology without invented hydraulics', () => {
  const plan = sample();
  delete plan.operation.agronomy.emitterFlowLph;
  delete plan.operation.designLimits.zoneElevationMById['z-1'];
  const out = M.analyze(plan);
  assert.equal(out.status, 'network-valid');
  assert(out.missingInputs.includes('operation.agronomy.emitterFlowLph'));
  assert(out.missingInputs.includes('operation.designLimits.zoneElevationMById.z-1'));
  assert.equal(out.groupRows.find(r => r.groupId === 'upper').flowM3h, null);
  assert.equal(out.requiredHeadM, null);
  assert(out.zoneRows.every(r => r.connected));
});

test('single-zone path loss matches the existing path engine when one branch carries full zone flow', () => {
  const pipePath = require('../hydraulic-calc/pipe-path-loss.js');
  const plan = sample();
  plan.operation.groups = [{ id: 'single', name: 'single', zoneIds: ['z-1'] }];
  const out = M.analyze(plan);
  const rows = out.segmentRows.filter(r => r.groupId === 'single');
  const trunk = rows.find(r => r.segmentId === 'trunk');
  const main = rows.find(r => r.segmentId === 'main-1');
  const branch = rows.find(r => r.segmentId === 'branch-1');
  const localPathLoss = trunk.totalLossM + main.totalLossM + branch.totalLossM;
  const legacy = pipePath.calculate({
    zones: [{ zi: 1, flow: 3, run: 0, main: main.lengthM, branch: branch.lengthM }],
    groups: [[1]], sourceDistance: trunk.lengthM, branchCount: 1, branchF: 1,
    frontOd: trunk.appliedOuterDiameterMm, mainOd: main.appliedOuterDiameterMm,
    branchOd: branch.appliedOuterDiameterMm, calibers: {},
    innerDiam: od => hc.innerDiamForSdr(od, 13.6), hazen: hc.hazen
  });
  assert(Math.abs(localPathLoss - legacy.worst.total) < 1e-9);
});

test('moving a zone between irrigation groups recalculates group and shared trunk demand', () => {
  const plan = sample();
  const first = M.analyze(plan);
  assert.deepEqual(first.groupRows.map(r => r.flowM3h), [12, 12]);
  plan.operation.groups[0].zoneIds.pop();
  plan.operation.groups[1].zoneIds.push('z-4');
  const moved = M.analyze(plan);
  assert.deepEqual(moved.groupRows.map(r => r.flowM3h), [9, 15]);
  assert.equal(moved.segmentRows.find(r => r.groupId === 'upper' && r.segmentId === 'trunk').flowM3h, 9);
  assert.equal(moved.segmentRows.find(r => r.groupId === 'lower' && r.segmentId === 'trunk').flowM3h, 15);
  assert.equal(moved.zoneRows.find(r => r.zoneId === 'z-4').groupId, 'lower');
});

test('raising the farthest zone increases that group required head', () => {
  const plan = sample();
  const before = M.analyze(plan).groupRows.find(r => r.groupId === 'upper').requiredHeadM;
  plan.operation.designLimits.zoneElevationMById['z-4'] = 20;
  const after = M.analyze(plan).groupRows.find(r => r.groupId === 'upper').requiredHeadM;
  assert(after > before);
});
