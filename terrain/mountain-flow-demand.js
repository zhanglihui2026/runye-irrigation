/* 山地分区需水量：沿用主规划面积/滴带间距/滴头间距×滴头流量口径。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mountain-zone-geometry.js'));
  else root.RyMountainFlowDemand = factory(root.RyMountainZoneGeometry);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Geometry) {
  'use strict';
  function positive(value) { return typeof value === 'number' && isFinite(value) && value > 0; }
  function calculateOutlets(draft) {
    if (!draft || !draft.site || !draft.site.boundary || !Geometry || !(Geometry.areaM2(draft.site.boundary) > 0))
      return { ok: false, error: 'site-required' };
    var demands = draft.network && draft.network.outletDemands;
    if (!Array.isArray(demands) || !demands.length) return { ok: false, error: 'outlet-demands-missing' };
    var ids = Object.create(null), valves = Object.create(null), groups = Object.create(null), rows = [];
    for (var i = 0; i < demands.length; i++) {
      var d = demands[i];
      if (!d || typeof d.id !== 'string' || !d.id || ids[d.id] || typeof d.valveDeviceId !== 'string' || !d.valveDeviceId ||
          valves[d.valveDeviceId] || typeof d.segmentId !== 'string' || !d.segmentId || !positive(d.flowM3h) || d.confirmed !== true ||
          (d.groupId != null && typeof d.groupId !== 'string')) return { ok: false, error: 'invalid-outlet-demand', outletId: d && d.id };
      ids[d.id] = true; valves[d.valveDeviceId] = true;
      var groupId = d.groupId && d.groupId.trim() ? 'group:' + d.groupId.trim() : 'single:' + d.id;
      var g = groups[groupId] || (groups[groupId] = { groupId: groupId, outletIds: [], flowM3h: 0 });
      g.outletIds.push(d.id); g.flowM3h += d.flowM3h;
      rows.push({ outletId: d.id, flowM3h: d.flowM3h });
    }
    var groupFlows = Object.keys(groups).map(function (id) { return groups[id]; });
    return { ok: true, outletFlows: rows, groupFlows: groupFlows,
      designFlowM3h: Math.max.apply(null, groupFlows.map(function (g) { return g.flowM3h; })) };
  }
  function inheritSplitParams(zoneParams, originalZoneId, newZoneId) {
    var next = Object.assign({}, zoneParams || {});
    if (Object.prototype.hasOwnProperty.call(next, originalZoneId)) {
      next[newZoneId] = Object.assign({}, next[originalZoneId]);
      if (next[originalZoneId].headCount != null) {
        next[originalZoneId] = Object.assign({}, next[originalZoneId], { headCount: null, countNeedsReview: true });
        next[newZoneId] = Object.assign({}, next[newZoneId], { headCount: null, countNeedsReview: true });
      }
    }
    return next;
  }
  function mergeZoneParams(zoneParams, agronomy, firstId, secondId) {
    var params = zoneParams || {}, defaults = agronomy || {};
    function effective(id) {
      var own = params[id], p = own || defaults;
      if (own && own.mode === 'sprinkler') return { mode: 'sprinkler', spacingM: p.spacingM,
        actualCount: p.headCount != null, requiredInletPressureM: p.requiredInletPressureM,
        headFlowM3h: p.headFlowM3h, layout: p.layout === 'tri' ? 'tri' : 'square' };
      return { mode: 'drip', tapeSpacingM: p.tapeSpacingM, emitterSpacingM: p.emitterSpacingM,
        emitterFlowLh: p.emitterFlowLh, requiredInletPressureM: p.requiredInletPressureM };
    }
    var first = effective(firstId), second = effective(secondId);
    if (JSON.stringify(first) !== JSON.stringify(second)) return { ok: false, error: 'irrigation-params-conflict' };
    var next = Object.assign({}, params);
    if (params[firstId] && params[firstId].headCount != null && params[secondId] && params[secondId].headCount != null)
      next[firstId] = Object.assign({}, params[firstId], { headCount: params[firstId].headCount + params[secondId].headCount });
    delete next[secondId];
    return { ok: true, zoneParams: next };
  }
  function inheritSplitGroup(groups, originalZoneId, newZoneId) {
    if (!Array.isArray(groups) || typeof originalZoneId !== 'string' || !originalZoneId ||
      typeof newZoneId !== 'string' || !newZoneId || originalZoneId === newZoneId)
      return { ok: false, error: 'invalid-group' };
    var next = [];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (!group || !Array.isArray(group.zoneIds) || group.zoneIds.indexOf(newZoneId) >= 0)
        return { ok: false, error: 'invalid-group' };
      var ids = [];
      group.zoneIds.forEach(function (id) {
        ids.push(id);
        if (id === originalZoneId) ids.push(newZoneId);
      });
      next.push(Object.assign({}, group, { zoneIds: ids }));
    }
    return { ok: true, groups: next };
  }
  function assignZoneGroup(groups, zoneId, groupId) {
    if (!Array.isArray(groups) || typeof zoneId !== 'string' || !zoneId || typeof groupId !== 'string')
      return { ok: false, error: 'invalid-group' };
    var targetId = groupId.trim(), next = [], ids = Object.create(null), membership = Object.create(null), currentGroupId = '';
    if (targetId.indexOf('single:') === 0) return { ok: false, error: 'reserved-group-id' };
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (!group || typeof group.id !== 'string' || !group.id || ids[group.id] ||
        !Array.isArray(group.zoneIds) || !group.zoneIds.length) return { ok: false, error: 'invalid-group' };
      ids[group.id] = true;
      var remaining = [];
      for (var j = 0; j < group.zoneIds.length; j++) {
        var id = group.zoneIds[j];
        if (typeof id !== 'string' || !id || membership[id]) return { ok: false, error: 'invalid-group-zone' };
        membership[id] = true;
        if (id === zoneId) currentGroupId = group.id;
        else remaining.push(id);
      }
      if (remaining.length) next.push(Object.assign({}, group, { zoneIds: remaining }));
    }
    if (targetId === currentGroupId) return { ok: true, groups: groups.map(function (group) {
      return Object.assign({}, group, { zoneIds: group.zoneIds.slice() });
    }) };
    if (targetId) {
      var target = next.find(function (group) { return group.id === targetId; });
      if (target) target.zoneIds.push(zoneId);
      else next.push({ id: targetId, zoneIds: [zoneId] });
    }
    return { ok: true, groups: next };
  }
  /* [v1164 用户拍板「每区可选灌溉方式」] zoneParams 是按 zoneId 索引的逐区参数：
       {mode:'drip', tapeSpacingM, emitterSpacingM, emitterFlowLh}
       {mode:'sprinkler', spacingM, headFlowM3h, layout:'square'|'tri'}
     老草稿没有 zoneParams ⇒ 完全退回原来的全局 agronomy（滴灌）口径，行为逐字节不变。 */
  function calculate(zones, agronomy, groups, zoneParams, site) {
    if (!Geometry || typeof Geometry.areaM2 !== 'function') return { ok: false, error: 'geometry-unavailable' };
    if (!Array.isArray(zones) || !zones.length) return { ok: false, error: 'zones-missing' };
    agronomy = agronomy || {};
    var globalDripReady = positive(agronomy.tapeSpacingM) && positive(agronomy.emitterSpacingM) && positive(agronomy.emitterFlowLh);
    var byZone = Object.create(null), zoneFlows = [];
    for (var i = 0; i < zones.length; i++) {
      var zone = zones[i], area = zone && (site ? Geometry.irrigationArea(zone.polygon, site) : Geometry.areaM2(zone.polygon));
      if (!zone || typeof zone.id !== 'string' || !zone.id || byZone[zone.id] || !positive(area))
        return { ok: false, error: 'invalid-zone' };
      var zp = zoneParams && typeof zoneParams === 'object' ? zoneParams[zone.id] : null;
      var mode = zp && (zp.mode === 'sprinkler' || zp.mode === 'drip') ? zp.mode : 'drip';
      var demand, detail;
      if (mode === 'sprinkler') {
        if (zp.countNeedsReview === true) return { ok: false, error: 'sprinkler-count-needs-review', zoneId: zone.id, mode: mode };
        var spacing = zp.spacingM, headFlow = zp.headFlowM3h, layout = zp.layout === 'tri' ? 'tri' : 'square';
        var actualCount = zp.headCount;
        if ((actualCount != null && (!Number.isSafeInteger(actualCount) || actualCount <= 0)) ||
            (actualCount == null && !positive(spacing)) || !positive(headFlow))
          return { ok: false, error: 'zone-params-missing', zoneId: zone.id, mode: mode };
        /* 正方形 S²；正三角形 0.866·S²（与 terrain-core.sprinklerEstimate 的布置口径一致）。 */
        var headArea = (layout === 'tri' ? 0.8660254037844386 : 1) * spacing * spacing;
        var count = actualCount != null ? actualCount : area / headArea;
        demand = count * headFlow;
        detail = { mode: mode, spacingM: spacing, headFlowM3h: headFlow, layout: layout,
          headAreaM2: positive(headArea) ? headArea : null, headCount: count,
          countSource: actualCount != null ? 'actual' : 'area-estimate' };
      } else {
        var tape = zp ? zp.tapeSpacingM : agronomy.tapeSpacingM;
        var emitter = zp ? zp.emitterSpacingM : agronomy.emitterSpacingM;
        var flowLh = zp ? zp.emitterFlowLh : agronomy.emitterFlowLh;
        if (!positive(tape) || !positive(emitter) || !positive(flowLh)) {
          return { ok: false, error: zp ? 'zone-params-missing' : 'design-inputs-missing', zoneId: zone.id, mode: mode };
        }
        demand = area / tape / emitter * flowLh / 1000;
        detail = { mode: mode, tapeSpacingM: tape, emitterSpacingM: emitter, emitterFlowLh: flowLh };
      }
      if (!positive(demand)) return { ok: false, error: 'invalid-flow', zoneId: zone.id };
      byZone[zone.id] = demand;
      zoneFlows.push(Object.assign({ zoneId: zone.id, areaM2: area, flowM3h: demand }, detail));
    }
    if (!globalDripReady && !(zoneParams && Object.keys(zoneParams).length)) {
      /* 兼容旧调用：全无逐区参数且全局未填时，错误码保持原样。 */
      return { ok: false, error: 'design-inputs-missing' };
    }
    if (groups != null && !Array.isArray(groups)) return { ok: false, error: 'invalid-group' };
    var groupFlows = [], assigned = Object.create(null), groupIds = Object.create(null);
    if (Array.isArray(groups)) for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      if (!group || typeof group.id !== 'string' || !group.id || groupIds[group.id] || !Array.isArray(group.zoneIds) || !group.zoneIds.length)
        return { ok: false, error: 'invalid-group' };
      groupIds[group.id] = true;
      var seen = Object.create(null), total = 0;
      for (var j = 0; j < group.zoneIds.length; j++) {
        var id = group.zoneIds[j];
        if (!positive(byZone[id]) || seen[id] || assigned[id]) return { ok: false, error: 'invalid-group-zone' };
        seen[id] = true; assigned[id] = true; total += byZone[id];
      }
      groupFlows.push({ groupId: group.id, zoneIds: group.zoneIds.slice(), flowM3h: total });
    }
    zoneFlows.forEach(function (item) {
      if (!assigned[item.zoneId]) groupFlows.push({ groupId: 'single:' + item.zoneId,
        zoneIds: [item.zoneId], flowM3h: item.flowM3h });
    });
    return { ok: true, zoneFlows: zoneFlows, groupFlows: groupFlows,
      designFlowM3h: Math.max.apply(null, groupFlows.map(function (group) { return group.flowM3h; })) };
  }
  return Object.freeze({ calculate: calculate, inheritSplitGroup: inheritSplitGroup, assignZoneGroup: assignZoneGroup,
    inheritSplitParams: inheritSplitParams, mergeZoneParams: mergeZoneParams, calculateOutlets: calculateOutlets });
});
