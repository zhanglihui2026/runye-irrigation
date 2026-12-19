/* Mountain irrigation network analysis. Pure data in, pure data out. */
(function (root, factory) {
  var hc = typeof module !== 'undefined' && module.exports
    ? require('../hydraulic-calc/hc-core.js') : root.RyHcCore;
  var design = typeof module !== 'undefined' && module.exports
    ? require('../hydraulic-calc/design-core.js') : root.RyDesignCore;
  var demand = typeof module !== 'undefined' && module.exports
    ? require('./mountain-flow-demand.js') : root.RyMountainFlowDemand;
  var sizing = typeof module !== 'undefined' && module.exports
    ? require('./mountain-pipe-sizing.js') : root.RyMountainPipeSizing;
  var assembly = typeof module !== 'undefined' && module.exports
    ? require('../core/mountain-plan-assembly.js') : root.RyMountainPlanAssembly;
  var routes = typeof module !== 'undefined' && module.exports ? require('./mountain-network-draft.js') : root.RyMountainNetworkDraft;
  var api = factory(hc, design, demand, sizing, function () { return assembly || root.RyMountainPlanAssembly; }, routes);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RyMountainNetworkHydraulics = api;
})(typeof window !== 'undefined' ? window : globalThis, function (hc, design, demand, sizing, assembly, routes) {
  'use strict';
  var SCHEMA = 'runye-mountain-hydraulics';
  var VERSION = '0.1';
  function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
  function positive(n) { return finite(n) && n > 0; }
  function list(v) { return Array.isArray(v) ? v : []; }
  function mapById(items) {
    var out = Object.create(null);
    list(items).forEach(function (item) { if (item && typeof item.id === 'string') out[item.id] = item; });
    return out;
  }
  function area(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    var sum = 0;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length];
      if (!Array.isArray(a) || !Array.isArray(b) || !finite(a[0]) || !finite(a[1]) || !finite(b[0]) || !finite(b[1])) return null;
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(sum) / 2;
  }
  function zoneArea(zone) {
    var polygon = zone && zone.polygon;
    if (!polygon) return null;
    var outer = area(polygon.outer);
    if (outer === null) return null;
    var holes = list(polygon.holes);
    for (var i = 0; i < holes.length; i++) {
      var a = area(holes[i]);
      if (a === null) return null;
      outer -= a;
    }
    return outer > 0 ? outer : null;
  }
  function length(vertices) {
    var total = 0;
    if (!Array.isArray(vertices) || vertices.length < 2) return null;
    for (var i = 1; i < vertices.length; i++) {
      var a = vertices[i - 1], b = vertices[i];
      if (!Array.isArray(a) || !Array.isArray(b) || !finite(a[0]) || !finite(a[1]) || !finite(b[0]) || !finite(b[1])) return null;
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return total > 0 ? total : null;
  }
  function analyze(plan, options) {
    options = options || {};
    var revision = plan && plan.revision;
    var result = { schema: SCHEMA, version: VERSION, designRevision: revision,
      status: 'unverified', missingInputs: [], errors: [], zoneRows: [], segmentRows: [],
      groupRows: [], requiredHeadM: null, method: {
        topology: 'directed-node-id-path', flow: 'zone-area-times-confirmed-emitter-demand',
        diameter: 'RyDesignCore.pipes; velocity-constrained nearest target',
        friction: 'RyHcCore.hazen; RyHcCore.innerDiamForSdr',
        branchModel: 'one zone feeder segment carries full zone flow; parallel laterals are outside this result',
        head: 'RyHcCore.head; explicit elevation, pressure and local-loss inputs'
      } };
    function error(code, objectId, detail) { result.errors.push({ code: code, objectId: objectId, detail: detail }); }
    function missing(name) { if (result.missingInputs.indexOf(name) < 0) result.missingInputs.push(name); }
    if (!plan || !Number.isSafeInteger(revision) || revision < 0) {
      error('invalid-plan', null, 'revision'); return result;
    }
    if (options.currentRevision !== undefined && options.currentRevision !== revision) {
      result.status = 'stale'; return result;
    }
    var network = plan.network || {}, op = plan.operation || {}, outletMode = op.flowMode === 'outlets';
    var zones = outletMode ? list(network.outletDemands) : list(plan.zones), devices = list(plan.devices);
    var nodes = list(network.nodes), segments = list(network.segments), inlets = outletMode
      ? zones.map(function (d) { return { zoneId: d.id, valveDeviceId: d.valveDeviceId, segmentId: d.segmentId }; }) : list(network.zoneInlets);
    result.demandMode = outletMode ? 'outlets' : 'zones';
    var nodeById = mapById(nodes), deviceById = mapById(devices);
    var reservoirs = devices.filter(function (d) { return d && d.kind === 'reservoir'; });
    if (reservoirs.length !== 1 || !nodeById[reservoirs[0] && reservoirs[0].nodeId]) {
      error('invalid-source', null, 'exactly one reservoir with a node is required');
    }
    [nodes, segments, devices, zones].forEach(function (items) {
      var seen = Object.create(null);
      items.forEach(function (item) {
        if (!item || typeof item.id !== 'string' || !item.id || seen[item.id]) error('duplicate-or-invalid-id', item && item.id);
        else seen[item.id] = true;
      });
    });
    if (result.errors.length) return result;
    var sourceId = reservoirs.length === 1 ? reservoirs[0].nodeId : null;
    // The drawing editor binds zone valves to terminal branch nodes. Drawing
    // direction is a gesture, so orient that network from its source locally.
    // Legacy plans with valves upstream of branches retain their old contract.
    var terminalInlets = inlets.length > 0 && inlets.every(function (inlet) {
      var valve = inlet && deviceById[inlet.valveDeviceId];
      return valve && segments.filter(function (seg) {
        return seg && (seg.fromNodeId === valve.nodeId || seg.toNodeId === valve.nodeId);
      }).length === 1;
    });
    if (terminalInlets && sourceId) {
      var adjacency = Object.create(null), depth = Object.create(null), pending = [sourceId];
      segments.forEach(function (seg) {
        if (!seg) return;
        (adjacency[seg.fromNodeId] || (adjacency[seg.fromNodeId] = [])).push(seg.toNodeId);
        (adjacency[seg.toNodeId] || (adjacency[seg.toNodeId] = [])).push(seg.fromNodeId);
      });
      depth[sourceId] = 0;
      for (var pi = 0; pi < pending.length; pi++) list(adjacency[pending[pi]]).forEach(function (id) {
        if (depth[id] === undefined) { depth[id] = depth[pending[pi]] + 1; pending.push(id); }
      });
      segments = segments.map(function (seg) {
        if (!seg || depth[seg.fromNodeId] === undefined || depth[seg.toNodeId] === undefined ||
            depth[seg.fromNodeId] <= depth[seg.toNodeId]) return seg;
        return Object.assign({}, seg, { fromNodeId: seg.toNodeId, toNodeId: seg.fromNodeId,
          vertices: Array.isArray(seg.vertices) ? seg.vertices.slice().reverse() : seg.vertices });
      });
    }
    var incoming = Object.create(null), usableSegmentById = Object.create(null);
    segments.forEach(function (seg) {
      if (!seg || !seg.id || !nodeById[seg.fromNodeId] || !nodeById[seg.toNodeId] || seg.fromNodeId === seg.toNodeId) {
        error('invalid-segment', seg && seg.id, 'node reference'); return;
      }
      var metres = length(seg.vertices);
      if (metres === null || !Array.isArray(nodeById[seg.fromNodeId].point) || !Array.isArray(nodeById[seg.toNodeId].point) ||
          !finite(nodeById[seg.fromNodeId].point[0]) || !finite(nodeById[seg.fromNodeId].point[1]) ||
          !finite(nodeById[seg.toNodeId].point[0]) || !finite(nodeById[seg.toNodeId].point[1]) ||
          Math.hypot(seg.vertices[0][0] - nodeById[seg.fromNodeId].point[0], seg.vertices[0][1] - nodeById[seg.fromNodeId].point[1]) > 0.01 ||
          Math.hypot(seg.vertices[seg.vertices.length - 1][0] - nodeById[seg.toNodeId].point[0], seg.vertices[seg.vertices.length - 1][1] - nodeById[seg.toNodeId].point[1]) > 0.01) {
        error('segment-endpoint-mismatch', seg.id, 'vertices must match referenced nodes'); return;
      }
      usableSegmentById[seg.id] = seg;
      (incoming[seg.toNodeId] || (incoming[seg.toNodeId] = [])).push(seg);
    });
    if (sourceId && (incoming[sourceId] || []).length) error('invalid-source-direction', sourceId);
    Object.keys(incoming).forEach(function (id) {
      if (incoming[id].length > 1) error('duplicate-junction', id, incoming[id].map(function (seg) { return seg.id; }));
    });
    var outgoing = Object.create(null);
    Object.keys(usableSegmentById).forEach(function (id) {
      var seg = usableSegmentById[id];
      (outgoing[seg.fromNodeId] || (outgoing[seg.fromNodeId] = [])).push(seg);
    });
    var colors = Object.create(null);
    function scanCycle(id) {
      colors[id] = 1;
      list(outgoing[id]).forEach(function (seg) {
        if (colors[seg.toNodeId] === 1) error('network-cycle', seg.toNodeId, seg.id);
        else if (!colors[seg.toNodeId]) scanCycle(seg.toNodeId);
      });
      colors[id] = 2;
    }
    Object.keys(nodeById).forEach(function (id) { if (!colors[id]) scanCycle(id); });
    if (sourceId && nodeById[sourceId]) {
      var reachable = Object.create(null), queue = [sourceId];
      reachable[sourceId] = true;
      for (var qi = 0; qi < queue.length; qi++) {
        list(outgoing[queue[qi]]).forEach(function (seg) {
          if (!reachable[seg.toNodeId]) {
            reachable[seg.toNodeId] = true;
            queue.push(seg.toNodeId);
          }
        });
      }
      Object.keys(usableSegmentById).forEach(function (id) {
        var seg = usableSegmentById[id];
        if (!reachable[seg.fromNodeId] || !reachable[seg.toNodeId])
          error('network-island', id, 'segment is unreachable from source');
      });
    }
    nodes.forEach(function (a, i) {
      for (var j = i + 1; j < nodes.length; j++) {
        var b = nodes[j];
        if (a && b && a.id !== b.id && Array.isArray(a.point) && Array.isArray(b.point) &&
            Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]) <= 0.01) {
          error('duplicate-junction', a.id, b.id);
        }
      }
    });
    var inletByZone = Object.create(null);
    inlets.forEach(function (inlet) {
      if (!inlet || !inlet.zoneId) return;
      if (inletByZone[inlet.zoneId]) error('duplicate-zone-inlet', inlet.zoneId);
      inletByZone[inlet.zoneId] = inlet;
    });
    function pathTo(nodeId, zoneId) {
      var path = [], seen = Object.create(null), current = nodeId;
      while (current !== sourceId) {
        if (seen[current]) { error('network-cycle', zoneId, current); return null; }
        seen[current] = true;
        var parents = incoming[current] || [];
        if (parents.length !== 1) {
          error(parents.length ? 'duplicate-junction' : 'network-island', zoneId, current);
          return null;
        }
        path.unshift(parents[0]);
        current = parents[0].fromNodeId;
      }
      return path;
    }
    var zonePaths = Object.create(null), validTopology = true, topologyRows = [];
    zones.forEach(function (zone) {
      var inlet = inletByZone[zone.id], valve = inlet && deviceById[inlet.valveDeviceId];
      var branch = inlet && usableSegmentById[inlet.segmentId];
      var zoneErrors = result.errors.length;
      if (!inlet || !valve || valve.kind !== 'valve' || !branch ||
          (zone.valveId != null && zone.valveId !== valve.id) ||
          (branch.kind !== 'branch' && branch.kind !== 'lateral') ||
          (terminalInlets ? branch.toNodeId !== valve.nodeId : branch.fromNodeId !== valve.nodeId)) {
        error('unbound-zone-inlet', zone.id, 'valve and downstream branch must share a node');
      } else if (sourceId) {
        var upstream = pathTo(valve.nodeId, zone.id);
        if (upstream) {
          if (terminalInlets) {
            if (!upstream.length || upstream[upstream.length - 1].id !== branch.id) {
              error('unbound-zone-inlet', zone.id, 'terminal branch must end at zone valve'); return;
            }
            upstream = upstream.slice(0, -1);
          }
          var supplyPath = routes && routes.validateSupplyPath ? routes.validateSupplyPath(upstream) : { ok: false, message: '管路顺序检查模块未加载' };
          if (!supplyPath.ok) {
            error('invalid-path-order', zone.id, supplyPath.message);
          } else {
            zonePaths[zone.id] = upstream.concat([branch]);
          }
        }
      }
      if (result.errors.length !== zoneErrors) validTopology = false;
      topologyRows.push({ zoneId: zone.id, connected: !!zonePaths[zone.id],
        segmentIds: zonePaths[zone.id] ? zonePaths[zone.id].map(function (s) { return s.id; }) : [],
        flowM3h: null, requiredHeadM: null, missingInputs: [],
        units: { areaM2: 'm2', flowM3h: 'm3/h', requiredHeadM: 'm' },
        inputEvidence: { polygon: 'zones.' + zone.id + '.polygon',
          agronomy: 'operation.agronomy', path: 'network.zoneInlets.' + zone.id } });
    });
    if (result.errors.length) validTopology = false;
    if (validTopology) result.status = 'network-valid';
    var agr = op.agronomy || {}, lim = op.designLimits || {};
    if (!outletMode && agr.confirmed !== true) missing('operation.agronomy.confirmed');
    if (outletMode) list(plan.network.outletDemands).forEach(function (d) {
      if (d.pressureAssumedForEstimate === true) missing('network.outletDemands.' + d.id + '.pressure-confirmation');
    });
    // Share step 2's area/emitter calculation. Density-only legacy plans keep
    // their original contract when no spacing or per-zone inputs are present.
    var useZoneDemand = outletMode || op.zoneParams != null || ['tapeSpacingM', 'emitterSpacingM', 'emitterFlowLh'].some(function (key) {
      return Object.prototype.hasOwnProperty.call(agr, key);
    });
    var calculatedDemand = null, demandByZone = Object.create(null);
    if (useZoneDemand) {
      if (!demand || typeof demand.calculate !== 'function') missing('flow-demand-core');
      else {
        calculatedDemand = outletMode ? demand.calculateOutlets(plan) : demand.calculate(zones, agr, op.groups, op.zoneParams);
        if (outletMode && calculatedDemand.ok) calculatedDemand = Object.assign({}, calculatedDemand, {
          zoneFlows: calculatedDemand.outletFlows.map(function (r) { return { zoneId: r.outletId, flowM3h: r.flowM3h }; }),
          groupFlows: calculatedDemand.groupFlows.map(function (g) { return { groupId: g.groupId, zoneIds: g.outletIds }; })
        });
        if (!calculatedDemand.ok) {
          error(calculatedDemand.error, calculatedDemand.zoneId || null, 'operation.zoneParams');
          missing('operation.zoneParams');
        } else calculatedDemand.zoneFlows.forEach(function (row) { demandByZone[row.zoneId] = row.flowM3h; });
      }
      result.method.flow = 'RyMountainFlowDemand.calculate';
    } else ['plantingDensityPerM2', 'emittersPerPlant', 'emitterFlowLph'].forEach(function (key) {
      if (!positive(agr[key])) missing('operation.agronomy.' + key);
    });
    var flowReady = result.missingInputs.length === 0;
    var flowByZone = Object.create(null);
    topologyRows.forEach(function (row) {
      var zone = zones.find(function (z) { return z.id === row.zoneId; });
      var squareMetres = outletMode ? null : zoneArea(zone);
      row.areaM2 = squareMetres;
      if (!outletMode && squareMetres === null) { error('invalid-area', row.zoneId); missing('zones.' + row.zoneId + '.areaM2'); flowReady = false; }
    });
    topologyRows.forEach(function (row) {
      if (flowReady) {
        var squareMetres = row.areaM2;
        row.flowM3h = useZoneDemand ? demandByZone[row.zoneId]
          : squareMetres * agr.plantingDensityPerM2 * agr.emittersPerPlant * agr.emitterFlowLph / 1000;
        flowByZone[row.zoneId] = row.flowM3h;
      } else row.missingInputs = result.missingInputs.slice();
    });
    if (!hc || !design || !sizing) missing('hydraulic-core');
    if (!plan.frame || plan.frame.engineeringEligible !== true) missing('frame.engineeringEligible');
    var evidenceAssembly = assembly();
    if (!evidenceAssembly || typeof evidenceAssembly.isCalibrationReady !== 'function' || !evidenceAssembly.isCalibrationReady(plan)) missing('basemap.calibration');
    if (lim.flatMode !== true) {
      var elevationNodeIds = [sourceId].concat(inlets.map(function (inlet) {
        var valve = deviceById[inlet.valveDeviceId]; return valve && valve.nodeId;
      }));
      Object.keys(zonePaths).forEach(function (id) { zonePaths[id].forEach(function (s) { elevationNodeIds.push(s.toNodeId); }); });
      elevationNodeIds.forEach(function (id) {
        if (nodeById[id] && nodeById[id].elevationNeedsReview === true) missing('network.nodes.' + id + '.elevation-review');
      });
    }
    if (!finite(lim.sdr) || lim.sdr <= 2) missing('operation.designLimits.sdr');
    ['hazenC', 'targetVelocityMps', 'maxVelocityMps', 'requiredInletPressureM', 'sourceElevationM', 'safetyFactor'].forEach(function (key) {
      if (key === 'requiredInletPressureM' && zones.length && zones.every(function (z) {
        var p = outletMode ? z : op.zoneParams && op.zoneParams[z.id];
        return p && finite(p.requiredInletPressureM) && p.requiredInletPressureM >= 0;
      })) return;
      if (!positive(lim[key]) && !(key === 'sourceElevationM' && finite(lim[key])) &&
          !(key === 'requiredInletPressureM' && finite(lim[key]) && lim[key] >= 0)) missing('operation.designLimits.' + key);
    });
    if (finite(lim.safetyFactor) && lim.safetyFactor < 1) missing('operation.designLimits.safetyFactor');
    if (lim.groupFlowCapM3h != null && !positive(lim.groupFlowCapM3h)) missing('operation.designLimits.groupFlowCapM3h');
    if (lim.sourcePressureHeadM != null && (!finite(lim.sourcePressureHeadM) || lim.sourcePressureHeadM < 0)) missing('operation.designLimits.sourcePressureHeadM');
    if (!Array.isArray(lim.pipeSeriesMm) || !lim.pipeSeriesMm.length || lim.pipeSeriesMm.some(function (n) { return !positive(n); })) missing('operation.designLimits.pipeSeriesMm');
    if (!lim.zoneElevationMById || typeof lim.zoneElevationMById !== 'object') missing('operation.designLimits.zoneElevationMById');
    if (!lim.localLossMBySegmentId || typeof lim.localLossMBySegmentId !== 'object') missing('operation.designLimits.localLossMBySegmentId');
    var groups = calculatedDemand && calculatedDemand.ok
      ? calculatedDemand.groupFlows.map(function (group) { return { id: group.groupId, zoneIds: group.zoneIds }; })
      : list(op.groups), allGroupsHeadReady = true;
    if (!groups.length) missing('operation.groups');
    var commonInputsReady = result.missingInputs.length === 0;
    zones.forEach(function (zone) {
      if (!groups.some(function (group) { return list(group.zoneIds).indexOf(zone.id) >= 0; }))
        missing('operation.groups.zoneIds.' + zone.id);
    });
    var peakBySegment = Object.create(null);
    groups.forEach(function (group) {
      var sums = Object.create(null);
      list(group.zoneIds).forEach(function (id) {
        list(zonePaths[id]).forEach(function (seg) { sums[seg.id] = (sums[seg.id] || 0) + (flowByZone[id] || 0); });
      });
      Object.keys(sums).forEach(function (id) { peakBySegment[id] = Math.max(peakBySegment[id] || 0, sums[id]); });
    });
    groups.forEach(function (group) {
      var ids = list(group.zoneIds), active = ids.filter(function (id) { return !!zonePaths[id]; });
      var uniqueIds = new Set(ids);
      if (uniqueIds.size !== ids.length) error('duplicate-group-zone', group.id);
      var groupFlow = flowReady && active.length === ids.length && uniqueIds.size === ids.length
        ? active.reduce(function (sum, id) { return sum + flowByZone[id]; }, 0) : null;
      var headReady = flowReady && commonInputsReady && groupFlow !== null &&
        active.length === ids.length && ids.length > 0;
      var groupRow = { groupId: group.id, zoneIds: ids.slice(), connectedZoneIds: active,
        flowM3h: groupFlow, requiredHeadM: null, missingInputs: [],
        units: { flowM3h: 'm3/h', requiredHeadM: 'm' },
        inputEvidence: { zoneIds: 'operation.groups.' + group.id + '.zoneIds',
          sourceElevation: 'operation.designLimits.sourceElevationM',
          zoneElevations: 'operation.designLimits.zoneElevationMById',
          inletPressure: 'operation.designLimits.requiredInletPressureM' } };
      groupRow.flowCapM3h = positive(lim.groupFlowCapM3h) ? lim.groupFlowCapM3h : null;
      if (groupRow.flowCapM3h !== null && groupFlow !== null && groupFlow > groupRow.flowCapM3h) {
        error('group-flow-exceeds-cap', group.id, { flowM3h: groupFlow, capM3h: groupRow.flowCapM3h });
        headReady = false;
      }
      var rowByZone = Object.create(null);
      ids.forEach(function (id) {
        var base = topologyRows.find(function (row) { return row.zoneId === id; });
        if (!base) { error('invalid-group-zone', group.id, id); headReady = false; return; }
        var row = { groupId: group.id, zoneId: id, connected: base.connected,
          segmentIds: base.segmentIds.slice(), areaM2: base.areaM2,
          flowM3h: base.connected ? base.flowM3h : null, requiredHeadM: null,
          missingInputs: base.missingInputs.slice(), units: base.units,
          inputEvidence: base.inputEvidence };
        rowByZone[id] = row;
        result.zoneRows.push(row);
      });
      var groupSegments = Object.create(null);
      active.forEach(function (id) { zonePaths[id].forEach(function (seg) {
        (groupSegments[seg.id] || (groupSegments[seg.id] = { segment: seg, zoneIds: [] })).zoneIds.push(id);
      }); });
      var losses = Object.create(null);
      Object.keys(groupSegments).forEach(function (id) {
        var item = groupSegments[id], seg = item.segment;
        var q = flowReady ? item.zoneIds.reduce(function (sum, zoneId) { return sum + flowByZone[zoneId]; }, 0) : null;
        var measurement = routes && routes.routeLength(seg, network, lim);
        var metres = measurement ? measurement.lengthM : length(seg.vertices), candidates = [], suggested = null, chosen = null;
        if (!measurement) { missing('route-length-core'); headReady = false; }
        if (seg.fittingsNeedsReview === true) { missing('network.segments.' + id + '.fittings-review'); headReady = false; }
        if (q !== null && hc && design && result.missingInputs.indexOf('operation.designLimits.pipeSeriesMm') < 0 &&
            finite(lim.sdr) && lim.sdr > 2 && positive(lim.maxVelocityMps) && positive(lim.targetVelocityMps)) {
          candidates = design.pipes(q, lim.pipeSeriesMm, lim.sdr, 0, Infinity).map(function (p) {
            return { outerDiameterMm: p.od, innerDiameterMm: p.id, velocityMps: p.v,
              accepted: p.v <= lim.maxVelocityMps, frictionLossM: positive(lim.hazenC) ? hc.hazen(metres, q, p.id, lim.hazenC) : null };
          });
          var peakPick = sizing && sizing.selectSegment(peakBySegment[id], null, lim);
          suggested = peakPick && candidates.find(function (p) { return p.outerDiameterMm === peakPick.od; });
          if (!suggested) { error('no-pipe-candidate', seg.id, 'velocity limit'); headReady = false; }
          if (seg.chosenOuterDiameterMm != null) {
            chosen = candidates.find(function (p) { return p.outerDiameterMm === seg.chosenOuterDiameterMm; }) || null;
            if (!chosen || !seg.manualOverrideReason) { error('invalid-manual-diameter', seg.id); headReady = false; }
            if (chosen && (!chosen.accepted || hc.velocity(peakBySegment[id], chosen.innerDiameterMm) > lim.maxVelocityMps)) { error('manual-velocity-exceeds-limit', seg.id); headReady = false; }
          }
        }
        var applied = seg.chosenOuterDiameterMm != null ? chosen : suggested;
        /* [v1192 G] 逐段局部损失：人工值优先（localLossMBySegmentId[id]）；人工留空且段上挂了
           管件清单时按 Σζ·v²/2g 自动算——流速与摩擦损失同源（design.pipes 的 applied.velocityMps）。
           fittings 模块经 options 注入（保持本模块零依赖）；引擎缺/流速不可算/清单无效 ⇒ 宁可
           如实缺项（missing 输入），不编数。 */
        var local = lim.localLossMBySegmentId && lim.localLossMBySegmentId[id];
        var localSource = 'manual';
        var ftModule = options && options.fittings;
        if (!finite(local) && lim.autoLocalLossWhenFittings === true && ftModule && typeof ftModule.localLossM === 'function'
          && Array.isArray(seg.fittings) && seg.fittings.length > 0 && applied && finite(applied.velocityMps)) {
          var autoLoss = ftModule.localLossM(seg.fittings, applied.velocityMps);
          if (autoLoss && autoLoss.ok && finite(autoLoss.lossM)) { local = autoLoss.lossM; localSource = 'fittings-auto'; }
        }
        if (!finite(local) || local < 0) { missing('operation.designLimits.localLossMBySegmentId.' + id); headReady = false; }
        losses[id] = applied && applied.frictionLossM !== null && finite(local) ? applied.frictionLossM + local : null;
        var segmentMissing = [];
        if (q === null) segmentMissing.push('operation.agronomy');
        if (!finite(local) || local < 0) segmentMissing.push('operation.designLimits.localLossMBySegmentId.' + id);
        if (!applied) segmentMissing.push('network.segments.' + id + '.applicableDiameter');
        result.segmentRows.push({ groupId: group.id, segmentId: id, kind: seg.kind,
          downstreamZoneIds: item.zoneIds.slice(), lengthM: metres, flowM3h: q,
          horizontalLengthM: measurement && measurement.horizontalLengthM, lengthBasis: measurement && measurement.lengthBasis,
          candidateDiameters: candidates, suggestedOuterDiameterMm: suggested && suggested.outerDiameterMm,
          chosenOuterDiameterMm: seg.chosenOuterDiameterMm || null,
          manualOverrideReason: seg.manualOverrideReason || null,
          appliedOuterDiameterMm: applied && applied.outerDiameterMm, peakFlowM3h: peakBySegment[id],
          velocityMps: applied && applied.velocityMps, frictionLossM: applied && applied.frictionLossM,
          localLossM: finite(local) ? local : null, localLossSource: localSource, totalLossM: losses[id],
          missingInputs: segmentMissing,
          units: { lengthM: 'm', flowM3h: 'm3/h', outerDiameterMm: 'mm', innerDiameterMm: 'mm',
            velocityMps: 'm/s', frictionLossM: 'm', localLossM: 'm', totalLossM: 'm' },
          inputEvidence: { geometry: 'network.segments.' + id + '.vertices',
            downstreamZones: item.zoneIds.slice(), agronomy: 'operation.agronomy',
            pipeSeries: 'operation.designLimits.pipeSeriesMm',
            localLoss: localSource === 'fittings-auto' ? 'network.segments.' + id + '.fittings' : 'operation.designLimits.localLossMBySegmentId.' + id,
            manualDiameter: seg.chosenOuterDiameterMm == null ? null : 'network.segments.' + id + '.chosenOuterDiameterMm' } });
      });
      active.forEach(function (id) {
        var elev = lim.zoneElevationMById && lim.zoneElevationMById[id];
        var zoneHeadReady = flowReady && commonInputsReady;
        if (!finite(elev)) {
          missing('operation.designLimits.zoneElevationMById.' + id);
          if (rowByZone[id]) rowByZone[id].missingInputs.push('operation.designLimits.zoneElevationMById.' + id);
          zoneHeadReady = false;
        }
        var pathLoss = 0;
        zonePaths[id].forEach(function (seg) {
          if (losses[seg.id] === null) zoneHeadReady = false;
          else pathLoss += losses[seg.id];
        });
        var row = rowByZone[id];
        var zp = outletMode ? zones.find(function (d) { return d.id === id; }) : op.zoneParams && op.zoneParams[id];
        var pressure = zp && zp.requiredInletPressureM != null ? zp.requiredInletPressureM : lim.requiredInletPressureM;
        if (!finite(pressure) || pressure < 0) { missing('operation.zoneParams.' + id + '.requiredInletPressureM'); zoneHeadReady = false; }
        if (zoneHeadReady && row) {
          row.totalRequiredHeadM = Math.max(0, hc.head(elev - lim.sourceElevationM + pressure, pathLoss, 0, lim.safetyFactor));
          row.knownHighPoints = [];
          var cumulativeLoss = 0;
          if (lim.flatMode !== true) zonePaths[id].forEach(function (seg) {
            cumulativeLoss += losses[seg.id];
            var node = nodeById[seg.toNodeId];
            // Terminal demand height is already accounted for above. Only use
            // recorded intermediate heights; never invent unsurveyed terrain.
            if (!node || seg === zonePaths[id][zonePaths[id].length - 1] || !finite(node.elevationM)) return;
            var needed = Math.max(0, hc.head(node.elevationM - lim.sourceElevationM, cumulativeLoss, 0, lim.safetyFactor));
            row.knownHighPoints.push({ nodeId: node.id, elevationM: node.elevationM, elevationSource: node.elevationSource, cumulativeLossM: cumulativeLoss, requiredSourceHeadM: needed });
            if (needed > row.totalRequiredHeadM) { row.totalRequiredHeadM = needed; row.controllingHighPointNodeId = node.id; }
          });
          row.availableSourceHeadM = finite(lim.sourcePressureHeadM) ? lim.sourcePressureHeadM : 0;
          row.requiredHeadM = Math.max(0, row.totalRequiredHeadM - row.availableSourceHeadM);
          row.requiredInletPressureM = pressure;
        }
        if (!zoneHeadReady) headReady = false;
      });
      if (headReady && active.length === ids.length && ids.length) {
        groupRow.requiredHeadM = Math.max.apply(null, active.map(function (id) {
          return rowByZone[id].requiredHeadM;
        }));
        groupRow.totalRequiredHeadM = Math.max.apply(null, active.map(function (id) { return rowByZone[id].totalRequiredHeadM; }));
        groupRow.availableSourceHeadM = finite(lim.sourcePressureHeadM) ? lim.sourcePressureHeadM : 0;
        var checkedNodes = Object.create(null);
        active.forEach(function (id) { (rowByZone[id].knownHighPoints || []).forEach(function (point) {
          checkedNodes[point.nodeId] = Object.assign({}, point, { remainingPressureHeadM:
            Math.max(groupRow.totalRequiredHeadM, groupRow.availableSourceHeadM) + lim.sourceElevationM - point.elevationM - point.cumulativeLossM });
        }); });
        groupRow.knownHighPoints = Object.keys(checkedNodes).map(function (id) { return checkedNodes[id]; });
      }
      if (!headReady) allGroupsHeadReady = false;
      groupRow.missingInputs = result.missingInputs.filter(function (item) {
        return item.indexOf('zoneElevationMById.') < 0 || ids.some(function (id) { return item.endsWith('.' + id); });
      }).filter(function (item) {
        return item.indexOf('operation.groups.zoneIds.') !== 0;
      }).filter(function (item) {
        return item.indexOf('localLossMBySegmentId.') < 0 || Object.prototype.hasOwnProperty.call(groupSegments, item.split('.').pop());
      });
      result.groupRows.push(groupRow);
    });
    topologyRows.forEach(function (base) {
      if (result.zoneRows.some(function (row) { return row.zoneId === base.zoneId; })) return;
      result.zoneRows.push({ groupId: null, zoneId: base.zoneId, connected: base.connected,
        segmentIds: base.segmentIds.slice(), areaM2: base.areaM2,
        flowM3h: base.flowM3h, requiredHeadM: null,
        missingInputs: base.missingInputs.concat(['operation.groups.zoneIds.' + base.zoneId]),
        units: base.units, inputEvidence: base.inputEvidence });
    });
    if (allGroupsHeadReady && result.errors.length === 0 && result.missingInputs.length === 0 && groups.length &&
        result.groupRows.every(function (g) { return finite(g.requiredHeadM); })) {
      result.requiredHeadM = Math.max.apply(null, result.groupRows.map(function (g) { return g.requiredHeadM; }));
      result.status = 'hydraulics-verified';
    }
    if (result.errors.length) result.status = 'unverified';
    if (outletMode) { result.outletRows = result.zoneRows.map(function (r) { var out = Object.assign({}, r, { outletId: r.zoneId }); delete out.zoneId; return out; }); result.zoneRows = []; }
    return result;
  }
  return Object.freeze({ schema: SCHEMA, version: VERSION, analyze: analyze });
});
