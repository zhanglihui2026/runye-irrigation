/* Drawn-route friction and explicit pressure-head comparison; final hydraulic verification remains separate. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../hydraulic-calc/hc-core.js'), require('./mountain-network-draft.js'));
  else root.RyMountainHeadLoss = factory(root.RyHcCore, root.RyMountainNetworkDraft);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, Routes) {
  'use strict';
  function calculate(draft, flow, sizing) {
    if (!Core || typeof Core.hazen !== 'function') return { ok: false, error: 'hydraulic-engine-unavailable' };
    if (!draft || !draft.network || !flow || !flow.ok || !sizing || !sizing.ok) return { ok: false, error: 'hydraulic-inputs-incomplete' };
    var network = draft.network, segments = Object.create(null), picks = Object.create(null), parents = Object.create(null), edges = Object.create(null);
    if (!Array.isArray(network.segments) || !Array.isArray(network.nodes) || !Array.isArray(network.zoneInlets) || !Array.isArray(draft.devices))
      return { ok: false, error: 'invalid-network' };
    network.nodes.forEach(function (n) { edges[n.id] = []; });
    for (var i = 0; i < network.segments.length; i++) {
      var s = network.segments[i], length = 0;
      if (!s || !Array.isArray(s.vertices) || s.vertices.length < 2 || segments[s.id] || !edges[s.fromNodeId] || !edges[s.toNodeId])
        return { ok: false, error: 'invalid-route' };
      for (var v = 1; v < s.vertices.length; v++) {
        var a = s.vertices[v - 1], b = s.vertices[v];
        if (!Array.isArray(a) || !Array.isArray(b) || !a.every(Number.isFinite) || !b.every(Number.isFinite)) return { ok: false, error: 'invalid-route' };
        length += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      if (!(length > 0)) return { ok: false, error: 'invalid-route' };
      var measured = Routes && Routes.routeLength(s, network, draft.operation && draft.operation.designLimits);
      if (!measured) return { ok: false, error: 'route-length-unavailable' };
      if (s.fittingsNeedsReview === true && flow.segmentFlows.some(function (f) { return f.segmentId === s.id && f.peakFlowM3h > 0; }))
        return { ok: false, error: 'fittings-review-required' };
      segments[s.id] = measured;
      edges[s.fromNodeId].push({ to: s.toNodeId, segmentId: s.id });
      edges[s.toNodeId].push({ to: s.fromNodeId, segmentId: s.id });
    }
    sizing.pipePicks.forEach(function (p) { picks[p.segmentId] = p; });
    if (!edges[flow.sourceNodeId]) return { ok: false, error: 'source-missing' };
    var queue = [flow.sourceNodeId]; parents[flow.sourceNodeId] = null;
    for (var q = 0; q < queue.length; q++) edges[queue[q]].forEach(function (edge) {
      if (!Object.prototype.hasOwnProperty.call(parents, edge.to)) { parents[edge.to] = { node: queue[q], segmentId: edge.segmentId }; queue.push(edge.to); }
    });
    var valves = Object.create(null), inlets = Object.create(null);
    draft.devices.forEach(function (d) { if (d.kind === 'valve') valves[d.id] = d.nodeId; });
    (draft.operation && draft.operation.flowMode === 'outlets' ? (network.outletDemands || []).map(function (d) { return { zoneId: d.id, valveDeviceId: d.valveDeviceId }; }) : network.zoneInlets).forEach(function (inlet) { inlets[inlet.zoneId] = valves[inlet.valveDeviceId]; });
    var paths = [];
    for (var g = 0; g < flow.groupResults.length; g++) {
      var group = flow.groupResults[g], losses = Object.create(null);
      for (var id in group.segmentFlowsM3h) {
        var pick = picks[id], route = segments[id], amount = group.segmentFlowsM3h[id];
        if (!route || !pick || pick.status !== 'preliminary' || !(amount > 0)) return { ok: false, error: 'pipe-pick-missing' };
        var limits = draft.operation && draft.operation.designLimits || {};
        var hazenC = limits.hazenC != null ? limits.hazenC : Core.C_DEFAULT;
        if (!Number.isFinite(hazenC) || hazenC <= 0) return { ok: false, error: 'invalid-hazen-c' };
        losses[id] = Core.hazen(route.lengthM, amount, pick.innerDiameterMm, hazenC);
        if (!Number.isFinite(losses[id]) || losses[id] < 0) return { ok: false, error: 'invalid-loss' };
      }
      for (var z = 0; z < group.zoneIds.length; z++) {
        var zoneId = group.zoneIds[z], nodeId = inlets[zoneId], total = 0, routeIds = [], routeNodes = [];
        if (!nodeId || !Object.prototype.hasOwnProperty.call(parents, nodeId)) return { ok: false, error: 'inlet-disconnected' };
        while (nodeId !== flow.sourceNodeId) {
          var parent = parents[nodeId]; if (!parent || losses[parent.segmentId] == null) return { ok: false, error: 'path-incomplete' };
          total += losses[parent.segmentId]; routeIds.unshift(parent.segmentId); routeNodes.unshift(nodeId); nodeId = parent.node;
        }
        var operation = draft.operation || {}, direct = operation.flowMode === 'outlets';
        var parameters = direct ? (network.outletDemands || []).find(function (d) { return d.id === zoneId; })
          : operation.zoneParams && operation.zoneParams[zoneId];
        var requiredPressure = parameters && parameters.requiredInletPressureM != null ? parameters.requiredInletPressureM
          : operation.designLimits && operation.designLimits.requiredInletPressureM;
        var cumulative = 0, highPoints = [];
        routeNodes.slice(0, -1).forEach(function (id, index) {
          cumulative += losses[routeIds[index]];
          var node = network.nodes.find(function (n) { return n.id === id; });
          if (node && (Number.isFinite(node.elevationM) || node.elevationNeedsReview === true)) highPoints.push({
            nodeId: id, elevationM: node.elevationM, elevationNeedsReview: node.elevationNeedsReview,
            cumulativeLossM: cumulative });
        });
        paths.push({ groupId: group.groupId, zoneId: zoneId, segmentIds: routeIds, frictionLossM: total,
          requiredInletPressureM: requiredPressure, knownHighPoints: highPoints });
      }
    }
    var worst = paths.reduce(function (best, path) { return !best || path.frictionLossM > best.frictionLossM ? path : best; }, null);
    return { ok: true, paths: paths, worst: worst, frictionOnly: true, headVerified: false };
  }
  function withElevation(draft, loss) {
    if (!loss || !loss.ok || !draft || !draft.network || !Array.isArray(draft.network.nodes) || !Array.isArray(draft.devices))
      return { ok: false, error: 'friction-or-elevation-missing' };
    var nodes = Object.create(null), valves = Object.create(null);
    draft.network.nodes.forEach(function (node) { nodes[node.id] = node; });
    draft.devices.forEach(function (device) { if (device.kind === 'valve') valves[device.id] = device; });
    var source = draft.devices.filter(function (device) { return device.kind === 'reservoir'; });
    if (source.length !== 1 || !nodes[source[0].nodeId] || nodes[source[0].nodeId].elevationNeedsReview === true || !Number.isFinite(nodes[source[0].nodeId].elevationM))
      return { ok: false, error: 'source-elevation-missing' };
    var sourceZ = nodes[source[0].nodeId].elevationM, inletByZone = Object.create(null);
    (draft.operation && draft.operation.flowMode === 'outlets' ? (draft.network.outletDemands || []).map(function (d) { return { zoneId: d.id, valveDeviceId: d.valveDeviceId }; }) : draft.network.zoneInlets).forEach(function (inlet) { inletByZone[inlet.zoneId] = valves[inlet.valveDeviceId]; });
    var paths = [];
    for (var i = 0; i < loss.paths.length; i++) {
      var path = loss.paths[i], valve = inletByZone[path.zoneId], node = valve && nodes[valve.nodeId];
      if (!node || node.elevationNeedsReview === true || !Number.isFinite(node.elevationM)) return { ok: false, error: 'valve-elevation-missing' };
      if ((path.knownHighPoints || []).some(function (p) { return p.elevationNeedsReview === true; })) return { ok: false, error: 'route-elevation-needs-review' };
      paths.push(Object.assign({}, path, { sourceElevationM: sourceZ, valveElevationM: node.elevationM,
        elevationRiseM: node.elevationM - sourceZ, frictionAndRiseM: path.frictionLossM + node.elevationM - sourceZ }));
    }
    var worst = paths.reduce(function (best, path) { return !best || path.frictionAndRiseM > best.frictionAndRiseM ? path : best; }, null);
    return { ok: true, paths: paths, worst: worst, outletPressureIncluded: false, localLossIncluded: false, headVerified: false };
  }
  function checkSupply(elevated, limits) {
    if (!elevated || !elevated.ok || !Array.isArray(elevated.paths) || !elevated.paths.length) return { ok: false, error: 'elevation-paths-missing' };
    limits = limits || {};
    var source = limits.sourcePressureHeadM, outlet = limits.outletPressureHeadM, local = limits.localLossAllowanceM;
    function valid(n) { return typeof n === 'number' && isFinite(n) && n >= 0; }
    if (![source, local].every(valid) || elevated.paths.some(function (path) {
      return !valid(path.requiredInletPressureM != null ? path.requiredInletPressureM : outlet) || !Number.isFinite(path.frictionAndRiseM);
    }))
      return { ok: false, error: 'pressure-inputs-missing' };
    var paths = elevated.paths.map(function (path) {
      var pressure = path.requiredInletPressureM != null ? path.requiredInletPressureM : outlet;
      var required = path.frictionAndRiseM + pressure + local;
      (path.knownHighPoints || []).forEach(function (point) {
        required = Math.max(required, point.elevationM - path.sourceElevationM + point.cumulativeLossM + local);
      });
      return Object.assign({}, path, { requiredInletPressureM: pressure, requiredSourcePressureHeadM: required,
        availableSourcePressureHeadM: source, marginM: source - required, sufficient: source >= required });
    });
    var worst = paths.reduce(function (best, path) { return !best || path.requiredSourcePressureHeadM > best.requiredSourcePressureHeadM ? path : best; }, null);
    return { ok: true, paths: paths, worst: worst, allPathsSufficient: paths.every(function (path) { return path.sufficient; }),
      localLossSource: 'user-allowance', headVerified: false };
  }
  return Object.freeze({ calculate: calculate, withElevation: withElevation, checkSupply: checkSupply });
});
