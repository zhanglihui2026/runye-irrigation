/* 山地规划演示 · runye-mountain-plan/v0.1 组装与回传就绪门槛
 *
 * 与 tests/mountain_zone_handoff_probe.cjs 里的逐字镜像同逻辑（探针是它的形状锁），
 * 与 terrain/mountain-zone-integration-notes.md §2.2 给集成方的参考实现一致。
 * UMD：浏览器挂 window.RyMountainPlanAssembly，Node 直接 require。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('../terrain/mountain-basemap.js'));
  else root.RyMountainPlanAssembly = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function (root, basemapModule) {
  'use strict';

  var CALIBRATION_RMS_TOLERANCE_M = 0.001;

  function mountainPlanFromDraft(draft, plotId) {
    var zones = (draft && Array.isArray(draft.zones)) ? draft.zones : [];
    /* frame/basemap 来自 A 包（校准后写进草稿）；没有时给「无底图」兜底 ——
       这也决定 plan.status 只能是 draft（示意底图不得产出工程方案）。 */
    var frame = (draft && draft.frame) || {
      id: 'terrain-local', units: 'm', sourceCrs: 'LOCAL_TEST_METERS',
      localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: false
    };
    var basemap = (draft && draft.basemap) || {
      kind: 'none', sourceId: null, crs: null,
      calibration: { status: 'not-calibrated', rmsMeters: null, maxMeters: null }
    };
    /* v2 将 rmsMeters 用于图像定位；工程帧资格必须看独立的 frameRmsMeters。
       旧方案仍沿用 rmsMeters 作为帧残差，不能静默重解释。 */
    var calibration = basemap.calibration || {};
    var frameRms = calibration.evidenceSchema === 'runye-basemap-calibration/v2'
      ? calibration.frameRmsMeters : calibration.rmsMeters;
    var calibrated = calibrationEvidenceReady(calibration, frameRms, frame);
    var verifier = basemapModule || root && root.RyMountainBasemap;
    var direct = draft && draft.operation && draft.operation.flowMode === 'outlets';
    var allValid = direct ? !!(verifier && verifier.validateSite && verifier.validateSite(draft.site).ok)
      : zones.length > 0 && zones.every(function (z) { return z.status === 'geometry-valid'; });
    return {
      schema: 'runye-mountain-plan', version: '0.1',
      /* 项目身份来自草稿的独立字段，**不是** plotId —— 两者语义不同，接收端不得互相冒充。
         草稿还没生成项目身份时给空串，让校验器报 invalid-id（组装函数不撒谎）。 */
      projectId: (draft && typeof draft.projectId === 'string') ? draft.projectId : '',
      plotId: plotId, revision: (draft && draft.revision) || 0,
      /* 契约 §1.4 不跳级：全区分区 geometry-valid + frame 声明工程可用 + 底图已校准（有证据）
         三者齐才允许 geometry-valid；未校准/缺证据一律 draft，且会被 planReadiness 拦在导出前。 */
      status: (allValid && frame.engineeringEligible === true && calibrated) ? 'geometry-valid' : 'draft',
      frame: frame, basemap: basemap,
      site: (draft && draft.site) || null, zones: zones,
      /* Preserve authored plan domains when editing geometry or labels. The terrain
         editor may not expose these fields yet, but silently replacing them with
         empty arrays would destroy a plan imported from another planning tool. */
      devices: (draft && Array.isArray(draft.devices)) ? draft.devices : [],
      network: (draft && draft.network) || { nodes: [], segments: [], zoneInlets: [] },
      operation: (draft && draft.operation) || { groups: [], agronomy: null, designLimits: null },
      drawing: (draft && draft.drawing) || { annotations: [], visibleLayers: [] }
    };
  }

  function calibrationEvidenceReady(cal, frameRms, frame) {
    if (!cal || cal.status !== 'calibrated' || typeof frameRms !== 'number' || !isFinite(frameRms) || frameRms < 0 || frameRms > 0.5) return false;
    var verifier = basemapModule || root && root.RyMountainBasemap;
    if (!verifier || typeof verifier.verifyFrame !== 'function') return false;
    var pairs = Array.isArray(cal.controlPointPairs) ? cal.controlPointPairs : cal.controlPoints;
    if (!frame || !Array.isArray(frame.localToSource) || !Array.isArray(pairs) || pairs.length < 3) return false;
    var frameProof = verifier.verifyFrame(frame.localToSource, pairs, { minPoints: 3 });
    if (!frameProof || !frameProof.ok || typeof frameProof.rmsMeters !== 'number' || !isFinite(frameProof.rmsMeters)
      || frameProof.rmsMeters > 0.5 || Math.abs(frameProof.rmsMeters - frameRms) > CALIBRATION_RMS_TOLERANCE_M) return false;
    if (cal.evidenceSchema !== 'runye-basemap-calibration/v2') return true;
    if (typeof verifier.verifyImagePlacement !== 'function') return false;
    if (typeof cal.rmsMeters !== 'number' || !isFinite(cal.rmsMeters) || cal.rmsMeters < 0 || cal.rmsMeters > 0.5
      || !Array.isArray(cal.imageToLocal) || cal.imageToLocal.length !== 6
      || !Array.isArray(cal.controlPointPairs) || cal.controlPointPairs.length < 3
      || !Array.isArray(cal.imageControlPointPairs) || cal.imageControlPointPairs.length < 3) return false;
    var imageProof = verifier.verifyImagePlacement(cal.imageToLocal, cal.imageControlPointPairs, { minPoints: 3, maxRmsMeters: 0.5 });
    return !!imageProof && imageProof.ok && typeof imageProof.rmsMeters === 'number' && isFinite(imageProof.rmsMeters)
      && imageProof.rmsMeters <= 0.5 && Math.abs(imageProof.rmsMeters - cal.rmsMeters) <= CALIBRATION_RMS_TOLERANCE_M;
  }

  /* 导出/回传就绪门槛：缺项目身份/园区、底图未校准或校准无效、plan 没到 geometry-valid
     ⇒ 拒绝导出，blockers 交给 UI 出原因；草稿本身继续保存编辑。 */
  function planReadiness(draft, plotId) {
    var plan = mountainPlanFromDraft(draft, plotId);
    var blockers = [];
    if (!plan.projectId) blockers.push('missing-project-id');
    if (!plan.site || !plan.site.boundary || !Array.isArray(plan.site.boundary.outer)
      || plan.site.boundary.outer.length < 3) blockers.push('missing-site');
    var cal = plan.basemap && plan.basemap.calibration;
    var frameRms = cal && cal.evidenceSchema === 'runye-basemap-calibration/v2' ? cal.frameRmsMeters : cal && cal.rmsMeters;
    if (!calibrationEvidenceReady(cal, frameRms, plan.frame)) {
      blockers.push('basemap-not-calibrated');
    }
    if (plan.status !== 'geometry-valid') blockers.push('plan-not-geometry-valid');
    return { plan: plan, ok: blockers.length === 0, blockers: blockers };
  }

  function isCalibrationReady(plan) {
    var cal = plan && plan.basemap && plan.basemap.calibration;
    var rms = cal && cal.evidenceSchema === 'runye-basemap-calibration/v2' ? cal.frameRmsMeters : cal && cal.rmsMeters;
    return calibrationEvidenceReady(cal, rms, plan && plan.frame);
  }

  /* Compare the plan's local site ring with the plot-library/source XY ring.
     The plan frame maps local [x,y] metres into the target plot coordinate space;
     comparing raw local coordinates is wrong for calibrated image plans. */
  function matchesSiteBoundary(plan, plotRing, plotCrs) {
    var boundary = plan && plan.site && plan.site.boundary;
    var localRing = boundary && boundary.outer;
    if (!boundary || (Array.isArray(boundary.holes) && boundary.holes.length) ||
        !Array.isArray(localRing) || localRing.length < 3 || !Array.isArray(plotRing) || plotRing.length < 3) return false;
    var frame = plan.frame || {}, m = frame.localToSource;
    if (frame.units !== 'm' || typeof frame.sourceCrs !== 'string' || !frame.sourceCrs ||
        typeof plotCrs !== 'string' || !plotCrs || plotCrs !== frame.sourceCrs ||
        !Array.isArray(m) || m.length !== 6 || m.some(function (n) { return typeof n !== 'number' || !isFinite(n); })) return false;
    if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-12) return false;
    function point(p) {
      var x = Array.isArray(p) ? Number(p[0]) : Number(p && p.x);
      var y = Array.isArray(p) ? Number(p[1]) : Number(p && p.y);
      return isFinite(x) && isFinite(y) ? [x, y] : null;
    }
    function parseRing(ring) {
      var out = ring.map(point);
      if (out.some(function (p) { return !p; })) return null;
      while (out.length > 0 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.01) out.pop();
      if (out.length < 3) return null;
      return out;
    }
    var a = parseRing(localRing), b = parseRing(plotRing);
    if (!a || !b) return false;
    /* The plan ring is in local metres; the plot library ring is already source XY.
       Transform only the plan side, otherwise calibrated origins are applied twice. */
    a = a.map(function (p) { return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; });
    function pointSegmentDistance(p, x, y) {
      var dx = y[0] - x[0], dy = y[1] - x[1], d2 = dx * dx + dy * dy;
      var t = d2 > 1e-18 ? ((p[0] - x[0]) * dx + (p[1] - x[1]) * dy) / d2 : 0;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(p[0] - (x[0] + t * dx), p[1] - (x[1] + t * dy));
    }
    function directedMaxDistance(from, to) {
      var max = 0;
      for (var i = 0; i < from.length; i++) {
        var best = Infinity;
        for (var j = 0; j < to.length; j++) best = Math.min(best, pointSegmentDistance(from[i], to[j], to[(j + 1) % to.length]));
        max = Math.max(max, best);
      }
      return max;
    }
    var cal = plan.basemap && plan.basemap.calibration;
    var boundaryRms = cal && cal.evidenceSchema === 'runye-basemap-calibration/v2' ? cal.frameRmsMeters : cal && cal.rmsMeters;
    var tolerance = cal && cal.status === 'calibrated' && typeof boundaryRms === 'number' && isFinite(boundaryRms)
      ? Math.max(0.05, Math.min(1, boundaryRms * 2)) : 0.05;
    return directedMaxDistance(a, b) <= tolerance && directedMaxDistance(b, a) <= tolerance;
  }

  /* An uncalibrated draft may be saved with its source plot so the user can keep
     editing it, but it must still describe that plot's exact raw XY boundary.
     This comparison deliberately does not infer or assert a CRS; such a draft
     remains non-engineering until a verified frame is supplied. */
  function matchesUncalibratedSiteBoundary(plan, plotRing, toleranceM) {
    var boundary = plan && plan.site && plan.site.boundary;
    var localRing = boundary && boundary.outer;
    var tolerance = typeof toleranceM === 'number' && isFinite(toleranceM) ? Math.max(0, toleranceM) : 0.01;
    if (!boundary || (Array.isArray(boundary.holes) && boundary.holes.length) ||
        !Array.isArray(localRing) || localRing.length < 3 || !Array.isArray(plotRing) || plotRing.length < 3) return false;
    function point(p) {
      var x = Array.isArray(p) ? Number(p[0]) : Number(p && p.x);
      var y = Array.isArray(p) ? Number(p[1]) : Number(p && p.y);
      return isFinite(x) && isFinite(y) ? [x, y] : null;
    }
    function parse(ring) {
      var out = ring.map(point);
      if (out.some(function (p) { return !p; })) return null;
      while (out.length > 0 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= tolerance) out.pop();
      return out.length >= 3 ? out : null;
    }
    var a = parse(localRing), b = parse(plotRing);
    if (!a || !b) return false;
    function segmentDistance(p, x, y) {
      var dx = y[0] - x[0], dy = y[1] - x[1], d2 = dx * dx + dy * dy;
      var t = d2 > 1e-18 ? ((p[0] - x[0]) * dx + (p[1] - x[1]) * dy) / d2 : 0;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(p[0] - (x[0] + t * dx), p[1] - (x[1] + t * dy));
    }
    function directedMax(from, to) {
      var max = 0;
      for (var i = 0; i < from.length; i++) {
        var best = Infinity;
        for (var j = 0; j < to.length; j++) best = Math.min(best, segmentDistance(from[i], to[j], to[(j + 1) % to.length]));
        max = Math.max(max, best);
      }
      return max;
    }
    return directedMax(a, b) <= tolerance && directedMax(b, a) <= tolerance;
  }

  function matchesDraftToPlot(draft, plotId, plot) {
    if (!draft || !plot || !Array.isArray(plot.poly) ||
        (draft.boundPlotId && String(draft.boundPlotId) !== String(plotId || plot.id || ''))) return false;
    var plan = mountainPlanFromDraft(draft, plotId || plot.id || 'unbound');
    if (plan.frame && plan.frame.engineeringEligible === true) {
      var crs = plot.sourceCrs || plot.crs || plot._cs || null;
      return !!crs && matchesSiteBoundary(plan, plot.poly, crs);
    }
    return matchesUncalibratedSiteBoundary(plan, plot.poly);
  }

  /* The standalone demo has no plot library, so its exported identity is a reserved
     placeholder. Rebinding is allowed only through an explicit user confirmation and
     a matching engineering-coordinate site boundary. All other plot IDs stay strict. */
  function bindPlanToPlot(plan, plotId, plotRing, plotCrs, confirmRebind) {
    if (!plan || !plotId || !Array.isArray(plotRing)) return { ok: false, error: 'missing-target-plot' };
    var sourceId = String(plan.plotId || '');
    var targetId = String(plotId);
    var rebound = sourceId === 'demo-plot-1';
    if (!rebound && sourceId !== targetId) return { ok: false, error: 'plot-id-mismatch' };
    if (!plotCrs) return { ok: false, error: 'target-crs-unknown' };
    if (plotCrs !== (plan.frame && plan.frame.sourceCrs)) return { ok: false, error: 'target-crs-mismatch' };
    if (rebound && (typeof confirmRebind !== 'function' || confirmRebind() !== true))
      return { ok: false, error: 'placeholder-binding-not-confirmed' };
    var bound = Object.assign({}, plan, { plotId: targetId });
    if (!matchesSiteBoundary(bound, plotRing, plotCrs))
      return { ok: false, error: !plotCrs ? 'target-crs-unknown' : (plotCrs !== bound.frame.sourceCrs ? 'target-crs-mismatch' : 'site-boundary-mismatch') };
    return { ok: true, plan: bound, reboundFrom: rebound ? sourceId : null };
  }

  return {
    mountainPlanFromDraft: mountainPlanFromDraft,
    planReadiness: planReadiness,
    isCalibrationReady: isCalibrationReady,
    matchesSiteBoundary: matchesSiteBoundary,
    matchesUncalibratedSiteBoundary: matchesUncalibratedSiteBoundary,
    matchesDraftToPlot: matchesDraftToPlot,
    bindPlanToPlot: bindPlanToPlot,
    BLOCKER_TEXT: {
      'missing-project-id': '缺少项目身份（projectId）',
      'missing-site': '缺少园区有效面（site）',
      'basemap-not-calibrated': '底图未校准（示意底图不得产出工程方案）',
      'plan-not-geometry-valid': '分区间仍有不合法几何，方案未到 geometry-valid'
    }
  };
});
