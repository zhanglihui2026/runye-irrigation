/* 山地管路手绘草稿：只保存路由与端点拓扑，不假定流量或管径。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mountain-zone-geometry.js'));
  else root.RyMountainNetworkDraft = factory(root.RyMountainZoneGeometry);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Geometry) {
  'use strict';
  var KINDS = ['branch', 'main', 'trunk'];
  function interpolateSplitHeight(node, segment, head, nodes) {
    if (node.elevationNeedsReview) return;
    var a = nodes.find(function (n) { return n.id === segment.fromNodeId; });
    var b = nodes.find(function (n) { return n.id === segment.toNodeId; });
    if (!a || !b || a.elevationNeedsReview || b.elevationNeedsReview || !Number.isFinite(a.elevationM) || !Number.isFinite(b.elevationM)) return;
    function arc(points) { return points.reduce(function (sum, p, i) { return sum + (i ? dist(p, points[i - 1]) : 0); }, 0); }
    var total = arc(segment.vertices), fraction = total > 0 ? arc(head) / total : NaN;
    if (!Number.isFinite(fraction)) return;
    node.elevationM = a.elevationM + fraction * (b.elevationM - a.elevationM);
    node.elevationSource = 'interpolated-from-endpoints';
    node.elevationInterpolation = { fromNodeId: a.id, toNodeId: b.id, fraction: fraction };
  }
  function invalidateInterpolatedHeights(nodes, changedId) {
    var affected = new Set([changedId]), changed = true;
    while (changed) {
      changed = false;
      nodes.forEach(function (n) {
        var p = n.elevationInterpolation;
        if (!p || affected.has(n.id) || (!affected.has(p.fromNodeId) && !affected.has(p.toNodeId))) return;
        affected.add(n.id); n.elevationNeedsReview = true; changed = true;
      });
    }
  }
  /* Endpoint heights establish a constant-slope estimate, not a surveyed profile. */
  function routeLength(segment, network, options) {
    if (!segment || !Array.isArray(segment.vertices) || segment.vertices.length < 2 || segment.vertices.some(function (p) { return !point(p); })) return null;
    var horizontal = segment.vertices.reduce(function (sum, p, i, all) { return sum + (i ? dist(p, all[i - 1]) : 0); }, 0);
    if (!(horizontal > 0)) return null;
    var nodes = network && network.nodes || [];
    var a = nodes.find(function (n) { return n.id === segment.fromNodeId; });
    var b = nodes.find(function (n) { return n.id === segment.toNodeId; });
    var known = !(options && options.flatMode === true) && a && b && !a.elevationNeedsReview && !b.elevationNeedsReview &&
      Number.isFinite(a.elevationM) && Number.isFinite(b.elevationM);
    return { horizontalLengthM: horizontal, lengthM: known ? Math.hypot(horizontal, b.elevationM - a.elevationM) : horizontal,
      lengthBasis: known ? (a.elevationInterpolation || b.elevationInterpolation ? 'constant-slope-with-interpolated-node' : 'constant-slope-between-measured-nodes') : options && options.flatMode === true ? 'explicit-flat-mode' : 'horizontal-unmeasured-slope' };
  }
  function splitFittings(first, second) {
    if (!(Array.isArray(first.fittings) && first.fittings.length) && first.fittingsNeedsReview !== true) return;
    first.fittings = (first.fittings || []).map(function (f) { return Object.assign({}, f); });
    second.fittings = [];
    first.fittingsNeedsReview = true; second.fittingsNeedsReview = true;
  }
  function demandEndpoint(network, node, devices) {
    if (!node) return false;
    var bindings = (network.zoneInlets || []).concat(network.outletDemands || []);
    return bindings.some(function (d) {
      if (d.valveDeviceId === node.deviceId) return true;
      if (Array.isArray(devices)) return devices.some(function (v) { return v.id === d.valveDeviceId && v.nodeId === node.id; });
      /* Network-only callers lack inactive valve locations: protect the bound
         branch's leaf endpoints conservatively. The UI supplies full devices. */
      return network.segments.some(function (s) { return s.id === d.segmentId && (s.fromNodeId === node.id || s.toNodeId === node.id); }) &&
        network.segments.filter(function (s) { return s.fromNodeId === node.id || s.toNodeId === node.id; }).length === 1;
    });
  }
  /* Keep both sets of demand records; only the selected mode occupies node handles. */
  function switchFlowMode(draft, mode) {
    if (!draft || !draft.network || !Array.isArray(draft.devices) || (mode !== 'zones' && mode !== 'outlets'))
      return { ok: false, error: 'invalid-draft' };
    var net = draft.network, all = (net.zoneInlets || []).concat(net.outletDemands || []);
    var demandIds = new Set(all.map(function (d) { return d.valveDeviceId; }));
    var active = mode === 'outlets' ? net.outletDemands || [] : net.zoneInlets || [];
    var byNode = Object.create(null);
    for (var i = 0; i < active.length; i++) {
      var valve = draft.devices.find(function (d) { return d.id === active[i].valveDeviceId; });
      var node = valve && net.nodes.find(function (n) { return n.id === valve.nodeId; });
      var segment = net.segments.find(function (s) { return s.id === active[i].segmentId; });
      if (!node || valve.kind !== 'valve' || !segment || segment.kind !== 'branch' ||
          (segment.fromNodeId !== node.id && segment.toNodeId !== node.id) ||
          net.segments.filter(function (s) { return s.fromNodeId === node.id || s.toNodeId === node.id; }).length !== 1 ||
          byNode[node.id] || (node.deviceId && !demandIds.has(node.deviceId)))
        return { ok: false, error: 'invalid-inlet' };
      byNode[node.id] = valve.id;
    }
    return { ok: true, draft: Object.assign({}, draft, {
      operation: Object.assign({}, draft.operation || {}, { flowMode: mode }),
      network: Object.assign({}, net, { nodes: net.nodes.map(function (n) {
        return Object.assign({}, n, { deviceId: byNode[n.id] || (demandIds.has(n.deviceId) ? null : n.deviceId) });
      }) })
    }) };
  }
  function setOutletDemand(draft, segmentId, nodeId, values) {
    if (!draft || !draft.site || !draft.site.boundary || !Array.isArray(draft.site.boundary.outer) || draft.site.boundary.outer.length < 3)
      return { ok: false, error: 'site-required' };
    var net = draft.network, data = values || {};
    if (!net || !Array.isArray(net.nodes) || !Array.isArray(net.segments) || !Array.isArray(draft.devices)) return { ok: false, error: 'invalid-network' };
    var seg = net.segments.find(function (s) { return s.id === segmentId; });
    var node = net.nodes.find(function (n) { return n.id === nodeId; });
    if (!seg || seg.kind !== 'branch' || !node || (seg.fromNodeId !== nodeId && seg.toNodeId !== nodeId) ||
        net.segments.filter(function (s) { return s.fromNodeId === nodeId || s.toNodeId === nodeId; }).length !== 1)
      return { ok: false, error: 'outlet-must-be-branch-leaf' };
    if (typeof data.flowM3h !== 'number' || !isFinite(data.flowM3h) || data.flowM3h <= 0 ||
        typeof data.requiredInletPressureM !== 'number' || !isFinite(data.requiredInletPressureM) || data.requiredInletPressureM < 0 ||
        typeof data.groupId !== 'string') return { ok: false, error: 'invalid-outlet-demand' };
    var demands = Array.isArray(net.outletDemands) ? net.outletDemands : [];
    var existing = demands.find(function (d) { var v = draft.devices.find(function (v) { return v.id === d.valveDeviceId; }); return v && v.nodeId === nodeId; });
    if (node.deviceId && (!existing || existing.valveDeviceId !== node.deviceId)) return { ok: false, error: 'node-already-occupied' };
    var valveId = existing ? existing.valveDeviceId : 'outlet-valve-' + nodeId;
    if (!existing && draft.devices.some(function (v) { return v.id === valveId; })) return { ok: false, error: 'duplicate-valve' };
    var item = { id: existing ? existing.id : 'outlet-' + nodeId, segmentId: segmentId,
      valveDeviceId: valveId, flowM3h: data.flowM3h, requiredInletPressureM: data.requiredInletPressureM,
      groupId: data.groupId.trim(), confirmed: true };
    if (data.pressureAssumedForEstimate === true) item.pressureAssumedForEstimate = true;
    return { ok: true, draft: Object.assign({}, draft, {
      operation: Object.assign({}, draft.operation || {}, { flowMode: 'outlets' }),
      devices: existing ? draft.devices.slice() : draft.devices.concat([{ id: valveId, kind: 'valve', nodeId: nodeId }]),
      network: Object.assign({}, net, { outletDemands: existing ? demands.map(function (d) { return d.id === item.id ? item : d; }) : demands.concat([item]),
        nodes: net.nodes.map(function (n) { return n.id === nodeId ? Object.assign({}, n, { deviceId: valveId }) : n; }) })
    }) };
  }
  function point(p) { return Array.isArray(p) && p.length === 2 && p.every(function (n) { return typeof n === 'number' && isFinite(n); }); }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function projection(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], length2 = dx * dx + dy * dy;
    if (!(length2 > 0)) return null;
    var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
    return [a[0] + t * dx, a[1] + t * dy];
  }
  function addRoute(network, kind, vertices, options) {
    options = options || {};
    if (KINDS.indexOf(kind) < 0) return { ok: false, error: 'invalid-kind' };
    if (!network || !Array.isArray(network.nodes) || !Array.isArray(network.segments)) return { ok: false, error: 'invalid-network' };
    if (network.nodes.some(function (n) { return !n || !n.id || !point(n.point); }) ||
      network.segments.some(function (s) { return !s || !s.id || !Array.isArray(s.vertices) || s.vertices.length < 2 || s.vertices.some(function (p) { return !point(p); }); }))
      return { ok: false, error: 'invalid-network' };
    if (!Array.isArray(vertices) || vertices.length < 2 || vertices.some(function (p) { return !point(p); })) return { ok: false, error: 'invalid-polyline' };
    var line = [];
    vertices.forEach(function (p) { if (!line.length || dist(p, line[line.length - 1]) > 0.01) line.push(p.slice()); });
    if (line.length < 2 || line.reduce(function (n, p, i) { return n + (i ? dist(p, line[i - 1]) : 0); }, 0) < 0.1) return { ok: false, error: 'route-too-short' };
    var id = String(options.id || '').trim();
    if (!id || network.segments.some(function (s) { return s.id === id; })) return { ok: false, error: 'duplicate-or-missing-id' };
    var snap = Number(options.snapToleranceM);
    if (!isFinite(snap) || snap < 0) snap = 0.5;
    if ([line[0], line[line.length - 1]].some(function (p) {
      return network.nodes.some(function (n) { return dist(n.point, p) <= snap && demandEndpoint(network, n, options.devices); });
    })) return { ok: false, error: 'demand-endpoint-locked' };
    var next = Object.assign({}, network, {
      nodes: network.nodes.map(function (n) { return Object.assign({}, n, { point: n.point.slice() }); }),
      segments: network.segments.map(function (s) { return Object.assign({}, s, { vertices: s.vertices.map(function (p) { return p.slice(); }) }); }),
      zoneInlets: Array.isArray(network.zoneInlets) ? network.zoneInlets.slice() : []
    });
    function endpoint(p, suffix) {
      var found = next.nodes.filter(function (n) { return point(n.point) && dist(n.point, p) <= snap; })
        .sort(function (a, b) { return dist(a.point, p) - dist(b.point, p); })[0];
      if (found) return demandEndpoint(next, found, options.devices) ? null : found;
      var closest = null;
      next.segments.forEach(function (segment) {
        if (!Array.isArray(segment.vertices)) return;
        for (var i = 1; i < segment.vertices.length; i++) {
          var projected = projection(p, segment.vertices[i - 1], segment.vertices[i]);
          if (!projected) continue;
          var distance = dist(projected, p);
          if (distance <= snap && (!closest || distance < closest.distance))
            closest = { segment: segment, edge: i, point: projected, distance: distance };
        }
      });
      if (closest) {
        var old = closest.segment, vertices = old.vertices, junction = closest.point;
        if (dist(junction, vertices[0]) < 0.01) return next.nodes.find(function (n) { return n.id === old.fromNodeId; }) || null;
        if (dist(junction, vertices[vertices.length - 1]) < 0.01) return next.nodes.find(function (n) { return n.id === old.toNodeId; }) || null;
        /* Existing zone inlets name a segment. Their location cannot be reassigned
           safely without an inlet position, so leave this route unmodified. */
        if (next.zoneInlets.concat(next.outletDemands || []).some(function (inlet) { return inlet.segmentId === old.id; })) return null;
        var junctionId = id + '-' + suffix, secondId = old.id + '-split-' + id + '-' + suffix;
        if (next.nodes.some(function (n) { return n.id === junctionId; }) || next.segments.some(function (s) { return s.id === secondId; })) return null;
        var head = vertices.slice(0, closest.edge), tail = [junction].concat(vertices.slice(closest.edge));
        if (dist(head[head.length - 1], junction) > 0.01) head.push(junction);
        if (tail.length > 1 && dist(tail[0], tail[1]) <= 0.01) tail.splice(1, 1);
        found = { id: junctionId, point: junction.slice(), deviceId: null };
        interpolateSplitHeight(found, old, head, next.nodes);
        next.nodes.push(found);
        var oldEndId = old.toNodeId;
        old.toNodeId = junctionId; old.vertices = head;
        var second = Object.assign({}, old, { id: secondId, fromNodeId: junctionId, toNodeId: oldEndId, vertices: tail });
        splitFittings(old, second);
        next.segments.push(second);
        return found;
      }
      var nodeId = id + '-' + suffix;
      if (next.nodes.some(function (n) { return n.id === nodeId; })) return null;
      found = { id: nodeId, point: p.slice(), deviceId: null };
      next.nodes.push(found);
      return found;
    }
    var from = endpoint(line[0], 'start'), to = endpoint(line[line.length - 1], 'end');
    if (!from || !to || from.id === to.id) return { ok: false, error: 'invalid-endpoints' };
    line[0] = from.point.slice(); line[line.length - 1] = to.point.slice();
    next.segments.push({ id: id, kind: kind, fromNodeId: from.id, toNodeId: to.id,
      vertices: line, chosenOuterDiameterMm: null });
    return { ok: true, network: next, segmentId: id };
  }
  function linkZoneInlet(draft, zoneId, segmentId, nodeId) {
    var zones = draft && draft.zones, network = draft && draft.network, devices = draft && draft.devices;
    if (!Array.isArray(zones) || !network || !Array.isArray(network.nodes) || !Array.isArray(network.segments)
      || !Array.isArray(network.zoneInlets) || !Array.isArray(devices)) return { ok: false, error: 'invalid-draft' };
    var zone = zones.find(function (item) { return item.id === zoneId; });
    var segment = network.segments.find(function (item) { return item.id === segmentId; });
    var node = network.nodes.find(function (item) { return item.id === nodeId; });
    if (!zone || !segment || segment.kind !== 'branch' || !node ||
      (segment.fromNodeId !== nodeId && segment.toNodeId !== nodeId)) return { ok: false, error: 'invalid-inlet' };
    if (network.segments.filter(function (item) { return item.fromNodeId === nodeId || item.toNodeId === nodeId; }).length !== 1)
      return { ok: false, error: 'inlet-not-leaf' };
    if (zone.valveId || node.deviceId || network.zoneInlets.some(function (item) { return item.zoneId === zoneId || item.valveDeviceId === 'valve-' + zoneId; }))
      return { ok: false, error: 'inlet-already-linked' };
    var valveId = 'valve-' + zoneId;
    if (devices.some(function (item) { return item.id === valveId; })) return { ok: false, error: 'duplicate-valve' };
    var next = Object.assign({}, draft, {
      zones: zones.map(function (item) { return item.id === zoneId ? Object.assign({}, item, { valveId: valveId }) : item; }),
      devices: devices.concat([{ id: valveId, kind: 'valve', nodeId: nodeId }]),
      network: Object.assign({}, network, {
        nodes: network.nodes.map(function (item) { return item.id === nodeId ? Object.assign({}, item, { deviceId: valveId }) : item; }),
        zoneInlets: network.zoneInlets.concat([{ zoneId: zoneId, valveDeviceId: valveId, segmentId: segmentId }])
      })
    });
    var outside = Geometry && !Geometry.pointInPolygon(node.point, zone.polygon);
    return { ok: true, draft: next, valveId: valveId, warnings: outside ? [{ code: 'inlet-outside-zone', zoneId: zoneId, nodeId: nodeId }] : [] };
  }
  function markSource(draft, nodeId) {
    var network = draft && draft.network, devices = draft && draft.devices;
    if (!network || !Array.isArray(network.nodes) || !Array.isArray(network.segments) || !Array.isArray(devices))
      return { ok: false, error: 'invalid-draft' };
    var node = network.nodes.find(function (item) { return item.id === nodeId; });
    if (!node || node.deviceId || devices.some(function (item) { return item.kind === 'reservoir'; }) ||
      network.segments.filter(function (item) { return item.kind === 'trunk' && (item.fromNodeId === nodeId || item.toNodeId === nodeId); }).length !== 1 ||
      network.segments.filter(function (item) { return item.fromNodeId === nodeId || item.toNodeId === nodeId; }).length !== 1)
      return { ok: false, error: 'invalid-source-node' };
    var id = 'source-' + nodeId;
    if (devices.some(function (item) { return item.id === id; })) return { ok: false, error: 'duplicate-source' };
    return { ok: true, draft: Object.assign({}, draft, {
      devices: devices.concat([{ id: id, kind: 'reservoir', nodeId: nodeId }]),
      network: Object.assign({}, network, { nodes: network.nodes.map(function (item) {
        return item.id === nodeId ? Object.assign({}, item, { deviceId: id }) : item;
      }) })
    }) };
  }
  function setNodeElevation(draft, nodeId, elevationM) {
    var network = draft && draft.network, devices = draft && draft.devices;
    if (!network || !Array.isArray(network.nodes) || !Array.isArray(devices)) return { ok: false, error: 'invalid-draft' };
    var node = network.nodes.find(function (item) { return item.id === nodeId; });
    if (!node || !Array.isArray(network.segments) || !network.segments.some(function (s) { return s.fromNodeId === nodeId || s.toNodeId === nodeId; }))
      return { ok: false, error: 'not-network-node' };
    if (typeof elevationM !== 'number' || !isFinite(elevationM)) return { ok: false, error: 'invalid-elevation' };
    var nodes = network.nodes.map(function (item) {
      return item.id === nodeId ? Object.assign({}, item, { elevationM: elevationM, elevationSource: 'manual-survey-entry', elevationNeedsReview: false, elevationInterpolation: null }) : Object.assign({}, item);
    });
    invalidateInterpolatedHeights(nodes, nodeId);
    return { ok: true, network: Object.assign({}, network, { nodes: nodes }) };
  }
  /* [v1191 C 管段端点拖拽] 移动/合并/T 接一个管路端点节点。
     落点解析优先级（与 addRoute.endpoint 同一口径）：
     ① 命中既有节点（容差内）→ 并入该节点：被拖节点的连接全部改挂目标节点；
     ② 投影命中**别的**管段中段（容差内）→ T 接拆分该管段成节点（复用 addRoute 拆分拓扑），
        但分区接驳段（zoneInlets 引用）拒绝拆分——接入位置无法安全重指；
     ③ 都没命中 → 自由移动（只改节点坐标与相邻管段端点顶点）。
     设备（阀门/水源）随节点走：deviceId 与 devices[].nodeId 同步迁移；高程一并带过去。 */
  function moveNode(draft, nodeId, target, options) {
    options = options || {};
    if (!point(target)) return { ok: false, error: 'invalid-point' };
    var network = draft && draft.network, devices = draft && draft.devices;
    if (!network || !Array.isArray(network.nodes) || !Array.isArray(network.segments) || !Array.isArray(network.zoneInlets) || !Array.isArray(devices))
      return { ok: false, error: 'invalid-draft' };
    if (network.nodes.some(function (n) { return !n || !n.id || !point(n.point); }) ||
      network.segments.some(function (s) { return !s || !s.id || !Array.isArray(s.vertices) || s.vertices.length < 2 || s.vertices.some(function (p) { return !point(p); }); }))
      return { ok: false, error: 'invalid-draft' };
    var node = network.nodes.find(function (item) { return item && item.id === nodeId; });
    if (!node) return { ok: false, error: 'node-not-found' };
    var snap = Number(options.snapToleranceM);
    if (!isFinite(snap) || snap < 0) snap = 0.5;
    var next = Object.assign({}, draft, {
      zones: draft.zones ? draft.zones.slice() : draft.zones,
      devices: devices.map(function (d) { return Object.assign({}, d); }),
      network: Object.assign({}, network, {
        nodes: network.nodes.map(function (n) { return Object.assign({}, n, { point: n.point.slice() }); }),
        segments: network.segments.map(function (s) { return Object.assign({}, s, { vertices: s.vertices.map(function (p) { return p.slice(); }) }); }),
        zoneInlets: network.zoneInlets.slice()
      })
    });
    var net = next.network;
    var me = net.nodes.find(function (n) { return n.id === nodeId; });
    if (dist(target, me.point) < 0.01) return { ok: true, draft: next, action: 'none' };
    var oldPoint = me.point.slice(); /* 旧坐标快照：端点顶点跟随按旧位置对位（me.point 后续会被更新） */
    invalidateInterpolatedHeights(net.nodes, nodeId);
    /* A measurement belongs to a physical location. Keep its value for explicit
       reconfirmation, but invalidate copied elevation maps at the same time. */
    if (typeof me.elevationM === 'number' || devices.some(function (d) { return d.nodeId === nodeId; })) {
      me.elevationNeedsReview = true; me.elevationSource = 'position-changed';
    }
    var movedDeviceIds = devices.filter(function (d) { return d.nodeId === nodeId; }).map(function (d) { return d.id; });
    var movedDemandIds = network.zoneInlets.concat(network.outletDemands || []).filter(function (d) {
      return movedDeviceIds.indexOf(d.valveDeviceId) >= 0;
    }).map(function (d) { return d.zoneId || d.id; });
    var sourceMoved = devices.some(function (d) { return d.nodeId === nodeId && d.kind === 'reservoir'; });
    if (draft.operation && draft.operation.designLimits) {
      var updatedLimits = Object.assign({}, draft.operation.designLimits);
      function clearMovedElevations(values) {
        var clean = Object.assign({}, values);
        if (sourceMoved) clean.sourceElevationM = null;
        if (movedDemandIds.length) {
          clean.zoneElevationMById = Object.assign({}, clean.zoneElevationMById || {});
          movedDemandIds.forEach(function (id) { clean.zoneElevationMById[id] = null; });
        }
        return clean;
      }
      updatedLimits = clearMovedElevations(updatedLimits);
      if (updatedLimits.elevationBeforeFlat) updatedLimits.elevationBeforeFlat = clearMovedElevations(updatedLimits.elevationBeforeFlat);
      next.operation = Object.assign({}, draft.operation, { designLimits: updatedLimits });
    }
    /* 相邻管段端点顶点跟手：与被拖节点原坐标重合的段端点顶点改写到新坐标。
       只认顶点重合、不认 from/toNodeId——合并/拆分分支会先改挂节点引用，
       再调本函数时旧 nodeId 已不在段上（v1191 探针踩坑：reseat 永不命中）。 */
    function reseatEndpointVertices(segmentIds, at) {
      net.segments.forEach(function (s) {
        if (segmentIds.indexOf(s.id) < 0) return;
        if (dist(s.vertices[0], oldPoint) <= 1e-6) s.vertices[0] = at.slice();
        var last = s.vertices.length - 1;
        if (dist(s.vertices[last], oldPoint) <= 1e-6) s.vertices[last] = at.slice();
      });
    }
    var incidentIds = net.segments.filter(function (s) { return s.fromNodeId === nodeId || s.toNodeId === nodeId; }).map(function (s) { return s.id; });
    /* ① 既有节点合并 */
    var nodeHit = null;
    net.nodes.forEach(function (n) {
      if (n.id === nodeId || !point(n.point)) return;
      var d = dist(n.point, target);
      if (d <= snap && (!nodeHit || d < nodeHit.d)) nodeHit = { node: n, d: d };
    });
    if (nodeHit) {
      var other = nodeHit.node;
      if (demandEndpoint(net, me, next.devices) || demandEndpoint(net, other, next.devices)) return { ok: false, error: 'demand-endpoint-locked' };
      if (me.deviceId && other.deviceId) return { ok: false, error: 'device-conflict' };
      /* 并入后若产生自身环（该节点与目标节点之间已有直连段）→ 该段退化；接驳段引用时拒绝 */
      var loops = net.segments.filter(function (s) {
        return (s.fromNodeId === nodeId && s.toNodeId === other.id) || (s.toNodeId === nodeId && s.fromNodeId === other.id);
      });
      if (loops.some(function (s) { return net.zoneInlets.concat(net.outletDemands || []).some(function (inlet) { return inlet && inlet.segmentId === s.id; }); }))
        return { ok: false, error: 'inlet-segment-locked' };
      /* 设备迁移：devices[].nodeId 与目标节点 deviceId 同步 */
      if (me.deviceId) {
        var device = next.devices.find(function (d) { return d && d.id === me.deviceId; });
        if (device) device.nodeId = other.id;
        other.deviceId = me.deviceId;
      }
      if (typeof me.elevationM === 'number' && isFinite(me.elevationM) && !(typeof other.elevationM === 'number')) {
        other.elevationM = me.elevationM; other.elevationSource = me.elevationSource; other.elevationNeedsReview = true;
      }
      net.segments.forEach(function (s) {
        if (s.fromNodeId === nodeId) s.fromNodeId = other.id;
        if (s.toNodeId === nodeId) s.toNodeId = other.id;
      });
      reseatEndpointVertices(incidentIds, other.point);
      net.segments = net.segments.filter(function (s) { return loops.indexOf(s) < 0; });
      net.nodes = net.nodes.filter(function (n) { return n.id !== nodeId; });
      return { ok: true, draft: next, action: 'merged' };
    }
    /* ② T 接拆分：投影命中**非相邻**管段中段（相邻段排除，防自环）；
       接驳段（zoneInlets 引用）命中时显式拒绝——接入位置无法安全重指，静默自由移动会误导用户 */
    var closest = null;
    net.segments.forEach(function (segment) {
      if (segment.fromNodeId === nodeId || segment.toNodeId === nodeId) return;
      for (var i = 1; i < segment.vertices.length; i++) {
        var projected = projection(target, segment.vertices[i - 1], segment.vertices[i]);
        if (!projected) continue;
        var distance = dist(projected, target);
        if (distance <= snap && (!closest || distance < closest.distance))
          closest = { segment: segment, edge: i, point: projected, distance: distance };
      }
    });
    if (closest && demandEndpoint(net, me, next.devices)) return { ok: false, error: 'demand-endpoint-locked' };
    if (closest && net.zoneInlets.concat(net.outletDemands || []).some(function (inlet) { return inlet && inlet.segmentId === closest.segment.id; }))
      return { ok: false, error: 'inlet-segment-locked' };
    if (closest) {
      var old = closest.segment, junction = closest.point;
      /* 落点贴近段端点 → 等价并入端点节点 */
      var endA = network.nodes.find(function (n) { return n && n.id === old.fromNodeId; });
      var endB = network.nodes.find(function (n) { return n && n.id === old.toNodeId; });
      if (dist(junction, old.vertices[0]) < 0.01 && endA) return moveNode(draft, nodeId, endA.point, options);
      if (dist(junction, old.vertices[old.vertices.length - 1]) < 0.01 && endB) return moveNode(draft, nodeId, endB.point, options);
      var junctionId = nodeId + '-snap', secondId = old.id + '-split-' + nodeId;
      while (net.nodes.some(function (n) { return n.id === junctionId; })) junctionId += '-n';
      while (net.segments.some(function (s) { return s.id === secondId; })) secondId += '-n';
      var junctionNode = { id: junctionId, point: junction.slice(), deviceId: null };
      /* 设备迁移到新 T 接节点 */
      if (me.deviceId) {
        var movedDevice = next.devices.find(function (d) { return d && d.id === me.deviceId; });
        if (movedDevice) movedDevice.nodeId = junctionId;
        junctionNode.deviceId = me.deviceId;
      }
      if (typeof me.elevationM === 'number' && isFinite(me.elevationM)) {
        junctionNode.elevationM = me.elevationM; junctionNode.elevationSource = me.elevationSource; junctionNode.elevationNeedsReview = true;
      }
      var head = old.vertices.slice(0, closest.edge), tail = [junction].concat(old.vertices.slice(closest.edge));
      if (dist(head[head.length - 1], junction) > 0.01) head.push(junction);
      if (tail.length > 1 && dist(tail[0], tail[1]) <= 0.01) tail.splice(1, 1);
      interpolateSplitHeight(junctionNode, old, head, net.nodes);
      var oldEndId = old.toNodeId;
      old.toNodeId = junctionId; old.vertices = head;
      var second = Object.assign({}, old, { id: secondId, fromNodeId: junctionId, toNodeId: oldEndId, vertices: tail });
      splitFittings(old, second);
      net.segments.push(second);
      net.nodes.push(junctionNode);
      net.segments.forEach(function (s) {
        if (s.fromNodeId === nodeId) s.fromNodeId = junctionId;
        if (s.toNodeId === nodeId) s.toNodeId = junctionId;
      });
      reseatEndpointVertices(incidentIds, junction);
      net.nodes = net.nodes.filter(function (n) { return n.id !== nodeId; });
      return { ok: true, draft: next, action: 'split' };
    }
    /* ③ 自由移动 */
    me.point = target.slice();
    reseatEndpointVertices(incidentIds, me.point);
    return { ok: true, draft: next, action: 'moved' };
  }
  function removeRoute(draft, segmentId) {
    var network = draft && draft.network;
    if (!network || !Array.isArray(network.nodes) || !Array.isArray(network.segments) || !Array.isArray(network.zoneInlets) ||
      !Array.isArray(draft.devices) || !Array.isArray(draft.zones)) return { ok: false, error: 'invalid-draft' };
    if (network.nodes.some(function (node) { return !node || !node.id || !point(node.point); }) ||
      network.segments.some(function (segment) { return !segment || !segment.id || !Array.isArray(segment.vertices) || segment.vertices.some(function (p) { return !point(p); }); }) ||
      network.zoneInlets.some(function (inlet) { return !inlet; }) || draft.devices.some(function (device) { return !device; }) ||
      draft.zones.some(function (zone) { return !zone; })) return { ok: false, error: 'invalid-draft' };
    var target = network.segments.find(function (segment) { return segment.id === segmentId; });
    if (!target) return { ok: false, error: 'route-not-found' };
    var segments = network.segments.filter(function (segment) { return segment.id !== segmentId; });
    var usedNodes = new Set();
    segments.forEach(function (segment) { usedNodes.add(segment.fromNodeId); usedNodes.add(segment.toNodeId); });
    var removedNodes = new Set([target.fromNodeId, target.toNodeId].filter(function (id) { return !usedNodes.has(id); }));
    var removedDevices = new Set(draft.devices.filter(function (device) { return removedNodes.has(device.nodeId); }).map(function (device) { return device.id; }));
    var removedInlets = network.zoneInlets.filter(function (inlet) {
      return inlet.segmentId === segmentId || removedDevices.has(inlet.valveDeviceId);
    });
    removedInlets.forEach(function (inlet) { removedDevices.add(inlet.valveDeviceId); });
    (network.outletDemands || []).forEach(function (d) { if (d.segmentId === segmentId) removedDevices.add(d.valveDeviceId); });
    return { ok: true, draft: Object.assign({}, draft, {
      zones: draft.zones.map(function (zone) { return removedDevices.has(zone.valveId) ? Object.assign({}, zone, { valveId: null }) : zone; }),
      devices: draft.devices.filter(function (device) { return !removedDevices.has(device.id); }).map(function (device) { return Object.assign({}, device); }),
      network: Object.assign({}, network, {
        segments: segments.map(function (segment) { return Object.assign({}, segment, { vertices: segment.vertices.map(function (p) { return p.slice(); }) }); }),
        nodes: network.nodes.filter(function (node) { return !removedNodes.has(node.id); }).map(function (node) {
          return Object.assign({}, node, { point: node.point.slice(), deviceId: removedDevices.has(node.deviceId) ? null : node.deviceId });
        }),
        outletDemands: (network.outletDemands || []).filter(function (d) { return d.segmentId !== segmentId && !removedDevices.has(d.valveDeviceId); }),
        zoneInlets: network.zoneInlets.filter(function (inlet) { return removedInlets.indexOf(inlet) < 0; }).map(function (inlet) { return Object.assign({}, inlet); })
      })
    }) };
  }
  /* Upstream path excludes the terminal branch; shared by drawing review and hydraulics. */
  function validateSupplyPath(upstream) {
    var path = Array.isArray(upstream) ? upstream : [], seenMain = false;
    var missingKinds = ['trunk', 'main'].filter(function (kind) {
      return !path.some(function (seg) { return seg && seg.kind === kind; });
    });
    var ordered = path.every(function (seg) {
      if (!seg) return false;
      if (seg.kind === 'main') seenMain = true;
      return seg.kind === 'main' || (seg.kind === 'trunk' && !seenMain);
    });
    var ok = !!path.length && !!path[0] && path[0].kind === 'trunk' && seenMain && ordered;
    return { ok: ok, missingKinds: missingKinds,
      message: ok ? '' : (missingKinds.length ? '供水路径缺少' + missingKinds.map(function (k) { return k === 'trunk' ? '总管' : '主管'; }).join('、') : '供水管路顺序错误') + '；应按总管→主管→支管连接' };
  }
  return Object.freeze({ addRoute: addRoute, linkZoneInlet: linkZoneInlet, markSource: markSource, setNodeElevation: setNodeElevation, removeRoute: removeRoute, moveNode: moveNode, setOutletDemand: setOutletDemand, switchFlowMode: switchFlowMode, routeLength: routeLength, validateSupplyPath: validateSupplyPath });
});
