/* Mountain drawing adapter: model geometry remains authoritative. No DOM or storage. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    require('../core/mountain-plan-contract.js');
    module.exports = factory(globalThis.RyMountainPlanContract, require('./mountain-zone-geometry.js'));
  } else root.RyMountainDrawing = factory(root.RyMountainPlanContract, root.RyMountainZoneGeometry);
})(typeof window !== 'undefined' ? window : globalThis, function (contract, geometry) {
  'use strict';
  var SCHEMA = 'runye-mountain-drawing', VERSION = '0.1';
  var DEFINITIONS = [
    ['BASEMAP', '#d9e4d4', 9], ['SITE', '#173d2b', 3], ['ZONE', '#263d32', 7],
    ['ROAD', '#f4e7bb', 2], ['WATER', '#62a8ce', 4], ['BUILDING', '#a6816b', 30],
    ['EXCLUDE', '#a57777', 1], ['PIPE_TRUNK', '#d8b323', 2],
    ['PIPE_MAIN', '#c24639', 1], ['PIPE_BRANCH', '#20825e', 3],
    ['PIPE_LATERAL', '#35a75e', 3], ['DEVICE', '#214b9b', 5], ['TEXT', '#172b2d', 7]
  ];
  var PAPERS = { A4: [297, 210], A3: [420, 297], A1: [841, 594] };
  function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
  function list(v) { return Array.isArray(v) ? v : []; }
  function point(p) { return Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]); }
  function area(ring) {
    var s = 0;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(s) / 2;
  }
  function ringArea(poly) {
    var a = area(poly.outer);
    list(poly.holes).forEach(function (h) { a -= area(h); });
    return a;
  }
  function irrigationArea(poly, site) {
    if (geometry && typeof geometry.irrigationArea === 'function') return geometry.irrigationArea(poly, site);
    /* Missing geometry cannot silently make exclusions disappear from a label. */
    if (list(site && site.features).some(function (f) { return f && f.excludeFromIrrigation; })) return NaN;
    return ringArea(poly);
  }
  function centroid(ring) {
    var a = 0, x = 0, y = 0;
    for (var i = 0; i < ring.length; i++) {
      var p = ring[i], q = ring[(i + 1) % ring.length], cross = p[0] * q[1] - q[0] * p[1];
      a += cross; x += (p[0] + q[0]) * cross; y += (p[1] + q[1]) * cross;
    }
    if (Math.abs(a) > 1e-9) return [x / (3 * a), y / (3 * a)];
    return [ring.reduce(function (s, p) { return s + p[0]; }, 0) / ring.length,
      ring.reduce(function (s, p) { return s + p[1]; }, 0) / ring.length];
  }
  function inRing(p, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if (((a[1] > p[1]) !== (b[1] > p[1])) &&
          p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  function anchor(poly) {
    var c = centroid(poly.outer);
    if (inRing(c, poly.outer) && !list(poly.holes).some(function (h) { return inRing(c, h); })) return c;
    var b = bounds(poly.outer), best = null, bestD = -1;
    for (var i = 1; i < 10; i++) for (var j = 1; j < 10; j++) {
      var p = [b[0] + (b[2] - b[0]) * i / 10, b[1] + (b[3] - b[1]) * j / 10];
      if (!inRing(p, poly.outer) || list(poly.holes).some(function (h) { return inRing(p, h); })) continue;
      var d = Math.min.apply(null, poly.outer.map(function (v) { return Math.hypot(v[0] - p[0], v[1] - p[1]); }));
      if (d > bestD) { best = p; bestD = d; }
    }
    return best || poly.outer[0].slice();
  }
  function bounds(points) {
    var xs = points.map(function (p) { return p[0]; }), ys = points.map(function (p) { return p[1]; });
    return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
  }
  function angle(ring) {
    var best = 0, score = -1;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1];
      var deg = Math.atan2(dy, dx) * 180 / Math.PI;
      while (deg > 90) deg -= 180;
      while (deg <= -90) deg += 180;
      if (Math.abs(deg) > 45) continue;
      var length = Math.hypot(dx, dy);
      if (length > score) { score = length; best = deg; }
    }
    return best;
  }
  function xml(s) { return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
  }); }
  function number(n) { return (Math.round(n * 1000000) / 1000000).toString(); }
  function validHref(h) { return typeof h === 'string' && /^(https?:\/\/|file:\/\/|\.\.?\/|\/)/i.test(h); }
  function addWarning(out, code, detail) { out.warnings.push({ code: code, detail: detail || null }); }
  function build(plan, hydraulics, options) {
    options = options || {};
    var out = { schema: SCHEMA, version: VERSION, designRevision: plan && plan.revision,
      ok: false, status: 'unverified', errors: [], warnings: [], page: null,
      layers: [], labels: [], pipeSchedule: [], assetManifest: [], legend: [], title: null };
    if (!contract || typeof contract.validate !== 'function') {
      out.errors.push({ code: 'contract-unavailable' }); return out;
    }
    var checked = contract.validate(plan);
    if (!checked.ok) { out.errors = checked.errors.slice(); return out; }
    var paperName = options.paper || 'A3', paper = PAPERS[paperName];
    if (!paper) { out.errors.push({ code: 'unsupported-paper', detail: paperName }); return out; }
    var site = plan.site.boundary, sitePoints = site.outer;
    if (!sitePoints.every(point)) { out.errors.push({ code: 'invalid-site' }); return out; }
    var b = bounds(sitePoints), map = { x: 12, y: 12, width: paper[0] - 24, height: paper[1] - 70 };
    var widthM = b[2] - b[0], heightM = b[3] - b[1];
    if (!(widthM > 0 && heightM > 0)) { out.errors.push({ code: 'empty-bounds' }); return out; }
    var need = Math.max(widthM * 1000 / map.width, heightM * 1000 / map.height);
    var scales = [200, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];
    var scale = options.scaleDenominator || scales.find(function (n) { return n >= need; }) || Math.ceil(need / 10000) * 10000;
    if (!finite(scale) || scale <= 0) { out.errors.push({ code: 'invalid-scale' }); return out; }
    if (scale < need) { out.errors.push({ code: 'scale-too-small', detail: { requested: scale, minimum: need } }); return out; }
    var mmPerM = 1000 / scale;
    var left = map.x + (map.width - widthM * mmPerM) / 2;
    var top = map.y + (map.height - heightM * mmPerM) / 2;
    function toPage(p) { return [left + (p[0] - b[0]) * mmPerM, top + (b[3] - p[1]) * mmPerM]; }
    var m = plan.frame.localToSource, det = m[0] * m[3] - m[1] * m[2];
    var north = [-m[2] / det, m[0] / det];
    var northAngle = Math.atan2(north[1], north[0]) * 180 / Math.PI;
    out.page = { paper: paperName, orientation: 'landscape', widthMm: paper[0], heightMm: paper[1],
      mapBoxMm: map, scaleDenominator: scale, boundsLocalM: b, mmPerM: mmPerM,
      sourceCrs: plan.frame.sourceCrs, northAngleLocalDeg: northAngle };
    out.title = options.title || '山地灌溉规划总图';
    var visible = list(plan.drawing.visibleLayers);
    out.layers = DEFINITIONS.map(function (d) {
      return { id: d[0], color: d[1], dxfColor: d[2], visible: !visible.length || visible.indexOf(d[0]) >= 0, entities: [] };
    });
    function layer(id) { return out.layers.find(function (l) { return l.id === id; }); }
    function shape(id, kind, outer, holes, targetId) {
      if (!Array.isArray(outer) || !outer.every(point) || outer.length < (kind === 'line' ? 2 : 3)) {
        addWarning(out, 'invalid-feature-geometry', targetId); return;
      }
      layer(id).entities.push({ kind: kind, targetId: targetId, points: outer.map(function (p) { return p.slice(); }),
        holes: list(holes).map(function (h) { return h.map(function (p) { return p.slice(); }); }) });
    }
    shape('SITE', 'polygon', site.outer, site.holes, 'site');
    list(plan.site.features).forEach(function (f) {
      var g = f && f.geometry, id = { road: 'ROAD', water: 'WATER', building: 'BUILDING', exclude: 'EXCLUDE' }[f && f.kind];
      if (!id || !g) { addWarning(out, 'unsupported-feature', f && f.id); return; }
      if (g.type === 'polyline') shape(id, 'line', g.vertices, [], f.id);
      else if (g.type === 'polygon') shape(id, 'polygon', g.outer, g.holes, f.id);
      else addWarning(out, 'unsupported-feature-geometry', f.id);
    });
    list(plan.zones).forEach(function (z) { shape('ZONE', 'polygon', z.polygon.outer, z.polygon.holes, z.id); });
    list(plan.network.segments).forEach(function (s) {
      var id = { trunk: 'PIPE_TRUNK', main: 'PIPE_MAIN', branch: 'PIPE_BRANCH', lateral: 'PIPE_LATERAL' }[s.kind];
      if (id) shape(id, 'line', s.vertices, [], s.id);
    });
    var nodeById = Object.create(null);
    list(plan.network.nodes).forEach(function (n) { nodeById[n.id] = n; });
    list(plan.devices).forEach(function (d) {
      if (nodeById[d.nodeId]) layer('DEVICE').entities.push({ kind: 'symbol', targetId: d.id,
        deviceKind: d.kind, point: nodeById[d.nodeId].point.slice() });
    });
    var hValid = hydraulics && hydraulics.schema === 'runye-mountain-hydraulics' &&
      hydraulics.version === '0.1' && hydraulics.designRevision === plan.revision &&
      hydraulics.status === 'hydraulics-verified' && !list(hydraulics.errors).length;
    var zoneFlows = Object.create(null);
    if (hValid) {
      var groupIds = list(plan.operation.groups).map(function (g) { return g.id; });
      var pipeIds = list(plan.network.segments).map(function (s) { return s.id; });
      var zoneIds = list(plan.zones).map(function (z) { return z.id; });
      var zoneAreas = Object.create(null);
      list(plan.zones).forEach(function (z) { zoneAreas[z.id] = irrigationArea(z.polygon, plan.site); });
      var rows = list(hydraulics.segmentRows);
      var zoneRows = list(hydraulics.zoneRows);
      zoneRows.forEach(function (r) {
        if (r && zoneIds.indexOf(r.zoneId) >= 0 && finite(r.flowM3h) && r.flowM3h > 0 &&
            !Object.prototype.hasOwnProperty.call(zoneFlows, r.zoneId)) zoneFlows[r.zoneId] = r.flowM3h;
      });
      hValid = rows.length > 0 && rows.every(function (r) {
        return r && pipeIds.indexOf(r.segmentId) >= 0 && groupIds.indexOf(r.groupId) >= 0 &&
          finite(r.flowM3h) && r.flowM3h > 0 &&
          finite(r.appliedOuterDiameterMm) && r.appliedOuterDiameterMm > 0;
      }) && pipeIds.every(function (id) {
        return rows.some(function (r) { return r.segmentId === id; });
      }) && zoneRows.length > 0 && zoneRows.every(function (r) {
        return r && zoneIds.indexOf(r.zoneId) >= 0 && groupIds.indexOf(r.groupId) >= 0 &&
          finite(r.areaM2) && r.areaM2 > 0 && finite(r.flowM3h) && r.flowM3h > 0 &&
          Math.abs(r.areaM2 - zoneAreas[r.zoneId]) <= Math.max(0.01, zoneAreas[r.zoneId] * 1e-6) &&
          Math.abs(r.flowM3h - zoneFlows[r.zoneId]) < 1e-9;
      }) && zoneIds.every(function (id) {
        return Object.prototype.hasOwnProperty.call(zoneFlows, id);
      });
      if (!hValid) addWarning(out, 'hydraulics-incomplete');
    }
    if (hydraulics && hydraulics.designRevision !== plan.revision) addWarning(out, 'stale-hydraulics');
    if (!hValid) addWarning(out, 'hydraulics-unverified');
    if (!plan.frame.engineeringEligible || plan.frame.sourceCrs === 'LOCAL_TEST_METERS') addWarning(out, 'nonengineering-frame');
    out.status = hValid && plan.frame.engineeringEligible && plan.frame.sourceCrs !== 'LOCAL_TEST_METERS'
      ? 'engineering-network' : 'schematic-unverified';
    var asset = options.basemapAsset;
    if (plan.basemap.kind !== 'none' && asset && asset.sourceId === plan.basemap.sourceId &&
        validHref(asset.href) && Array.isArray(asset.boundsLocalM) && asset.boundsLocalM.length === 4 &&
        asset.boundsLocalM.every(finite) && asset.boundsLocalM[2] > asset.boundsLocalM[0] &&
        asset.boundsLocalM[3] > asset.boundsLocalM[1]) {
      layer('BASEMAP').entities.push({ kind: 'image', targetId: plan.basemap.sourceId,
        href: asset.href, boundsLocalM: asset.boundsLocalM.slice() });
      out.assetManifest.push({ sourceId: plan.basemap.sourceId, svg: 'external-reference',
        dxf: 'not-embedded', href: asset.href });
    } else {
      addWarning(out, plan.basemap.kind === 'none' ? 'basemap-absent' : 'basemap-asset-missing');
      out.assetManifest.push({ sourceId: plan.basemap.sourceId || null, svg: 'not-included', dxf: 'not-embedded' });
    }
    var annotations = Object.create(null);
    list(plan.drawing.annotations).forEach(function (a) { if (a && a.targetId) annotations[a.targetId] = a; });
    var occupied = [], pipeObstacles = [];
    list(plan.network.segments).forEach(function (s) {
      for (var k = 1; k < s.vertices.length; k++) {
        var p = toPage(s.vertices[k - 1]), q = toPage(s.vertices[k]);
        pipeObstacles.push([Math.min(p[0], q[0]) - 0.7, Math.min(p[1], q[1]) - 0.7,
          Math.max(p[0], q[0]) + 0.7, Math.max(p[1], q[1]) + 0.7]);
      }
    });
    function place(targetId, text, base, angleDeg, isPipe) {
      var edit = annotations[targetId];
      if (edit && edit.visible === false) return;
      var offset = edit && point(edit.offsetMeters) ? edit.offsetMeters : [0, 0];
      var world = [base[0] + offset[0], base[1] + offset[1]];
      var origin = toPage(world), w = Math.max(16, text.length * (isPipe ? 1.55 : 1.75) + 5);
      var h = isPipe ? 4.7 : 5.2, choices = [[0, 0], [-12, 0], [12, 0], [0, -7], [0, 7],
        [-12, -7], [12, 7], [0, -14], [0, 14], [-20, 0], [20, 0], [0, -21], [0, 21]];
      var chosen = null;
      for (var i = 0; i < choices.length; i++) {
        var c = choices[i], box = [origin[0] + c[0] - w / 2, origin[1] + c[1] - h / 2,
          origin[0] + c[0] + w / 2, origin[1] + c[1] + h / 2];
        if ((isPipe ? occupied.concat(pipeObstacles) : occupied).every(function (o) {
          return box[2] + 1 < o[0] || o[2] + 1 < box[0] || box[3] + 1 < o[1] || o[3] + 1 < box[1];
        })) {
          chosen = c; break;
        }
      }
      if (!chosen) { addWarning(out, 'label-omitted', targetId); return; }
      world = [world[0] + chosen[0] / mmPerM, world[1] - chosen[1] / mmPerM];
      var pagePt = toPage(world), box = [pagePt[0] - w / 2, pagePt[1] - h / 2, pagePt[0] + w / 2, pagePt[1] + h / 2];
      occupied.push(box);
      out.labels.push({ id: 'label-' + targetId, targetId: targetId, text: text,
        worldPoint: world, pagePointMm: pagePt, boxMm: box,
        angleDeg: edit && finite(edit.angleDeg) ? edit.angleDeg : angleDeg, heightMm: isPipe ? 2.7 : 3.1 });
    }
    list(plan.zones).forEach(function (z) {
      var a = irrigationArea(z.polygon, plan.site);
      var caption = (z.name || z.id) + '  ' + (finite(a) ? (a / 666.67).toFixed(1) + '亩' : '面积待核');
      if (hValid) caption += ' Q' + number(zoneFlows[z.id]);
      place(z.id, caption,
        anchor(z.polygon), angle(z.polygon.outer), false);
    });
    list(plan.network.segments).filter(function (s) {
      return s.kind === 'trunk' || s.kind === 'main' || (hValid && s.kind === 'branch');
    }).forEach(function (s) {
      var label = null;
      var rows = hValid ? list(hydraulics.segmentRows).filter(function (r) {
        return r.segmentId === s.id && finite(r.flowM3h) && r.flowM3h >= 0;
      }) : [];
      var flow = rows.length ? Math.max.apply(null, rows.map(function (r) { return r.flowM3h; })) : null;
      if (finite(s.chosenOuterDiameterMm) && s.chosenOuterDiameterMm > 0)
        label = '选Φ' + s.chosenOuterDiameterMm;
      else if (hValid) {
        var sizes = rows.filter(function (r) { return finite(r.suggestedOuterDiameterMm); });
        if (sizes.length) label = '建Φ' + Math.max.apply(null, sizes.map(function (r) { return r.suggestedOuterDiameterMm; }));
      }
      if (!label) label = '口径未校核';
      if (flow !== null) label = 'Q' + number(flow) + ' ' + label;
      if (!hValid) label += '（未校核）';
      if (hValid) out.pipeSchedule.push({ segmentId: s.id, kind: s.kind, text: label });
      var middle = s.vertices[Math.floor((s.vertices.length - 1) / 2)];
      place(s.id, label, middle, 0, true);
    });
    out.legend = [
      { layer: 'SITE', text: '园区边界' }, { layer: 'ZONE', text: '灌溉分区' },
      { layer: 'ROAD', text: '道路' }, { layer: 'WATER', text: '水体' },
      { layer: 'PIPE_TRUNK', text: '总管' }, { layer: 'PIPE_MAIN', text: '主管' },
      { layer: 'PIPE_BRANCH', text: '支管' }, { layer: 'DEVICE', text: '水源与阀门' }
    ];
    out.ok = true;
    return out;
  }
  function renderSvg(drawing) {
    if (!drawing || !drawing.ok) return null;
    var page = drawing.page, b = page.boundsLocalM, box = page.mapBoxMm;
    var factor = page.mmPerM, left = box.x + (box.width - (b[2] - b[0]) * factor) / 2;
    var top = box.y + (box.height - (b[3] - b[1]) * factor) / 2;
    function pp(p) { return [left + (p[0] - b[0]) * factor, top + (b[3] - p[1]) * factor]; }
    function pts(ring) { return ring.map(function (p) { var q = pp(p); return number(q[0]) + ',' + number(q[1]); }).join(' '); }
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
      page.widthMm + 'mm" height="' + page.heightMm + 'mm" viewBox="0 0 ' + page.widthMm + ' ' + page.heightMm + '">'];
    out.push('<rect width="100%" height="100%" fill="#fff"/><defs><clipPath id="map-clip"><rect x="' +
      box.x + '" y="' + box.y + '" width="' + box.width + '" height="' + box.height + '"/></clipPath></defs>');
    out.push('<g clip-path="url(#map-clip)">');
    drawing.layers.forEach(function (layer) {
      out.push('<g id="layer-' + layer.id + '" data-layer="' + layer.id + '"' + (layer.visible ? '' : ' display="none"') + '>');
      layer.entities.forEach(function (e) {
        if (e.kind === 'image') {
          var r = e.boundsLocalM, a = pp([r[0], r[3]]), c = pp([r[2], r[1]]);
          out.push('<image x="' + number(a[0]) + '" y="' + number(a[1]) + '" width="' + number(c[0] - a[0]) +
            '" height="' + number(c[1] - a[1]) + '" preserveAspectRatio="none" href="' + xml(e.href) + '"/>');
        } else if (e.kind === 'symbol') {
          var at = pp(e.point), rad = e.deviceKind === 'reservoir' ? 2.5 : 1.6;
          out.push('<circle data-target="' + xml(e.targetId) + '" cx="' + number(at[0]) + '" cy="' + number(at[1]) +
            '" r="' + rad + '" fill="#fff" stroke="' + layer.color + '" stroke-width="0.65"/>');
          if (e.deviceKind === 'reservoir') out.push('<path d="M' + number(at[0] - 1.3) + ' ' + number(at[1]) +
            ' q0.65 -0.6 1.3 0 t1.3 0" fill="none" stroke="' + layer.color + '" stroke-width="0.5"/>');
        } else if (e.kind === 'line') {
          out.push('<polyline data-target="' + xml(e.targetId) + '" points="' + pts(e.points) +
            '" fill="none" stroke="' + layer.color + '" stroke-width="' +
            (layer.id === 'PIPE_TRUNK' ? '1.1' : layer.id === 'ROAD' ? '1.8' : '0.65') +
            '" stroke-linecap="round" stroke-linejoin="round"/>');
        } else {
          var rings = [e.points].concat(e.holes || []), d = rings.map(function (r) {
            return 'M' + r.map(function (p) { var q = pp(p); return number(q[0]) + ' ' + number(q[1]); }).join('L') + 'Z';
          }).join(' ');
          var fill = layer.id === 'WATER' ? '#8dc3d7' : layer.id === 'BUILDING' ? '#c4aa97' :
            layer.id === 'EXCLUDE' ? '#efd7d7' : layer.id === 'ZONE' ? '#e8e4c522' : 'none';
          out.push('<path data-target="' + xml(e.targetId) + '" d="' + d + '" fill="' + fill +
            '" fill-rule="evenodd" stroke="' + layer.color + '" stroke-width="' +
            (layer.id === 'SITE' ? '0.8' : '0.45') + '"' + (layer.id === 'ZONE' ? ' stroke-dasharray="1.2 0.8"' : '') + '/>');
        }
      });
      out.push('</g>');
    });
    var textLayer = drawing.layers.find(function (l) { return l.id === 'TEXT'; });
    out.push('</g><g id="drawing-labels"' + (textLayer && !textLayer.visible ? ' display="none"' : '') + '>');
    if (drawing.layers.some(function (l) { return l.id === 'TEXT' && l.visible; })) drawing.labels.forEach(function (l) {
      var p = l.pagePointMm, w = l.boxMm[2] - l.boxMm[0], h = l.boxMm[3] - l.boxMm[1];
      out.push('<g data-target="' + xml(l.targetId) + '" transform="rotate(' + number(-l.angleDeg) +
        ' ' + number(p[0]) + ' ' + number(p[1]) + ')"><rect x="' + number(p[0] - w / 2) +
        '" y="' + number(p[1] - h / 2) + '" width="' + number(w) + '" height="' + number(h) +
        '" fill="#ffffffd9" stroke="#57665e" stroke-width="0.15"/><text x="' + number(p[0]) +
        '" y="' + number(p[1] + l.heightMm * 0.32) + '" text-anchor="middle" font-size="' +
        l.heightMm + '" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif" fill="#172b2d">' +
        xml(l.text) + '</text></g>');
    });
    out.push('</g>');
    var siteRight = left + (b[2] - b[0]) * factor, freeRight = box.x + box.width - siteRight;
    if (drawing.pipeSchedule && drawing.pipeSchedule.length && freeRight >= 80) {
      var tx = siteRight + 5, ty = box.y + 7, tw = freeRight - 10;
      out.push('<g id="pipe-schedule"><rect x="' + number(tx) + '" y="' + number(ty) +
        '" width="' + number(tw) + '" height="' + number(9 + drawing.pipeSchedule.length * 4) +
        '" fill="#fffffff0" stroke="#9baea0" stroke-width="0.25"/>' +
        '<text x="' + number(tx + 3) + '" y="' + number(ty + 5) +
        '" font-size="3" font-weight="700" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">管段流量与建议外径</text>');
      drawing.pipeSchedule.forEach(function (row, i) {
        out.push('<text x="' + number(tx + 3) + '" y="' + number(ty + 9 + i * 4) +
          '" font-size="2.5" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
          xml(row.segmentId + '  ' + row.text) + '</text>');
      });
      out.push('</g>');
    }
    var y = page.heightMm - 51;
    out.push('<rect x="10" y="' + y + '" width="' + (page.widthMm - 20) + '" height="42" fill="#f8faf8" stroke="#637d6b" stroke-width="0.35"/>');
    out.push('<text x="16" y="' + (y + 9) + '" font-size="5" font-weight="700" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
      xml(drawing.title) + '</text>');
    out.push('<text x="16" y="' + (y + 16) + '" font-size="3.1" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
      xml('比例 1:' + page.scaleDenominator + '  ·  ' + page.paper + '  ·  修订 ' + drawing.designRevision +
        '  ·  ' + page.sourceCrs) + '</text>');
    out.push('<text x="16" y="' + (y + 22) + '" font-size="3.3" fill="' +
      (drawing.status === 'engineering-network' ? '#1e6b3f' : '#b25a22') +
      '" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
      xml(drawing.status === 'engineering-network' ? '管网水力已校核（末端滴灌另核）' : '规划示意图 · 水力未校核') + '</text>');
    if (drawing.status === 'engineering-network') out.push('<text x="' + (page.widthMm - 121) +
      '" y="' + (y + 22) + '" font-size="2.8" fill="#263b2c" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
      '分区/管线：Q=流量(m³/h)，建/选Φ=外径(mm)</text>');
    drawing.legend.forEach(function (item, i) {
      var row = i % 4, col = Math.floor(i / 4), ly = y + 28 + row * 3.2, lx = 16 + col * 58;
      var layer = drawing.layers.find(function (l) { return l.id === item.layer; });
      out.push('<line x1="' + lx + '" y1="' + ly + '" x2="' + (lx + 9) + '" y2="' + ly +
        '" stroke="' + layer.color + '" stroke-width="0.8"/><text x="' + (lx + 11) + '" y="' +
        (ly + 1) + '" font-size="2.9" font-family="Noto Sans CJK SC,Microsoft YaHei,sans-serif">' +
        xml(item.text) + '</text>');
    });
    var sx = page.widthMm - 94, sy = y + 31, distanceM = 30 * page.scaleDenominator / 1000;
    out.push('<line x1="' + sx + '" y1="' + sy + '" x2="' + (sx + 30) + '" y2="' + sy +
      '" stroke="#263b2c" stroke-width="0.7"/><line x1="' + sx + '" y1="' + (sy - 2) +
      '" x2="' + sx + '" y2="' + (sy + 2) + '" stroke="#263b2c" stroke-width="0.5"/>' +
      '<line x1="' + (sx + 30) + '" y1="' + (sy - 2) + '" x2="' + (sx + 30) +
      '" y2="' + (sy + 2) + '" stroke="#263b2c" stroke-width="0.5"/>' +
      '<text x="' + sx + '" y="' + (sy + 6) + '" font-size="3">0</text>' +
      '<text x="' + (sx + 30) + '" y="' + (sy + 6) + '" text-anchor="end" font-size="3">' +
      number(distanceM) + 'm</text>');
    var nx = page.widthMm - 27, ny = y + 16, radians = page.northAngleLocalDeg * Math.PI / 180;
    var dx = Math.cos(radians) * 7, dy = -Math.sin(radians) * 7;
    out.push('<line x1="' + nx + '" y1="' + ny + '" x2="' + number(nx + dx) + '" y2="' +
      number(ny + dy) + '" stroke="#263b2c" stroke-width="0.7"/><text x="' +
      number(nx + dx) + '" y="' + number(ny + dy - 1) + '" font-size="4" font-weight="700">N</text>');
    out.push('</svg>');
    return out.join('');
  }
  function printHtml(drawing) {
    var svg = renderSvg(drawing);
    if (!svg) return null;
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' + xml(drawing.title) +
      '</title><style>@page{size:' + drawing.page.widthMm + 'mm ' + drawing.page.heightMm + 'mm;margin:0}' +
      'html,body{margin:0;padding:0;background:#fff}svg{display:block;width:' +
      drawing.page.widthMm + 'mm;height:' + drawing.page.heightMm +
      'mm;print-color-adjust:exact;-webkit-print-color-adjust:exact}</style>' + svg + '</html>';
  }
  function dxf(drawing, plan) {
    if (!drawing || !drawing.ok || !plan || drawing.designRevision !== plan.revision) return null;
    var m = plan.frame.localToSource, lines = [], handle = 256;
    function push() { for (var i = 0; i < arguments.length; i++) lines.push(String(arguments[i])); }
    function mapped(p) { return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; }
    function esc(s) { return String(s).replace(/[^\x00-\x7f]/g, function (c) { return '\\U+' + ('0000' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-4); }); }
    push(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1018', 9, '$INSUNITS', 70, 6,
      9, '$DWGCODEPAGE', 3, 'ANSI_1252', 0, 'ENDSEC');
    push(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 1,
      0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid', 72, 65, 73, 0, 40, 0, 0, 'ENDTAB');
    push(0, 'TABLE', 2, 'LAYER', 70, drawing.layers.length);
    drawing.layers.forEach(function (l) {
      push(0, 'LAYER', 2, l.id, 70, l.visible ? 0 : 1, 62, l.dxfColor, 6, 'CONTINUOUS');
    });
    push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    function common(type, id) { push(0, type, 5, (handle++).toString(16).toUpperCase(), 8, id); }
    function poly(points, id, closed) {
      common('LWPOLYLINE', id); push(90, points.length, 70, closed ? 1 : 0);
      points.forEach(function (p) { var q = mapped(p); push(10, number(q[0]), 20, number(q[1])); });
    }
    drawing.layers.forEach(function (l) {
      if (l.id === 'BASEMAP' || l.id === 'TEXT') return;
      l.entities.forEach(function (e) {
        if (e.kind === 'symbol') {
          var p = mapped(e.point); common('CIRCLE', l.id);
          push(10, number(p[0]), 20, number(p[1]), 30, 0, 40, e.deviceKind === 'reservoir' ? 2 : 1);
        } else {
          poly(e.points, l.id, e.kind === 'polygon');
          list(e.holes).forEach(function (hole) { poly(hole, l.id, true); });
        }
      });
    });
    if (drawing.layers.some(function (l) { return l.id === 'TEXT' && l.visible; })) drawing.labels.forEach(function (l) {
      var p = mapped(l.worldPoint), a = l.angleDeg * Math.PI / 180;
      var vx = Math.cos(a), vy = Math.sin(a);
      var rotation = Math.atan2(m[1] * vx + m[3] * vy, m[0] * vx + m[2] * vy) * 180 / Math.PI;
      common('TEXT', 'TEXT');
      push(10, number(p[0]), 20, number(p[1]), 30, 0,
        40, number(l.heightMm * drawing.page.scaleDenominator / 1000),
        1, esc(l.text), 50, number(rotation), 7, 'STANDARD');
    });
    push(0, 'ENDSEC', 0, 'EOF');
    return lines.join('\n') + '\n';
  }
  return Object.freeze({ schema: SCHEMA, version: VERSION, layers: DEFINITIONS.map(function (d) { return d[0]; }),
    build: build, renderSvg: renderSvg, printHtml: printHtml, dxf: dxf });
});
