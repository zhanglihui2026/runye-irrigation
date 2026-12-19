/* Compute each route's peak simultaneous flow from explicit source and zone inlets. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mountain-flow-demand.js'), require('./mountain-network-draft.js'));
  else root.RyMountainNetworkFlow = factory(root.RyMountainFlowDemand, root.RyMountainNetworkDraft);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Demand, Routes) {
  'use strict';
  function calculate(draft) {
    var network = draft && draft.network, devices = draft && draft.devices;
    if (!Demand || !network || !Array.isArray(network.nodes) || !Array.isArray(network.segments)
      || !Array.isArray(network.zoneInlets) || !Array.isArray(devices)) return { ok: false, error: 'network-missing' };
    /* [v1164] 逐区灌溉参数（滴灌/喷灌）与老全局 agronomy 一起下发；新参数缺席即旧行为。 */
    var operation = draft.operation || {}, demand = operation.flowMode === 'outlets' ? Demand.calculateOutlets(draft) : Demand.calculate(draft.zones, operation.agronomy, operation.groups, operation.zoneParams, draft.site);
    if (demand.ok && operation.flowMode === 'outlets') demand = Object.assign({}, demand, {
      zoneFlows: demand.outletFlows.map(function (r) { return { zoneId: r.outletId, flowM3h: r.flowM3h }; }),
      groupFlows: demand.groupFlows.map(function (g) { return { groupId: g.groupId, zoneIds: g.outletIds, flowM3h: g.flowM3h }; })
    });
    if (!demand.ok) return demand;
    var sources = devices.filter(function (d) { return d.kind === 'reservoir'; });
    if (sources.length !== 1) return { ok: false, error: 'source-required' };
    var sourceId = sources[0].nodeId, nodes = Object.create(null), adjacency = Object.create(null), segments = Object.create(null);
    network.nodes.forEach(function (n) { if (n && n.id) { nodes[n.id] = n; adjacency[n.id] = []; } });
    if (!nodes[sourceId] || Object.keys(nodes).length !== network.nodes.length) return { ok: false, error: 'invalid-nodes' };
    for (var i = 0; i < network.segments.length; i++) {
      var s = network.segments[i];
      if (!s || !s.id || segments[s.id] || !nodes[s.fromNodeId] || !nodes[s.toNodeId] || s.fromNodeId === s.toNodeId)
        return { ok: false, error: 'invalid-segments' };
      segments[s.id] = s; adjacency[s.fromNodeId].push({ id: s.id, to: s.toNodeId });
      adjacency[s.toNodeId].push({ id: s.id, to: s.fromNodeId });
    }
    var parents = Object.create(null), queue = [sourceId]; parents[sourceId] = null;
    for (var q = 0; q < queue.length; q++) {
      var current = queue[q];
      for (var e = 0; e < adjacency[current].length; e++) {
        var edge = adjacency[current][e];
        if (parents[current] && edge.id === parents[current].segmentId) continue;
        if (Object.prototype.hasOwnProperty.call(parents, edge.to)) return { ok: false, error: 'network-cycle' };
        parents[edge.to] = { node: current, segmentId: edge.id }; queue.push(edge.to);
      }
    }
    if (queue.length !== network.nodes.length) return { ok: false, error: 'network-disconnected' };
    var inlets = Object.create(null), valves = Object.create(null);
    devices.forEach(function (d) { if (d && d.id) valves[d.id] = d; });
    var demandInlets = operation.flowMode === 'outlets' ? (network.outletDemands || []).map(function (d) { return { zoneId: d.id, valveDeviceId: d.valveDeviceId, segmentId: d.segmentId }; }) : network.zoneInlets;
    for (var j = 0; j < demandInlets.length; j++) {
      var inlet = demandInlets[j], valve = inlet && valves[inlet.valveDeviceId], segment = inlet && segments[inlet.segmentId];
      if (!inlet || inlets[inlet.zoneId] || !valve || valve.kind !== 'valve' || !segment || segment.kind !== 'branch'
        || (segment.fromNodeId !== valve.nodeId && segment.toNodeId !== valve.nodeId)
        || !adjacency[valve.nodeId] || adjacency[valve.nodeId].length !== 1 || valve.nodeId === sourceId) return { ok: false, error: 'invalid-inlet' };
      inlets[inlet.zoneId] = valve.nodeId;
    }
    if (demand.zoneFlows.some(function (z) { return !inlets[z.zoneId]; }) || Object.keys(inlets).length !== demand.zoneFlows.length)
      return { ok: false, error: 'inlets-incomplete' };
    var supplyPathIssues = [];
    demand.zoneFlows.forEach(function (d) {
      var path = [], current = inlets[d.zoneId];
      while (current !== sourceId) {
        var parent = parents[current]; path.unshift(segments[parent.segmentId]); current = parent.node;
      }
      var check = Routes && Routes.validateSupplyPath ? Routes.validateSupplyPath(path.slice(0, -1)) : { ok: false, message: '管路顺序检查模块未加载' };
      if (!check.ok) supplyPathIssues.push({ demandId: d.zoneId, code: 'invalid-path-order', message: check.message, missingKinds: check.missingKinds || [] });
    });
    var zoneFlow = Object.create(null), peaks = Object.create(null), groupResults = [];
    demand.zoneFlows.forEach(function (z) { zoneFlow[z.zoneId] = z.flowM3h; });
    network.segments.forEach(function (s) { peaks[s.id] = 0; });
    demand.groupFlows.forEach(function (group) {
      var flows = Object.create(null);
      group.zoneIds.forEach(function (zoneId) {
        var nodeId = inlets[zoneId];
        while (nodeId !== sourceId) {
          var parent = parents[nodeId];
          flows[parent.segmentId] = (flows[parent.segmentId] || 0) + zoneFlow[zoneId];
          nodeId = parent.node;
        }
      });
      Object.keys(flows).forEach(function (id) { peaks[id] = Math.max(peaks[id], flows[id]); });
      groupResults.push({ groupId: group.groupId, zoneIds: group.zoneIds.slice(), segmentFlowsM3h: flows });
    });
    return { ok: true, sourceNodeId: sourceId, designFlowM3h: demand.designFlowM3h, supplyPathIssues: supplyPathIssues,
      segmentFlows: network.segments.map(function (s) { return { segmentId: s.id, kind: s.kind, peakFlowM3h: peaks[s.id] }; }), groupResults: groupResults };
  }
  return Object.freeze({ calculate: calculate });
});
