/* Drawn-route friction and explicit pressure-head comparison; final hydraulic verification remains separate. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../hydraulic-calc/hc-core.js'));
  else root.RyMountainHeadLoss = factory(root.RyHcCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core) {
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
      segments[s.id] = { lengthM: length };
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
    network.zoneInlets.forEach(function (inlet) { inlets[inlet.zoneId] = valves[inlet.valveDeviceId]; });
    var paths = [];
    for (var g = 0; g < flow.groupResults.length; g++) {
      var group = flow.groupResults[g], losses = Object.create(null);
      for (var id in group.segmentFlowsM3h) {
        var pick = picks[id], route = segments[id], amount = group.segmentFlowsM3h[id];
        if (!route || !pick || pick.status !== 'preliminary' || !(amount > 0)) return { ok: false, error: 'pipe-pick-missing' };
        losses[id] = Core.hazen(route.lengthM, amount, pick.innerDiameterMm, Core.C_DEFAULT);
        if (!Number.isFinite(losses[id]) || losses[id] < 0) return { ok: false, error: 'invalid-loss' };
      }
      for (var z = 0; z < group.zoneIds.length; z++) {
        var zoneId = group.zoneIds[z], nodeId = inlets[zoneId], total = 0, routeIds = [];
        if (!nodeId || !Object.prototype.hasOwnProperty.call(parents, nodeId)) return { ok: false, error: 'inlet-disconnected' };
        while (nodeId !== flow.sourceNodeId) {
          var parent = parents[nodeId]; if (!parent || losses[parent.segmentId] == null) return { ok: false, error: 'path-incomplete' };
          total += losses[parent.segmentId]; routeIds.unshift(parent.segmentId); nodeId = parent.node;
        }
        paths.push({ groupId: group.groupId, zoneId: zoneId, segmentIds: routeIds, frictionLossM: total });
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
    if (source.length !== 1 || !nodes[source[0].nodeId] || !Number.isFinite(nodes[source[0].nodeId].elevationM))
      return { ok: false, error: 'source-elevation-missing' };
    var sourceZ = nodes[source[0].nodeId].elevationM, inletByZone = Object.create(null);
    draft.network.zoneInlets.forEach(function (inlet) { inletByZone[inlet.zoneId] = valves[inlet.valveDeviceId]; });
    var paths = [];
    for (var i = 0; i < loss.paths.length; i++) {
      var path = loss.paths[i], valve = inletByZone[path.zoneId], node = valve && nodes[valve.nodeId];
      if (!node || !Number.isFinite(node.elevationM)) return { ok: false, error: 'valve-elevation-missing' };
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
    if (![source, outlet, local].every(function (n) { return typeof n === 'number' && isFinite(n) && n >= 0; }))
      return { ok: false, error: 'pressure-inputs-missing' };
    var paths = elevated.paths.map(function (path) {
      var required = path.frictionAndRiseM + outlet + local;
      return Object.assign({}, path, { requiredSourcePressureHeadM: required,
        availableSourcePressureHeadM: source, marginM: source - required, sufficient: source >= required });
    });
    var worst = paths.reduce(function (best, path) { return !best || path.requiredSourcePressureHeadM > best.requiredSourcePressureHeadM ? path : best; }, null);
    return { ok: true, paths: paths, worst: worst, allPathsSufficient: paths.every(function (path) { return path.sufficient; }),
      localLossSource: 'user-allowance', headVerified: false };
  }
  return Object.freeze({ calculate: calculate, withElevation: withElevation, checkSupply: checkSupply });
});
