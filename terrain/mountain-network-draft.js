/* 山地管路手绘草稿：只保存路由与端点拓扑，不假定流量或管径。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyMountainNetworkDraft = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var KINDS = ['branch', 'main', 'trunk'];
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
    var next = Object.assign({}, network, {
      nodes: network.nodes.map(function (n) { return Object.assign({}, n, { point: n.point.slice() }); }),
      segments: network.segments.map(function (s) { return Object.assign({}, s, { vertices: s.vertices.map(function (p) { return p.slice(); }) }); }),
      zoneInlets: Array.isArray(network.zoneInlets) ? network.zoneInlets.slice() : []
    });
    function endpoint(p, suffix) {
      var found = next.nodes.filter(function (n) { return point(n.point) && dist(n.point, p) <= snap; })
        .sort(function (a, b) { return dist(a.point, p) - dist(b.point, p); })[0];
      if (found) return found;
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
        if (next.zoneInlets.some(function (inlet) { return inlet.segmentId === old.id; })) return null;
        var junctionId = id + '-' + suffix, secondId = old.id + '-split-' + id + '-' + suffix;
        if (next.nodes.some(function (n) { return n.id === junctionId; }) || next.segments.some(function (s) { return s.id === secondId; })) return null;
        var head = vertices.slice(0, closest.edge), tail = [junction].concat(vertices.slice(closest.edge));
        if (dist(head[head.length - 1], junction) > 0.01) head.push(junction);
        if (tail.length > 1 && dist(tail[0], tail[1]) <= 0.01) tail.splice(1, 1);
        found = { id: junctionId, point: junction.slice(), deviceId: null };
        next.nodes.push(found);
        var oldEndId = old.toNodeId;
        old.toNodeId = junctionId; old.vertices = head;
        next.segments.push(Object.assign({}, old, { id: secondId, fromNodeId: junctionId, toNodeId: oldEndId, vertices: tail }));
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
    return { ok: true, draft: next, valveId: valveId };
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
    if (!node || !devices.some(function (item) { return item.nodeId === nodeId && (item.kind === 'reservoir' || item.kind === 'valve'); }))
      return { ok: false, error: 'not-source-or-valve' };
    if (typeof elevationM !== 'number' || !isFinite(elevationM)) return { ok: false, error: 'invalid-elevation' };
    return { ok: true, network: Object.assign({}, network, { nodes: network.nodes.map(function (item) {
      return item.id === nodeId ? Object.assign({}, item, { elevationM: elevationM, elevationSource: 'manual-survey-entry' }) : item;
    }) }) };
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
    return { ok: true, draft: Object.assign({}, draft, {
      zones: draft.zones.map(function (zone) { return removedDevices.has(zone.valveId) ? Object.assign({}, zone, { valveId: null }) : zone; }),
      devices: draft.devices.filter(function (device) { return !removedDevices.has(device.id); }).map(function (device) { return Object.assign({}, device); }),
      network: Object.assign({}, network, {
        segments: segments.map(function (segment) { return Object.assign({}, segment, { vertices: segment.vertices.map(function (p) { return p.slice(); }) }); }),
        nodes: network.nodes.filter(function (node) { return !removedNodes.has(node.id); }).map(function (node) {
          return Object.assign({}, node, { point: node.point.slice(), deviceId: removedDevices.has(node.deviceId) ? null : node.deviceId });
        }),
        zoneInlets: network.zoneInlets.filter(function (inlet) { return removedInlets.indexOf(inlet) < 0; }).map(function (inlet) { return Object.assign({}, inlet); })
      })
    }) };
  }
  return Object.freeze({ addRoute: addRoute, linkZoneInlet: linkZoneInlet, markSource: markSource, setNodeElevation: setNodeElevation, removeRoute: removeRoute });
});
