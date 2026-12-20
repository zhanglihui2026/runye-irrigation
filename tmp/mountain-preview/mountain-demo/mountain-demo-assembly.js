/* 山地规划演示 · runye-mountain-plan/v0.1 组装与回传就绪门槛
 *
 * 与 tests/mountain_zone_handoff_probe.cjs 里的逐字镜像同逻辑（探针是它的形状锁），
 * 与 terrain/mountain-zone-integration-notes.md §2.2 给集成方的参考实现一致。
 * UMD：浏览器挂 window.MountainDemoAssembly，Node 直接 require。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MountainDemoAssembly = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
    /* 底图校准必须「声明 calibrated 且给出有限 rms」才算数 —— 只有声明没有证据不算。 */
    var calibrated = !!(basemap.calibration && basemap.calibration.status === 'calibrated'
      && typeof basemap.calibration.rmsMeters === 'number' && isFinite(basemap.calibration.rmsMeters));
    var allValid = zones.length > 0 && zones.every(function (z) { return z.status === 'geometry-valid'; });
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
      devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
      operation: { groups: [], agronomy: null, designLimits: null },
      drawing: { annotations: [], visibleLayers: [] }
    };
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
    if (!cal || cal.status !== 'calibrated' || typeof cal.rmsMeters !== 'number' || !isFinite(cal.rmsMeters)) {
      blockers.push('basemap-not-calibrated');
    }
    if (plan.status !== 'geometry-valid') blockers.push('plan-not-geometry-valid');
    return { plan: plan, ok: blockers.length === 0, blockers: blockers };
  }

  return {
    mountainPlanFromDraft: mountainPlanFromDraft,
    planReadiness: planReadiness,
    BLOCKER_TEXT: {
      'missing-project-id': '缺少项目身份（projectId）',
      'missing-site': '缺少园区有效面（site）',
      'basemap-not-calibrated': '底图未校准（示意底图不得产出工程方案）',
      'plan-not-geometry-valid': '分区间仍有不合法几何，方案未到 geometry-valid'
    }
  };
});
