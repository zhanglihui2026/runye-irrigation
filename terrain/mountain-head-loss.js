/* Drawn-route friction and explicit pressure-head comparison; final hydraulic verification remains separate. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../hydraulic-calc/hc-core.js'), require('./mountain-network-draft.js'), require('./mountain-network-flow.js'), require('./mountain-pipe-sizing.js'), require('./mountain-fittings.js'), require('./mountain-flow-demand.js'));
  else root.RyMountainHeadLoss = factory(root.RyHcCore, root.RyMountainNetworkDraft, root.RyMountainNetworkFlow, root.RyMountainPipeSizing, root.RyMountainFittings, root.RyMountainFlowDemand);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, Routes, Flow, Sizing, Fittings, Demand) {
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
  /* Quick planning estimate: work only on a copy, never manufacture engineering evidence. */
  function estimate(original, options) {
    options = options || {};
    if (!original || !original.site || !original.site.boundary || !Array.isArray(original.site.boundary.outer) || original.site.boundary.outer.length < 3)
      return { ok: false, error: 'site-required' };
    /* [v1211 接手山地简化批次] 两种流量来源共用同一估算：outlets（按支管末端流量）原样；
       zones（按分区滴灌参数）在副本上把分区流量/轮灌组转成临时末端需求后走同一管线，绝不写回原草稿。 */
    var flowMode = original.operation && original.operation.flowMode;
    if (flowMode !== 'outlets' && flowMode !== 'zones') return { ok: false, error: 'outlet-mode-required' };
    if (!Flow || !Sizing || !Core || !Fittings) return { ok: false, error: 'hydraulic-engine-unavailable' };
    var draft = JSON.parse(JSON.stringify(original)), assumptions = [];
    var net = draft.network;
    if (!net || !Array.isArray(net.nodes) || !Array.isArray(net.segments))
      return { ok: false, error: 'outlet-flow-required' };
    var limits = Object.assign({}, original.operation.designLimits || {});
    var defaults = { targetVelocityMps: 1.5, maxVelocityMps: 2, sdr: Core.SDR_DEFAULT, hazenC: Core.C_DEFAULT };
    for (var key in defaults) {
      if (limits[key] == null) limits[key] = defaults[key];
      if (!Number.isFinite(limits[key]) || limits[key] <= 0 || key === 'sdr' && limits[key] <= 2)
        return { ok: false, error: 'invalid-estimate-' + key };
    }
    if (limits.pipeSeriesMm == null) limits.pipeSeriesMm = Core.PE_OD_SERIES.slice();
    var pressure = options.outletPressureHeadM == null ? 0 : options.outletPressureHeadM;
    var rise = options.unmeasuredElevationRiseM == null ? 0 : options.unmeasuredElevationRiseM;
    if (!Number.isFinite(pressure) || pressure < 0 || !Number.isFinite(rise)) return { ok: false, error: 'invalid-estimate-pressure-or-rise' };
    if (flowMode === 'zones') {
      if (!Demand || typeof Demand.calculate !== 'function') return { ok: false, error: 'hydraulic-engine-unavailable' };
      if (!Array.isArray(net.zoneInlets) || !net.zoneInlets.length) return { ok: false, error: 'inlets-missing' };
      var demand = Demand.calculate(draft.zones || [], draft.operation.agronomy, draft.operation.groups, draft.operation.zoneParams);
      if (!demand.ok) return { ok: false, error: demand.error, zoneId: demand.zoneId, mode: demand.mode };
      var inletByZone = Object.create(null);
      net.zoneInlets.forEach(function (inlet) { if (inlet && typeof inlet.zoneId === 'string') inletByZone[inlet.zoneId] = inlet; });
      /* 分组语义保持：已命名轮灌组沿用原组号；未分组分区保持单区独行（single:zoneId 语义），
         绝不把未分区归并成「同时运行」。分区所需压头未单设 → 默认按 X m 并如实计入假设。 */
      var groupByZone = Object.create(null);
      demand.groupFlows.forEach(function (g) { (g.zoneIds || []).forEach(function (zid) { if (!groupByZone[zid]) groupByZone[zid] = g.groupId; }); });
      /* 分区所需压头：分区已单设（zoneParams.requiredInletPressureM）优先；未单设按默认值（下方统一计入假设）。 */
      var zoneParams = draft.operation.zoneParams || {};
      net.outletDemands = demand.zoneFlows.map(function (z) {
        var inlet = inletByZone[z.zoneId] || {};
        var zp = zoneParams[z.zoneId] || {};
        var zPressure = typeof zp.requiredInletPressureM === 'number' && isFinite(zp.requiredInletPressureM) && zp.requiredInletPressureM >= 0 ? zp.requiredInletPressureM : null;
        return { id: z.zoneId, segmentId: inlet.segmentId, valveDeviceId: inlet.valveDeviceId,
          flowM3h: z.flowM3h, requiredInletPressureM: zPressure === null ? pressure : zPressure, confirmed: true,
          groupId: groupByZone[z.zoneId] || ('single:' + z.zoneId), pressureAssumedForEstimate: zPressure === null };
      });
      draft.operation.flowMode = 'outlets';
      assumptions.push('按分区滴灌参数估算流量；分区所需压头已单设的优先，未单设按默认值');
    }
    if (!Array.isArray(net.outletDemands) || !net.outletDemands.length)
      return { ok: false, error: 'outlet-flow-required' };
    var missingPressure = 0, ungrouped = 0;
    net.outletDemands.forEach(function (d) {
      if (d.pressureAssumedForEstimate || d.requiredInletPressureM == null) { d.requiredInletPressureM = pressure; missingPressure++; }
      if (!d.groupId) { d.groupId = '__preliminary_unassigned__'; ungrouped++; }
    });
    if (missingPressure) assumptions.push(missingPressure + '个末端未确认压力，暂按' + pressure + ' m');
    if (ungrouped) assumptions.push('未指定轮灌组的' + ungrouped + '个末端同时运行；已命名组分别轮灌');
    draft.operation.designLimits = limits;
    var flow = Flow.calculate(draft);
    if (!flow.ok) return { ok: false, error: flow.error };
    if (flow.supplyPathIssues && flow.supplyPathIssues.length) return { ok: false, error: 'supply-path-invalid', issues: flow.supplyPathIssues };
    var source = net.nodes.find(function (n) { return n.id === flow.sourceNodeId; });
    var sourceKnown = source && Number.isFinite(source.elevationM) && !source.elevationNeedsReview;
    var sourceZ = sourceKnown ? source.elevationM : 0, missingHeight = 0;
    var outletNodes = net.outletDemands.map(function (d) {
      var valve = (draft.devices || []).find(function (v) { return v.id === d.valveDeviceId; });
      return valve && valve.nodeId;
    });
    var unfilledBranch = net.segments.some(function (s) {
      return s.kind === 'branch' && [s.fromNodeId, s.toNodeId].some(function (id) {
        return id !== flow.sourceNodeId && outletNodes.indexOf(id) < 0 && net.segments.filter(function (edge) { return edge.fromNodeId === id || edge.toNodeId === id; }).length === 1;
      });
    });
    if (unfilledBranch) return { ok: false, error: 'branch-flow-missing' };
    net.nodes.forEach(function (n) {
      if (!Number.isFinite(n.elevationM) || n.elevationNeedsReview) {
        missingHeight++;
        n.elevationM = sourceZ + (outletNodes.indexOf(n.id) >= 0 ? rise : 0);
        n.elevationNeedsReview = false;
      }
    });
    if (!sourceKnown) assumptions.push('水源未确认高程，以0 m为相对基准；已有节点高程须与该基准一致');
    if (missingHeight) assumptions.push(missingHeight + '个节点高程未确认：未测末端相对水源按' + rise + ' m，其余按水源高程；未测中途高点未计');
    var sizing = Sizing.calculate(flow, limits.targetVelocityMps, { network: net, designLimits: limits });
    if (!sizing.ok) return { ok: false, error: sizing.error };
    var loss = calculate(draft, flow, sizing);
    if (!loss.ok) return loss;
    var elevated = withElevation(draft, loss);
    if (!elevated.ok) return elevated;
    var picks = Object.create(null);
    sizing.pipePicks.forEach(function (p) { picks[p.segmentId] = p; });
    var paths = [];
    for (var i = 0; i < elevated.paths.length; i++) {
      var path = elevated.paths[i], group = flow.groupResults.find(function (g) { return g.groupId === path.groupId; }), local = 0;
      for (var j = 0; j < path.segmentIds.length; j++) {
        var id = path.segmentIds[j], segment = net.segments.find(function (s) { return s.id === id; });
        var fitted = Fittings.localLossM(segment.fittings || [], Core.velocity(group.segmentFlowsM3h[id], picks[id].innerDiameterMm));
        if (!fitted.ok) return fitted;
        local += fitted.lossM;
      }
      var supply = checkSupply({ ok: true, paths: [path] }, { sourcePressureHeadM: 0, outletPressureHeadM: pressure, localLossAllowanceM: local });
      if (!supply.ok) return supply;
      paths.push(Object.assign({}, supply.paths[0], { localLossM: local, requiredHeadM: Math.max(0, supply.paths[0].requiredSourcePressureHeadM) }));
    }
    var worst = paths.reduce(function (best, p) { return !best || p.requiredHeadM > best.requiredHeadM ? p : best; }, null);
    if (!worst) return { ok: false, error: 'outlet-flow-required' };
    assumptions.push('按绘制米制路由计算；未知坡段管长、未录管件和过滤器损失未补算；未含扬程安全余量');
    return { ok: true, status: 'preliminary-estimate', headVerified: false, designFlowM3h: flow.designFlowM3h,
      requiredHeadM: worst.requiredHeadM, flow: flow, sizing: sizing, paths: paths, worst: worst, assumptions: assumptions,
      defaults: limits };
  }
  return Object.freeze({ calculate: calculate, withElevation: withElevation, checkSupply: checkSupply, estimate: estimate });
});
