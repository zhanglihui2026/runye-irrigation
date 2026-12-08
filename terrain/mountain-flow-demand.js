/* 山地分区需水量：沿用主规划面积/滴带间距/滴头间距×滴头流量口径。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mountain-zone-geometry.js'));
  else root.RyMountainFlowDemand = factory(root.RyMountainZoneGeometry);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Geometry) {
  'use strict';
  function positive(value) { return typeof value === 'number' && isFinite(value) && value > 0; }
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
  function calculate(zones, agronomy, groups) {
    if (!Geometry || typeof Geometry.areaM2 !== 'function') return { ok: false, error: 'geometry-unavailable' };
    if (!Array.isArray(zones) || !zones.length) return { ok: false, error: 'zones-missing' };
    agronomy = agronomy || {};
    var tape = agronomy.tapeSpacingM, emitter = agronomy.emitterSpacingM, flow = agronomy.emitterFlowLh;
    if (!positive(tape) || !positive(emitter) || !positive(flow)) return { ok: false, error: 'design-inputs-missing' };
    var byZone = Object.create(null), zoneFlows = [];
    for (var i = 0; i < zones.length; i++) {
      var zone = zones[i], area = zone && Geometry.areaM2(zone.polygon);
      if (!zone || typeof zone.id !== 'string' || !zone.id || byZone[zone.id] || !positive(area))
        return { ok: false, error: 'invalid-zone' };
      var demand = area / tape / emitter * flow / 1000;
      if (!positive(demand)) return { ok: false, error: 'invalid-flow' };
      byZone[zone.id] = demand;
      zoneFlows.push({ zoneId: zone.id, areaM2: area, flowM3h: demand });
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
  return Object.freeze({ calculate: calculate, inheritSplitGroup: inheritSplitGroup, assignZoneGroup: assignZoneGroup });
});
