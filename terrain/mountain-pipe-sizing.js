/* Mountain pipe preliminary sizing delegates OD selection and velocity to the shared hydraulic engine. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../hydraulic-calc/hc-core.js'), require('../hydraulic-calc/design-core.js'));
  else root.RyMountainPipeSizing = factory(root.RyHcCore, root.RyDesignCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, Design) {
  'use strict';
  function calculate(flowResult, targetVelocity) {
    if (!Core || !Design || typeof Design.selectPipe !== 'function') return { ok: false, error: 'hydraulic-engine-unavailable' };
    if (!flowResult || !flowResult.ok || !Array.isArray(flowResult.segmentFlows)) return { ok: false, error: 'route-flow-unavailable' };
    if (typeof targetVelocity !== 'number' || !isFinite(targetVelocity) || targetVelocity <= 0)
      return { ok: false, error: 'target-velocity-required' };
    var picks = [];
    for (var i = 0; i < flowResult.segmentFlows.length; i++) {
      var route = flowResult.segmentFlows[i];
      if (!route || typeof route.peakFlowM3h !== 'number' || !isFinite(route.peakFlowM3h) || route.peakFlowM3h < 0)
        return { ok: false, error: 'invalid-route-flow' };
      if (route.peakFlowM3h === 0) { picks.push({ segmentId: route.segmentId, status: 'no-demand' }); continue; }
      var minOd = route.kind === 'branch' ? 0 : 90, maxOd = route.kind === 'branch' ? 160 : Infinity;
      if (['branch','main','trunk'].indexOf(route.kind) < 0) return { ok: false, error: 'invalid-kind' };
      var chosen = Design.selectPipe(route.peakFlowM3h, targetVelocity, Core.PE_OD_SERIES,
        Core.SDR_DEFAULT, minOd, maxOd);
      if (!chosen || !isFinite(chosen.v)) return { ok: false, error: 'no-pipe-size' };
      picks.push({ segmentId: route.segmentId, status: 'preliminary', peakFlowM3h: route.peakFlowM3h,
        outerDiameterMm: chosen.od, innerDiameterMm: chosen.id, velocityMps: chosen.v });
    }
    return { ok: true, targetVelocityMps: targetVelocity, pipePicks: picks,
      basis: 'shared-hydraulic-selectPipe-PE100-SDR13.6', headVerified: false };
  }
  return Object.freeze({ calculate: calculate });
});
