/* ============================================================
   terrain-ui.js — 润野灌溉 地形模块 · UI 层（阶段1 基础框架）
   ------------------------------------------------------------
   [NEW MODULE: 地形模块] 依赖 terrain-core.js（window.RyTerrainData）。
   职责：导入交互 / 校验与告警提示 / 双面积卡片（㎡·亩切换）/
   高程数据源面板（3 入口）/ 预览-工程模式切换 / 回传主页。

   「无高程 → 水力锁定」降级逻辑按用户决策为【仅提示不锁定】（阶段1）：
     工程模式下无高程数据 → 顶部红条提示，不真正禁用主页水力计算；
     锁定开关配置项 LOCK_HYDRAULICS 预留（默认 false），待高程
     采样引擎（阶段2）打通后再评估启用。

   回传主页契约：写 localStorage 'runyeMeasuredArea' =
     { sqm, mu, poly:[{x,y}...], source:'terrain' }，
     主页 applyMapMeasuredArea() 会自动读取并驱动二级管路计算。
   ============================================================ */
(function () {
  'use strict';
  var root = document.getElementById('terrainSection') || document;
  var classRoot = root === document ? document.body : root;
  var D = window.RyTerrainData;
  if (!D) { console.error('[terrain] terrain-core.js 未加载'); return; }

  /* 锁定开关（阶段1 恒 false = 仅提示不锁定，用户已确认） */
  var LOCK_HYDRAULICS = false;

  /* 方案自报 rmsMeters 与导入端 verifyFrame 复算结果的一致性容差：1 mm。
     与 mod/inline-16.js 的 MOUNTAIN_RMS_TOLERANCE_M 同值（有漂移锁测试）。
     比 0.5 m 工程门槛小 3 个数量级，又远大于米级坐标在 IEEE-754 双精度下的
     残差噪声与方案 JSON 里常见的 2~3 位小数舍入；只放行同一批控制点、同一
     localToSource 算出的残差，手填或伪造的 rms 一律拒收。 */
  var MOUNTAIN_IMPORT_RMS_TOLERANCE_M = 0.001;

  var state = D.loadState();
  var activeMountainPlotId = window.currentPlotId || null;
  /* [v1214] 独立模式按活动园区加载草稿；plot 绑定模式照旧。stub 无新 API 时回退 null ⇒ 'unbound'。 */
  function mountainActiveParkIdSafe() {
    try { return typeof D.getActiveParkId === 'function' ? D.getActiveParkId() : null; }
    catch (e) { return null; }
  }
  state.mountain = D.loadMountainDraft(activeMountainPlotId || mountainActiveParkIdSafe());
  if (window.__runyeCurrentMountainPlan) {
    state.mountain = mountainDraftFromPlan(window.__runyeCurrentMountainPlan);
    state.mountain.boundPlotId = window.__runyeCurrentMountainPlan.plotId || activeMountainPlotId || null;
  }
  if (activeMountainPlotId && !state.mountain.boundPlotId) state.mountain.boundPlotId = activeMountainPlotId;
  var areaUnit = state._unit === 'mu' ? 'mu' : 'sqm'; /* 单位偏好持久化，底层恒平方米 */
  var MountainA = window.RyMountainBasemap;
  var MountainG = window.RyMountainZoneGeometry;
  var MountainN = window.RyMountainNetworkDraft;
  var MountainF = window.RyMountainFlowDemand;
  var MountainNF = window.RyMountainNetworkFlow;
  /* [v1249] 轮灌演示：拓扑图按组分流 + 动画浮卡（在线地图同款视觉，规划页零切换） */
  var MountainFlowDemo = window.RyMountainFlowDemo;
  var MountainPS = window.RyMountainPipeSizing;
  /* [v1192 G] 管件库：段上管件清单解析与 Σζ·v²/2g 自动局部损失 */
  var MountainFT = window.RyMountainFittings;
  var MountainHL = window.RyMountainHeadLoss;
  var MountainPlan = window.RyMountainPlanContract;
  /* [v1156] 管网水力校核（工作包 C）：纯计算模块，不写页面/草稿；本页只做「输入装配 + 结果展示 +
     把同修订的已校核结果交给 D 出图」。模块未加载时按钮如实报「未加载」，不假装校核过。 */
  var MountainH = window.RyMountainNetworkHydraulics;
  /* [v1155] 出图适配器（工作包 D）：只读方案、不写页面/地块库/方案；本页只做「就绪门槛 + 三处导出」接线。 */
  var MountainD = window.RyMountainDrawing;
  var mountainMode = 'select', mountainCut = null, mountainRoad = null, mountainPipe = null, mountainMergeFirstId = null, mountainVertexDrag = null, mountainPipeNodeDrag = null, mountainDrawingPointerId = null, mountainUndo = [], mountainRedo = [], mountainFlip = 0;
  /* [v1172] 折线分区目标选择事务：点分区＝选目标（不落点），下一次点击才是第 1 个折线点。
     没有它时，二次切“留下来的区”会先点目标、再从外侧起笔，折线折返被判自交。 */
  var mountainSplitTargetPicked = false;
  /* [阶段 2] L1 有效灌溉块派生缓存（不写入 draft/site，保持单一几何权威）+ 所选块与单块网格覆盖。
     [阶段 3] 三态状态（未建园区 / no-effective-component / 其它错误码）与受影响块「需重排」标记。 */
  var mountainComponentsCache = [], mountainSelectedComponentId = null, mountainComponentOverrides = {};
  var mountainComponentsState = { ok: true, code: null, errors: [] };
  var mountainStaleComponentIds = [], mountainPendingComponentReport = null;
  /* [v1171] 边线编辑：中点 ⊕ 手柄拖动（松手＝在边上插点）。与顶点拖拽共用 pointer 事务。 */
  var mountainMidInsert = null;
  var mountainHydraulicCache = null;
  /* [v1156] C 的校核结果：{ revision, result }。只认「同修订 + hydraulics-verified」，
     方案任何改动都会抬 revision ⇒ 旧结果自动失效（面板显示过期、出图不采用）。 */
  var mountainHydraulicsResult = null;
  var mountainPendingInputs = { water: false, flow: false };
  var mountainCutPreview = null, mountainInspect = null;
  /* [v1224] 初估「图上定位」轻量高亮状态：只放大+闪烁，不动 mountainInspect（不弹对象卡、不改选择） */
  var mountainLocateFlash = null, mountainLocateTimer = 0;
  var mountainImageUrl = null, mountainImageSize = null, mountainImagePoint = null, mountainImagePairs = [], mountainImageOperation = 0;

  var $ = function (id) { return root.querySelector('#' + (id === 'btnClear' && root.id === 'terrainSection' ? 'terrainBtnClear' : id)); };

  /* ---------------- 提示条 ---------------- */

  function banner(level, msg) {
    var box = $('tBanner');
    box.className = 't-banner t-' + level;
    box.innerHTML = msg;
    box.hidden = false;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* [v410] 高程色带：蓝(低)→青→绿→黄→橙→红(高)，t∈[0,1] */
  var ELEV_STOPS = ['2563eb', '06b6d4', '22c55e', 'eab308', 'f97316', 'dc2626'];
  function elevColor(t) {
    t = Math.max(0, Math.min(1, t)) * (ELEV_STOPS.length - 1);
    var i = Math.min(ELEV_STOPS.length - 2, Math.floor(t)), f = t - i;
    var a = ELEV_STOPS[i], b2 = ELEV_STOPS[i + 1], c3 = '#';
    for (var c = 0; c < 3; c++) {
      var v = Math.round(parseInt(a.substr(c * 2, 2), 16) * (1 - f) + parseInt(b2.substr(c * 2, 2), 16) * f);
      c3 += ('0' + v.toString(16)).slice(-2);
    }
    return c3;
  }

  /* ---------------- 模式切换 ---------------- */

  function applyMode() {
    classRoot.classList.toggle('t-engineering', state.mode === 'engineering');
    $('modePreview').classList.toggle('on', state.mode !== 'engineering');
    $('modeEng').classList.toggle('on', state.mode === 'engineering');
    if (state.mode !== 'engineering') {
      banner('warn', '⚙ 当前为<b>预览模式</b>：可导入、计算与查看，成果不用于工程放样/水力计算。切换「工程模式」后回传主页才生效。');
    } else if (!hasElevation()) {
      banner('danger', '⚠ 工程模式：未检测到高程数据 —— 当前水力计算<b>未考虑地形高差</b>' +
        (LOCK_HYDRAULICS ? '，水力计算已锁定' : '（阶段1 仅提示不锁定）') +
        '。请上传 RTK 高程点或 DTM 后再回传主页。');
    } else {
      var ds = state.elevations.filter(function (r) { return r.meta && r.meta.preview_only; });
      if (ds.length === state.elevations.length && state.elevations.length) {
        banner('warn', '已有高程数据均为 DSM（仅预览）：请上传 RTK 点或 DTM 才可用于工程水力计算。');
      } else {
        banner('ok', '✓ 工程模式：已具备可用 RTK 高程点，可回传主页并在「地形高程」中确认采用。');
      }
    }
  }

  function setMode(m) {
    state.mode = m;
    D.saveState(state);
    applyMode();
  }

  function hasElevation() {
    /* 仅登记元信息的 tif 没有像素值，不能作为水力高程数据。 */
    return state.elevations.some(function (r) {
      return r && r.data_type === 'rtk_xyz' && Array.isArray(r.point_list) && r.point_list.filter(function (p) {
        return Number.isFinite(p && p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
      }).length >= 3 && !(r.meta && r.meta.preview_only);
    });
  }

  /* ---------------- 地块列表渲染 ---------------- */

  function renderPlots() {
    var box = $('plotList');
    /* [v1307 用户指令] 地块清单 UI 已撤（地块全部在在线地图页面中存储）：
       plotList 元素不存在时跳过列表渲染，面积卡（areaProj/areaSurf）照常刷新。 */
    if (box && !state.plots.length) {
      box.innerHTML = '<div class="t-empty">暂无地块。请「导入 shp 边界」「导入 RTK 边界 CSV」或「手绘/粘贴顶点」。</div>';
    } else if (box && state.plots.length) {
      box.innerHTML = state.plots.map(function (p, i) {
        var a = D.polygonAreaM2(p.poly);
        return '<div class="t-plot" data-i="' + i + '">' +
          '<b>' + esc(p.name || ('地块' + (i + 1))) + '</b>' +
          (p.level ? '<span class="t-lv">梯田第' + esc(p.level) + '级</span>' : '') +
          '<span class="t-src">' + esc(p.source || '') + '</span>' +
          '<span class="t-area">' + fmtArea(a) + '</span>' +
          '<button class="t-del" data-del="' + i + '" title="删除该子多边形">✕</button></div>';
      }).join('');
    }   /* [v1307] plotList 不存在时上面两分支均跳过 */
    /* 子多边形单独统计 + 汇总（梯田分层预留：level 字段） */
    var total = D.plotsTotalAreaM2(state.plots);
    $('areaProj').textContent = fmtArea(total);
    /* [v1310] areaProjNote 注释行已撤（用户：实现细节无需告知使用者） */
    /* 地表斜面面积卡（v298 P1-5）：有 RTK 高程 → 平均坡度近似开放；无 → 置灰锁定 */
    var surf = $('areaSurfCard');
    var has = hasElevation();
    surf.classList.toggle('t-locked', !has);
    var surfTxt = '—', surfNote = '需要上传高程数据才可计算';
    if (has) {
      var rtkPts = usableElevPoints(); /* [v1215] RTK + 已解析 DEM 统一聚合 */
      var sa = D.surfaceAreaApprox(D.plotsTotalAreaM2(state.plots), rtkPts);
      if (sa.ok) {
        surfTxt = fmtArea(sa.surfSqm);
        surfNote = '近似 · 平均坡度 ' + sa.slopeDeg.toFixed(1) + '°（' + sa.n + ' 点拟合 · 精细 TIN 积分属阶段2）';
      } else {
        surfTxt = '—';
        surfNote = '已登记高程暂不可用：' + sa.error;
      }
    }
    $('areaSurf').textContent = surfTxt;
    $('areaSurfNote').textContent = surfNote;
  }

  function fmtArea(sqm) {
    if (!sqm) return '—';
    return areaUnit === 'mu'
      ? D.sqmToMu(sqm).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 亩'
      : Math.round(sqm).toLocaleString('zh-CN') + ' ㎡';
  }

  function mountainFrameForDisplay() {
    return state.mountain && state.mountain.frame || { id: 'terrain-unverified', units: 'm', sourceCrs: 'LOCAL_TEST_METERS',
      localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: false };
  }
  function mountainWorldPoint(point) {
    try { return MountainA ? MountainA.toWorld(point, mountainFrameForDisplay()) : point; }
    catch (e) { return point; }
  }
  function mountainLocalPoint(point) {
    try { return MountainA ? MountainA.fromWorld(point, mountainFrameForDisplay()) : point; }
    catch (e) { return point; }
  }
  /* [v1186] 管路端点吸附（方案 A：吸附可视化）——底层能力 addRoute 早就有
     （0.5m 内复用既有节点 / 投影到既有管段 T 接拆分成节点），本版补三件事：
     ①容差按画布像素自适应（12px，最小 0.5m）——固定 0.5m 在画布上只有几个像素，用户根本打不中；
     ②画线时橡皮筋端点给出吸附预览（绿色磁吸圈 + 状态条提示）；
     ③全部管网节点常显小圆点（阀门/水源节点绿色），一眼看出哪里已连上。 */
  function mountainSnapTolM() {
    var svg = $('tCanvas');
    var cw = svg && svg.clientWidth;
    var worldW = canvasView && canvasView.w;
    if (!cw || !worldW) return 0.5;
    return Math.max(0.5, 12 * worldW / cw);
  }
  /* 点到线段投影（与 mountain-network-draft.js 的 projection 同式：垂直投影落在段内才有效） */
  function mountainProjection(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    if (!len2) return null;
    var t = ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / len2;
    if (t < 0 || t > 1) return null;
    return [a[0] + t * dx, a[1] + t * dy];
  }
  /* 光标/落点附近的吸附目标：优先既有节点，其次管段投影（T 接点）。
     [v1191] opts.excludeNode / opts.excludeSegmentIds：端点拖拽时排除被拖节点自身及其相邻管段（防自环）。 */
  function mountainSnapTarget(local, opts) {
    opts = opts || {};
    var net = state.mountain && state.mountain.network;
    if (!net || !Array.isArray(net.nodes) || !Array.isArray(net.segments)) return null;
    var tol = mountainSnapTolM();
    var best = null;
    (net.nodes).forEach(function (node) {
      if (!node || !Array.isArray(node.point)) return;
      if (opts.excludeNode && node.id === opts.excludeNode) return;
      var d = Math.hypot(node.point[0] - local.x, node.point[1] - local.y);
      if (d <= tol && (!best || d < best.d)) best = { kind: 'node', id: node.id, x: node.point[0], y: node.point[1], d: d };
    });
    (net.segments).forEach(function (segment) {
      if (!segment || !Array.isArray(segment.vertices)) return;
      if (opts.excludeSegmentIds && opts.excludeSegmentIds.indexOf(segment.id) >= 0) return;
      for (var i = 1; i < segment.vertices.length; i++) {
        var proj = mountainProjection(local, segment.vertices[i - 1], segment.vertices[i]);
        if (!proj) continue;
        var d = Math.hypot(proj[0] - local.x, proj[1] - local.y);
        if (d <= tol && (!best || d < best.d)) best = { kind: 'pipe', id: segment.id, x: proj[0], y: proj[1], d: d };
      }
    });
    return best;
  }
  function mountainBoundaryMatchesPlot(mountain, plot) {
    var assembly = window.RyMountainPlanAssembly;
    if (!assembly || !plot || !Array.isArray(plot.poly)) return false;
    var plan = assembly.mountainPlanFromDraft(mountain, mountain && mountain.boundPlotId || plot.id || 'unbound');
    return assembly.matchesSiteBoundary(plan, plot.poly, plot.sourceCrs || plot.crs || plot._cs);
  }
  function mountainPlotForIdentity(plotId) {
    if (!plotId) return null;
    return state.plots.find(function (p) { return p && String(p.id) === String(plotId); }) || null;
  }

  function setUnit(u, alreadySaved) {
    areaUnit = u;
    state._unit = u;
    if (!alreadySaved) D.saveState(state);
    $('unitSqm').classList.toggle('on', u === 'sqm');
    $('unitMu').classList.toggle('on', u === 'mu');
    renderPlots();
    drawCanvas(); /* 画布标签面积随单位 */
  }

  /* ---------------- 导入：shp ---------------- */

  function importSHP(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var r = D.parseSHP(reader.result);
      if (!r.ok) { banner('danger', '✕ shp 解析失败：' + esc(r.error)); return; }
      /* 同目录 .prj：让用户一并选择（阶段1 不做 zip/多文件拖拽，明示即可） */
      var shpWarns = [];
      var kept = [];
      var shpStem = file.name.replace(/\.shp$/i, '').toLowerCase();
      var matchingPrj = state._pendingPRJ && state._pendingPRJ.sourceStem === shpStem ? state._pendingPRJ : null;
      r.features.forEach(function (f, i) {
        var s = D.sanitizeRing(f.poly);
        if (!s.ok) { shpWarns.push('要素#' + (i + 1) + ' 已跳过：' + s.error); return; }
        shpWarns = shpWarns.concat(s.warn.map(function (w) { return '要素#' + (i + 1) + '：' + w; }));
        kept.push({
          id: 'shp_' + Date.now() + '_' + i,
          name: (file.name.replace(/\.shp$/i, '')) + (r.features.length > 1 ? '#' + (i + 1) : ''),
          _sourceStem: shpStem,
          poly: s.pts.map(function (pt) { return { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }; }),
          level: null, source: 'shp',
          _cs: matchingPrj && matchingPrj.cs || 'unknown',
          sourceCrs: matchingPrj && matchingPrj.sourceCrs || null,
          _zHint: f.zHint, _ringsDropped: f.ringsDropped
        });
      });
      var plotsBeforeImport = state.plots, pendingBeforeImport = state._pendingPRJ;
      state.plots = state.plots.concat(kept);
      if (matchingPrj) state._pendingPRJ = null;
      var importSave = persistAndRender();
      if (!importSave || !importSave.ok) {
        state.plots = plotsBeforeImport;
        state._pendingPRJ = pendingBeforeImport;
        persistAndRender();
        banner('danger', '✕ SHP 地块未能保存；未消费同名 .prj 坐标信息，请清理存储空间后重试。');
        return;
      }
      banner('warn',
        'shp 已解析出 <b>' + kept.length + '</b> 个面要素' + (kept.length < r.features.length ? '（<b>' + (r.features.length - kept.length) + '</b> 个坏环已跳过）' : '') + '。' +
        (shpWarns.length ? '<br>' + shpWarns.map(esc).join('<br>') : '') +
        '<b>请同时上传同名 .prj 文件做 CGCS2000 校验</b>（未校验前按数值启发式判断）。' +
        (r.features.some(function (f) { return f.ringsDropped; }) ? ' 部分要素含内环/洞（阶段1 未参与计算，阶段2 处理）。' : ''));
    };
    reader.readAsArrayBuffer(file);
  }

  function importPRJ(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var r = D.parsePRJ(reader.result);
      var priorPendingPRJ = state._pendingPRJ, priorCs = state._cs;
      var prjStem = file.name.replace(/\.prj$/i, '').toLowerCase();
      var matchingShp = state.plots.filter(function (plot) {
        return plot && plot.source === 'shp' && plot._sourceStem === prjStem;
      });
      var matchedPlot = matchingShp.length === 1 ? matchingShp[0] : null;
      var matchedOldCs = matchedPlot && matchedPlot._cs, matchedOldSourceCrs = matchedPlot && matchedPlot.sourceCrs;
      if (matchedPlot) {
        matchedPlot._cs = r.cs || 'unknown';
        matchedPlot.sourceCrs = r.sourceCrs || null;
        var plotSave = persistAndRender();
        if (!plotSave || !plotSave.ok) {
          matchedPlot._cs = matchedOldCs; matchedPlot.sourceCrs = matchedOldSourceCrs;
          persistAndRender();
          banner('danger', '✕ .prj 坐标系未能保存；地块数据未变，请清理存储空间后重试。');
          return;
        }
      }

      /* 精确 EPSG 是文件级证据。保留来源 stem 供「PRJ 先于 SHP」时配对，其他文件不得继承。 */
      if (matchingShp.length > 1) r.sourceCrs = null;
      state._pendingPRJ = matchingShp.length === 0 && r.sourceCrs ? { sourceStem: prjStem, cs: r.cs || 'unknown', sourceCrs: r.sourceCrs } : null;
      state._cs = r;
      var prjSave = D.saveState(state);
      if (!prjSave || !prjSave.ok) {
        state._pendingPRJ = priorPendingPRJ; state._cs = priorCs;
        if (matchedPlot) { matchedPlot._cs = matchedOldCs; matchedPlot.sourceCrs = matchedOldSourceCrs; persistAndRender(); }
        banner('danger', '✕ .prj 信息未能保存；请清理存储空间后重新导入。');
        return;
      }
      if (r.cs === 'CGCS2000') banner('ok', '✓ 坐标系校验通过：' + esc(r.label));
      else banner('danger', '⚠ ' + esc(r.warn || r.label));
      $('csResult').textContent = r.label;
      if (matchingShp.length === 1 && r.sourceCrs)
        banner('ok', '✓ 已将 ' + esc(r.sourceCrs) + ' 绑定到匹配的 SHP 地块；可用于工程坐标核对。');
      else if (matchingShp.length > 1)
        banner('warn', '⚠ 有多个同名 SHP，未自动绑定坐标系；请保留唯一同名地块后重新导入 .prj。');
    };
    reader.readAsText(file);
  }

  /* ---------------- 导入：边界 CSV / RTK 高程 CSV ---------------- */

  function importBoundaryCSV(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var r = D.parseCSV(reader.result, { minPoints: 3 });
      if (!r.ok) { banner('danger', '✕ CSV 解析失败：' + esc(r.error)); return; }
      var cs = D.detectCoordSystem(null, r.points);
      if (cs.cs === 'lonlat') {
        banner('danger', '✕ ' + esc(cs.warn)); return; /* 经纬度 → 锁面积，拒绝导入 */
      }
      var s = D.sanitizeRing(r.points);
      if (!s.ok) { banner('danger', '✕ 边界环无效：' + esc(s.error)); return; }
      state.plots.push({
        id: 'csv_' + Date.now(),
        name: file.name.replace(/\.(csv|txt)$/i, ''),
        poly: s.pts.map(function (pt) { return { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }; }),
        level: null, source: 'RTK边界CSV', _cs: cs.cs || 'unknown',
        sourceCrs: null
      });
      persistAndRender();
      $('csResult').textContent = cs.label;
      banner(s.warn.length ? 'warn' : (cs.confidence === 'medium' ? 'warn' : 'danger'),
        '边界 CSV 已导入 ' + s.pts.length + ' 点' + (s.warn.length ? '（' + esc(s.warn.join('；')) + '）' : '') + '。' + esc(cs.warn || ('坐标系：' + cs.label)));
    };
    reader.readAsText(file);
  }

  /* ---------------- 高程数据源（3 入口，统一接口层） ---------------- */

  function importElevCSV(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var r = D.parseCSV(reader.result, { minPoints: 4 });
      if (!r.ok) { banner('danger', '✕ 高程 CSV 解析失败：' + esc(r.error)); return; }
      if (!r.hasZ) { banner('danger', '✕ 可用 Z 值不足：RTK 高程点 CSV 需为「X,Y,Z」三列，且至少 95% 有 Z。若这是边界文件，请用「RTK 边界 CSV」入口。'); return; }
      var cleaned = D.filterElevationOutliers(r.points);
      if (cleaned.points.length < 4) { banner('danger', '✕ 剔除无效高程后点数不足，未导入。'); return; }
      var cls = { ok: true, data_type: 'rtk_xyz' };
      var built = D.buildElevRecord({
        data_type: cls.data_type, point_list: cleaned.points,
        coverage_area_m2: D.plotsTotalAreaM2(state.plots), file_name: file.name, file_size: file.size
      });
      if (!built.ok) { banner('danger', '✕ ' + esc(built.error)); return; }
      state.elevations.push(built.record);
      persistAndRender();
      banner(cleaned.removed || r.missingZRows ? 'warn' : 'ok', '✓ RTK 高程点已登记：<b>' + cleaned.points.length + '</b> 点（置信度 ' + built.record.confidence + '）' +
        (r.missingZRows ? '；已跳过 ' + r.missingZRows + ' 行缺失 Z' : '') +
        (cleaned.removed ? '；已剔除 ' + cleaned.removed + ' 个明显高程飞点' : '') + '。');
    };
    reader.readAsText(file);
  }

  /* [v1215] 可用于水力/绘图/采样的高程点统一聚合：RTK 点云 + 已解析 GeoTIFF DTM。
     DSM（仅预览）与未解析像素的登记记录绝不参与；cap 限制单源抽稀上限。 */
  function usableElevPoints(cap) {
    var pts = [];
    state.elevations.forEach(function (r) {
      if (!r || !Array.isArray(r.point_list) || !r.point_list.length) return;
      var usable = r.data_type === 'rtk_xyz' || (r.data_type === 'dtm_raster' && r.meta && r.meta.hydraulic_usable);
      if (!usable) return;
      var max = cap || r.point_list.length;
      var stp = Math.ceil(r.point_list.length / max);
      for (var i = 0; i < r.point_list.length; i += stp) pts.push(r.point_list[i]);
    });
    return pts;
  }

  function importRaster(file, forcedType) {
    var cls = D.classifyElevFile(file.name);
    if (!cls.ok) { banner('danger', '✕ ' + esc(cls.error)); return; }
    var dtype = forcedType || cls.data_type;
    var previewOnly = dtype === 'dsm_raster';
    var GTiff = window.RyGeoTiff;
    if (!GTiff || typeof GTiff.decode !== 'function') { banner('danger', '✕ GeoTIFF 解码模块未加载'); return; }
    file.arrayBuffer().then(function (buffer) { return window.RyGeoTiff.decode(buffer); }).then(function (raster) {
      if (!raster.ok) {
        banner('danger', '✕ GeoTIFF 解析失败：' + esc(raster.error) + (raster.detail ? '（' + esc(raster.detail) + '）' : '') +
          '——请从无人机软件导出未压缩或 DEFLATE 的投影坐标（米制）GeoTIFF DEM');
        return;
      }
      if (raster.isGeographic) {
        banner('danger', '✕ 该 DEM 是经纬度坐标（度），与地块米制坐标无法匹配，已拒绝登记。请导出投影坐标系（CGCS2000 / UTM）的 DEM。');
        return;
      }
      /* 像素 → 点集：格网抽稀 ≤3000 点（与绘图消费口径一致），nodata 跳过 */
      var step = Math.max(1, Math.ceil(Math.sqrt(raster.width * raster.height / 3000)));
      var points = [];
      for (var pj = 0; pj < raster.height; pj += step) {
        for (var pi = 0; pi < raster.width; pi += step) {
          var z = raster.values[pj * raster.width + pi];
          if (!isFinite(z) || (raster.nodata !== null && z === raster.nodata)) continue;
          var wx = raster.origin.x + (pi + 0.5 - raster.origin.i) * raster.pixelScale[0];
          var wy = raster.origin.y + (raster.origin.j - pj - 0.5) * Math.abs(raster.pixelScale[1]);
          points.push({ x: wx, y: wy, z: z });
        }
      }
      if (!points.length) { banner('danger', '✕ DEM 有效像素为 0（全 nodata），未登记'); return; }
      var built = D.buildElevRecord({ data_type: dtype, point_list: points,
        raster_info: { format: 'tif', width: raster.width, height: raster.height, extent: raster.extent, note: 'GeoTIFF 像素已解析' },
        file_name: file.name, file_size: file.size });
      if (!built.ok) { banner('danger', '✕ ' + esc(built.error)); return; }
      if (previewOnly) built.record.meta.preview_only = true;
      built.record.meta.hydraulic_usable = !previewOnly;
      built.record.meta.source = 'geotiff';
      state.elevations.push(built.record);
      persistAndRender();
      /* 与地块范围交叉检查：不重叠时明确警告（点已登记但采样不到地块） */
      var overlap = false;
      if (state.plots.length) {
        var ex = raster.extent;
        state.plots.forEach(function (p) {
          if (!Array.isArray(p.poly)) return;
          for (var k = 0; k < p.poly.length; k++) {
            var pt = p.poly[k];
            if (pt.x >= ex.minX && pt.x <= ex.maxX && pt.y >= ex.minY && pt.y <= ex.maxY) { overlap = true; break; }
          }
        });
      } else overlap = true;
      var resM = raster.pixelScale[0].toFixed(2);
      if (previewOnly) {
        banner('warn', '⚠ <b>DSM（数字表面模型）已解析（' + points.length + ' 点 · 分辨率约 ' + resM + ' m）—— 仅可预览，不可用于工程水力计算</b>（含树冠/建筑高程，会高估地形起伏）。工程水力请改用 DTM。');
      } else if (!overlap) {
        banner('warn', '✓ DEM 已解析（' + points.length + ' 点 · 分辨率约 ' + resM + ' m），但 <b>DEM 范围与当前地块不重叠</b>——节点采样将取不到值。请确认坐标系一致或更换 DEM。');
      } else {
        banner('ok', '✓ DEM 已解析（' + points.length + ' 点 · 分辨率约 ' + resM + ' m）· 可用于水力高差、高程着色与「DEM 填高程」。');
      }
    }).catch(function (err) { banner('danger', '✕ GeoTIFF 解析异常：' + esc(err && err.message || err)); });
  }

  function renderElev() {
    var box = $('elevList');
    if (!state.elevations.length) {
      box.innerHTML = '<div class="t-empty">未登记高程数据。地表斜面面积与水力高差计算将保持锁定/提示状态。</div>';
      return;
    }
    box.innerHTML = state.elevations.map(function (r, i) {
      var t = D.ELEV_TYPES[r.data_type] || {};
      var bad = r.meta && r.meta.preview_only;
      var unavailable = r.meta && r.meta.hydraulic_usable === false;
      return '<div class="t-elev' + (bad ? ' t-elev-dsm' : '') + '">' +
        '<b>' + esc(t.label || r.data_type) + '</b>' +
        '<span>' + esc((r.meta && r.meta.file_name) || r.data_type) + ' · ' + esc((r.point_list.length ? r.point_list.length + ' 点' : '栅格元信息')) +
        ' · 置信度 ' + esc(r.confidence) + '</span>' +
        (bad ? '<em class="t-dsm-tag">仅预览 · 禁用于水力</em>' : (unavailable ? '<em class="t-dsm-tag">文件已登记 · 像素未解析</em>' : '')) +
        (r.meta && r.meta.thinned ? '<em>持久化已抽样(' + r.meta.thinned_from + '→' + r.point_list.length + ')</em>' : '') +
        '<button class="t-del" data-edelete="' + i + '">✕</button></div>';
    }).join('');
  }

  /* ---------------- 制图区（SVG 画布，同「地块分区」右侧图纸区角色） ----------------
     按 CGCS2000 平面坐标绘制：地块多边形（绿）+ 顶点 + 名称/面积标签；
     RTK 高程点（红点，可开关，仅当与地块视野相交时绘制）。
     viewBox 适配全部地块联合 bbox → 浏览器自动缩放，无需手写平移缩放（阶段2 再加）。 */

  function bboxOfPoly(poly) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    poly.forEach(function (pt) {
      if (pt.x < b.minX) b.minX = pt.x; if (pt.y < b.minY) b.minY = pt.y;
      if (pt.x > b.maxX) b.maxX = pt.x; if (pt.y > b.maxY) b.maxY = pt.y;
    });
    return b;
  }

  /* 地形模块只读、显示真实地块坐标；旧存档的角度值不再参与绘制。 */
  function tViewPolys() {
    var polys = state.plots.filter(function (p) { return Array.isArray(p.poly) && p.poly.length >= 3; });
    state._plotRot = 0;
    return polys;
  }

  /* 绘制预览只改变临时折线或顶点，不改变已保存的水力输入。 */
  function mountainHydraulicResults() {
    var draft = state.mountain, revision = draft && draft.revision;
    if (mountainHydraulicCache && mountainHydraulicCache.draft === draft && mountainHydraulicCache.revision === revision) return mountainHydraulicCache;
    var operation = draft && draft.operation || {}, limits = operation.designLimits || {};
    var zones = draft && Array.isArray(draft.zones) ? draft.zones : [];
    var flow = MountainF && MountainF.calculate(zones, operation.agronomy, operation.groups, operation.zoneParams, draft && draft.site);
    var networkFlow = MountainNF && MountainNF.calculate(draft);
    var sizing = MountainPS && MountainPS.calculate(networkFlow, limits.targetVelocityMps || limits.targetVelocity, mountainPipeOptions(draft));
    var loss = MountainHL && MountainHL.calculate(draft, networkFlow, sizing);
    var elevated = MountainHL && MountainHL.withElevation(draft, loss);
    var supply = elevated && elevated.ok && MountainHL.checkSupply(elevated, limits);
    mountainHydraulicCache = { draft: draft, revision: revision, flow: flow, networkFlow: networkFlow,
      sizing: sizing, loss: loss, elevated: elevated, supply: supply };
    return mountainHydraulicCache;
  }

  function drawCanvas() {
    var svg = $('tCanvas'), emptyBox = $('canvasEmpty'), meta = $('canvasMeta');
    /* 地块真实坐标固定；图面只展示原始几何。 */
    var polys = tViewPolys();
    /* [v410→v1215] 高程数据收集（RTK + 已解析 DEM，抽稀 ≤3000）+ 可视化开关 + 地块坡度缓存 */
    var rtkPts = usableElevPoints(3000);
    var showShade = !!($('elevShade') && $('elevShade').checked);
    var showContour = !!($('elevContours') && $('elevContours').checked);
    var zminE = 0, zmaxE = 0;
    if (rtkPts.length) {
      zminE = Infinity; zmaxE = -Infinity;
      rtkPts.forEach(function (p) { if (p.z < zminE) zminE = p.z; if (p.z > zmaxE) zmaxE = p.z; });
    }
    var slopeInfo = null;
    if (rtkPts.length >= 3 && polys.length && polys.length <= 60) {
      var sKey = rtkPts.length + ':' + polys.length + ':' + polys.map(function (p) { return p.poly ? p.poly.length : 0; }).join(',');
      if (slopeCacheKey !== sKey) {
        slopeCacheKey = sKey; slopeCache = [];
        var stepS = Math.max(1, Math.ceil(rtkPts.length / 2500));
        polys.forEach(function (p) {
          var inside = rtkPts.filter(function (pt, i) { return i % stepS === 0 && D.pointInPolygon(pt.x, pt.y, p.poly); });
          var f = inside.length >= 3 ? D.planeSlope(inside) : { ok: false };
          slopeCache.push(f.ok ? Math.round(f.slopeDeg * 10) / 10 : null);
        });
      }
      slopeInfo = slopeCache;
    }
    if (!polys.length) {
      svg.setAttribute('hidden', '');
      emptyBox.style.display = '';
      meta.textContent = '暂无地块数据';
      if ($('mtnFlowSummary')) $('mtnFlowSummary').textContent = ''; /* [v1311] 相邻行已有「分区流量待计算」，此处留空避免重复 */
      $('elevTools').hidden = true;
      canvasView = null; canvasFitKey = '';
      return;
    }
    /* 联合 bbox + 5% 视野余量 */
    var B = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    polys.forEach(function (p) {
      var b = bboxOfPoly(p.poly);
      B.minX = Math.min(B.minX, b.minX); B.minY = Math.min(B.minY, b.minY);
      B.maxX = Math.max(B.maxX, b.maxX); B.maxY = Math.max(B.maxY, b.maxY);
    });
    /* 水源总管可以起于园区外，保存后仍须进入全览视野。 */
    var routeSegments = state.mountain && state.mountain.network && state.mountain.network.segments;
    if (Array.isArray(routeSegments)) routeSegments.forEach(function (segment) {
      if (!segment || !Array.isArray(segment.vertices)) return;
      segment.vertices.forEach(function (pt) {
        if (!Array.isArray(pt) || !isFinite(pt[0]) || !isFinite(pt[1])) return;
        var world = mountainWorldPoint(pt);
        B.minX = Math.min(B.minX, world[0]); B.minY = Math.min(B.minY, world[1]);
        B.maxX = Math.max(B.maxX, world[0]); B.maxY = Math.max(B.maxY, world[1]);
      });
    });
    /* [v1248] 卫星图水源标记也进入全览视野 */
    var mtnSrcPinB = state.mountain && state.mountain.sourcePin && Array.isArray(state.mountain.sourcePin.point)
      ? mountainWorldPoint(state.mountain.sourcePin.point) : null;
    if (mtnSrcPinB) {
      B.minX = Math.min(B.minX, mtnSrcPinB[0]); B.minY = Math.min(B.minY, mtnSrcPinB[1]);
      B.maxX = Math.max(B.maxX, mtnSrcPinB[0]); B.maxY = Math.max(B.maxY, mtnSrcPinB[1]);
    }
    var w = B.maxX - B.minX, h = B.maxY - B.minY;
    if (!(w > 0)) w = Math.max(1, h * 0.01);
    if (!(h > 0)) h = Math.max(1, w * 0.01);
    var pad = Math.max(w, h) * 0.05;
    var vx = B.minX - pad, vy = B.minY - pad, vw = w + pad * 2, vh = h + pad * 2;
    var flip = B.maxY + B.minY; /* y' = flip - y ：北为上（SVG y 向下） */
    mountainFlip = flip;
    var fs = (vh * 0.035).toFixed(2); /* 标签字号随视野缩放 */

    var out = [];
    var basemap = state.mountain && state.mountain.basemap, basemapCal = basemap && basemap.calibration;
    if (mountainImageUrl && mountainImageSize && basemapCal && Array.isArray(basemapCal.imageToLocal)) {
      var im = basemapCal.imageToLocal, fm = state.mountain.frame && state.mountain.frame.localToSource || [1, 0, 0, 1, 0, 0];
      var ia = im[0], ib = im[1], ic = im[2], id = im[3], itx = im[4], ity = im[5];
      var a = fm[0] * ia + fm[2] * ib, b = fm[1] * ia + fm[3] * ib;
      var c = fm[0] * ic + fm[2] * id, d = fm[1] * ic + fm[3] * id;
      var tx = fm[0] * itx + fm[2] * ity + fm[4], ty = fm[1] * itx + fm[3] * ity + fm[5];
      out.push('<image class="t-mountain-basemap-image" href="' + esc(mountainImageUrl) + '" x="0" y="0" width="' + mountainImageSize.width + '" height="' + mountainImageSize.height + '" preserveAspectRatio="none" transform="matrix(' + [a, -b, c, -d, tx, flip - ty].map(function (n) { return Number(n).toPrecision(12); }).join(' ') + ')"/>');
    }
    /* 地块多边形保持真实坐标方向。 */
    polys.forEach(function (p, i) {
      var rp = p.poly;
      var pts = rp.map(function (pt) {
        return (Math.round(pt.x * 100) / 100).toFixed(1) + ',' + (Math.round((flip - pt.y) * 100) / 100).toFixed(1);
      }).join(' ');
      out.push('<polygon class="t-poly-face" points="' + pts + '"><title>' + esc(p.name || ('地块' + (i + 1))) + '</title></polygon>');
      /* 顶点小圆 */
      rp.forEach(function (pt) {
        out.push('<circle class="t-poly-vtx" cx="' + pt.x.toFixed(1) + '" cy="' + (flip - pt.y).toFixed(1) + '" r="' + (vh * 0.006).toFixed(2) + '"/>');
      });
      /* 标签：名称 + 面积，置于第一顶点旁（质心在凹多边形可能落外） */
      var lp = rp[0];
      var area = D.polygonAreaM2(p.poly);
      var lbl = esc(p.name || ('地块' + (i + 1))) + ' ' + (areaUnit === 'mu' ? D.sqmToMu(area) + '亩' : Math.round(area) + '㎡')
        + (slopeInfo && slopeInfo[i] != null ? ' · 坡度 ' + slopeInfo[i].toFixed(1) + '°' : '');
      out.push('<text class="t-poly-label" x="' + (lp.x + vw * 0.008).toFixed(1) + '" y="' + (flip - lp.y - vh * 0.008).toFixed(1) +
               '" font-size="' + fs + '">' + lbl + '</text>');
    });
    /* [v410] 等高线使用数据坐标网格场，不随地块方向变换。 */
    if (showContour && rtkPts.length >= 5) {
      var B0 = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      polys.forEach(function (p) {
        var b0 = bboxOfPoly(p.poly);
        B0.minX = Math.min(B0.minX, b0.minX); B0.minY = Math.min(B0.minY, b0.minY);
        B0.maxX = Math.max(B0.maxX, b0.maxX); B0.maxY = Math.max(B0.maxY, b0.maxY);
      });
      var padE = Math.max(B0.maxX - B0.minX, B0.maxY - B0.minY) * 0.02;
      B0.minX -= padE; B0.minY -= padE; B0.maxX += padE; B0.maxY += padE;
      var ck = rtkPts.length + ':' + [B0.minX, B0.minY, B0.maxX, B0.maxY].map(function (v) { return Math.round(v * 100) / 100; }).join(',');
      if (elevFieldKey !== ck) {
        elevFieldKey = ck;
        elevField = D.buildElevField(rtkPts, B0, 44);
        elevContourData = elevField ? D.contourSegments(elevField, 8) : null;
      }
      if (elevContourData) {
        elevContourData.forEach(function (cl) {
          for (var si = 0; si < cl.segs.length; si += 4) {
            var q1 = { x: cl.segs[si], y: cl.segs[si + 1] };
            var q2 = { x: cl.segs[si + 2], y: cl.segs[si + 3] };
            out.push('<polyline class="t-elev-contour" points="' + q1.x.toFixed(1) + ',' + (flip - q1.y).toFixed(1) + ' ' + q2.x.toFixed(1) + ',' + (flip - q2.y).toFixed(1) + '"/>');
          }
        });
      }
    }
    /* RTK 高程点（开关开且点落在视野内才画；超过 3000 点抽稀） */
    var showDots = $('elevDots').checked;
    var dotCount = 0;
    if (showDots) {
      state.elevations.forEach(function (r) {
        if (r.data_type !== 'rtk_xyz' || !Array.isArray(r.point_list) || !r.point_list.length) return;
        var step = Math.ceil(r.point_list.length / 3000);
        r.point_list.forEach(function (pt, i) {
          if (i % step) return;
          /* RTK 点始终按原始真实坐标显示，与地块边界保持同一坐标系。 */
          var dp = pt;
          if (dp.x < B.minX || dp.x > B.maxX || dp.y < B.minY || dp.y > B.maxY) return;
          var shadeAttr = '';
          if (showShade && isFinite(zminE)) {
            var tv = (zmaxE - zminE) > 0 ? (pt.z - zminE) / (zmaxE - zminE) : 0.5;
            shadeAttr = ' style="fill:' + elevColor(tv) + '"';
          }
          out.push('<circle class="t-elev-dot"' + shadeAttr + ' cx="' + dp.x.toFixed(1) + '" cy="' + (flip - dp.y).toFixed(1) + '" r="' + (vh * 0.004).toFixed(2) + '"><title>X ' + pt.x + '\nY ' + pt.y + '\nZ ' + pt.z + '</title></circle>');
          dotCount++;
        });
      });
    }
    /* 山地规划分区是独立草稿层；当前只接受真实坐标地块作为几何底稿，
       frame/basemap 未校准时仍保持 draft，绝不将坐标或工程资格伪装成已校准。 */
    var mtnZones = state.mountain && Array.isArray(state.mountain.zones) ? state.mountain.zones : [];
    var operation = state.mountain && state.mountain.operation || {};
    var hydraulic = mountainHydraulicResults(), flowResult = hydraulic.flow;
    var flowByZone = Object.create(null);
    if (flowResult && flowResult.ok) flowResult.zoneFlows.forEach(function (item) { flowByZone[item.zoneId] = item.flowM3h; });
    var groupByZone = Object.create(null);
    if (Array.isArray(operation.groups)) operation.groups.forEach(function (group) {
      if (group && Array.isArray(group.zoneIds)) group.zoneIds.forEach(function (id) { groupByZone[id] = group.id; });
    });
    if ($('mtnFlowSummary')) $('mtnFlowSummary').textContent = flowResult && flowResult.ok
      ? '最大同时流量 ' + flowResult.designFlowM3h.toFixed(2) + ' m³/h' + (operation.groups && operation.groups.length ? '（按轮灌组）' : '（单区轮灌）')
      : ''; /* [v1311] 未算出时留空：分区流量状态已由 mtnZoneParamSummary 表达，避免「待计算」重复出现 */
    var pipeSegments = state.mountain && state.mountain.network && Array.isArray(state.mountain.network.segments) ? state.mountain.network.segments : [];
    var pipeFlows = hydraulic.networkFlow, peakByPipe = Object.create(null);
    if (pipeFlows && pipeFlows.ok) pipeFlows.segmentFlows.forEach(function (item) { peakByPipe[item.segmentId] = item.peakFlowM3h; });
    var pipeSizes = hydraulic.sizing, sizesByPipe = Object.create(null);
    if (pipeSizes && pipeSizes.ok) pipeSizes.pipePicks.forEach(function (item) { sizesByPipe[item.segmentId] = item; });
    var headLoss = hydraulic.loss;
    var elevationHead = hydraulic.elevated;
    var supply = hydraulic.supply;
    var headPaths = supply && supply.ok ? supply.paths : elevationHead && elevationHead.ok ? elevationHead.paths : headLoss && headLoss.ok ? headLoss.paths : [];
    var headByZone = Object.create(null);
    headPaths.forEach(function (path) {
      var value = supply && supply.ok ? path.requiredSourcePressureHeadM : elevationHead && elevationHead.ok ? path.frictionAndRiseM : path.frictionLossM;
      if (!headByZone[path.zoneId] || value > headByZone[path.zoneId].value) headByZone[path.zoneId] = { value: value };
    });
    mtnZones.forEach(function (z) {
      var preview = mountainVertexDrag && mountainVertexDrag.previewZones.find(function (item) { return item.id === z.id; });
      var ring = preview ? preview.ring : z && z.polygon && z.polygon.outer;
      if (!Array.isArray(ring) || ring.length < 3) return;
      var xy = ring.map(function (pt) { var wpt = mountainWorldPoint(pt); return Number(wpt[0]).toFixed(2) + ',' + (mountainFlip - Number(wpt[1])).toFixed(2); }).join(' ');
      var labelLocal = MountainG && MountainG.labelPoint({ outer: ring, holes: z.polygon.holes || [] });
      if (!labelLocal) labelLocal = ring[0];
      var labelWorld = mountainWorldPoint(labelLocal);
      var cx = Number(labelWorld[0]), cy = mountainFlip - Number(labelWorld[1]);
      var shownPolygon={outer:ring,holes:z.polygon.holes || []};
      var previewValid=!preview || MountainG.validateZone(Object.assign({},z,{polygon:shownPolygon}),{site:state.mountain.site,components:mountainComponentsCache,others:[]}).ok;
      var dimOther = mountainSelectedComponentId && z.componentId && z.componentId !== mountainSelectedComponentId;
      out.push('<polygon class="t-mountain-zone' + (z.id === state.mountain.selectedZoneId ? ' selected' : '') + (!previewValid?' t-mountain-invalid':'') + (dimOther?' t-mtn-flow-dim':'') + '" data-mtn-zone="' + esc(z.id) + '" points="' + xy + '"><title>' + esc(z.name || z.id) + ' · ' + (MountainG ? (MountainG.irrigationArea(shownPolygon, state.mountain.site) / 666.67).toFixed(2) : '—') + ' 亩</title></polygon>');
      /* [v1181] 接入状态上标签：已接恒显；「待接」只在接驳模式提示目标，避免平时噪声。 */
      var inletLinked = z.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
        state.mountain.network.zoneInlets.some(function (item) { return item && item.zoneId === z.id; });
      out.push('<text class="t-mountain-label" x="' + cx.toFixed(2) + '" y="' + cy.toFixed(2) + '">' + esc(z.name || z.id) + ' ' + (MountainG ? (MountainG.irrigationArea(shownPolygon, state.mountain.site) / 666.67).toFixed(2) : '—') + '亩' + (groupByZone[z.id] ? ' · 组' + esc(groupByZone[z.id]) : '') + (flowByZone[z.id] ? ' · ' + flowByZone[z.id].toFixed(2) + 'm³/h' : '') + (inletLinked ? ' · 已接' : ' · 待接') + '</text>');
      if (headByZone[z.id]) {
        var headLabel = supply && supply.ok ? '需压头' : elevationHead && elevationHead.ok ? '沿程+高差' : '沿程损失';
        out.push('<text class="t-mountain-head-label" x="' + cx.toFixed(2) + '" y="' + (cy + 4).toFixed(2) + '">' + headLabel + ' ' + headByZone[z.id].value.toFixed(1) + 'm（试算）</text>');
      }
    });
    var mtnFeatures = state.mountain && state.mountain.site && Array.isArray(state.mountain.site.features) ? state.mountain.site.features : [];
    mountainRenderExclusions();
    mtnFeatures.forEach(function (feature) {
      var geom = feature && feature.geometry;
      if (geom && geom.type === 'polygon' && feature.excludeFromIrrigation === true) {
        out.push('<path d="' + mountainPolygonPath(geom) + '" fill="#cbd5d1" fill-rule="evenodd" stroke="#657972" stroke-width="1" vector-effect="non-scaling-stroke" data-mtn-feature="' + esc(feature.id) + '"><title>不可灌溉区域（已扣面积）</title></path>');
        return;
      }
      if (!geom || geom.type !== 'polyline' || !Array.isArray(geom.vertices)) return;
      var roadPts = geom.vertices.map(function (pt) { var wpt = mountainWorldPoint(pt); return Number(wpt[0]).toFixed(2) + ',' + (mountainFlip - Number(wpt[1])).toFixed(2); }).join(' ');
      out.push('<polyline class="t-mountain-feature t-mountain-feature-' + esc(feature.kind) + '" data-mtn-feature="' + esc(feature.id) + '" points="' + roadPts + '"><title>' + esc(feature.kind === 'road' ? '道路' : feature.kind) + '</title></polyline>');
    });
    if (pipeSegments.length && (!pipeFlows || !pipeFlows.ok) && $('mtnFlowSummary')) {
      var flowHints = { 'source-required': '请在总管端点标记水源', 'inlets-incomplete': '请为每个分区连接支管阀门',
        'network-disconnected': '有未连通管段', 'network-cycle': '管网有环路，当前仅支持树状供水',
        'design-inputs-missing': '请填写滴灌参数', 'invalid-inlet': '支管接驳无效' };
      var mfsEl = $('mtnFlowSummary'); /* [v1311] 基础文案可能已留空，拼接时避免行首出现「 · 」 */
      mfsEl.textContent = (mfsEl.textContent ? mfsEl.textContent + ' · ' : '') + '管路流量待计算：' + (flowHints[pipeFlows && pipeFlows.error] || '请检查水源、管段和分区接驳');
    }
    if (headLoss && headLoss.ok && $('mtnFlowSummary')) $('mtnFlowSummary').textContent += ' · 最不利路径沿程损失 ' + headLoss.worst.frictionLossM.toFixed(2) + ' m';
    if (elevationHead && elevationHead.ok && $('mtnFlowSummary')) {
      $('mtnFlowSummary').textContent += ' · 沿程+高差 ' + elevationHead.worst.frictionAndRiseM.toFixed(2) + ' m';
      if (supply.ok) $('mtnFlowSummary').textContent += ' · 供水压头试算：需 ' + supply.worst.requiredSourcePressureHeadM.toFixed(2) + ' m / 可用 ' + supply.worst.availableSourcePressureHeadM.toFixed(2) + ' m，余量 ' + supply.worst.marginM.toFixed(2) + ' m（' + (supply.allPathsSufficient ? '满足' : '不足') + '；局部损失为人工预留，非最终水力验算）';
      else $('mtnFlowSummary').textContent += '（分区入口压力、局部损失和水源压头待填写）';
    }
    pipeSegments.forEach(function (segment) {
      if (!segment || !Array.isArray(segment.vertices) || segment.vertices.length < 2) return;
      /* [v1191] 端点拖拽中：被拖节点对应的管段端点顶点实时跟手（吸附时落在磁吸点） */
      var previewPts = segment.vertices;
      if (mountainPipeNodeDrag && segment.fromNodeId === mountainPipeNodeDrag.nodeId &&
        Math.hypot(previewPts[0][0] - mountainPipeNodeDrag.origin[0], previewPts[0][1] - mountainPipeNodeDrag.origin[1]) <= 1e-6) {
        previewPts = previewPts.slice();
        previewPts[0] = mountainPipeNodeDrag.snap ? [mountainPipeNodeDrag.snap.x, mountainPipeNodeDrag.snap.y] : mountainPipeNodeDrag.point;
      }
      if (mountainPipeNodeDrag && segment.toNodeId === mountainPipeNodeDrag.nodeId &&
        Math.hypot(previewPts[previewPts.length - 1][0] - mountainPipeNodeDrag.origin[0], previewPts[previewPts.length - 1][1] - mountainPipeNodeDrag.origin[1]) <= 1e-6) {
        if (previewPts === segment.vertices) previewPts = previewPts.slice();
        previewPts[previewPts.length - 1] = mountainPipeNodeDrag.snap ? [mountainPipeNodeDrag.snap.x, mountainPipeNodeDrag.snap.y] : mountainPipeNodeDrag.point;
      }
      var pts = previewPts.map(function (pt) { var wpt = mountainWorldPoint(pt); return Number(wpt[0]).toFixed(2) + ',' + (mountainFlip - Number(wpt[1])).toFixed(2); }).join(' ');
      var size = sizesByPipe[segment.id];
      out.push('<polyline class="t-mountain-pipe t-mountain-pipe-' + esc(segment.kind) + (mountainLocateFlash && mountainLocateFlash.id === segment.id ? ' t-pipe-locate-flash' : '') + (mountainMode === 'delete-pipe' || mountainMode === 'fittings' ? ' delete-target' : '') + '" data-mtn-pipe="' + esc(segment.id) + '" points="' + pts + '"><title>' + esc(segment.kind === 'trunk' ? '总管' : segment.kind === 'main' ? '主管' : '支管') + '路由 · ' + (pipeFlows && pipeFlows.ok ? '峰值流量 ' + peakByPipe[segment.id].toFixed(2) + ' m³/h · ' : '') + (size && size.status === 'preliminary' ? '初选外径 Ø' + size.outerDiameterMm + ' mm；扬程待校核' : '管径待水力计算') + (Array.isArray(segment.fittings) && segment.fittings.length && MountainFT ? ' · 管件：' + MountainFT.formatCounts(segment.fittings) + '（校核时自动算局部损失）' : '') + '</title></polyline>');
      if (pipeFlows && pipeFlows.ok && peakByPipe[segment.id] > 0) {
        var middleIndex = Math.floor((segment.vertices.length - 1) / 2), middleA = segment.vertices[middleIndex], middleB = segment.vertices[middleIndex + 1];
        var labelPoint = mountainWorldPoint([(middleA[0] + middleB[0]) / 2, (middleA[1] + middleB[1]) / 2]);
        out.push('<text class="t-mountain-pipe-label" x="' + Number(labelPoint[0]).toFixed(2) + '" y="' + (mountainFlip - Number(labelPoint[1]) - 5).toFixed(2) + '">' + esc(segment.kind === 'trunk' ? '总管' : segment.kind === 'main' ? '主管' : '支管') + ' ' + peakByPipe[segment.id].toFixed(2) + 'm³/h' + (size && size.status === 'preliminary' ? ' · 初选Ø' + size.outerDiameterMm : '') + '</text>');
      }
    });
    /* [v1186] 管网节点常显：白圈小圆点（阀门/水源节点绿底）——一眼看出哪里已连接成水路 */
    if (state.mountain.network && Array.isArray(state.mountain.network.nodes) && pipeSegments.length) {
      var netNodeR = Math.max(2.5, (canvasView ? canvasView.w : 100) * 0.006);
      var outletLabels = mountainOutletRows(state.mountain);
      state.mountain.network.nodes.forEach(function (node) {
        if (!node || !Array.isArray(node.point)) return;
        /* [v1191] 被拖节点实时跟手显示 */
        var nodePoint = node.point;
        if (mountainPipeNodeDrag && node.id === mountainPipeNodeDrag.nodeId)
          nodePoint = mountainPipeNodeDrag.snap ? [mountainPipeNodeDrag.snap.x, mountainPipeNodeDrag.snap.y] : mountainPipeNodeDrag.point;
        var np = mountainWorldPoint(nodePoint);
        var outletLabel = outletLabels.find(function (r) { return r.nodeId === node.id; });
        if (outletLabel) out.push('<text class="t-mountain-pipe-label" x="' + Number(np[0]+netNodeR*2).toFixed(2) + '" y="' + (mountainFlip-Number(np[1])-netNodeR*2).toFixed(2) + '">' + esc(outletLabel.label) + ' ' + (outletLabel.flow > 0 ? Number(outletLabel.flow).toFixed(2)+' m³/h' : '流量待填') + '</text>');
        var isDevice = !!node.deviceId;
        var degree=pipeSegments.filter(function(s){return s.fromNodeId===node.id || s.toNodeId===node.id;}).length;
        out.push('<circle data-mtn-graph-node="'+esc(node.id)+'" class="t-mountain-net-node' + (isDevice || degree>1 ? ' t-mountain-net-node-device' : ' t-mountain-free-end') + '" cx="' + Number(np[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(np[1])).toFixed(2) + '" r="' + netNodeR.toFixed(2) + '"><title>' + (isDevice ? '阀门/水源节点' : degree>1 ? '已连接节点：'+degree+'段' : '自由端点：尚未设为供水末端') + '</title></circle>');
      });
      /* [v1191 C 管段端点拖拽] pipe-edit 模式：每个管网节点画可拖手柄（大圈）+ 拖拽中的磁吸圈 */
      if (mountainMode === 'pipe-edit') {
        var nodeHandleR = Math.max(4, (canvasView ? canvasView.w : 100) * 0.01);
        state.mountain.network.nodes.forEach(function (node) {
          if (!node || !Array.isArray(node.point)) return;
          var nodePoint = node.point;
          if (mountainPipeNodeDrag && node.id === mountainPipeNodeDrag.nodeId)
            nodePoint = mountainPipeNodeDrag.snap ? [mountainPipeNodeDrag.snap.x, mountainPipeNodeDrag.snap.y] : mountainPipeNodeDrag.point;
          var hp = mountainWorldPoint(nodePoint);
          out.push('<circle class="t-mountain-node-handle" data-mtn-node="' + esc(node.id) + '" cx="' + Number(hp[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(hp[1])).toFixed(2) + '" r="' + nodeHandleR.toFixed(2) + '"><title>拖动调整端点 · 拖到节点并入 · 拖到管段中段 T 接</title></circle>');
        });
        if (mountainPipeNodeDrag && mountainPipeNodeDrag.snap) {
          var snapWp = mountainWorldPoint([mountainPipeNodeDrag.snap.x, mountainPipeNodeDrag.snap.y]);
          out.push('<circle class="t-mountain-snap-target" cx="' + Number(snapWp[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(snapWp[1])).toFixed(2) + '" r="' + (nodeHandleR * 1.8).toFixed(2) + '"/>');
        }
      }
    }
    /* [v1248] 卫星图水源标记（绿针常显）：「图上取水源」的落点，画总管从这里起笔 */
    var mtnSrcPin = state.mountain && state.mountain.sourcePin;
    if (mtnSrcPin && Array.isArray(mtnSrcPin.point)) {
      var pinW = mountainWorldPoint(mtnSrcPin.point);
      var pinR = Math.max(4, (canvasView ? canvasView.w : 100) * 0.012);
      out.push('<circle class="t-mtn-srcpin" cx="' + Number(pinW[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(pinW[1])).toFixed(2) + '" r="' + pinR.toFixed(2) + '"><title>水源位置（卫星图标记）· 画总管从这里起笔</title></circle>');
      out.push('<text class="t-mtn-srcpin-label" x="' + Number(pinW[0]).toFixed(2) + '" y="' + (mountainFlip - Number(pinW[1]) - pinR * 1.4).toFixed(2) + '">水源</text>');
    }
    if (mountainMode === 'inlet') {
      /* [v1181] 手柄 title 带上当前待接分区名，鼠标悬停即知接的是谁 */
      var inletSelected = mtnZones.find(function (z) { return z.id === state.mountain.selectedZoneId; });
      var inletPending = inletSelected && !inletSelected.valveId &&
        !(state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
          state.mountain.network.zoneInlets.some(function (item) { return item && item.zoneId === inletSelected.id; }));
      pipeSegments.forEach(function (segment) {
        if (!segment || segment.kind !== 'branch') return;
        [segment.fromNodeId, segment.toNodeId].forEach(function (id) {
          var node = state.mountain.network.nodes.find(function (item) { return item.id === id; });
          if (!node || (node.deviceId && !(state.mountain.operation && state.mountain.operation.flowMode === 'outlets' && (state.mountain.network.outletDemands || []).some(function (d) { return d.valveDeviceId === node.deviceId; }))) || pipeSegments.filter(function (item) { return item.fromNodeId === id || item.toNodeId === id; }).length !== 1) return;
          var p = mountainWorldPoint(node.point);
          out.push('<circle class="t-mountain-inlet-handle" data-mtn-inlet-node="' + esc(id) + '" data-mtn-inlet-segment="' + esc(segment.id) + '" cx="' + Number(p[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(p[1])).toFixed(2) + '" r="5"><title>' + (inletPending ? '点击把「' + esc(inletSelected.name || inletSelected.id) + '」接到此支管端点' : '点击将选中分区接到此支管端点') + '</title></circle>');
        });
      });
    }
    if (mountainMode === 'source') pipeSegments.forEach(function (segment) {
      if (!segment || segment.kind !== 'trunk') return;
      [segment.fromNodeId, segment.toNodeId].forEach(function (id) {
        var nodes = state.mountain.network.nodes, node = nodes.find(function (item) { return item.id === id; });
        if (!node || node.deviceId || pipeSegments.filter(function (item) { return item.fromNodeId === id || item.toNodeId === id; }).length !== 1) return;
        var p = mountainWorldPoint(node.point);
        out.push('<circle class="t-mountain-inlet-handle" data-mtn-source-node="' + esc(id) + '" cx="' + Number(p[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(p[1])).toFixed(2) + '" r="5"><title>点击标记水源端点</title></circle>');
      });
    });
    if (mountainMode === 'elevation' && state.mountain && state.mountain.network && Array.isArray(state.mountain.devices)) {
      state.mountain.network.nodes.forEach(function (node) {
        if (!state.mountain.network.segments.some(function (seg) { return seg.fromNodeId === node.id || seg.toNodeId === node.id; })) return;
        var device = state.mountain.devices.find(function (d) { return d.nodeId === node.id; }) || { kind: 'junction' };
        var p = mountainWorldPoint(node.point);
        out.push('<circle class="t-mountain-inlet-handle" data-mtn-elevation-node="' + esc(node.id) + '" cx="' + Number(p[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(p[1])).toFixed(2) + '" r="6"><title>' + esc(device.kind === 'reservoir' ? '水源' : device.kind === 'valve' ? '阀门' : '管路节点') + (node.elevationInterpolation ? '插值估算高程（非实测）：' : '实测高程：') + (node.elevationNeedsReview === true ? '位置已变化，待复核（原值 ' + (node.elevationM == null ? '未知' : node.elevationM + ' m') + '）' : typeof node.elevationM === 'number' ? node.elevationM + ' m' : '待填写') + '</title></circle>');
      });
    }
    if ((mountainMode === 'select' || mountainMode === 'add-vertex') && state.mountain && state.mountain.selectedZoneId) {
      var selectedZone = mtnZones.find(function (z) { return z.id === state.mountain.selectedZoneId; });
      if (selectedZone && selectedZone.polygon && Array.isArray(selectedZone.polygon.outer)) {
        var handlePreview = mountainVertexDrag && mountainVertexDrag.previewZones.find(function (item) { return item.id === selectedZone.id; });
        var handleRing = handlePreview ? handlePreview.ring : selectedZone.polygon.outer;
        var handleRadius = Math.max(1.5, Math.min(7, (canvasView ? canvasView.w : 200) * 0.007));
        handleRing.forEach(function (pt, index) {
          var world = mountainWorldPoint(pt);
          out.push('<circle class="t-mountain-vertex' + (selectedZone.locked ? ' locked' : '') + '" data-mtn-zone="' + esc(selectedZone.id) + '" data-mtn-vertex="' + index + '" cx="' + Number(world[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(world[1])).toFixed(2) + '" r="' + handleRadius.toFixed(2) + '"><title>拖动移动此顶点；增加顶点请使用专用按钮</title></circle>');
        });
        /* [v1171] 中点 ⊕ 手柄：未锁定的分区每条边中点一个，拖动/点击即在该边插点（同在线地图）。 */
        if (mountainMode === 'add-vertex' && !selectedZone.locked && handleRing.length >= 2) {
          var midR = Math.max(2, handleRadius * 0.8);
          handleRing.forEach(function (pt, index) {
            var nx = handleRing[(index + 1) % handleRing.length];
            var mw = mountainWorldPoint([(pt[0] + nx[0]) / 2, (pt[1] + nx[1]) / 2]);
            out.push('<circle class="t-mountain-mid" data-mtn-zone="' + esc(selectedZone.id) + '" data-mtn-mid="' + index + '" cx="' + Number(mw[0]).toFixed(2) + '" cy="' + (mountainFlip - Number(mw[1])).toFixed(2) + '" r="' + midR.toFixed(2) + '"><title>拖动或点击 → 在此边增加边界点</title></circle>');
          });
        }
        /* ⊕ 拖动中：把该边按「已插入当前拖点」预览重绘，松手才真正插点。 */
        if (mountainMidInsert && mountainMidInsert.zoneId === selectedZone.id && MountainG && typeof MountainG.projectOnSegment === 'function') {
          var mi = mountainMidInsert;
          var baseRing = selectedZone.polygon.outer;
          var e0 = baseRing[mi.edgeIndex], e1 = baseRing[(mi.edgeIndex + 1) % baseRing.length];
          if (e0 && e1) {
            var proj = MountainG.projectOnSegment(mi.point, e0, e1);
            var previewRing = baseRing.slice(); previewRing.splice(mi.edgeIndex + 1, 0, proj);
            var pvStr = previewRing.map(function (p) { var w = mountainWorldPoint(p); return w[0].toFixed(2) + ',' + (mountainFlip - w[1]).toFixed(2); }).join(' ');
            out.push('<polyline class="t-mountain-cut t-mountain-cut-ok" points="' + pvStr + '"/>');
            var pw = mountainWorldPoint(proj);
            out.push('<circle class="t-mountain-vertex" cx="' + pw[0].toFixed(2) + '" cy="' + (mountainFlip - pw[1]).toFixed(2) + '" r="' + handleRadius.toFixed(2) + '"/>');
          }
        }
      }
    }
    if (mountainCut && mountainCut.points.length) {
      /* [v1171] 逐点折线：实线段＝已落点，橡皮筋＝连到光标的预览，圆点＝已落顶点。 */
      var cutPts = mountainCut.points.slice();
      var cutSolid = mountainCut.points.map(function (p) { var wpt = mountainWorldPoint([p.x, p.y]); return wpt[0].toFixed(2) + ',' + (mountainFlip - wpt[1]).toFixed(2); }).join(' ');
      if (cutPts.length > 1) out.push('<polyline class="t-mountain-cut" points="' + cutSolid + '"/>');
      if (mountainCut.cursor) {
        var cw = mountainWorldPoint([mountainCut.cursor.x, mountainCut.cursor.y]);
        out.push('<polyline class="t-mountain-cut t-mountain-cut-rubber" points="' + cutSolid + ' ' + cw[0].toFixed(2) + ',' + (mountainFlip - cw[1]).toFixed(2) + '"/>');
      }
      var cutR = Math.max(2.5, (canvasView ? canvasView.w : 100) * 0.008);
      mountainCut.points.forEach(function (p) {
        var wpt = mountainWorldPoint([p.x, p.y]);
        out.push('<circle class="t-mountain-cut-pt" cx="' + wpt[0].toFixed(2) + '" cy="' + (mountainFlip - wpt[1]).toFixed(2) + '" r="' + cutR.toFixed(2) + '"/>');
      });
    }
    /* [v1175] 「画多边形分区」整条功能已取消（用户拍板：折线分区好用、功能少而精），
       多边形橡皮筋/起点圈/面积预览渲染块随之删除；折线分区预览不受影响。 */
    if (mountainRoad && mountainRoad.points.length > 1) {
      out.push('<polyline class="t-mountain-road-preview" points="' + mountainRoad.points.map(function (p) { var wpt = mountainWorldPoint([p.x, p.y]); return wpt[0].toFixed(2) + ',' + (mountainFlip - wpt[1]).toFixed(2); }).join(' ') + '"/>');
    }
    if (mountainRoad && mountainRoad.cursor && mountainRoad.points.length) {
      var roadPts=mountainRoad.points.concat([mountainRoad.cursor]).map(function(p){var w=mountainWorldPoint([p.x,p.y]);return w[0]+','+(mountainFlip-w[1]);}).join(' ');
      out.push('<polyline class="t-mountain-road-preview t-mountain-cut-rubber" points="'+roadPts+'"/>');
    }
    if (mountainCutPreview) mountainCutPreview.pieces.forEach(function(piece,i){
      var pts=piece.outer.map(function(p){var w=mountainWorldPoint(p);return w[0]+','+(mountainFlip-w[1]);}).join(' ');
      var center=mountainWorldPoint(MountainG.labelPoint(piece));
      out.push('<polygon class="t-cut-piece t-cut-piece-'+i+'" points="'+pts+'"/><text class="t-mountain-label" x="'+center[0]+'" y="'+(mountainFlip-center[1])+'">'+(MountainG.areaM2(piece)/666.67).toFixed(2)+'亩 · 待确认</text>');
    });
    if (mountainPipe && mountainPipe.points.length) {
      /* [v1185] 逐点管路预览（与折线分区同款）：实线段＝已落点，橡皮筋＝连到光标，
         圆点＝已落顶点（复用 .t-mountain-cut-pt 样式）。 */
      var pipeSolid = mountainPipe.points.map(function (p) { var wpt = mountainWorldPoint([p.x, p.y]); return wpt[0].toFixed(2) + ',' + (mountainFlip - wpt[1]).toFixed(2); }).join(' ');
      if (mountainPipe.points.length > 1) out.push('<polyline class="t-mountain-pipe-preview t-mountain-pipe-' + mountainPipe.kind + '" points="' + pipeSolid + '"/>');
      if (mountainPipe.cursor) {
        var pw = mountainWorldPoint([mountainPipe.cursor.x, mountainPipe.cursor.y]);
        out.push('<polyline class="t-mountain-pipe-preview t-mountain-pipe-' + mountainPipe.kind + ' t-mountain-cut-rubber" points="' + pipeSolid + ' ' + pw[0].toFixed(2) + ',' + (mountainFlip - pw[1]).toFixed(2) + '"/>');
      }
      var pipeR = Math.max(2.5, (canvasView ? canvasView.w : 100) * 0.008);
      mountainPipe.points.forEach(function (p) {
        var wpt = mountainWorldPoint([p.x, p.y]);
        out.push('<circle class="t-mountain-cut-pt" cx="' + wpt[0].toFixed(2) + '" cy="' + (mountainFlip - wpt[1]).toFixed(2) + '" r="' + pipeR.toFixed(2) + '"/>');
      });
      /* [v1186] 吸附预览：端点将吸附到既有节点/管段时画绿色磁吸圈 */
      if (mountainPipe.snap) {
        var swp = mountainWorldPoint([mountainPipe.snap.x, mountainPipe.snap.y]);
        out.push('<circle class="t-mountain-snap-target" cx="' + swp[0].toFixed(2) + '" cy="' + (mountainFlip - swp[1]).toFixed(2) + '" r="' + (pipeR * 2.2).toFixed(2) + '"/>');
      }
    }
    /* [v410] 高程图例（着色/等高线开启且点足够时显示） */
    var lgE = $('elevLegend');
    if (lgE) {
      var wantLg = rtkPts.length >= 5 && (showShade || showContour);
      lgE.hidden = !wantLg;
      if (wantLg) lgE.innerHTML = '<span>' + zminE.toFixed(1) + ' m</span><i></i><span>' + zmaxE.toFixed(1) + ' m</span>';
    }
    $('elevTools').hidden = !state.elevations.some(function (r) { return r && r.data_type === 'rtk_xyz'; });
    /* 视图管理：几何数据变化（fit 改变）→ 重置全览；仅标签变化（单位切换）→ 保持用户缩放/平移 */
    var fitKey = vx.toFixed(1) + ',' + vy.toFixed(1) + ',' + vw.toFixed(1) + ',' + vh.toFixed(1);
    if (!canvasView || fitKey !== canvasFitKey) {
      canvasFitKey = fitKey;
      canvasView = {
        x: vx, y: vy, w: vw, h: vh,
        w0: vw,                                  /* 缩放上下限基准（全览宽度） */
        fx: vx, fy: vy, fw: vw, fh: vh           /* 复位目标 */
      };
    }
    canvasApplyView();
    svg.innerHTML = out.join('');
    /* [v1249] 演示图层在 svg.innerHTML 覆盖后重建（动画层是 DOM 追加，不写进 out）；
       同时按当前活动组给分区上/淡化类，视觉语言与在线地图一致。 */
    /* [v1249] 演示开启时：按活动组给分区上/淡化类 + 重建动画层（都在 innerHTML 覆盖之后）
       refresh 内部再调 renderLayer：演示开启时方案变了就重建分组/校验闭环；未开启则仅清残留层 */
    if (MountainFlowDemo && MountainFlowDemo.isActive && MountainFlowDemo.isActive()) mountainApplyDemoZoneClasses();
    if (MountainFlowDemo && typeof MountainFlowDemo.refresh === 'function') MountainFlowDemo.refresh();
    if (typeof mountainRefreshEditorUI === 'function') mountainRefreshEditorUI();
    svg.removeAttribute('hidden');
    emptyBox.style.display = 'none';
    meta.textContent = polys.length + ' 个地块 · ' + fmtArea(D.plotsTotalAreaM2(state.plots)) +
      (dotCount ? ' · 高程点 ' + dotCount : '') + ' · 坐标 ' + (state._cs && state._cs.label ? state._cs.label : '未校验');
  }

  /* ---------------- 制图区视图导航（滚轮缩放 / 拖拽平移 / 复位） ----------------
     view = 当前 viewBox {x,y,w,h}；fit = 数据联合 bbox + 5% 余量。
     · 缩放/平移只改 view 并应用 viewBox，不重绘内容；
     · 几何数据变化（导入/删除）时 fit 变化 → 自动重置全览；
       单位切换只改标签文字 → fit 不变 → 保持用户视图。 */

  var canvasView = null, canvasFitKey = '';
  /* [v410] 高程可视化缓存（等高线场按数据窗口缓存；坡度按数据签名缓存） */
  var elevFieldKey = '', elevField = null, elevContourData = null;
  var slopeCacheKey = '', slopeCache = null;

  function canvasApplyView() {
    var svg = $('tCanvas');
    if (!canvasView) return;
    svg.setAttribute('viewBox',
      canvasView.x.toFixed(2) + ' ' + canvasView.y.toFixed(2) + ' ' +
      canvasView.w.toFixed(2) + ' ' + canvasView.h.toFixed(2));
    var host = svg.parentElement;
    if (host && host.getBoundingClientRect && svg.style && svg.style.setProperty) {
      var rect = host.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        var unit = Math.max(canvasView.w / rect.width, canvasView.h / rect.height);
        svg.style.setProperty('--mtn-label-size', (12 * unit) + 'px');
        svg.style.setProperty('--mtn-label-stroke', (2 * unit) + 'px');
      }
    }
    /* [v1248] 卫星底图跟随：画布任何视图变化（缩放/平移/复位/重绘 fit）都同步影像层 */
    if (mtnSat.on) mountainSatSync();
  }

  function canvasZoomAt(svgPt, factor) {
    if (!canvasView) return;
    var w = canvasView.w * factor, h = canvasView.h * factor;
    if (w < canvasView.w0 * 0.02 || w > canvasView.w0 * 4) return; /* 2%~400% */
    canvasView.x = svgPt.x - (svgPt.x - canvasView.x) * factor;
    canvasView.y = svgPt.y - (svgPt.y - canvasView.y) * factor;
    canvasView.w = w; canvasView.h = h;
    canvasApplyView();
  }

  /* ---------------- [v1248] 卫星底图（高德影像垫层，按地块 geo 自动对齐） ----------------
     用户工作流（2026-12-20 拍板）：在线地图只负责取地块，取完之后所有工作都在本页完成。
     本节把在线影像「垫」进画布：
     · 对齐口径 = 在线地图回传地块自带的投影原点（plot._cs = local-wgs84@lat,lng，
       terrain-core.lonlatToLocalMeters 等距圆柱投影）。在线地图的高德瓦片与回传经纬度
       同处一个 GCJ-02 网格 ⇒ 影像上地块边界天然贴合，零人工配准。
     · 垫层是「零工具」底图：默认 pointer-events:none，滚轮/拖拽全部穿透给 SVG 画布；
       画布平移缩放（canvasApplyView）时影像按 viewBox 实时跟随——用 getScreenCTM 把
       viewBox 角点换算到像素再贴位（含 preserveAspectRatio 留白），任何视口都像素级对齐。
     · 「图上取水源」临时把事件让给影像层：点选位置（可拖动微调）→ 确认后写入
       state.mountain.sourcePin（方案源坐标，与管网节点同一空间，经 mountainLocalPoint
       换算，配准过底图的方案也不跑偏）；画布常显绿针标记，画总管从这里起笔即可
       形成水路闭环的第一节。 */
  var mtnSat = { map: null, on: false, picking: false, marker: null, pickLL: null };

  function mountainSatGeoBase() {
    var plot = mountainPlotForIdentity(state.mountain.boundPlotId || activeMountainPlotId);
    if (!plot) {
      /* 无绑定地块时退而取「带经纬度原点的最大地块」——独立打开页面也能对齐。 */
      var best = null, bestArea = -1;
      (state.plots || []).forEach(function (p) {
        if (!p || typeof p._cs !== 'string' || p._cs.indexOf('local-wgs84@') !== 0) return;
        var area = D.polygonAreaM2(p.poly);
        if (area > bestArea) { best = p; bestArea = area; }
      });
      plot = best;
    }
    if (!plot || typeof plot._cs !== 'string') return null;
    var m = /^local-wgs84@(-?[\d.]+),(-?[\d.]+)$/.exec(plot._cs);
    if (!m) return null;
    var lat = Number(m[1]), lng = Number(m[2]);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    /* 与 terrain-core.lonlatToLocalMeters 完全同参：等距圆柱投影，kx 用原点纬度。 */
    return { lat: lat, lng: lng,
      kx: Math.PI / 180 * 6378137 * Math.cos(lat * Math.PI / 180),
      ky: Math.PI / 180 * 6378137 };
  }
  function mountainSatLocalToLL(x, y) {
    var geo = mountainSatGeoBase();
    if (!geo || !isFinite(x) || !isFinite(y)) return null;
    return { lat: geo.lat + y / geo.ky, lng: geo.lng + x / geo.kx };
  }
  function mountainSatLLToLocal(lat, lng) {
    var geo = mountainSatGeoBase();
    if (!geo || !isFinite(lat) || !isFinite(lng)) return null;
    return { x: (lng - geo.lng) * geo.kx, y: (lat - geo.lat) * geo.ky };
  }

  function mountainSatEnsure() {
    if (mtnSat.map || !window.L) return mtnSat.map;
    var wrap = $('canvasWrap');
    if (!wrap) return null;
    var div = document.createElement('div');
    div.id = 'mtnSatMap';
    div.style.display = 'none';
    wrap.insertBefore(div, wrap.firstChild);
    mtnSat.map = L.map(div, {
      zoomControl: false, attributionControl: false,
      dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
      boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0
    });
    /* 高德卫星瓦片（免 Key 直连，与在线地图同一数据源、同一 GCJ-02 网格）。 */
    /* [v1306b 对齐修复] 高德瓦片原生只到 z18；此前 maxZoom:18 把影像层钳在 18 级，
       矢量层放大到 mpp<0.52m/px（zoom>18.3）后影像比例比矢量粗 26%，离中心越远偏得
       越大（实测四角 56.7m）——用户实测「地块与底图对不上」。改用 maxNativeZoom：
       超出原生层级由 Leaflet 把 18 级瓦片放大渲染（略糊但对齐），比例始终跟随矢量。 */
    L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}', {
      subdomains: ['1', '2', '3', '4'], minZoom: 2, maxZoom: 22, minNativeZoom: 3, maxNativeZoom: 18
    }).addTo(mtnSat.map);
    mtnSat.map.on('click', function (e) {
      if (mtnSat.picking) mountainSatPlaceMarker(e.latlng);
    });
    return mtnSat.map;
  }

  function mountainSatSync() {
    if (!mtnSat.on || !mtnSat.map) return;
    var svgEl = $('tCanvas'), wrap = $('canvasWrap');
    var div = mtnSat.map.getContainer();
    if (!svgEl || !wrap || svgEl.hasAttribute('hidden') || !canvasView || !mountainSatGeoBase()) {
      div.style.display = 'none';
      return;
    }
    var ctm = svgEl.getScreenCTM && svgEl.getScreenCTM();
    var rect = wrap.getBoundingClientRect();
    if (!ctm || !rect.width || !rect.height) return;
    /* [v1306 满布] 用户实测「影像不满布制图区」：旧实现把影像层贴在 viewBox 的投影矩形上，
       viewBox 之外（meet 模式留白、平移缩放后 viewBox 未盖到的可视区）没有影像。
       现改为影像层恒铺满制图区可视面（canvasWrap 全幅），wrap 四角经 CTM 逆变换
       反算 SVG 用户坐标（viewBox 外仍线性有效，preserveAspectRatio 已含在 CTM 内）
       → 世界米（worldY = mountainFlip - svgY）→ 经纬度，以此定 Leaflet 中心与层级；
       矢量叠绘与影像走同一 CTM 正逆变换，任何视口仍像素级对齐。 */
    var inv = ctm.inverse();
    /* [v1312 对齐修复] getScreenCTM 的矩阵已包含 SVG 在视口中的原点（user 空间 → client 像素），
       逆变换必须直接喂 client 坐标。旧代码把 wrap 角点先减 srect.left/top 再逆变换＝把原点减了
       两次，四角 user 坐标整体偏移 (srect 原点 / 比例)＝(176.9m, 43.6m)（本机 1148×830 视口实测），
       影像中心被推偏——真链路探针 _probe_v1312_realflow.js 四角统一偏 182~524m。
       大田规划页（pp-satbase.js）走 canvas 相对坐标（ppCanvasToWorld），无此坑，故大田对得上。
       同文件 svgPointFromEvent(4053) 一直是直接喂 clientX/Y 的正确用法，交互定位从无此问题。 */
    var cornerLL = [[rect.left, rect.top], [rect.right, rect.top],
                    [rect.left, rect.bottom], [rect.right, rect.bottom]].map(function (pt) {
      var p = svgEl.createSVGPoint();
      p.x = pt[0]; p.y = pt[1];   /* client 坐标直入逆变换（见上 v1312 注释） */
      var u = p.matrixTransform(inv);
      return mountainSatLocalToLL(u.x, mountainFlip - u.y);
    });
    if (cornerLL.some(function (c) { return !c; })) { div.style.display = 'none'; return; }
    div.style.left = '0px';
    div.style.top = '0px';
    div.style.width = rect.width.toFixed(1) + 'px';
    div.style.height = rect.height.toFixed(1) + 'px';
    div.style.display = '';
    mtnSat.map.invalidateSize({ animate: false });
    /* wrap 四角经纬度取中心；东向跨度（米）/ 屏幕像素宽 = 米/像素 → Web Mercator 层级 */
    var geoNow = mountainSatGeoBase();
    if (!geoNow) { div.style.display = 'none'; return; }
    var lats = cornerLL.map(function (c) { return c.lat; });
    var lngs = cornerLL.map(function (c) { return c.lng; });
    var centerLat = (Math.max.apply(null, lats) + Math.min.apply(null, lats)) / 2;
    var centerLng = (Math.max.apply(null, lngs) + Math.min.apply(null, lngs)) / 2;
    var spanMeters = Math.abs(cornerLL[1].lng - cornerLL[0].lng) * geoNow.kx;
    var mpp = spanMeters / rect.width;
    if (!(mpp > 0)) { div.style.display = 'none'; return; }
    var zoom = Math.log2(156543.03392 * Math.cos(centerLat * Math.PI / 180) / mpp);
    mtnSat.map.setView([centerLat, centerLng], Math.max(2, Math.min(22, zoom)), { animate: false });   /* [v1306b] 钳制与图层 min/maxZoom 同口径 */
  }

  function mountainSatToggle() {
    var button = $('mtnSatToggle');
    if (mtnSat.on) {
      mtnSat.on = false;
      mountainSatPickCancel();
      if (mtnSat.map) mtnSat.map.getContainer().style.display = 'none';
      if (button) button.classList.remove('on');
      mountainStatus('已关闭卫星底图');
      return;
    }
    if (!window.L) { mountainStatus('Leaflet 地图库未加载，卫星底图不可用'); return; }
    if (!mountainSatGeoBase()) {
      mountainStatus('当前地块没有经纬度投影原点（需要「在线地图 → 回传地形模块」导入的地块），卫星底图无法自动对齐');
      return;
    }
    if (!mountainSatEnsure()) { mountainStatus('卫星底图初始化失败'); return; }
    mtnSat.on = true;
    if (button) button.classList.add('on');
    mountainSatSync();
    mountainStatus('卫星底图已开启：影像按地块经纬度自动对齐（在线高德影像）；「图上取水源」可在图上点选水源位置');
  }

  function mountainSatPickGuard() {
    if (!mtnSat.on || !mtnSat.map) { mountainStatus('请先开启「卫星底图」，再从图上取水源'); return false; }
    if (!mountainSatGeoBase()) { mountainStatus('当前地块没有经纬度投影原点，无法与卫星图对齐'); return false; }
    if (!state.mountain.site) { mountainStatus('请先点「当前地块设为园区」建立园区，再标记水源位置'); return false; }
    if (mountainCut || mountainPipe || mountainRoad || mountainVertexDrag || mountainMidInsert || mountainPipeNodeDrag) {
      mountainStatus('请先结束或取消当前绘制，再从图上取水源'); return false;
    }
    return true;
  }
  function mountainSatPlaceMarker(ll) {
    if (!mtnSat.map || !ll || !isFinite(ll.lat) || !isFinite(ll.lng)) return;
    mtnSat.pickLL = { lat: ll.lat, lng: ll.lng };
    if (!mtnSat.marker) {
      mtnSat.marker = L.marker([ll.lat, ll.lng], {
        draggable: true, keyboard: false,
        icon: L.divIcon({ className: 'mtn-sat-pin', iconSize: [26, 32], iconAnchor: [13, 30],
          html: '<svg viewBox="0 0 26 32" width="26" height="32"><path d="M13 1C7 1 2.5 5.6 2.5 11.4 2.5 19.6 13 30 13 30s10.5-10.4 10.5-18.6C23.5 5.6 19 1 13 1z" fill="#0e9f6e" stroke="#0b6e4e" stroke-width="1.2"/><circle cx="13" cy="11.4" r="4.2" fill="#fff"/></svg>' })
      }).addTo(mtnSat.map);
      mtnSat.marker.on('drag dragend', function () {
        var p = mtnSat.marker.getLatLng();
        mtnSat.pickLL = { lat: p.lat, lng: p.lng };
      });
    } else {
      mtnSat.marker.setLatLng([ll.lat, ll.lng]);
    }
    var removeButton = $('mtnSatRemove');
    if (removeButton) removeButton.hidden = false;
  }
  function mountainSatPickEnter() {
    if (mtnSat.picking) { mountainSatPickCancel(); return; }
    if (!mountainSatPickGuard()) return;
    mountainCancelDrawing('已取消未完成的绘制');
    mountainMode = 'select';
    ['mtnExcludeMode', 'mtnRoadMode', 'mtnSplitMode', 'mtnMergeMode', 'mtnBranchMode', 'mtnMainMode', 'mtnTrunkMode',
      'mtnDeletePipeMode', 'mtnInletMode', 'mtnSourceMode', 'mtnElevationMode', 'mtnPipeEditMode', 'mtnFittingsMode', 'mtnAddVertexMode'].forEach(function (id) {
      var b = $(id); if (b) b.classList.remove('on');
    });
    mtnSat.picking = true;
    mtnSat.pickLL = null;
    $('tCanvas').classList.add('mtn-satpick');
    mtnSat.map.getContainer().classList.add('mtn-satpick-on');
    var pin = state.mountain.sourcePin;
    if (pin && Array.isArray(pin.point)) {
      var w = mountainWorldPoint(pin.point);
      var ll = mountainSatLocalToLL(w[0], w[1]);
      if (ll) mountainSatPlaceMarker(ll);
    }
    var bar = $('mtnSatBar');
    if (bar) bar.hidden = false;
    drawCanvas();
    mountainStatus('在卫星图上点击水源位置（绿色标记可拖动微调），然后点「确认落图」；Esc 取消');
  }
  function mountainSatPickExit() {
    mtnSat.picking = false;
    $('tCanvas').classList.remove('mtn-satpick');
    if (mtnSat.map) mtnSat.map.getContainer().classList.remove('mtn-satpick-on');
    var bar = $('mtnSatBar');
    if (bar) bar.hidden = true;
    drawCanvas();
  }
  function mountainSatPickCancel(message) {
    if (!mtnSat.picking) return;
    mountainSatPickExit();
    mountainStatus(message || '已取消图上取水源；方案未改动');
  }
  function mountainSatPickConfirm() {
    if (!mtnSat.picking) return;
    if (!mtnSat.pickLL) { mountainStatus('请先在卫星图上点击水源位置'); return; }
    var world = mountainSatLLToLocal(mtnSat.pickLL.lat, mtnSat.pickLL.lng);
    if (!world) { mountainStatus('水源标记未保存：地块经纬度原点缺失'); return; }
    var source = mountainLocalPoint([world.x, world.y]);
    if (!Array.isArray(source) || !isFinite(source[0]) || !isFinite(source[1])) {
      mountainStatus('水源标记未保存：坐标换算失败'); return;
    }
    var ok = mountainSaveMutation('已从卫星图标记水源位置', function (m) {
      m.sourcePin = { point: [Math.round(source[0] * 100) / 100, Math.round(source[1] * 100) / 100], from: 'satellite-map' };
    });
    if (ok) {
      mountainSatPickExit();
      mountainStatus('水源位置已标记（画布绿针常显）：画总管从这里起笔即可；再次点「图上取水源」可微调或删除');
    }
  }
  function mountainSatPinRemove() {
    if (!mtnSat.picking) return;
    if (!state.mountain.sourcePin) { mountainSatPickCancel(); return; }
    var ok = mountainSaveMutation('已删除卫星图水源标记', function (m) { delete m.sourcePin; });
    if (ok) {
      if (mtnSat.marker && mtnSat.map) { mtnSat.map.removeLayer(mtnSat.marker); mtnSat.marker = null; }
      mtnSat.pickLL = null;
      var removeButton = $('mtnSatRemove');
      if (removeButton) removeButton.hidden = true;
      mountainSatPickExit();
      mountainStatus('水源标记已删除');
    }
  }
  window.addEventListener('resize', function () { if (mtnSat.on) mountainSatSync(); });

  function mountainClone(value) { return JSON.parse(JSON.stringify(value)); }
  function mountainAssetDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('浏览器不支持本地大文件存储')); return; }
      var req = indexedDB.open('runye-mountain-assets-v1', 1);
      req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains('basemaps')) req.result.createObjectStore('basemaps'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('底图存储打开失败')); };
    });
  }
  function mountainAssetWrite(id, blob) {
    return mountainAssetDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction('basemaps', 'readwrite'); tx.objectStore('basemaps').put(blob, id);
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = tx.onabort = function () { db.close(); reject(tx.error || new Error('底图文件保存失败')); };
    }); });
  }
  function mountainAssetDelete(id) {
    return mountainAssetDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction('basemaps', 'readwrite'); tx.objectStore('basemaps').delete(id);
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = tx.onabort = function () { db.close(); reject(tx.error || new Error('底图文件清理失败')); };
    }); });
  }
  function mountainAssetRead(id) {
    return mountainAssetDb().then(function (db) { return new Promise(function (resolve, reject) {
      var tx = db.transaction('basemaps', 'readonly'), req = tx.objectStore('basemaps').get(id);
      req.onsuccess = function () { db.close(); resolve(req.result || null); };
      req.onerror = function () { db.close(); reject(req.error || new Error('底图文件读取失败')); };
    }); });
  }
  function mountainSetImageBlob(blob, operation) {
    var nextUrl = URL.createObjectURL(blob);
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () {
        if (operation !== mountainImageOperation) { URL.revokeObjectURL(nextUrl); resolve(false); return; }
        if (mountainImageUrl) URL.revokeObjectURL(mountainImageUrl);
        mountainImageUrl = nextUrl;
        mountainImageSize = { width: image.naturalWidth, height: image.naturalHeight };
        resolve(true);
      };
      image.onerror = function () { URL.revokeObjectURL(nextUrl); reject(new Error('所选文件不是可读取的图片')); };
      image.src = nextUrl;
    });
  }
  function mountainRestoreImage() {
    var operation = ++mountainImageOperation;
    var bm = state.mountain && state.mountain.basemap;
    if (!bm || !bm.sourceId || bm.kind !== 'calibrated-image') {
      if ($('mtnBasemapCalibrate')) $('mtnBasemapCalibrate').disabled = true;
      return Promise.resolve();
    }
    return mountainAssetRead(bm.sourceId).then(function (blob) {
      if (operation !== mountainImageOperation) return;
      if (!blob) {
        if ($('mtnBasemapCalibrate')) $('mtnBasemapCalibrate').disabled = true;
        mountainStatus('底图校准数据已恢复，但本机图片文件缺失；请重新上传同一底图'); return;
      }
      return mountainSetImageBlob(blob, operation).then(function (restored) {
        if (!restored || operation !== mountainImageOperation) return;
        if ($('mtnBasemapCalibrate')) $('mtnBasemapCalibrate').disabled = false;
        if ($('mtnCalPreview')) $('mtnCalPreview').src = mountainImageUrl;
        drawCanvas();
      });
    }).catch(function (error) {
      if (operation !== mountainImageOperation) return;
      if ($('mtnBasemapCalibrate')) $('mtnBasemapCalibrate').disabled = true;
      mountainStatus('底图图片读取失败：' + error.message);
    });
  }
  /* [v1249] 按演示活动组给分区上「本组高亮 / 其余淡化」类。与 v1244 绘制态两阶段视觉同语言，
     不改 SVG 生成逻辑，只在重绘后干预类名，退出演示时全部清干净。 */
  function mountainApplyDemoZoneClasses() {
    var svg = $('tCanvas');
    if (!svg) return;
    var activeZones = MountainFlowDemo && MountainFlowDemo.activeZones ? MountainFlowDemo.activeZones() : null;
    svg.querySelectorAll('polygon[data-mtn-zone]').forEach(function (el) {
      el.classList.remove('t-mtn-flow-active', 't-mtn-flow-dim');
      if (!activeZones) return;
      if (activeZones.indexOf(el.getAttribute('data-mtn-zone')) >= 0) el.classList.add('t-mtn-flow-active');
      else el.classList.add('t-mtn-flow-dim');
    });
  }

  function mountainStatus(text) {
    var el = $('mtnStatus'); if (el) el.textContent = text;
  }
  /* [v1166] 拦截类提示不能只写 11px 状态栏小字——v1164「画多边形分区」被用户报
     「一点反应都没有」：没建园区/没选分区时按钮不进模式，唯一反馈是底部一行
     小字，根本注意不到。闪光状态栏 / 目标按钮，让用户看见下一步该点哪。 */
  function mountainFlashStatus() {
    var el = $('mtnStatus'); if (!el) return;
    el.classList.add('is-flash');
    setTimeout(function () { el.classList.remove('is-flash'); }, 2400);
  }
  function mountainFlashBtn(id) {
    var b = $(id); if (!b) return;
    if (b.scrollIntoView) { try { b.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { try { b.scrollIntoView(); } catch (e2) {} } }
    b.classList.add('is-flash');
    setTimeout(function () { b.classList.remove('is-flash'); }, 2400);
  }
  function mountainSyncFlowInputs() {
    mountainPendingInputs = { water: false, flow: false };
    var agronomy = state.mountain && state.mountain.operation && state.mountain.operation.agronomy || {};
    [['mtnTapeSpacing', 'tapeSpacingM'], ['mtnEmitterSpacing', 'emitterSpacingM'], ['mtnEmitterFlow', 'emitterFlowLh']].forEach(function (item) {
      var input = $(item[0]); if (input) input.value = typeof agronomy[item[1]] === 'number' && isFinite(agronomy[item[1]]) ? agronomy[item[1]] : '';
    });
    /* 导入方案可能只声明 C 口径的 emitterFlowLph（没有主程序口径的 emitterFlowLh），
       这里兜底回显，避免同一台面上的同一个物理量被当成「未填」。 */
    if ($('mtnEmitterFlow') && $('mtnEmitterFlow').value === ''
      && typeof agronomy.emitterFlowLph === 'number' && isFinite(agronomy.emitterFlowLph)) {
      $('mtnEmitterFlow').value = agronomy.emitterFlowLph;
    }
    var limits = state.mountain && state.mountain.operation && state.mountain.operation.designLimits || {};
    var speed = typeof limits.targetVelocity === 'number' && isFinite(limits.targetVelocity) ? limits.targetVelocity : limits.targetVelocityMps;
    if ($('mtnTargetVelocity')) $('mtnTargetVelocity').value = typeof speed === 'number' && isFinite(speed) ? speed : '';
    [['mtnSourcePressureHead', 'sourcePressureHeadM'], ['mtnOutletPressureHead', 'outletPressureHeadM'], ['mtnLocalLossAllowance', 'localLossAllowanceM']].forEach(function (item) {
      var input = $(item[0]); if (input) input.value = typeof limits[item[1]] === 'number' && isFinite(limits[item[1]]) ? limits[item[1]] : '';
    });
    if ($('mtnOutletPressureHead') && $('mtnOutletPressureHead').value === ''
      && typeof limits.requiredInletPressureM === 'number' && isFinite(limits.requiredInletPressureM)) {
      $('mtnOutletPressureHead').value = limits.requiredInletPressureM;
    }
    /* [v1156] C 的输入回填：只回填「显式存进方案」的值。zoneElevationMById / localLossMBySegmentId
       是派生的逐区逐段表，不回填成单值输入（否则用户会以为那是人工值）。 */
    [['mtnSdr', 'sdr'], ['mtnHazenC', 'hazenC'], ['mtnMaxVelocity', 'maxVelocityMps'], ['mtnSafetyFactor', 'safetyFactor']].forEach(function (item) {
      var input = $(item[0]); if (input) input.value = typeof limits[item[1]] === 'number' && isFinite(limits[item[1]]) ? limits[item[1]] : '';
    });
    /* [v1190 B] 自动分组上限回显（设备能力属性，随方案存档）。 */
    if ($('mtnHydraulicFlowCap')) $('mtnHydraulicFlowCap').value = typeof limits.groupFlowCapM3h === 'number' && isFinite(limits.groupFlowCapM3h) ? limits.groupFlowCapM3h : '';
    if ($('mtnAutoGroupCap')) $('mtnAutoGroupCap').value = typeof limits.groupFlowCapM3h === 'number' && isFinite(limits.groupFlowCapM3h) ? limits.groupFlowCapM3h : '';
    if ($('mtnPipeSeries')) $('mtnPipeSeries').value = Array.isArray(limits.pipeSeriesMm) && limits.pipeSeriesMm.length ? limits.pipeSeriesMm.join(',') : '';
    if ($('mtnPumpEff')) $('mtnPumpEff').value = typeof limits.pumpEfficiency === 'number' && isFinite(limits.pumpEfficiency) ? limits.pumpEfficiency : '';
    /* 逐段局部损失只回填单一值（所有段相同才回填）；各段不同时留空，让用户按统一值重填。 */
    if ($('mtnSegmentLocalLoss')) {
      var lossMap = limits.localLossMBySegmentId || {}, lossKeys = Object.keys(lossMap), lossValue = '';
      if (lossKeys.length && lossKeys.every(function (key) { return lossMap[key] === lossMap[lossKeys[0]]; })) {
        lossValue = typeof lossMap[lossKeys[0]] === 'number' && isFinite(lossMap[lossKeys[0]]) ? lossMap[lossKeys[0]] : '';
      }
      $('mtnSegmentLocalLoss').value = lossValue;
    }
    var agrC = state.mountain && state.mountain.operation && state.mountain.operation.agronomy || {};
    [[ 'mtnPlantDensity', 'plantingDensityPerM2'], ['mtnEmittersPerPlant', 'emittersPerPlant']].forEach(function (item) {
      var input = $(item[0]); if (input) input.value = typeof agrC[item[1]] === 'number' && isFinite(agrC[item[1]]) ? agrC[item[1]] : '';
    });
    /* 水源高程留空表示「取水源节点实测高程」，不把派生值写成人工值。 */
    if ($('mtnSourceElevation')) $('mtnSourceElevation').value = '';
    /* [v1180] 平地模式回显：未存过 flatMode 的老方案默认勾选（当前阶段按平地绘制）。 */
    if ($('mtnFlatMode')) $('mtnFlatMode').checked = limits.flatMode === true;
    if ($('mtnAgronomyConfirm')) $('mtnAgronomyConfirm').checked = agrC.confirmed === true;
    mountainSyncGroupInput();
  }
  /* ---------------- [v1188 ③汇聚结构画图引导] ----------------
     按汇聚树口径审查管网拓扑：水源 → 总管(trunk) → 主管(main) → 支管(branch) → 分区入口。
     纯派生读数：不写草稿、不抬修订；每次第③步摘要刷新时重算。
     err = 水力计算会拒的硬伤（悬空段 / 未标水源 / 分区未接支管）；
     warn = 局部接法提示；完整供水路径另用共享规则判定，不能以提示替代正式校核。 */
  function mountainTopologyReview(draft) {
    var network = (draft && draft.network) || {};
    var nodes = Array.isArray(network.nodes) ? network.nodes : [];
    var segments = Array.isArray(network.segments) ? network.segments : [];
    var inlets = Array.isArray(network.zoneInlets) ? network.zoneInlets : [];
    var zones = Array.isArray(draft && draft.zones) ? draft.zones : [];
    var devices = Array.isArray(draft && draft.devices) ? draft.devices : [];
    var KIND = { trunk: '总管', main: '主管', branch: '支管' };
    var nodeById = {};
    nodes.forEach(function (n) { if (n && typeof n.id === 'string') nodeById[n.id] = n; });
    var sourceNodeId = null;
    devices.forEach(function (d) {
      if (d && d.kind === 'reservoir' && typeof d.nodeId === 'string' && nodeById[d.nodeId]) sourceNodeId = d.nodeId;
    });
    var problems = [];
    var counts = { trunk: 0, main: 0, branch: 0 };
    var zoneRows = [];
    if (!segments.length) {
      zones.forEach(function (z) { if (z && typeof z.id === 'string') zoneRows.push({ zoneId: z.id, name: z.name || z.id, ok: false }); });
      return { sourceNodeId: sourceNodeId, counts: counts, zoneRows: zoneRows, errCount: 1, warnCount: 0,
        problems: [{ level: 'err', text: '还没有画管路：按 总管 → 主管 → 支管 顺序画，总管起点稍后标记水源' }] };
    }
    if (!sourceNodeId) problems.push({ level: 'err', text: '未标记水源：请在总管起点节点点「标记水源」' });
    var adj = {};
    nodes.forEach(function (n) { if (n && n.id) adj[n.id] = []; });
    segments.forEach(function (s) {
      if (!s || typeof s.fromNodeId !== 'string' || typeof s.toNodeId !== 'string') return;
      if (adj[s.fromNodeId]) adj[s.fromNodeId].push({ to: s.toNodeId, seg: s });
      if (adj[s.toNodeId]) adj[s.toNodeId].push({ to: s.fromNodeId, seg: s });
    });
    /* 水源 BFS：不可达段 = 悬空段（水力计算会拒） */
    var seen = {}, segOk = {};
    if (sourceNodeId) {
      seen[sourceNodeId] = true;
      var queue = [sourceNodeId];
      while (queue.length) {
        var cur = queue.shift();
        (adj[cur] || []).forEach(function (edge) {
          segOk[edge.seg.id] = true;
          if (!seen[edge.to]) { seen[edge.to] = true; queue.push(edge.to); }
        });
      }
    }
    segments.forEach(function (s) {
      if (!s) return;
      counts[s.kind] = (counts[s.kind] || 0) + 1;
      if (!segOk[s.id]) problems.push({ level: 'err', text: '「' + (KIND[s.kind] || s.kind) + '」段 ' + String(s.id).slice(-6) + ' 未连通到水源（悬空段，水力计算会拒绝）' });
    });
    /* 分级检查（只对可达段）：看该段起点（上游端）还挂着哪些种类的段 */
    function upstreamKinds(segId, nodeId) {
      var kinds = [];
      (adj[nodeId] || []).forEach(function (edge) { if (edge.seg.id !== segId) kinds.push(edge.seg.kind); });
      return kinds;
    }
    segments.forEach(function (s) {
      if (!s || !segOk[s.id]) return;
      var ups = upstreamKinds(s.id, s.fromNodeId);
      var has = function (k) { return ups.indexOf(k) >= 0; };
      if (s.kind === 'main' && !has('trunk') && !has('main')) {
        problems.push({ level: has('branch') ? 'warn' : 'warn',
          text: '「主管」段 ' + String(s.id).slice(-6) + ' 未接入总管/主管' + (has('branch') ? '（接在支管下游，级联颠倒，建议重画）' : '（悬空起点，建议接入总管）') });
      } else if (s.kind === 'branch' && !has('main') && !has('branch')) {
        if (has('trunk') || s.fromNodeId === sourceNodeId) {
          problems.push({ level: 'warn', text: '「支管」段 ' + String(s.id).slice(-6) + ' 跳级接入（应经主管；完整路径检查未通过时不能水力校核）' });
        }
      }
    });
    /* 分区接入清单 */
    var inletByZone = {};
    inlets.forEach(function (i) { if (i && i.zoneId) inletByZone[i.zoneId] = i; });
    var segById = {};
    segments.forEach(function (s) { if (s && s.id) segById[s.id] = s; });
    zones.forEach(function (z) {
      if (!z || typeof z.id !== 'string') return;
      var inlet = inletByZone[z.id];
      if (!inlet) {
        problems.push({ level: 'err', text: '分区「' + (z.name || z.id) + '」还没有接支管（点「连接分区支管」后点该分区）' });
        zoneRows.push({ zoneId: z.id, name: z.name || z.id, ok: false });
        return;
      }
      var seg = segById[inlet.segmentId];
      var ok = !!(seg && seg.kind === 'branch');
      if (!ok) problems.push({ level: 'warn', text: '分区「' + (z.name || z.id) + '」接入的段不是支管（' + (seg ? (KIND[seg.kind] || seg.kind) : '段已删除') + '）' });
      zoneRows.push({ zoneId: z.id, name: z.name || z.id, ok: ok });
    });
    var errCount = problems.filter(function (p) { return p.level === 'err'; }).length;
    return { sourceNodeId: sourceNodeId, counts: counts, zoneRows: zoneRows,
      problems: problems, errCount: errCount, warnCount: problems.length - errCount };
  }
  /* ---------------- [v1164] 分步向导；[v1255] 逐区灌溉参数 UI 已精简为全局三项 ---------------- */
  var mountainStep = 1;
  var ZP_LABEL = { drip: '滴灌' };
  function mountainStepSummary(step) {
    var boxId = step === 3 ? 'mtnStep3Summary' : 'mtnZoneParamSummary';
    var box = $(boxId); if (!box) return;
    var draft = state.mountain || {}, op = draft.operation || {};
    if (op.flowMode === 'outlets') {
      var flow = MountainF && MountainF.calculateOutlets(draft);
      var network = MountainNF && MountainNF.calculate(draft);
      box.textContent = '末端流量模式：' + (flow && flow.ok ? flow.outletFlows.length + ' 个末端 · 最大工况 ' + flow.designFlowM3h.toFixed(2) + ' m³/h' : '请在第③步点击「设置末端流量」，再点支管末端')
        + (step === 3 ? (network && network.ok ? ((network.supplyPathIssues || []).length ? ' · 待修正：' + network.supplyPathIssues.map(function (p) { return p.demandId + '：' + p.message; }).join('；') : ' · 水路已连通，可进入水力计算') : ' · 待检查：' + (network && network.error || '未画管网')) : '');
      if (flow && flow.ok) box.textContent += '\n' + (draft.network.outletDemands || []).map(function (d, i) {
        return '末端' + (i + 1) + '：' + d.flowM3h + ' m³/h · 需 ' + d.requiredInletPressureM + ' m · ' + (d.groupId ? '轮灌组 ' + d.groupId : '独立轮灌');
      }).join('\n');
      return;
    }
    if (step === 3) {
      /* [v1188 ③] 升级为汇聚结构审查：拓扑审查为主（画图引导只管拓扑——
         悬空/跳级/分区接入逐条点名），流量连通检查（MountainNF）作附加行如实显示——
         旧文案把「设计输入缺」（design-inputs-missing，分区流量参数没填）误报成
         「水路未连通」，用户在画图步骤被误导去修水路，实际该去填参数。 */
      var review = mountainTopologyReview(draft);
      var net = MountainNF && typeof MountainNF.calculate === 'function' ? MountainNF.calculate(draft) : null;
      if (net && net.ok) (net.supplyPathIssues || []).forEach(function (p) {
        review.problems.push({ level: 'err', text: p.demandId + '：' + p.message }); review.errCount++;
      });
      var segTotal = review.counts.trunk + review.counts.main + review.counts.branch;
      if (!segTotal) { box.textContent = review.problems[0] ? review.problems[0].text : '水路状态待检查'; return; }
      var okZones = review.zoneRows.filter(function (r) { return r.ok; }).length;
      var html = '汇聚 ' + (review.sourceNodeId ? '✓ 水源' : '✗ 未标水源')
        + ' · 总管 ' + review.counts.trunk + ' 段 · 主管 ' + review.counts.main + ' 段 · 支管 ' + review.counts.branch + ' 段'
        + ' · 分区接入 ' + okZones + '/' + review.zoneRows.length;
      if (review.problems.length) {
        review.problems.forEach(function (p) {
          html += '<br><span style="color:' + (p.level === 'err' ? '#a31515' : '#8a6d00') + '">'
            + (p.level === 'err' ? '✗ ' : '△ ') + esc(p.text) + '</span>';
        });
      } else if (net && net.ok) {
        html += '<br><span style="color:#1d7a4f">✓ 汇聚结构完整（总管→主管→支管→分区），水路连通 · 设计流量 '
          + (net.designFlowM3h || 0).toFixed(2) + ' m³/h · 可进入第④步水力校核</span>';
      } else {
        html += '<br><span style="color:#8a6d00">△ 拓扑已完整，但流量检查未过：' + esc(String((net && net.error) || '未知'))
          + '（多为分区流量参数未填/轮灌组未配——去第②步补齐后即可水力校核）</span>';
      }
      box.innerHTML = html;
      return;
    }
    if ((draft.zones || []).some(function (z) { return op.zoneParams && op.zoneParams[z.id] && op.zoneParams[z.id].mode === 'sprinkler'; })) { box.textContent = '旧喷灌参数待重新确认：请填写滴灌参数并保存后计算'; return; }
    var flow = MountainF && MountainF.calculate(draft.zones || [], op.agronomy, op.groups, op.zoneParams, draft.site);
    /* [v1311] 流量未就绪提示：错误码映射为中文行动指引，未知码只显示「分区流量待计算」，不再暴露英文码 */
    if (!flow || !flow.ok) {
      var flowErrHint = ({ 'zones-missing':'请先在第①步划定分区', 'site-required':'请先建立地块园区', 'design-inputs-missing':'请先填写滴灌参数',
        'zone-params-missing':'还有分区参数未填全，请到第②步逐区补齐', 'invalid-zone':'分区几何无效，请回第①步检查', 'invalid-flow':'分区流量参数无效',
        'invalid-group':'轮灌组设置无效，请检查分组', 'invalid-group-zone':'轮灌组包含了无效分区', 'geometry-unavailable':'几何模块未就绪，请刷新页面',
        'irrigation-params-conflict':'灌溉参数不一致，请检查第②步', 'outlet-demands-missing':'流量来源未就绪，请检查第②步',
        'invalid-outlet-demand':'末端流量无效', 'reserved-group-id':'轮灌组编号无效', 'sprinkler-count-needs-review':'喷头数量待确认' })[flow && flow.error];
      box.textContent = flowErrHint ? '分区流量待计算：' + flowErrHint : '分区流量待计算'; return;
    }
    var byMode = {}, zoneFlow = Object.create(null);
    (flow.zoneFlows || []).forEach(function (z) { byMode[z.mode || 'drip'] = (byMode[z.mode || 'drip'] || 0) + 1; zoneFlow[z.zoneId] = z.flowM3h; });
    var bits = Object.keys(byMode).map(function (k) { return ZP_LABEL[k] + ' ' + byMode[k] + ' 区'; });
    box.innerHTML = bits.join(' · ') + ' · 最大轮灌组 ' + (flow.designFlowM3h || 0).toFixed(2) + ' m³/h';

  }
  function mountainGotoStep(step, quiet) {
    mountainStep = Number(step) || 1;
    var outletsMode = state.mountain && state.mountain.operation && state.mountain.operation.flowMode === 'outlets';
    if (mountainStep === 2) mountainRenderOutletFlows(false);
    if (mountainStep === 2 || mountainStep === 3) mountainStepSummary(mountainStep);
    var nav = $('mtnStepNav');
    if (nav) Array.prototype.forEach.call(nav.querySelectorAll('button[data-mtn-goto]'), function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-mtn-goto')) === mountainStep);
    });
    var cards = document.querySelectorAll('aside.t-side [data-mtn-step]');
    Array.prototype.forEach.call(cards, function (card) {
      var onStep = Number(card.getAttribute('data-mtn-step')) === mountainStep;
      /* [v1212] 第②步按流量来源分栏：按分区灌溉参数显示灌溉参数卡，按支管末端流量显示末端流量卡；
         流量来源/末端压头行（无 id 包裹层）两种来源都显示。 */
      if (onStep && (card.id === 'mtnZoneParamsCard' || card.id === 'mtnEstimateCard'))
        onStep = outletsMode ? card.id === 'mtnEstimateCard' : card.id === 'mtnZoneParamsCard';
      card.hidden = !onStep;
    });
    if (!quiet && mountainStep === 1) mountainStatus('第①步：在线地图回传地块 → 设为园区 → 用「折线分区」划区');
    if (!quiet && mountainStep === 2) mountainStatus(outletsMode
      ? '第②步：逐个填写支管末端流量并保存；末端压头、高差留空按 0 暂估'
      : '第②步：填滴灌参数（三项全局），保存并计算分区流量');
    if (!quiet && mountainStep === 3) mountainStatus('第③步：在画布上方工具轨画总管/主管/支管，接好分区与水路');
    if (!quiet && mountainStep === 4) mountainStatus('第④步：点「水力计算」出管径、水损、流量和扬程；缺什么会在结果里点名');
  }
  /* [v1255] 用户拍板「彻底精简」：逐区覆盖 UI（分区参数清单/批量复制/对象卡内嵌参数行）取消，
     灌溉参数只剩全局三项；保存时 zoneParams 清空（老草稿遗留的逐区覆盖一并抹平），
     流量一律 = 分区面积 ÷ 滴带距 ÷ 滴头距 × 滴头流量。 */
  function mountainZoneParamsFromUI() {
    var globals = {};
    [['mtnTapeSpacing','tapeSpacingM'],['mtnEmitterSpacing','emitterSpacingM'],['mtnEmitterFlow','emitterFlowLh']].forEach(function (pair) {
      var input = $(pair[0]), raw = input && input.value.trim();
      globals[pair[1]] = raw && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : NaN;
    });
    if (!Number.isFinite(globals.tapeSpacingM) || !Number.isFinite(globals.emitterSpacingM) || !Number.isFinite(globals.emitterFlowLh))
      return { ok: false, error: '滴灌默认间距与流量须为正数' };
    var zones = state.mountain && state.mountain.zones || [], groups = state.mountain && state.mountain.operation && state.mountain.operation.groups || [];
    var check = MountainF && MountainF.calculate(zones, globals, groups, {}, state.mountain.site);
    if (!check || !check.ok) return { ok: false, error: check && check.error || '流量模块不可用' };
    return { ok: true, agronomy: globals, zoneParams: {}, flow: check };
  }
  function mountainSyncGroupInput() {
    var input = $('mtnGroupId'), button = $('mtnGroupApply');
    var direct = state.mountain && state.mountain.operation && state.mountain.operation.flowMode === 'outlets';
    if ($('mtnDemandMode')) $('mtnDemandMode').value = direct ? 'outlets' : 'zones';
    ['mtnAgronomyConfirm', 'mtnPlantDensity', 'mtnEmittersPerPlant'].forEach(function (id) {
      var control = $(id), row = control && control.closest && control.closest('.t-sprow');
      if (row) row.hidden = !!direct;
    });
    if ($('mtnStepNav')) {
      var areaStep = $('mtnStepNav').querySelector('[data-mtn-goto="2"]');
      if (areaStep) { areaStep.disabled = false; areaStep.title = direct ? '填写支管末端流量' : '填写滴灌参数'; }
    }
    if ($('mtnInletMode')) {
      if (window.RyIcons) window.RyIcons.setLabel($('mtnInletMode'), direct ? '设置末端流量' : '连接分区支管');
      else $('mtnInletMode').textContent = direct ? '设置末端流量' : '连接分区支管';
    }
    /* 水力结果的「是否过期」是方案的派生读数：右键/撤销/保存都会进这里，统一在此刷新，
       避免方案改了 revision 而面板还挂着上一次的「已校核」。 */
    mountainHydraulicSummaryRefresh();
    if (!input) return;
    if (mountainStep === 2) mountainStepSummary(2);
    if (mountainStep === 3) mountainStepSummary(3);
    var draft = state.mountain || {}, zoneId = draft.selectedZoneId;
    var selected = Array.isArray(draft.zones) && draft.zones.some(function (zone) { return zone.id === zoneId; });
    var groups = draft.operation && Array.isArray(draft.operation.groups) ? draft.operation.groups : [];
    var group = selected && groups.find(function (item) { return item && Array.isArray(item.zoneIds) && item.zoneIds.indexOf(zoneId) >= 0; });
    input.value = group ? group.id : '';
    input.disabled = !selected;
    if (button) button.disabled = !selected;
  }
  /* ---------------- [v1156] 管网水力校核（工作包 C） ----------------
     C 是纯计算模块（terrain/mountain-network-hydraulics.js），只认 runye-mountain-plan/v0.1，
     输入分两块：operation.agronomy（种植/滴头）与 operation.designLimits（管系列/水力参数/高程/局部损失）。
     本段只做三件事：① 把界面读数装成这两块输入（不猜数、空=未填）② 保存进草稿并调 analyze
     ③ 如实展示 status / missingInputs / errors / requiredHeadM。**缺项时绝不写「已校核」。** */
  var MOUNTAIN_HYDRAULIC_STATUS_CN = {
    'hydraulics-verified': '水力已校核',
    'network-valid': '拓扑连通 · 水力未校核',
    'unverified': '未完成校核',
    'stale': '结果与当前方案修订不一致'
  };
  var MOUNTAIN_HYDRAULIC_PENDING_TEXT = '水力待校核 · 滴头流量沿用上方「分区流量」，分区需压头沿用「分区所需压头」';
  function mountainHydraulicStatusText(status) {
    return MOUNTAIN_HYDRAULIC_STATUS_CN[status] || ('未知状态 ' + status);
  }
  function mountainShortList(items, limit) {
    var all = Array.isArray(items) ? items : [];
    if (!all.length) return '无';
    var head = all.slice(0, limit).join('、');
    return all.length > limit ? head + ' 等 ' + all.length + ' 项' : head;
  }
  function mountainFixed(value, digits) {
    return typeof value === 'number' && isFinite(value) ? value.toFixed(digits) : '—';
  }
  /* 空串 = 未填（null），非法文本 = NaN。绝不用 0 顶替未填：0 在 C 里有明确工程含义
     （局部损失 0 = 该段确无局部损失），把「没填」读成「确无」就是把缺项洗成已校核。 */
  function mountainInputNumber(id) {
    var input = $(id); if (!input) return null;
    if (input.validity && input.validity.badInput) return NaN;
    var raw = String(input.value == null ? '' : input.value).trim();
    if (!raw) return null;
    var value = Number(raw);
    return isFinite(value) ? value : NaN;
  }
  function mountainInputSeries() {
    var input = $('mtnPipeSeries'); if (!input) return null;
    var raw = String(input.value == null ? '' : input.value).replace(/[，、;；\s]+/g, ',');
    if (!raw.replace(/,/g, '')) return null;
    var series = [], bad = '';
    raw.split(',').forEach(function (token) {
      if (!token) return;
      var value = Number(token);
      if (!isFinite(value) || value <= 0) { if (!bad) bad = token; return; }
      if (series.indexOf(value) < 0) series.push(value);
    });
    if (bad || !series.length) return { error: '外径系列只能填正的毫米数值（逗号分隔），"' + (bad || '—') + '" 不合法' };
    series.sort(function (a, b) { return a - b; });
    return { series: series };
  }
  function mountainOutletRows(draft) {
    var net = draft && draft.network || {}, segments = net.segments || [], nodes = net.nodes || [], devices = draft && draft.devices || [];
    var sources = devices.filter(function (d) { return d.kind === 'reservoir'; }).map(function (d) { return d.nodeId; });
    var rows = [], branchIndex = 0;
    segments.forEach(function (segment) {
      if (segment.kind !== 'branch') return;
      branchIndex++;
      var ends = [segment.fromNodeId, segment.toNodeId].filter(function (id) {
        return sources.indexOf(id) < 0 && nodes.some(function (n) { return n.id === id; }) && segments.filter(function (s) { return s.fromNodeId === id || s.toNodeId === id; }).length === 1;
      });
      ends.forEach(function (id, index) {
        var demand = (net.outletDemands || []).find(function (d) { return devices.some(function (v) { return v.id === d.valveDeviceId && v.nodeId === id; }); });
        rows.push({ nodeId: id, segmentId: segment.id, label: '支管' + branchIndex + (ends.length > 1 ? '·端' + (index+1) : '') ,
          flow: demand && demand.flowM3h, group: demand && demand.groupId || '', pressure: demand && demand.requiredInletPressureM,
          pressureAssumed: !demand || demand.pressureAssumedForEstimate === true });
      });
    });
    return rows;
  }
  function mountainOutletSignature() {
    var draft = state.mountain || {};
    return JSON.stringify([draft.projectId, draft.boundPlotId, mountainOutletRows(draft)]);
  }
  function mountainRenderOutletFlows(force) {
    var box = $('mtnOutletFlowList'), status = $('mtnOutletFlowStatus'); if (!box) return;
    var sig = mountainOutletSignature();
    if (!force && box.getAttribute('data-outlet-dirty') === 'true') {
      if (box.getAttribute('data-outlet-signature') !== sig && status) status.textContent = '管路或已保存流量已变化；未保存输入仍保留，请重新载入后核对，避免覆盖新数据';
      return;
    }
    if (!force && box.getAttribute('data-outlet-signature') === sig) return;
    var rows = mountainOutletRows(state.mountain);
    box.setAttribute('data-outlet-signature', sig); box.removeAttribute('data-outlet-dirty');
    box.innerHTML = rows.length ? rows.map(function (r, i) {
      return '<div class="t-outlet-flow-row" data-outlet-node="' + esc(r.nodeId) + '"><b>' + esc(r.label) + '</b> <button type="button" data-outlet-locate="' + esc(r.nodeId) + '">在图上定位</button>'
        + '<div class="t-sprow"><label for="mtnOutletFlow' + i + '">末端流量</label><input id="mtnOutletFlow' + i + '" data-outlet-flow type="number" min="0" step="any" placeholder="必填" value="' + (r.flow == null ? '' : esc(r.flow)) + '"><span>m³/h</span></div>'
        + '<div class="t-sprow"><label for="mtnOutletGroup' + i + '">轮灌组</label><input id="mtnOutletGroup' + i + '" data-outlet-group type="text" placeholder="留空同时开" value="' + esc(r.group) + '"></div></div>';
    }).join('') : '<div class="t-hintbox">还没有可填写的支管末端。点击顶部“画支管”，画好后这里自动出现流量输入框。</div>';
    if (status) status.textContent = rows.length ? rows.length + '个末端 · 已填' + rows.filter(function (r) { return r.flow > 0; }).length + '个；图上支管编号与此处一致' : '';
  }
  function mountainSaveOutletFlows() {
    var box = $('mtnOutletFlowList'), status = $('mtnOutletFlowStatus'); if (!box || !status) return false;
    function fail(message) { status.textContent = message; mountainStatus(message); return false; }
    if (mountainInspect && mountainInspect.dirty) return fail('所选对象还有未保存修改，请先保存或取消');
    if (box.getAttribute('data-outlet-signature') !== mountainOutletSignature()) return fail('管路或已保存流量已变化，请点击“重新载入已保存流量”后核对');
    var rows = mountainOutletRows(state.mountain), values = [];
    if (!rows.length) return fail('请先绘制支管，形成用水末端');
    var valid = true;
    rows.forEach(function (r) {
      var row = Array.prototype.find.call(box.querySelectorAll('[data-outlet-node]'), function (el) { return el.getAttribute('data-outlet-node') === r.nodeId; });
      var input = row && row.querySelector('[data-outlet-flow]'), group = row && row.querySelector('[data-outlet-group]');
      if (!input || input.validity && input.validity.badInput || !input.value.trim() || !Number.isFinite(Number(input.value)) || Number(input.value) <= 0) { valid = false; if (input) input.focus(); return; }
      values.push({ row: r, flow: Number(input.value), group: group ? group.value.trim() : '' });
    });
    if (!valid) return fail('请为每个支管末端填写大于0的流量，单位 m³/h；本次未保存');
    var switched = MountainN.switchFlowMode(state.mountain, 'outlets');
    if (!switched.ok) return fail('流量方式未切换：' + switched.error);
    var draft = switched.draft;
    for (var i = 0; i < values.length; i++) {
      var v = values[i], updated = MountainN.setOutletDemand(draft, v.row.segmentId, v.row.nodeId, {
        flowM3h: v.flow, groupId: v.group || '默认同时运行', requiredInletPressureM: v.row.pressure == null ? 0 : v.row.pressure,
        pressureAssumedForEstimate: v.row.pressureAssumed
      });
      if (!updated.ok) return fail('支管流量未保存：' + updated.error);
      draft = updated.draft;
    }
    var saved = mountainSaveMutation('支管末端流量已保存，可直接初估', function (m) { m.network = draft.network; m.operation = draft.operation; m.devices = draft.devices; });
    if (!saved) return false;
    mountainRenderOutletFlows(true); status.textContent = '已保存' + values.length + '个末端流量 · 未分组末端按同时运行初估';
    return true;
  }
  function mountainQuickEstimate() {
    var box = $('mtnEstimateSummary'); if (!box) return;
    var zonesMode = state.mountain && state.mountain.operation && state.mountain.operation.flowMode !== 'outlets';
    var pending = zonesMode ? mountainPendingInputs.flow : $('mtnOutletFlowList') && $('mtnOutletFlowList').getAttribute('data-outlet-dirty') === 'true';
    if (pending || mountainInspect && mountainInspect.dirty) { box.removeAttribute('data-estimate-plan'); box.textContent = zonesMode ? '先保存分区滴灌参数，再进行计算' : '先保存支管末端流量，再进行初估'; return; }
    var pressure = mountainInputNumber('mtnEstimatePressure'), rise = mountainInputNumber('mtnEstimateRise');
    if (Number.isNaN(pressure) || Number.isNaN(rise) || pressure !== null && pressure < 0) { box.textContent = '计算未执行：压头须为非负数，高差须为有效数字'; return; }
    var result = MountainHL && MountainHL.estimate(state.mountain, { outletPressureHeadM: pressure, unmeasuredElevationRiseM: rise });
    if (!result || !result.ok) {
      var errors = { 'site-required':'请先建立真实地块园区', 'outlet-mode-required':'流量来源未就绪，请检查第②步设置',
        'outlet-flow-required':'请填写支管末端流量', 'branch-flow-missing':'还有支管末端未填写流量，请逐个补齐', 'network-disconnected':'管路未全部连通水源', 'source-required':'请标记唯一水源',
        'supply-path-invalid':'请检查总管、主管、支管的供水顺序', 'source-missing':'请先标记水源',
        'inlets-missing':'请先在第③步为分区接入管网（分区入口）', 'zones-missing':'请先在第①步划定分区',
        'design-inputs-missing':'请先在第②步填写滴灌参数（滴带距、滴头距、滴头流量）', 'zone-params-missing':'还有分区的滴灌参数未填全，请到第②步逐区补齐',
        'invalid-zone':'分区几何无效，请回第①步检查分区', 'invalid-flow':'分区流量计算结果无效，请检查分区参数',
        'invalid-group':'轮灌组设置无效，请检查分组', 'invalid-group-zone':'轮灌组包含了无效分区，请检查分组',
        'drip-parameters-required':'旧喷灌参数已停用，请到第②步确认滴灌参数并保存', 'geometry-unavailable':'几何模块未就绪，请刷新页面' };
      box.textContent = '计算未完成：' + (errors[result && result.error] || result && result.error || '计算模块未就绪');
      box.removeAttribute('data-estimate-plan'); return;
    }
    box.setAttribute('data-estimate-plan', JSON.stringify([state.mountain.projectId, state.mountain.boundPlotId, state.mountain.revision]));
    /* [v1221 初估结果列表化] 内部段 ID（pipe-xxx）与工况 ID（group:…/outlet-…）对用户无意义：
       改「文字+列表」——每类管段顺序编号（总管1/主管1/支管1），行尾「图上定位」按钮
       （data-est-locate → mountainFocusObject('pipe', …)）；原始 ID 只进定位按钮，不进正文。 */
    var names = { trunk:'总管', main:'主管', branch:'支管' };
    var html = '<b>计算结果 · 初步预估（非正式水力校核）</b><br>水泵所需流量（最大同时供水） ' + result.designFlowM3h.toFixed(2)
      + ' m³/h · 水泵所需扬程 ' + result.requiredHeadM.toFixed(2) + ' m（未扣已有供水压头）';
    var kindSeq = {};
    var pipeItems = result.sizing.pipePicks.map(function (p) {
      var seg = state.mountain.network.segments.find(function (s) { return s.id === p.segmentId; });
      var kind = names[seg && seg.kind] || (seg && seg.kind) || '管段';
      kindSeq[kind] = (kindSeq[kind] || 0) + 1;
      var detail = p.status === 'no-demand' ? '无需求，未选管径'
        : 'Q ' + p.peakFlowM3h.toFixed(2) + ' m³/h · 外径 Ø' + p.outerDiameterMm + ' mm · 流速 ' + p.velocityMps.toFixed(2) + ' m/s';
      var locate = seg ? ' <button type="button" class="t-est-locate" data-est-locate="' + esc(p.segmentId) + '">图上定位</button>' : '';
      return '<li><b>' + esc(kind) + kindSeq[kind] + '</b>：' + detail + locate + '</li>';
    });
    html += '<div class="t-est-head">管径初估</div><ul class="t-est-list">' + pipeItems.join('') + '</ul>';
    var workItems = result.paths.map(function (p, i) {
      var g = String(p.groupId || '');
      var groupLabel = g.indexOf('group:') === 0 ? '轮灌组「' + esc(g.slice(6)) + '」' : g.indexOf('single:') === 0 ? '未分组末端单独运行' : esc(g);
      return '<li><b>工况' + (i + 1) + '</b> ' + groupLabel + '：沿程损失 ' + p.frictionLossM.toFixed(2) + ' m · 管件损失 ' + p.localLossM.toFixed(2) + ' m · 需求扬程 ' + p.requiredHeadM.toFixed(2) + ' m</li>';
    });
    html += '<div class="t-est-head">工况水损（每条线路，取最大需求扬程定为水泵扬程）</div><ul class="t-est-list">' + workItems.join('') + '</ul>';
    html += '<div class="t-est-head">选径参数</div>目标流速 ' + result.defaults.targetVelocityMps + '、最大流速 ' + result.defaults.maxVelocityMps + ' m/s；SDR ' + result.defaults.sdr + '；Hazen C ' + result.defaults.hazenC;
    html += '<div class="t-est-head">本次假设</div>' + result.assumptions.map(esc).join('；');
    box.innerHTML = html;
    mountainStatus(zonesMode ? '计算完成（按分区滴灌参数）；没有改写高程、管径或正式校核状态' : '计算完成（按支管末端流量）；没有改写高程、管径或正式校核状态');
  }
  function mountainPipeOptions(draft) {
    var limits = draft && draft.operation && draft.operation.designLimits || {};
    return { network: draft && draft.network, designLimits: Object.assign({}, limits, {
      targetVelocityMps: limits.targetVelocityMps != null ? limits.targetVelocityMps : limits.targetVelocity
    }) };
  }
  function mountainNodeElevation(node) {
    return node && node.elevationNeedsReview !== true && typeof node.elevationM === 'number' && isFinite(node.elevationM) ? node.elevationM : null;
  }
  function mountainHydraulicsNodeIndex(draft) {
    var network = (draft && draft.network) || {};
    var index = { nodeById: {}, valveById: {}, inletByZone: {}, reservoirs: [] };
    (Array.isArray(network.nodes) ? network.nodes : []).forEach(function (node) {
      if (node && typeof node.id === 'string') index.nodeById[node.id] = node;
    });
    (Array.isArray(draft && draft.devices) ? draft.devices : []).forEach(function (device) {
      if (!device) return;
      if (device.kind === 'valve') index.valveById[device.id] = device;
      else if (device.kind === 'reservoir') index.reservoirs.push(device);
    });
    (draft && draft.operation && draft.operation.flowMode === 'outlets' ? (network.outletDemands || []).map(function (d) { return { zoneId: d.id, valveDeviceId: d.valveDeviceId }; }) : (Array.isArray(network.zoneInlets) ? network.zoneInlets : [])).forEach(function (inlet) {
      if (inlet && typeof inlet.zoneId === 'string') index.inletByZone[inlet.zoneId] = inlet;
    });
    return index;
  }
  /* 高程只取**记录在案**的值，两条合法来源：节点实测（elevationM，高程工具写入，优先）
     与方案里已作者化的 zoneElevationMById/sourceElevationM（导入的方案可能自带）。
     两者都没有 = null = 缺项，由 C 点名报出，绝不拿 0 顶替。 */
  function mountainHydraulicsElevations(draft) {
    var index = mountainHydraulicsNodeIndex(draft);
    var authored = (draft && draft.operation && draft.operation.designLimits) || {};
    var evidence = authored.flatMode === true ? authored.elevationBeforeFlat || {} : authored;
    var authoredZones = evidence.zoneElevationMById || {};
    function authoredNumber(value) { return typeof value === 'number' && isFinite(value) ? value : null; }
    var sourceNode = index.reservoirs.length === 1 ? index.nodeById[index.reservoirs[0].nodeId] : null;
    var nodeSourceZ = mountainNodeElevation(sourceNode);
    var zoneElev = {};
    (draft && draft.operation && draft.operation.flowMode === 'outlets' ? draft.network.outletDemands || [] : (Array.isArray(draft && draft.zones) ? draft.zones : [])).forEach(function (zone) {
      if (!zone || typeof zone.id !== 'string') return;
      var inlet = index.inletByZone[zone.id];
      var valve = inlet && index.valveById[inlet.valveDeviceId];
      var valveNode = valve && index.nodeById[valve.nodeId];
      var nodeZ = mountainNodeElevation(valveNode);
      var authoredZ = authoredNumber(authoredZones[zone.id]);
      zoneElev[zone.id] = valveNode && valveNode.elevationNeedsReview === true ? null : nodeZ !== null ? nodeZ : authoredZ;
    });
    return { sourceElevationM: sourceNode && sourceNode.elevationNeedsReview === true ? null : nodeSourceZ !== null ? nodeSourceZ : authoredNumber(evidence.sourceElevationM),
      zoneElevationMById: zoneElev, reservoirCount: index.reservoirs.length };
  }
  /* 读数 → { agronomy, designLimits }。未填的键直接不写（C 按 missing 报），
     写了但非法的键报错并中止（不静默丢掉用户的输入）。 */
  function mountainHydraulicsInputsFromUI() {
    if (!state.mountain) return { ok: false, error: '草稿未初始化' };
    var series = mountainInputSeries();
    if (series && series.error) return { ok: false, error: series.error };
    var fields = [
      ['SDR', 'mtnSdr', 'sdr'], ['Hazen C', 'mtnHazenC', 'hazenC'], ['最大流速', 'mtnMaxVelocity', 'maxVelocityMps'],
      ['安全系数', 'mtnSafetyFactor', 'safetyFactor'], ['逐段局部损失', 'mtnSegmentLocalLoss', 'segmentLocalLossM'],
      ['水源高程', 'mtnSourceElevation', 'sourceElevationMInput'], ['轮灌流量上限', 'mtnHydraulicFlowCap', 'groupFlowCapM3h'], ['泵组效率', 'mtnPumpEff', 'pumpEfficiency']
    ];
    var read = {};
    for (var i = 0; i < fields.length; i++) {
      var value = mountainInputNumber(fields[i][1]);
      if (value !== null && isNaN(value)) return { ok: false, error: fields[i][0] + ' 只能填数字（留空 = 未填）' };
      if (value !== null && value < 0 && fields[i][2] !== 'sourceElevationMInput') return { ok: false, error: fields[i][0] + ' 不能为负' };
      read[fields[i][2]] = value;
    }
    var agronomy = {};
    var confirmed = !!($('mtnAgronomyConfirm') && $('mtnAgronomyConfirm').checked);
    agronomy.confirmed = confirmed;
    var density = mountainInputNumber('mtnPlantDensity'), emitters = mountainInputNumber('mtnEmittersPerPlant');
    var emitterFlow = mountainInputNumber('mtnEmitterFlow'), targetV = mountainInputNumber('mtnTargetVelocity');
    var outletPressure = mountainInputNumber('mtnOutletPressureHead');
    var picks = [['种植密度', density], ['每株滴头数', emitters], ['滴头流量', emitterFlow], ['目标流速', targetV], ['分区所需压头', outletPressure]];
    for (var p = 0; p < picks.length; p++) {
      if (isNaN(picks[p][1])) return { ok: false, error: picks[p][0] + ' 只能填数字（留空 = 未填）' };
      if (picks[p][1] !== null && picks[p][1] < 0) return { ok: false, error: picks[p][0] + ' 不能为负' };
    }
    if (density !== null) agronomy.plantingDensityPerM2 = density;
    if (emitters !== null) agronomy.emittersPerPlant = emitters;
    if (emitterFlow !== null) agronomy.emitterFlowLph = emitterFlow;
    var elevations = mountainHydraulicsElevations(state.mountain);
    /* [v1180 平地模式] 高程未接入阶段的显式口径：勾选 = 全园按 0 m 平地算扬程，
       水源/分区高程一律以 0 提交并随方案存档 flatMode 标记（用户显式选择，不是系统拿 0 偷顶替）；
       手填的水源高程仍优先。取消勾选 = 回到「没录高程 = 缺项」的严格口径。 */
    var flatMode = !!($('mtnFlatMode') && $('mtnFlatMode').checked);
    var sourceZ, zoneElevById;
    if (flatMode) {
      sourceZ = read.sourceElevationMInput !== null ? read.sourceElevationMInput : 0;
      zoneElevById = {};
      Object.keys(elevations.zoneElevationMById || {}).forEach(function (id) { zoneElevById[id] = sourceZ; });
    } else {
      sourceZ = read.sourceElevationMInput !== null ? read.sourceElevationMInput : elevations.sourceElevationM;
      zoneElevById = elevations.zoneElevationMById;
    }
    var network = (state.mountain.network) || {};
    var segLossMap = {};
    var fittingsAuto = false;
    if (read.segmentLocalLossM !== null) {
      /* 人工值保留覆盖：逐段局部损失输入非空时全段生效（v1192 G 口径不变） */
      (Array.isArray(network.segments) ? network.segments : []).forEach(function (segment) {
        if (segment && typeof segment.id === 'string') segLossMap[segment.id] = read.segmentLocalLossM;
      });
    } else if (Array.isArray(network.segments)) {
      /* [v1192 G] 管件自动局部损失：人工值留空时——没挂管件的段填 0（= 该段确无）；
         挂了管件的段不填，由 mountain-network-hydraulics 在校核时按 Σζ·v²/2g 自动算
         （流速与摩擦损失同源：design.pipes 的 applied.velocityMps，避免两套口径打架）。
         引擎不可用/流速不可算时宁可如实缺项，不编数。 */
      fittingsAuto = true;
      network.segments.forEach(function (segment) {
        if (!segment || typeof segment.id !== 'string') return;
        if (!(Array.isArray(segment.fittings) && segment.fittings.length > 0)) segLossMap[segment.id] = 0;
      });
    }
    if (read.safetyFactor !== null && read.safetyFactor < 1) return { ok: false, error: '安全系数不能小于 1' };
    var availableHead = mountainInputNumber('mtnSourcePressureHead');
    if (availableHead !== null && (!isFinite(availableHead) || availableHead < 0)) return { ok: false, error: '已有供水压头须为非负数' };
    if (read.groupFlowCapM3h !== null && read.groupFlowCapM3h <= 0) return { ok: false, error: '轮灌流量上限须为正数，留空表示未限制' };
    if (read.pumpEfficiency !== null && (!(read.pumpEfficiency > 0) || read.pumpEfficiency > 1)) return { ok: false, error: '泵组效率须大于 0 且不超过 1' };
    var limits = {
      pumpEfficiency: read.pumpEfficiency,
      groupFlowCapM3h: read.groupFlowCapM3h,
      sourcePressureHeadM: availableHead,
      targetVelocity: targetV,
      pipeSeriesMm: series ? series.series : null,
      sdr: read.sdr, hazenC: read.hazenC,
      targetVelocityMps: targetV, maxVelocityMps: read.maxVelocityMps,
      requiredInletPressureM: outletPressure,
      safetyFactor: read.safetyFactor,
      sourceElevationM: sourceZ,
      zoneElevationMById: zoneElevById,
      flatMode: flatMode,
      elevationBeforeFlat: flatMode ? { sourceElevationM: elevations.sourceElevationM,
        zoneElevationMById: elevations.zoneElevationMById } : null,
      localLossMBySegmentId: segLossMap,
      autoLocalLossWhenFittings: fittingsAuto
    };
    /* 种植密度保留供旧工程使用。当前方案的水力流量复用第②步的全局灌溉参数，
       两套参数同时存在时提示核对来源，不另算一套分区流量。 */
    var warnings = [];
    var opAgronomy = (state.mountain.operation && state.mountain.operation.agronomy) || {};
    var tape = opAgronomy.tapeSpacingM, emitter = opAgronomy.emitterSpacingM;
    if (density !== null && emitters !== null && tape > 0 && emitter > 0) {
      var fromDensity = density * emitters, fromSpacing = 1 / tape / emitter;
      if (Math.abs(fromDensity - fromSpacing) > fromSpacing * 0.1) warnings.push(
        '保留的种植密度与间距折算值不一致（种植口径 ' + fromDensity.toFixed(3) + ' vs 间距口径 ' + fromSpacing.toFixed(3) + ' 个/m²）；当前水力校核采用第②步的分区灌溉参数');
    }
    if (elevations.reservoirCount !== 1) warnings.push(
      '方案里 reservoir 设备必须有且只有一个，当前 ' + elevations.reservoirCount + ' 个 ⇒ C 会报水源缺项');
    if (flatMode) warnings.push('平地模式开启：水源与分区按相同高程计算，高差为 0；接入真实高程后请取消勾选');
    /* [v1192 G] 管件自动局部损失口径提示 */
    if (fittingsAuto) warnings.push('逐段局部损失留空：挂管件的段按 Σζ·v²/2g 自动算（流速与摩擦损失同源），没挂管件的段按 0（=确无）计');
    return { ok: true, agronomy: agronomy, designLimits: limits, warnings: warnings };
  }
  function mountainHydraulicsPlan() {
    var assembly = window.RyMountainPlanAssembly;
    if (!assembly || typeof assembly.planReadiness !== 'function') return { ok: false, error: '方案组装模块未加载' };
    var plotId = (state.mountain && state.mountain.boundPlotId) || activeMountainPlotId || null;
    var ready = assembly.planReadiness(state.mountain, plotId);
    if (!ready || !ready.plan) return { ok: false, error: '方案组装失败（草稿不可转成 runye-mountain-plan/v0.1）' };
    return { ok: true, plan: ready.plan, blockers: ready.blockers || [] };
  }
  /* 结果 → 面板文字。requiredHeadM 为 null 一律写「未知」，绝不写 0。 */
  function mountainHydraulicsLines(result) {
    var lines = [];
    var missing = result.missingInputs || [], errors = result.errors || [];
    lines.push('水力校核：' + mountainHydraulicStatusText(result.status) + ' · 缺 ' + missing.length + ' 项 · 错误 ' + errors.length + ' 条'
      + ' · 依据修订 ' + (Number(result.designRevision) || 0));
    if (missing.length) lines.push('缺项：' + mountainShortList(missing, 6));
    if (errors.length) lines.push('错误：' + errors.map(function (e) {
      if (e && e.code === 'group-flow-exceeds-cap') return '轮灌组 ' + e.objectId + ' 流量 ' + mountainFixed(e.detail.flowM3h, 2) + ' 超过上限 ' + mountainFixed(e.detail.capM3h, 2) + ' m³/h';
      return (e && e.code || 'unknown') + '(' + (e && e.objectId != null ? e.objectId : '') + ')';
    }).slice(0, 6).join('、') + (errors.length > 6 ? ' 等 ' + errors.length + ' 条' : ''));
    var zones = result.demandMode === 'outlets' ? (result.outletRows || []).map(function (r) { return Object.assign({}, r, { zoneId: r.outletId }); }) : result.zoneRows || [];
    if (zones.length) lines.push((result.demandMode === 'outlets' ? '支管末端：' : '分区：') + zones.slice(0, 8).map(function (row) {
      return (row.zoneId || '—') + ' ' + mountainFixed(row.flowM3h, 3) + ' m³/h · 需 ' + (typeof row.requiredHeadM === 'number' && isFinite(row.requiredHeadM) ? mountainFixed(row.requiredHeadM, 2) + ' m' : '未知');
    }).join(' ｜ ') + (zones.length > 8 ? ' 等 ' + zones.length + ' 个分区' : ''));
    var segments = result.segmentRows || [];
    if (segments.length) lines.push('管段：' + segments.slice(0, 8).map(function (row) {
      return (row.segmentId || '—') + ' ' + (row.kind || '') + ' ' + mountainFixed(row.lengthM, 1) + ' m · '
        + mountainFixed(row.flowM3h, 3) + ' m³/h · Ø' + (row.appliedOuterDiameterMm == null ? '—' : row.appliedOuterDiameterMm)
        + (row.velocityMps == null ? '' : ' v=' + mountainFixed(row.velocityMps, 2)) + ' · 沿程 ' + mountainFixed(row.frictionLossM, 2)
        + ' m · 局部 ' + mountainFixed(row.localLossM, 2) + ' m · 合计 ' + mountainFixed(row.totalLossM, 2) + ' m';
    }).join(' ｜ ') + (segments.length > 8 ? ' 等 ' + segments.length + ' 段' : ''));
    lines.push('管长口径：两端高程齐全时按均匀坡度估算斜长；拆管插值延续原坡段依据，不冒充实测；其余段按平面长度，未测起伏不补算。');
    lines.push('中途高点：仅检查已登记的管路节点；未登记的沿线地形尚未校核。');
    var groups = result.groupRows || [];
    var highPointLines = [];
    groups.forEach(function (group) { (group.knownHighPoints || []).forEach(function (p) { highPointLines.push(String(group.groupId) + ' / ' + p.nodeId + (p.elevationSource === 'interpolated-from-endpoints' ? '（插值）' : '') + ' 剩余压头 ' + mountainFixed(p.remainingPressureHeadM, 2) + ' m'); }); });
    if (highPointLines.length) lines.push('已登记高点：' + highPointLines.slice(0, 6).join('；'));
    if (groups.length) lines.push('轮灌组：' + groups.slice(0, 6).map(function (row) {
      return (row.groupId || '—') + ' ' + mountainFixed(row.flowM3h, 3) + ' m³/h · 总需压头 '
        + mountainFixed(row.totalRequiredHeadM, 2) + ' m · 已有 ' + mountainFixed(row.availableSourceHeadM, 2) + ' m · 水泵补充 '
        + (typeof row.requiredHeadM === 'number' && isFinite(row.requiredHeadM) ? mountainFixed(row.requiredHeadM, 2) + ' m' : '未知');
    }).join(' ｜ '));
    /* [v1180] 平地模式在结果行显式标注，避免 0 m 高程被误读为实测值。 */
    var flatTag = (state.mountain && state.mountain.operation && state.mountain.operation.designLimits
      && state.mountain.operation.designLimits.flatMode === true) ? '（平地假设）' : '';
    lines.push('最不利需压头' + flatTag + '：' + (typeof result.requiredHeadM === 'number' && isFinite(result.requiredHeadM)
      ? mountainFixed(result.requiredHeadM, 2) + ' m' : '未知（缺输入或存在错误，不能以 0 计）'));
    return lines;
  }
  /* ---------------- [v1188 ④扬程→泵选型闭环] ----------------
     前提 = C 严格口径校核已 verified（requiredHeadM 有限）。
     展示各轮灌组实际工作点，电机按各组最大轴功率选档。
     最高扬程组仅作为摘要，不能代替其他组的流量与功率要求。
     轴功率 P = 2.725e-3·Q·H/η（与主页 runye-hydraulics-core 同式）；
     建议电机档 = RyDesignCore.motor（IEC 标准功率系列，与主页同口径）。
     未校核/修订过期/缺项绝不编数，只提示先重跑校核。 */
  function mountainHydraulicFormChanged() {
    return mountainPendingInputs.water || mountainActiveDemandFormChanged() || !!(typeof mountainInspect !== 'undefined' && mountainInspect && mountainInspect.dirty);
  }
  function mountainActiveDemandFormChanged() {
    var op = state.mountain && state.mountain.operation || {};
    return op.flowMode !== 'outlets' && mountainPendingInputs.flow;
  }
  function mountainTrackPendingInputs(event) {
    var target = event.target;
    if (!target) return;
    var flowIds = ['mtnTapeSpacing', 'mtnEmitterSpacing', 'mtnEmitterFlow'];
    var waterIds = ['mtnPipeSeries', 'mtnSdr', 'mtnHazenC', 'mtnMaxVelocity', 'mtnSafetyFactor', 'mtnSegmentLocalLoss',
      'mtnSourceElevation', 'mtnHydraulicFlowCap', 'mtnPlantDensity', 'mtnEmittersPerPlant', 'mtnTargetVelocity',
      'mtnSourcePressureHead', 'mtnOutletPressureHead', 'mtnLocalLossAllowance', 'mtnFlatMode', 'mtnAgronomyConfirm'];
    if (flowIds.indexOf(target.id) >= 0) mountainPendingInputs.flow = true;
    else if (waterIds.indexOf(target.id) >= 0) mountainPendingInputs.water = true;
    else return;
    var summary = $('mtnEstimateSummary');
    if (summary && mountainActiveDemandFormChanged()) {
      summary.removeAttribute('data-estimate-plan');
      summary.textContent = '滴灌参数已修改，请先保存并计算分区流量，再重新计算管网';
    }
    mountainHydraulicSummaryRefresh();
  }
  function mountainSavePumpSettings() {
    if (mountainHydraulicFormChanged()) { mountainPumpSelect(); return; }
    var eff = mountainInputNumber('mtnPumpEff');
    if (eff !== null && (!Number.isFinite(eff) || eff <= 0 || eff > 1)) { mountainPumpSelect(); return; }
    var old = state.mountain && state.mountain.operation && state.mountain.operation.designLimits || {};
    if ((old.pumpEfficiency == null ? null : old.pumpEfficiency) !== eff) {
      var cached = mountainHydraulicsResult, previousRevision = state.mountain.revision;
      if (!mountainSaveMutation('泵组效率已保存', function (m) {
        m.operation = Object.assign({}, m.operation, { designLimits: Object.assign({}, m.operation && m.operation.designLimits, { pumpEfficiency: eff }) });
      })) { var input = $('mtnPumpEff'); if (input) input.value = old.pumpEfficiency == null ? '' : String(old.pumpEfficiency); mountainPumpSelect(); return; }
      // Recompute on the new revision; do not relabel an old result as current.
      if (cached && cached.revision === previousRevision && MountainH && typeof MountainH.analyze === 'function') {
        var prepared = mountainHydraulicsPlan();
        if (prepared.ok) {
          try { mountainHydraulicsResult = { revision: prepared.plan.revision,
            result: MountainH.analyze(prepared.plan, { currentRevision: prepared.plan.revision, fittings: MountainFT }) }; }
          catch (error) { mountainHydraulicsResult = null; mountainStatus('效率已保存，但水力复算未完成：' + (error && error.message || '计算异常')); }
        }
      }
    }
    mountainPumpSelect();
  }
  function mountainPumpSelect() {
    var box = $('mtnPumpSummary'); if (!box) return;
    if (typeof mountainHydraulicFormChanged === 'function' && mountainHydraulicFormChanged()) { box.textContent = '参数已修改，旧校核结果不代表当前输入；请保存流量参数并重新水力校核后再选泵'; return; }
    var plan = state.mountain;
    var cached = mountainHydraulicsResult;
    if (!plan || !cached || !cached.result
        || cached.result.designRevision !== plan.revision
        || cached.result.status !== 'hydraulics-verified'
        || !(typeof cached.result.requiredHeadM === 'number' && isFinite(cached.result.requiredHeadM))) {
      box.textContent = '暂无可用校核结果：先点「水力校核」，缺项补齐重跑后选泵才有依据';
      return;
    }
    var result = cached.result;
    var control = null;
    (result.groupRows || []).forEach(function (g) {
      if (g && typeof g.requiredHeadM === 'number' && isFinite(g.requiredHeadM)
          && (!control || g.requiredHeadM > control.requiredHeadM)) control = g;
    });
    var q = control ? control.flowM3h : null;
    var h = control ? control.requiredHeadM : result.requiredHeadM;
    if (!(typeof q === 'number' && isFinite(q) && q > 0) || !(typeof h === 'number' && isFinite(h) && h >= 0)) {
      box.textContent = '校核结果缺控制组工作点（Q/H 非有限值），不能选泵；请检查轮灌组与分区流量输入';
      return;
    }
    var eff = mountainInputNumber('mtnPumpEff');
    if (eff === null) eff = 0.6;
    else if (!Number.isFinite(eff) || !(eff > 0 && eff <= 1)) { box.textContent = '选泵未执行：泵组总效率必须大于 0 且不超过 1；只有留空时才按 0.6 估算'; return; }
    var p = 2.725e-3 * q * h / eff; /* kW，与主页同式 */
    var duties = result.groupRows || [];
    if (!duties.length || duties.some(function (g) {
      return !g || !(typeof g.flowM3h === 'number' && isFinite(g.flowM3h) && g.flowM3h > 0)
        || !(typeof g.requiredHeadM === 'number' && isFinite(g.requiredHeadM) && g.requiredHeadM >= 0);
    })) { box.textContent = '轮灌组工作点不完整，请重新水力校核'; return; }
    p = Math.max.apply(null, duties.map(function (g) { return 2.725e-3 * g.flowM3h * g.requiredHeadM / eff; }));
    if (p === 0) { box.textContent = '已有供水压头满足全部轮灌工况，无需增加水泵扬程；仍需核对现场供水流量及压力稳定性'; return; }
    var motor = (window.RyDesignCore && typeof window.RyDesignCore.motor === 'function') ? window.RyDesignCore.motor(p) : null;
    box.innerHTML = '泵工作点：流量 Q ' + mountainFixed(q, 2) + ' m³/h · 扬程 H ' + mountainFixed(h, 2) + ' m'
      + '（最高扬程组「' + esc(String((control && control.groupId) || '—')) + '」）'
      + '<br>各组工作点：' + duties.map(function (g) {
        return esc(String(g.groupId)) + ' Q ' + mountainFixed(g.flowM3h, 2) + ' m³/h / H ' + mountainFixed(g.requiredHeadM, 2) + ' m';
      }).join('；')
      + '<br>最大轴功率 ' + mountainFixed(p, 2) + ' kW（按全部轮灌工况，泵组总效率 ' + eff + '）'
      + ' · 建议电机档 ' + (motor ? mountainFixed(motor, 2) + ' kW' : '未知（design-core 未加载）')
      + '<br><span style="color:#8a6d00">轮灌组不同时运行，泵性能曲线需覆盖上述每组实际 Q/H 工作点；电机按最大轴功率选档，最终型号结合泵曲线确认。</span>';
  }
  /* 面板刷新是「派生读数」：结果修订 ≠ 当前方案修订就显示过期，不去改结果本身。 */
  function mountainHydraulicSummaryRefresh() {
    mountainPumpSelect();
    var el = $('mtnHydraulicSummary'); if (!el) return;
    if (typeof mountainHydraulicFormChanged === 'function' && mountainHydraulicFormChanged()) { el.textContent = '参数已修改，尚未重新水力校核；当前旧结果暂不可用于选泵或工程输出'; return; }
    if (!mountainHydraulicsResult) { el.textContent = MOUNTAIN_HYDRAULIC_PENDING_TEXT; return; }
    var current = Number(state.mountain && state.mountain.revision);
    if (mountainHydraulicsResult.revision !== current) {
      el.textContent = '水力结果已过期：方案修订已从 ' + mountainHydraulicsResult.revision + ' 变为 '
        + (isFinite(current) ? current : '—') + '，请重新「水力校核」；过期结果不会被出图采用';
      return;
    }
    el.textContent = mountainHydraulicsLines(mountainHydraulicsResult.result).join('\n');
  }
  /* 只有「同修订 + hydraulics-verified」才交给 D 出工程图；其余一律 null ⇒ 图纸自带
     「规划示意图 · 水力未校核」标注（假校核被 D 侧再校验一次，不止靠这里的判断）。 */
  function mountainHydraulicsForDrawing(plan) {
    if (typeof mountainHydraulicFormChanged === 'function' && mountainHydraulicFormChanged()) return null;
    if (!plan || !mountainHydraulicsResult || !mountainHydraulicsResult.result) return null;
    if (mountainHydraulicsResult.revision !== plan.revision) return null;
    if (mountainHydraulicsResult.result.status !== 'hydraulics-verified') return null;
    if (mountainHydraulicsResult.result.designRevision !== plan.revision) return null;
    return mountainHydraulicsResult.result;
  }
  function mountainDraftFromPlan(plan) {
    var draft = mountainClone(plan);
    delete draft.schema; delete draft.version; delete draft.status; delete draft.plotId;
    draft.draftOf = 'runye-mountain-plan/v0.1';
    draft.boundPlotId = plan.plotId || null;
    if (!draft.selectedZoneId && Array.isArray(draft.zones) && draft.zones.length) draft.selectedZoneId = draft.zones[0].id;
    return draft;
  }
  function mountainSaveMutation(label, mutate) {
    if (!state.mountain) return;
    var before = mountainClone(state.mountain);
    function rollback(message) {
      state.mountain = before; mountainSyncGroupInput(); drawCanvas(); mountainStatus(message); return false;
    }
    try {
      mutate(state.mountain);
      var areaSite = state.mountain.site;
      if (areaSite && (areaSite.features || []).some(function (f) { return f && f.excludeFromIrrigation === true; }) &&
          (state.mountain.zones || []).some(function (z) { return !(MountainG.irrigationArea(z.polygon, areaSite) > 0.01); })) {
        throw new Error('分区的有效灌溉面积必须大于零，请避开已扣除区域或先调整扣除区域');
      }
    }
    catch (err) { return rollback('操作未保存：' + (err && err.message || '修改失败')); }
    state.mountain.revision = (Number(before.revision) || 0) + 1;
    if (activeMountainPlotId) {
      if (typeof window.runyePersistMountainPlan !== 'function' || !window.RyMountainPlanAssembly) {
        return rollback('地块方案存储接口未就绪，操作已取消');
      }
      var plotPlan, validation, authoritativeSave;
      try {
        plotPlan = window.RyMountainPlanAssembly.mountainPlanFromDraft(state.mountain, activeMountainPlotId);
        validation = MountainPlan && MountainPlan.validate(plotPlan);
      } catch (err) {
        return rollback('分区修改未保存：' + (err && err.message || '方案校验失败'));
      }
      if (!validation || !validation.ok) {
        return rollback('分区修改未保存：方案结构校验失败');
      }
      try { authoritativeSave = window.runyePersistMountainPlan(plotPlan, before.revision); }
      catch (err) { return rollback('地块方案保存失败：' + (err && err.message || '存储接口异常')); }
      if (!authoritativeSave || !authoritativeSave.ok) {
        return rollback('地块方案保存失败：' + (authoritativeSave && authoritativeSave.error || '存储接口不可用'));
      }
      mountainUndo.push({ label: label, value: before });
      if (mountainUndo.length > 30) mountainUndo.shift();
      mountainRedo = [];
      mountainSyncGroupInput(); drawCanvas(); mountainStatus(label + ' · 已保存到地块库 · 修订 ' + state.mountain.revision + ' · 未校准时不可作为工程方案回传');
      return true;
    }
    var saved;
    try { saved = D.saveMountainDraft(mountainActiveParkIdSafe(), state.mountain, before.revision); }
    catch (err) { return rollback('本地草稿副本保存失败：' + (err && err.message || '存储接口异常')); }
    if (!saved || !saved.ok) {
      return rollback('本地草稿副本保存失败：' + (saved && saved.error || '存储接口不可用'));
    }
    mountainUndo.push({ label: label, value: before });
    if (mountainUndo.length > 30) mountainUndo.shift();
    mountainRedo = [];
    mountainSyncGroupInput(); drawCanvas();
    mountainStatus(label + ' · 草稿修订 ' + state.mountain.revision + ' · 未校准时不可作为工程方案回传');
    return true;
  }
  function mountainInitSite() {
    if (!MountainG) { mountainStatus('分区几何模块未加载'); return; }
    if (!state.plots.length) { mountainStatus('先导入或绘制一个有效地块边界'); return; }
    var best = mountainPlotForIdentity(activeMountainPlotId || state.mountain.boundPlotId), bestIndex = best ? state.plots.indexOf(best) : 0, bestArea = -1;
    if (!best) state.plots.forEach(function (plot, i) {
      var area = D.polygonAreaM2(plot.poly);
      if (area > bestArea) { best = plot; bestIndex = i; bestArea = area; }
    });
    var outer = best.poly.map(function (p) { return [Number(p.x), Number(p.y)]; });
    var site = { id: best.id || ('terrain-plot-' + bestIndex), name: best.name || '地形地块', boundary: { outer: outer, holes: [] }, features: [] };
    if (MountainA && typeof MountainA.validateSite === 'function') {
      var siteCheck = MountainA.validateSite(site);
      if (!siteCheck.ok) { mountainStatus('当前地块不能作为山地园区：' + siteCheck.errors.map(function (e) { return e.code; }).join('、')); return; }
      site = Object.assign({}, site, siteCheck.site);
    }
    var zone = { id: 'zone-' + Date.now().toString(36), name: '分区1', polygon: mountainClone(site.boundary),
      targetAreaM2: null, locked: false, valveId: null, status: 'geometry-valid' };
    if (state.mountain.site && !window.confirm('重新建立园区会清除旧分区、道路、管路、设备、轮灌分组和标注，以及旧水源高程、供水压头和管段损失。管材等通用偏好保留，灌溉参数需重新确认。继续吗？')) return;
    var directDemand = $('mtnDemandMode') && $('mtnDemandMode').value === 'outlets';
    if (!mountainSaveMutation('已由“' + site.name + '”建立园区与初始分区', function (m) {
      /* 原始地块只有几何底稿；旧园区的管路和轮灌关系不能沿用到新边界。 */
      Object.assign(m, D.replaceMountainSite(m, site, zone, best.id || ('st' + bestIndex)));
      m.operation.flowMode = directDemand ? 'outlets' : 'zones';
      if (directDemand) { m.zones = []; m.selectedZoneId = null; }
    })) return;
    mountainSyncFlowInputs();
    mountainCut = null; mountainRoad = null; mountainPipe = null; mountainMergeFirstId = null;
    mountainVertexDrag = null; mountainMidInsert = null; mountainPipeNodeDrag = null; mountainDrawingPointerId = null; mountainMode = 'select';
    mountainSplitTargetPicked = false;
    ['mtnRoadMode', 'mtnExcludeMode', 'mtnSplitMode', 'mtnMergeMode', 'mtnBranchMode', 'mtnMainMode', 'mtnTrunkMode',
      'mtnDeletePipeMode', 'mtnInletMode', 'mtnSourceMode', 'mtnElevationMode'].forEach(function (id) {
      var button = $(id); if (button) button.classList.remove('on');
    });
    drawCanvas();
  }
  function mountainUndoRedo(from, to, label) {
    mountainMergeFirstId = null;
    if (!from.length) { mountainStatus(label === '撤销' ? '没有可撤销的山地操作' : '没有可重做的山地操作'); return; }
    var current = mountainClone(state.mountain);
    var item = from.pop(); to.push({ label: item.label, value: current });
    state.mountain = mountainClone(item.value);
    state.mountain.revision = (Number(current.revision) || 0) + 1;
    function restore(message) {
      state.mountain = current; from.push(item); to.pop(); mountainSyncFlowInputs(); drawCanvas(); mountainStatus(message);
    }
    if (activeMountainPlotId) {
      if (typeof window.runyePersistMountainPlan !== 'function' || !window.RyMountainPlanAssembly) {
        restore('地块方案存储接口未就绪，' + label + '已取消'); return;
      }
      var result;
      try {
        var plan = window.RyMountainPlanAssembly.mountainPlanFromDraft(state.mountain, activeMountainPlotId);
        result = window.runyePersistMountainPlan(plan, current.revision);
      } catch (err) {
        restore('地块方案保存失败，' + label + '已取消：' + (err && err.message || '存储接口异常')); return;
      }
      if (!result || !result.ok) {
        restore('地块方案保存失败，' + label + '已取消：' + (result && result.error || '存储接口不可用')); return;
      }
      mountainSyncFlowInputs(); drawCanvas(); mountainStatus(label + '完成 · 已保存到地块库 · 修订 ' + state.mountain.revision); return;
    }
    var saved;
    try { saved = D.saveMountainDraft(null, state.mountain, current.revision); }
    catch (err) { restore('保存失败，' + label + '已取消：' + (err && err.message || '存储接口异常')); return; }
    if (!saved || !saved.ok) { restore('保存失败，' + label + '已取消：' + (saved && saved.error || '存储接口不可用')); return; }
    mountainSyncFlowInputs(); drawCanvas(); mountainStatus(label + '完成 · 草稿修订 ' + state.mountain.revision);
  }
  function mountainFinishCut(confirmPreview) {
    if (!mountainCut) return;
    var drawing = mountainCut;
    if (drawing.points.length < 2) { drawCanvas(); mountainStatus('折线至少需要两个点'); return; }
    var m = state.mountain, target = (m.zones || []).find(function (z) { return z.id === drawing.zoneId; });
    if (!target) { drawCanvas(); mountainStatus('目标分区已变化，请重新选择'); return; }
    if (target.locked) { drawCanvas(); mountainStatus('此分区已锁定，请先解锁再切分；当前折线保留'); return; }
    if (target.valveId || m.network && Array.isArray(m.network.zoneInlets) && m.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === target.id; })) {
      drawCanvas(); mountainStatus('此分区已连接支管阀门；先删除对应支管，再调整分区边界'); return;
    }
    var result = MountainG.splitCommit(target.polygon, drawing.points.map(function (p) { return [p.x, p.y]; }));
    if (!result.ok || !Array.isArray(result.pieces) || result.pieces.length !== 2) {
      /* [v1243] 按几何判据细分失败原因：用户能分清「差一点没画到边界」「沿边画了零宽线」「切得太窄」。 */
      var cutReason = (function (errors) {
        var byCode = function (code) { return (errors || []).filter(function (e) { return e && e.code === code; })[0]; };
        var line = byCode('invalid-split-line');
        if (line) {
          if (line.detail && line.detail.reason === 'self-intersect') return '折线自身交叉了，请先撤销上一点再重新画。';
          if (line.detail && line.detail.reason === 'no-segment-inside-polygon') return '折线没有从目标分区内部经过——请让折线进入分区内再画到另一侧。';
          return '折线无效，请重新画。';
        }
        var faces = byCode('split-not-two-faces');
        if (faces) {
          if (faces.detail && faces.detail.reason === 'cut-produces-more-than-two') return '折线把分区切成了多于两块——请让折线只穿过分区一次，或分段切。';
          return '折线两端没有到达分区边界或外侧——请把两端都延伸出边界（宁可画过头，界外段会被自动忽略）再结束。';
        }
        if (byCode('split-produces-sliver')) return '切出的块太窄（低于最小面积门槛），请让折线离分区边界远一点再切。';
        if (byCode('split-has-warnings')) return '切割存在几何警告未通过，请调整折线后重试。';
        return '折线必须从一侧边界或外侧穿过分区，到另一侧边界或外侧，形成两个有效分区；请继续落点或撤销上一点。';
      })(result.errors);
      var cutError = '无法结束分区：' + cutReason + '原分区未改动。';
      drawCanvas(); mountainStatus(cutError);
      var cutHint = typeof $ === 'function' ? $('mtnDrawHint') : null;
      if (cutHint) cutHint.textContent = cutError;
      return;
    }
    if (confirmPreview !== true) {
      mountainCutPreview = { revision: m.revision, zoneId: target.id, pieces: result.pieces };
      drawCanvas(); mountainStatus('切分预览：' + result.pieces.map(function (p) { return (MountainG.irrigationArea(p, m.site) / 666.67).toFixed(2) + '亩'; }).join(' + ') + '；画线已结束，点击“确认分区并结束”保存，也可点“继续画线”修改'); return;
    }
    if (!mountainCutPreview || mountainCutPreview.revision !== m.revision || mountainCutPreview.zoneId !== target.id) {
      mountainCutPreview = null; drawCanvas(); mountainStatus('方案已变化，请重新预览切分'); return;
    }
    var first = Object.assign({}, target, { targetAreaM2: null, polygon: { outer: result.pieces[0].outer, holes: result.pieces[0].holes || [] }, status: 'geometry-valid' });
    var newIdBase = 'zone-' + Date.now().toString(36), newId = newIdBase, suffix = 1;
    while (m.zones.some(function (zone) { return zone.id === newId; })) newId = newIdBase + '-' + suffix++;
    /* [v1243] 新块名称不与既有分区重名：同名后缀顺延（A区-2 已存在 → A区-3），
       同一分区被多次切分时每次都产出可区分的显示名。 */
    var nameBase = target.name || '分区', nameSuf = 2, newName = nameBase + '-2';
    while (m.zones.some(function (zone) { return zone.name === newName; })) { nameSuf++; newName = nameBase + '-' + nameSuf; }
    var second = Object.assign({}, target, { id: newId, name: newName, targetAreaM2: null,
      polygon: { outer: result.pieces[1].outer, holes: result.pieces[1].holes || [] }, status: 'geometry-valid', locked: false, valveId: null });
    var others = m.zones.filter(function (z) { return z.id !== target.id; });
    var compCtx = typeof mountainComponentsCache !== 'undefined' && mountainComponentsCache.length ? mountainComponentsCache : null;
    var v1 = MountainG.validateZone(first, { site: m.site, components: compCtx, others: others });
    var v2 = MountainG.validateZone(second, { site: m.site, components: compCtx, others: others.concat([first]) });
    if (!v1.ok || !v2.ok) { drawCanvas(); mountainStatus('切割结果未通过园区/重叠校验，原分区保留'); return; }
    var splitGroups = MountainF && MountainF.inheritSplitGroup(m.operation && m.operation.groups || [], target.id, second.id);
    if (!splitGroups || !splitGroups.ok) { drawCanvas(); mountainStatus('轮灌分组数据无效，原分区保留'); return; }
    var saved = mountainSaveMutation('分区切割完成，两侧区域均已自动保存为分区（含剩余区域）', function (draft) {
      var at = draft.zones.findIndex(function (z) { return z.id === target.id; });
      draft.zones.splice(at, 1, v1.zone, v2.zone);
      draft.operation = Object.assign({}, draft.operation || {}, { groups: splitGroups.groups,
        zoneParams: MountainF.inheritSplitParams(draft.operation && draft.operation.zoneParams, target.id, second.id) });
      draft.selectedZoneId = v2.zone.id;
    });
    if (saved) {
      mountainCut = null; mountainCutPreview = null; mountainDrawingPointerId = null; mountainSplitTargetPicked = false;
      mountainExitDrawingMode();
    }
  }

  /* [v1175] 「画多边形分区」已取消：原 mountainFinishPolygon（splitByRing 环内成新区）
     整条链路删除。几何模块 mountain-zone-geometry.js 的 splitByRing 保留（纯计算层，
     仍被 v1164/v1166/v1167 几何测试守护）；折线分区走 mountainFinishCut，不受影响。 */
  function mountainPolygonPath(polygon) {
    return [polygon.outer].concat(polygon.holes || []).map(function (ring) {
      return ring.map(function (pt, i) {
        var p = mountainWorldPoint(pt);
        return (i ? 'L' : 'M') + Number(p[0]).toFixed(4) + ',' + (mountainFlip - Number(p[1])).toFixed(4);
      }).join(' ') + 'Z';
    }).join(' ');
  }
  function mountainRenderExclusions() {
    var draft = state.mountain, site = draft && draft.site, summary = $('mtnAreaSummary'), list = $('mtnExclusionList');
    if (!summary || !list) return;
    if (!site || !MountainG) {
      summary.textContent = '先建立园区'; list.innerHTML = '';
      if ($('mtnComponentList')) $('mtnComponentList').innerHTML = '';
      if ($('mtnComponentStatus')) $('mtnComponentStatus').textContent = '';
      mountainComponentsCache = []; mountainSelectedComponentId = null;
      return;
    }
    var gross = MountainG.areaM2(site.boundary), net = MountainG.irrigationArea(site.boundary, site);
    summary.textContent = isFinite(net) ? '园区 ' + (gross/666.67).toFixed(2) + ' 亩 · 扣除 ' + ((gross-net)/666.67).toFixed(2) + ' 亩 · 有效 ' + (net/666.67).toFixed(2) + ' 亩' : '扣除区域无效，请检查；暂不可计算面积流量';
    list.innerHTML = (site.features || []).filter(function (f) { return f && f.excludeFromIrrigation === true; }).map(function (f, i) {
      return '<div class="t-btnrow"><span>扣除区域 ' + (i+1) + '</span><button class="t-btn ghost" type="button" data-mtn-remove-exclusion="' + esc(f.id) + '">删除扣除</button></div>';
    }).join('');
    mountainRenderComponentList();
  }
  /* ── [阶段 2] 有效灌溉块（L1 派生层）与分块独立网格 ─────────────────────
     site.boundary + site.features 仍是唯一几何权威；这里只派生缓存，不另存几何。
     priorComponents 使扣除微调时按 IoU 继承旧 id，保证分区 componentId 不悬空。 */
  function mountainRefreshComponents() {
    var site = state.mountain && state.mountain.site;
    if (!site || !MountainG || typeof MountainG.effectiveComponents !== 'function') {
      mountainComponentsCache = [];
      mountainSelectedComponentId = null;
      mountainComponentsState = { ok: false, code: 'no-site', errors: [] };
      return [];
    }
    var prior = mountainComponentsCache;
    var res = MountainG.effectiveComponents(site, { priorComponents: prior });
    if (res.ok) {
      mountainComponentsCache = res.components || [];
      mountainComponentsState = { ok: true, code: null, errors: [] };
    } else {
      mountainComponentsCache = [];
      mountainComponentsState = { ok: false, code: (res.errors && res.errors[0] && res.errors[0].code) || 'invalid-site', errors: res.errors || [] };
    }
    if (!mountainComponentsCache.some(function (c) { return c.id === mountainSelectedComponentId; })) {
      mountainSelectedComponentId = mountainComponentsCache.length ? mountainComponentsCache[0].id : null;
    }
    mountainStaleComponentIds = mountainStaleComponentIds.filter(function (id) {
      return mountainComponentsCache.some(function (c) { return c.id === id; });
    });
    return mountainComponentsCache;
  }
  function mountainRenderComponentList() {
    var list = $('mtnComponentList'), status = $('mtnComponentStatus');
    if (!list) return;
    var comps = mountainRefreshComponents();
    Object.keys(mountainComponentOverrides).forEach(function (cid) {
      if (!comps.some(function (c) { return c.id === cid; })) delete mountainComponentOverrides[cid];
    });
    var zones = (state.mountain && state.mountain.zones) || [];
    list.innerHTML = comps.map(function (c) {
      var zc = zones.filter(function (z) { return z.componentId === c.id; }).length;
      var stale = mountainStaleComponentIds.indexOf(c.id) >= 0;
      return '<div class="t-mtn-comp' + (c.id === mountainSelectedComponentId ? ' on' : '') + '" data-mtn-component-select="' + esc(c.id) + '" title="点选该块后设置独立网格参数与角度">'
        + '<b>块 ' + esc(c.name || c.displayOrder) + '</b>'
        + '<span class="t-mtn-comp-meta">' + (c.areaM2 / 666.67).toFixed(2) + ' 亩 · ' + zc + ' 区' + (stale ? ' · 需重排' : '') + '</span></div>';
    }).join('');
    if (status) {
      var goneZones = zones.filter(function (z) {
        return z.componentId && !comps.some(function (c) { return c.id === z.componentId; });
      }).length;
      if (!mountainComponentsState.ok) {
        status.textContent = mountainComponentsState.code === 'no-site'
          ? '先建立园区'
          : mountainComponentsState.code === 'no-effective-component'
            ? '扣除覆盖全园区：没有剩余有效灌溉块；请缩小或删除扣除区域'
            : '有效块计算失败：' + mountainComponentsState.errors.map(function (e) { return e.code; }).join('、') + '；请检查扣除区域几何';
      } else if (goneZones) {
        status.textContent = '扣除已变化：' + goneZones + ' 个分区所属块不存在，请重新生成对应块的网格';
      } else if (mountainStaleComponentIds.length) {
        status.textContent = '扣除已变化：块 ' + mountainStaleComponentIds.length + ' 个几何已变，请重新生成网格；未受影响块不受影响';
      } else {
        status.textContent = '';
      }
    }
    mountainSyncSelectedGridInputs();
  }
  function mountainSelectedComponent() {
    return mountainComponentsCache.find(function (c) { return c.id === mountainSelectedComponentId; }) || null;
  }
  function mountainNum(id) {
    var el = $(id), v = el && el.value !== '' ? Number(el.value) : NaN;
    return Number.isFinite(v) ? v : undefined;
  }
  /* [阶段 4] 网格尺寸模式：area=按目标面积/行列（旧行为）；hydraulic=按水力布局，
     滴灌带长度（行方向格长）× 支管长度（列方向格宽，滴灌带垂直支管布置）。
     块覆盖里填了带长/支管长 → 该块走水力；填了面积/行列 → 该块走面积（覆盖默认模式）。 */
  function mountainGridModeHydraulic(comp) {
    var sel = $('mtnGridDefaultMode');
    var hydDefault = !!(sel && sel.value === 'hydraulic');
    var ov = mountainComponentOverrides[comp.id] || {};
    var ovHyd = ov.tapeLenM !== undefined || ov.manifoldLenM !== undefined;
    var ovArea = ov.targetAreaMu !== undefined || ov.cols !== undefined || ov.rows !== undefined;
    return (hydDefault && !ovArea) || ovHyd;
  }
  function mountainGridOptions(comp) {
    var ov = mountainComponentOverrides[comp.id] || {};
    var angle = ov.angleDeg !== undefined ? ov.angleDeg : mountainNum('mtnGridDefaultAngle');
    if (mountainGridModeHydraulic(comp)) {
      return {
        tapeLenM: ov.tapeLenM !== undefined ? ov.tapeLenM : mountainNum('mtnGridDefaultTape'),
        manifoldLenM: ov.manifoldLenM !== undefined ? ov.manifoldLenM : mountainNum('mtnGridDefaultManifold'),
        angleDeg: angle
      };
    }
    return {
      targetAreaMu: ov.targetAreaMu !== undefined ? ov.targetAreaMu : mountainNum('mtnGridDefaultMu'),
      cols: ov.cols !== undefined ? ov.cols : mountainNum('mtnGridDefaultCols'),
      rows: ov.rows !== undefined ? ov.rows : mountainNum('mtnGridDefaultRows'),
      angleDeg: angle
    };
  }
  function mountainSyncSelectedGridInputs() {
    var ov = mountainSelectedComponentId ? (mountainComponentOverrides[mountainSelectedComponentId] || {}) : {};
    [['mtnGridMu', 'targetAreaMu'], ['mtnGridCols', 'cols'], ['mtnGridRows', 'rows'], ['mtnGridAngle', 'angleDeg'], ['mtnGridTape', 'tapeLenM'], ['mtnGridManifold', 'manifoldLenM']].forEach(function (pair) {
      var el = $(pair[0]); if (!el) return;
      el.value = ov[pair[1]] !== undefined ? ov[pair[1]] : '';
    });
  }
  /* [v1378] 校验错误码去重计数：zone-overlap×14 这种墙式刷屏改成可读摘要 */
  function mountainErrorCodeSummary(errors) {
    var cnt = {};
    (errors || []).forEach(function (e) { if (e && e.code) cnt[e.code] = (cnt[e.code] || 0) + 1; });
    return Object.keys(cnt).map(function (c) { return c + (cnt[c] > 1 ? '×' + cnt[c] : ''); }).join('、');
  }
  function mountainApplySelectedGrid() {
    var comp = mountainSelectedComponent(), box = $('mtnGridStatus');
    if (!comp) { mountainStatus('请先建立园区并选中一个有效灌溉块'); return false; }
    if (!MountainG || typeof MountainG.gridPartitionComponent !== 'function') {
      mountainStatus('分块网格内核未加载，未改动分区'); return false;
    }
    var opts = mountainGridOptions(comp);
    var grid = MountainG.gridPartitionComponent(comp, opts);
    if (!grid.ok || !Array.isArray(grid.zones)) {
      var msg = '块 ' + (comp.name || comp.id) + ' 网格生成失败：' + (grid.errors || []).map(function (e) { return e.code; }).join('、') + '；原分区保持不变';
      if (box) box.textContent = msg;
      mountainStatus(msg);
      return false;
    }
    var m = state.mountain;
    var others = (m.zones || []).filter(function (z) { return z.componentId !== comp.id; });
    var usedIds = {}, usedNames = {};
    others.forEach(function (z) { usedIds[z.id] = true; if (z.name) usedNames[z.name] = true; });
    var fresh = grid.zones.map(function (gz) {
      var id = gz.id, dup = 1;
      while (usedIds[id]) id = gz.id + '-' + (++dup);
      usedIds[id] = true;
      var name = gz.code, nd = 2;
      while (usedNames[name]) name = gz.code + '-' + (++nd);
      usedNames[name] = true;
      return Object.assign({}, gz, { id: id, name: name, status: 'geometry-valid' });
    });
    var next = others.concat(fresh);
    for (var i = 0; i < next.length; i++) {
      var chk = MountainG.validateZone(next[i], {
        site: m.site, components: mountainComponentsCache,
        others: next.filter(function (_, n) { return n !== i; })
      });
      if (!chk.ok) {
        var summary = mountainErrorCodeSummary(chk.errors);
        var hint = chk.errors.some(function (e) { return e.code === 'component-not-found'; })
          ? '；画布上有未挂块的旧分区（多为升级前的手工分区），点选后用工具栏「删除分区」移除，再重新生成'
          : chk.errors.some(function (e) { return e.code === 'zone-overlap'; })
            ? '；分区之间有重叠，请调整或删除重叠分区后重新生成'
            : '';
        var bad = '块 ' + (comp.name || comp.id) + ' 网格未保存：分区校验失败（' + summary + '）' + hint;
        if (box) box.textContent = bad;
        mountainStatus(bad);
        return false;
      }
    }
    var hydNote = grid.metrics && grid.metrics.gridMode === 'hydraulic'
      ? '，单侧带长 ' + grid.metrics.cellTapeM + 'm×2 双向 · 支管 ' + grid.metrics.cellManifoldM + 'm' : '';
    var ok = mountainSaveMutation('块 ' + (comp.name || comp.id) + ' 已生成 ' + fresh.length + ' 个网格分区（角度 ' + grid.angleDeg + '°' + hydNote + '）', function (draft) {
      draft.zones = next;
      draft.selectedZoneId = fresh.length ? fresh[0].id : null;
    });
    if (ok) {
      var hydHint = grid.metrics && grid.metrics.gridMode === 'hydraulic'
        ? ' · 水力 ' + grid.metrics.cellRowStepM + '×' + grid.metrics.cellManifoldM + 'm（带单侧' + grid.metrics.cellTapeM + 'm）' : '';
      var hint = '块 ' + (comp.name || comp.id) + '：' + fresh.length + ' 区 · ' + grid.angleDeg + '°' + hydHint + ' · 面积 ' + (grid.conservedAreaM2 / 666.67).toFixed(2) + ' 亩'
        + (grid.unconservedAreaM2 > 0 ? '（' + (grid.unconservedAreaM2 / 666.67).toFixed(2) + ' 亩细缝无邻格可并，未计入分区，请调整网格）' : '');
      if (box) box.textContent = hint;
      mountainStaleComponentIds = mountainStaleComponentIds.filter(function (id) { return id !== comp.id; });
    }
    return ok;
  }
  /* ── [阶段 3] 扣除变更事务守卫 ───────────────────────────────────────
     在 mountainSaveMutation 的 mutate 内调用：受影响块（changed/new/gone）中有
     锁定或已接支管阀门的分区时 throw ⇒ 整笔事务回滚；无冲突时把受影响块记入
     mountainPendingComponentReport，由调用方在保存成功后转成「需重排」标记。
     未受影响块的分区、显示编号与支管接驳原样保留。 */
  function mountainAssertComponentsSafe(site) {
    if (!MountainG || typeof MountainG.effectiveComponents !== 'function' || typeof MountainG.componentChangeReport !== 'function') return;
    var prior = mountainComponentsCache;
    var res = MountainG.effectiveComponents(site, { priorComponents: prior });
    if (!res.ok) {
      var code = res.errors && res.errors[0] && res.errors[0].code;
      throw new Error(code === 'no-effective-component'
        ? '扣除覆盖全园区，已无有效灌溉块'
        : '扣除后有效块计算失败（' + code + '），原方案保持不变');
    }
    var report = MountainG.componentChangeReport(prior, res.components);
    if (!report.affectedIds.length) { mountainPendingComponentReport = null; return; }
    var zones = (state.mountain && state.mountain.zones) || [];
    var conflicts = [];
    zones.forEach(function (z) {
      if (!z || !z.componentId || report.affectedIds.indexOf(z.componentId) < 0) return;
      var linked = z.valveId || (state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
        state.mountain.network.zoneInlets.some(function (it) { return it && it.zoneId === z.id; }));
      if (z.locked || linked) conflicts.push((z.name || z.id) + (z.locked ? '（锁定）' : '（已接支管阀门）'));
    });
    if (conflicts.length) {
      mountainPendingComponentReport = null;
      throw new Error('扣除变化影响块内已有锁定或已接阀门的分区：' + conflicts.join('、') + '；请先解锁或删除对应支管，再调整扣除区域');
    }
    mountainPendingComponentReport = report;
  }
  function mountainCommitComponentReport() {
    if (mountainPendingComponentReport) {
      mountainStaleComponentIds = mountainPendingComponentReport.affectedIds.slice();
      mountainPendingComponentReport = null;
    }
  }
  function mountainFinishExclusion() {
    var drawing = mountainRoad, draft = state.mountain;
    if (!drawing || !draft || !draft.site) return;
    var ring = drawing.points.map(function (p) { return [p.x,p.y]; });
    var normalized = MountainG.normalizePolygon({outer:ring,holes:[]});
    if (!normalized.ok) { mountainStatus('扣除区域至少需要三个点且不能自交；继续修改或按 Esc 取消'); return; }
    var site = mountainClone(draft.site), id = 'exclude-' + Date.now().toString(36);
    while ((site.features || []).some(function (f) { return f.id === id; })) id += '-new';
    site.features = (site.features || []).concat([{id:id,kind:'exclude',geometry:Object.assign({type:'polygon'},normalized.polygon),source:{kind:'manual',ref:'terrain-canvas'},locked:false,excludeFromIrrigation:true}]);
    var checked = MountainA.validateSite(site);
    if (!checked.ok) { mountainStatus('扣除区域未保存：请在园区内绘制有效闭合面（' + checked.errors.map(function (e) { return e.code; }).join('、') + '）；原草稿保持不变'); return; }
    var net = MountainG.irrigationArea(site.boundary,site);
    if (!isFinite(net) || net <= 0.01 || (draft.zones || []).some(function (z) { return !(MountainG.irrigationArea(z.polygon,site) > 0.01); })) {
      mountainStatus('扣除区域未保存：不能完全覆盖园区或已有分区，请先调整分区；原草稿保持不变'); return;
    }
    if (mountainSaveMutation('扣除区域已保存，面积与滴灌流量已重算', function (m) {
      m.site = checked.site;
      if (typeof mountainAssertComponentsSafe === 'function') mountainAssertComponentsSafe(checked.site);
    })) {
      if (typeof mountainCommitComponentReport === 'function') mountainCommitComponentReport();
      mountainRoad = null; mountainDrawingPointerId = null; mountainExitDrawingMode();
      if (typeof drawCanvas === 'function') drawCanvas();
    }
  }
  function mountainFinishRoad() {
    if (mountainRoad && mountainRoad.exclusion) { mountainFinishExclusion(); return; }
    if (!mountainRoad) return;
    var drawing = mountainRoad;
    var points = drawing.points.map(function (p) { return [p.x, p.y]; });
    if (points.length < 2 || points.every(function (p) { return Math.hypot(p[0] - points[0][0], p[1] - points[0][1]) < 0.1; })) {
      drawCanvas(); mountainStatus('道路至少需要两个不同的点'); return;
    }
    if (!state.mountain || !state.mountain.site || !MountainA || typeof MountainA.validateSite !== 'function') {
      drawCanvas(); mountainStatus('园区或场地校验器不可用，道路未保存'); return;
    }
    var site = mountainClone(state.mountain.site);
    if (!Array.isArray(site.features)) site.features = [];
    var roadId = 'road-' + Date.now().toString(36), roadSuffix = 1;
    while (site.features.some(function (item) { return item && item.id === roadId; })) roadId = 'road-' + Date.now().toString(36) + '-' + roadSuffix++;
    var feature = {
      id: roadId, kind: 'road', kindLabel: null,
      geometry: { type: 'polyline', vertices: points },
      source: { kind: 'manual', ref: 'terrain-canvas' }, locked: false,
      excludeFromIrrigation: false
    };
    site.features.push(feature);
    var checked = MountainA.validateSite(site);
    if (!checked.ok) {
      drawCanvas(); mountainStatus('道路未保存：' + ((checked.errors || []).map(function (e) { return e.code; }).join('、') || '园区校验失败') + '；原草稿保持不变'); return;
    }
    mountainRoad = null; mountainDrawingPointerId = null;
    mountainSaveMutation('道路已绘制', function (draft) { draft.site = Object.assign({}, draft.site, checked.site); });
  }

  function mountainFinishPipe() {
    if (!mountainPipe) return;
    var drawing = mountainPipe;
    /* [v1185] 逐点管路：只有一个点不成管——不吞掉进行中的绘制，提示后继续画（可撤点/取消）。 */
    if (drawing.points.length < 2) {
      drawing.pendingDbl = false;
      drawCanvas(); mountainStatus('管路至少需要两个点形成一段直线；继续点击落点，或按 Esc 取消'); return;
    }
    if (!MountainN || !state.mountain || !state.mountain.site) { drawCanvas(); mountainStatus('管路绘制模块或园区不可用'); return; }
    var points = drawing.points.map(function (p) { return [p.x, p.y]; });
    if (drawing.kind !== 'trunk') {
      if (!MountainA || typeof MountainA.validateSite !== 'function') { drawCanvas(); mountainStatus('场地校验器不可用，管路未保存'); return; }
      var checkSite = mountainClone(state.mountain.site);
      if (!Array.isArray(checkSite.features)) checkSite.features = [];
      var checkId = 'pipe-check';
      while (checkSite.features.some(function (feature) { return feature && feature.id === checkId; })) checkId += '-new';
      checkSite.features.push({ id: checkId, kind: 'other', kindLabel: '管路',
        geometry: { type: 'polyline', vertices: points }, source: { kind: 'manual', ref: 'terrain-canvas' },
        locked: false, excludeFromIrrigation: false });
      var checked = MountainA.validateSite(checkSite);
      if (!checked.ok) { drawCanvas(); mountainStatus('管路未保存：' + checked.errors.map(function (e) { return e.code; }).join('、') + '；原草稿保持不变'); return; }
    }
    var id = 'pipe-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    var network = state.mountain.network || { nodes: [], segments: [], zoneInlets: [] };
    var added = MountainN.addRoute(network, drawing.kind, points, { id: id, snapToleranceM: mountainSnapTolM(), devices: state.mountain.devices });
    if (!added.ok) { drawCanvas(); mountainStatus('管路未保存：' + (added.error === 'demand-endpoint-locked'
      ? '该末端已有供水需求，不能继续接管；请从上游管段分支，或删除原末端支管后重新绘制' : added.error) + '；原草稿保持不变'); return; }
    mountainPipe = null; mountainDrawingPointerId = null;
    if (!mountainSaveMutation((drawing.kind === 'trunk' ? '总管' : drawing.kind === 'main' ? '主管' : '支管') + '路由已绘制' + (added.network.segments.some(function (s) { return s.fittingsNeedsReview; }) ? '；管件归属待复核，请分别确认拆分两段的清单' : ''), function (draft) { draft.network = added.network; })) {
      drawing.lastClick = null; drawing.pendingDbl = false;
      mountainPipe = drawing; drawCanvas();
    } else mountainExitDrawingMode();
  }

  function mountainFinishVertexDrag() {
    if (!mountainVertexDrag) return;
    var drag = mountainVertexDrag; mountainVertexDrag = null; mountainDrawingPointerId = null;
    if (Math.hypot(drag.point[0] - drag.origin[0], drag.point[1] - drag.origin[1]) < 0.01) { drawCanvas(); return; }
    /* [v1171] 拖到相邻顶点＝并掉这个拐点（同在线地图「拖到邻点合并」）。
       用屏幕尺度换算的世界容差，避免缩放后容差失真；只认相邻点，跳过自身。 */
    var zone = (state.mountain.zones || []).find(function (z) { return z.id === drag.zoneId; });
    var mergeTol = Math.max(0.6, (canvasView ? canvasView.w : 200) * 0.012);
    var mergeAt = -1;
    if (zone && zone.polygon && Array.isArray(zone.polygon.outer)) {
      var ring = zone.polygon.outer;
      (drag.removeRequested === true ? [drag.vertexIndex - 1, drag.vertexIndex + 1] : []).forEach(function (idx) {
        var ni = (idx + ring.length) % ring.length;
        if (ni === drag.vertexIndex || !ring[ni]) return;
        if (Math.hypot(drag.point[0] - ring[ni][0], drag.point[1] - ring[ni][1]) <= mergeTol) mergeAt = ni;
      });
    }
    if (mergeAt >= 0) {
      var removed = MountainG.removeSharedVertex(state.mountain.zones, drag.zoneId, drag.vertexIndex, state.mountain.site);
      if (!removed.ok) {
        drawCanvas(); mountainStatus('合并顶点未提交：' + removed.errors.map(function (e) { return e.code; }).join('、') + '；原分区保持不变'); return;
      }
      mountainSaveMutation('相邻顶点已合并', function (draft) { draft.zones = removed.zones; draft.selectedZoneId = drag.zoneId; });
      return;
    }
    var moved = MountainG.moveSharedVertex(state.mountain.zones, drag.zoneId, drag.vertexIndex, drag.point, state.mountain.site);
    if (!moved.ok) {
      drawCanvas(); mountainStatus('顶点未移动：' + moved.errors.map(function (e) { return e.code; }).join('、') + '；原分区保持不变'); return;
    }
    mountainSaveMutation('分区顶点已调整', function (draft) { draft.zones = moved.zones; draft.selectedZoneId = drag.zoneId; });
  }

  /* [v1171] 中点 ⊕ 松手：把拖点投影吸附到该边上，调用几何层插点（共享边联动相邻分区）。 */
  function mountainFinishMidInsert() {
    if (!mountainMidInsert) return;
    var ins = mountainMidInsert; mountainMidInsert = null; mountainDrawingPointerId = null;
    var zone = (state.mountain.zones || []).find(function (z) { return z.id === ins.zoneId; });
    if (!zone || !zone.polygon || !Array.isArray(zone.polygon.outer)) { drawCanvas(); mountainStatus('目标分区已变化，插点取消'); return; }
    var ring = zone.polygon.outer;
    var a = ring[ins.edgeIndex], b = ring[(ins.edgeIndex + 1) % ring.length];
    if (!a || !b || !MountainG || typeof MountainG.insertSharedVertex !== 'function') { drawCanvas(); mountainStatus('插点功能不可用，原分区保持不变'); return; }
    var proj = typeof MountainG.projectOnSegment === 'function' ? MountainG.projectOnSegment(ins.point, a, b) : ins.point;
    var inserted = MountainG.insertSharedVertex(state.mountain.zones, ins.zoneId, ins.edgeIndex, proj, state.mountain.site);
    if (!inserted.ok) {
      drawCanvas(); mountainStatus('插点未提交：' + inserted.errors.map(function (e) { return e.code; }).join('、') + '；原分区保持不变'); return;
    }
    mountainMode = 'select'; if ($('mtnAddVertexMode')) $('mtnAddVertexMode').classList.remove('on');
    mountainSaveMutation('边界点已增加', function (draft) { draft.zones = inserted.zones; draft.selectedZoneId = ins.zoneId; });
  }

  function mountainCancelDrawing(message) {
    mountainCutPreview = null;
    mountainMergeFirstId = null;
    mountainSplitTargetPicked = false;
    if (!mountainCut && !mountainRoad && !mountainPipe && !mountainVertexDrag && !mountainMidInsert && !mountainPipeNodeDrag) return false;
    var wasRoad = !!mountainRoad;
    var wasPipe = !!mountainPipe;
    var wasVertex = !!mountainVertexDrag;
    var wasMid = !!mountainMidInsert;
    var wasNodeDrag = !!mountainPipeNodeDrag;
    mountainCut = null; mountainRoad = null; mountainPipe = null; mountainVertexDrag = null; mountainMidInsert = null; mountainPipeNodeDrag = null; mountainDrawingPointerId = null;
    drawCanvas();
    if (message) mountainStatus(message);
    else mountainStatus(wasNodeDrag ? '端点拖动取消，原管路保持不变' : wasVertex ? '顶点拖动取消，原分区保持不变' : wasMid ? '插点取消，原分区保持不变' : wasRoad ? '道路绘制取消，原草稿保持不变' : wasPipe ? '管路绘制取消，原草稿保持不变' : '切割取消，原分区保持不变');
    return true;
  }

  /* [v1191 C 管段端点拖拽] 松手提交：吸附点优先（节点合并 / 管段 T 接），否则自由移动。
     接驳段拒拆、设备冲突由底层 moveNode 裁决，这里如实转述。 */
  function mountainFinishPipeNodeDrag() {
    if (!mountainPipeNodeDrag) return;
    var drag = mountainPipeNodeDrag; mountainPipeNodeDrag = null; mountainDrawingPointerId = null;
    if (!MountainN || typeof MountainN.moveNode !== 'function') { drawCanvas(); mountainStatus('端点编辑模块不可用，原管路保持不变'); return; }
    var dropPoint = drag.snap ? [drag.snap.x, drag.snap.y] : drag.point;
    if (Math.hypot(dropPoint[0] - drag.origin[0], dropPoint[1] - drag.origin[1]) < 0.01) { drawCanvas(); return; }
    var moved = MountainN.moveNode(state.mountain, drag.nodeId, dropPoint, { snapToleranceM: mountainSnapTolM() });
    if (!moved || !moved.ok) {
      drawCanvas();
      mountainStatus('端点未移动：' + (moved && moved.error === 'demand-endpoint-locked' ? '已设置需求的末端不能并入其他节点或管段；可自由移动位置，重新接管前请先删除原末端支管'
        : moved && moved.error === 'inlet-segment-locked' ? '分区接驳段不可拆分（接入位置无法安全重指），请先删除该分区接驳再调整'
        : moved && moved.error === 'device-conflict' ? '两个节点都有设备（阀门/水源），不能合并'
        : moved && moved.error || '模块不可用') + '；原管路保持不变');
      return;
    }
    var reviewedNode = moved.draft.network.nodes.some(function (n) { return n.elevationNeedsReview === true; });
    mountainSaveMutation((moved.action === 'merged' ? '端点已并入既有节点' : moved.action === 'split' ? '端点已 T 接拆分管段' : '管路端点已调整')
      + (reviewedNode ? '；位置已变化，请用高程工具复核节点高程' : '')
      + (moved.draft.network.segments.some(function (s) { return s.fittingsNeedsReview; }) ? '；管件归属待复核，请分别确认拆分两段的清单' : ''),
      function (m) { m.devices = moved.draft.devices; m.network = moved.draft.network; m.operation = moved.draft.operation; });
  }

  /* SVG 预览会重建子节点，不能只依赖浏览器在同一目标上派发 dblclick。
     以屏幕 5px / 500ms 识别同处第二次点击，保留第一次的精确端点。 */
  function mountainAddDrawingPoint(drawing, local, event) {
    var previous = drawing.lastClick;
    var now = Number.isFinite(event.timeStamp) ? event.timeStamp : Date.now();
    var repeated = previous && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
      && now >= previous.time && now - previous.time <= 500
      && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 5;
    drawing.pendingDbl = !!repeated;
    if (repeated) return true;
    var last = drawing.points[drawing.points.length - 1];
    if (!last || Math.hypot(last.x - local[0], last.y - local[1]) > 1e-6) {
      drawing.points.push({ x: local[0], y: local[1] });
    }
    drawing.lastClick = { x: event.clientX, y: event.clientY, time: now };
    return false;
  }
  function mountainExitDrawingMode() {
    mountainMode = 'select';
    ['mtnTrunkMode', 'mtnMainMode', 'mtnBranchMode', 'mtnRoadMode', 'mtnExcludeMode', 'mtnSplitMode'].forEach(function (id) {
      var button = $(id); if (button) button.classList.remove('on');
    });
    drawCanvas();
  }
  function mountainCancelDrawingTool() {
    var cancelled = mountainCancelDrawing();
    mountainExitDrawingMode();
    if (!cancelled) mountainStatus('已退出绘制，原草稿保持不变');
  }
  function mountainDrawActionsRefresh() {
    var bar = $('mtnDrawActions'); if (!bar) return;
    var drawing = mountainCut || mountainPipe || mountainRoad;
    var pipeMode = mountainMode === 'trunk' || mountainMode === 'main' || mountainMode === 'branch';
    var splitMode = mountainMode === 'split';
    /* [v1244] 折线分区两阶段视觉：picking＝还没选目标（hover 高亮提示“点谁选谁”）；
       drawing＝目标已锁定（其余分区淡化，点击都是落点）。退出绘制模式后两者都会移除。 */
    var canvas = $('tCanvas');
    if (canvas && canvas.classList && canvas.classList.toggle) {
      var picking = splitMode && !mountainSplitTargetPicked && !mountainCut;
      canvas.classList.toggle('mtn-picking', picking);
      canvas.classList.toggle('mtn-drawing', splitMode && !picking);
    }
    var repick = $('mtnDrawRepick');
    if (repick) repick.hidden = !(splitMode && (mountainSplitTargetPicked || mountainCut) && !mountainCutPreview);
    bar.hidden = !drawing && !pipeMode && mountainMode !== 'road' && mountainMode !== 'exclude' && !splitMode;
    if (bar.hidden) return;
    $('mtnDrawFinish').textContent = mountainCutPreview ? '确认分区并结束' : splitMode ? '结束画线并预览' : '完成绘制';
    $('mtnDrawFinish').disabled = !drawing || drawing.points.length < (drawing.exclusion ? 3 : 2);
    $('mtnDrawBack').disabled = !drawing || !drawing.points.length;
    var editButton = $('mtnDrawEdit');
    if (editButton) editButton.hidden = !mountainCutPreview;
    if (splitMode && !drawing) {
      $('mtnDrawHint').textContent = mountainSplitTargetPicked ? '② 画切分线：从分区边界或外侧起笔，逐点穿过分区，到另一侧边界或外侧结束；至少落两个点后点右侧“结束画线并预览”（选错分区可点“重选分区”）'
        : '① 先点击要切分的分区（这一下只选目标、不落点；点错可点右侧“重选分区”）；画好后用右侧按钮结束，Esc 随时退出';
      return;
    }
    if (!drawing) { $('mtnDrawHint').textContent = '点击画布设置起点，再逐点画线；点击“完成绘制”保存，Esc 取消'; return; }
    $('mtnDrawHint').textContent = mountainCutPreview ? '③ 画线已结束，预览有效面积：' + mountainCutPreview.pieces.map(function (p) { return (MountainG.irrigationArea(p,state.mountain.site)/666.67).toFixed(2)+'亩'; }).join(' + ') + '；点击“确认分区并结束”保存，或“继续画线”修改（Enter 确认 / Esc 取消）'
      : (mountainCut ? '② 折线分区' : mountainRoad ? (mountainRoad.exclusion ? '扣除区域（闭合面）' : '绘制道路') : '绘制管路') + ' · 已落 '+drawing.points.length+' 点 · ' + (mountainCut ? '点右侧“结束画线并预览”，或双击末点 / Enter；两端须到分区边界或外侧' : 'Enter 完成') + ' / Esc 取消';
  }
  function mountainInspectObject(kind, id, segmentId) {
    if (!$('mtnObjectCard')) return false;
    if (mountainInspect && mountainInspect.dirty && (mountainInspect.kind !== kind || mountainInspect.id !== id)) {
      mountainStatus('所选对象有未保存修改，请先保存或取消修改'); return false;
    }
    if(mountainInspect && mountainInspect.dirty) return true;
    var draft = state.mountain, object = kind === 'zone' ? (draft.zones || []).find(function (z) { return z.id === id; })
      : ((draft.network || {})[kind === 'pipe' ? 'segments' : 'nodes'] || []).find(function (o) { return o.id === id; });
    if (!object) return false;
    var slot = $('mtnObjectZoneSlot');
    if (slot) slot.innerHTML = '';
    mountainInspect = { kind: kind, id: id, segmentId: segmentId, revision: draft.revision, plotId: draft.boundPlotId, dirty: false };
    $('mtnObjectCard').hidden = false; $('mtnObjectCard').open = true;
    $('mtnObjectTitle').textContent = kind === 'zone' ? object.name || id : kind === 'pipe' ? ({trunk:'总管',main:'主管',branch:'支管'}[object.kind] || object.kind) : '管路节点';
    var fields = $('mtnObjectFields'), summary = $('mtnObjectSummary');
    function field(label, name, value, type) { return '<label class="t-sprow">'+esc(label)+'<input data-mtn-object-field="'+name+'" type="'+(type||'number')+'" value="'+esc(value == null ? '' : value)+'" step="any"></label>'; }
    var html = '';
    if (kind === 'zone') {
      draft.selectedZoneId = id;
      summary.textContent = (MountainG.irrigationArea(object.polygon, draft.site)/666.67).toFixed(2)+'亩 · '+(object.locked?'已锁定':'可编辑');
      html = field('分区名称','name',object.name || id,'text');
      /* [v1255] 逐区参数行已随「彻底精简」取消，对象卡只改分区名称。 */
      fields.innerHTML = html;
    } else if (kind === 'pipe') {
      var len = MountainN.routeLength(object,draft.network);
      summary.textContent = '长度 '+Number(len.lengthM || 0).toFixed(1)+' m'+(object.fittingsNeedsReview?' · 拆分后管件归属待确认':'');
      (MountainFT && MountainFT.LIBRARY || []).forEach(function (f) {
        var fit=(object.fittings || []).find(function(p){return p.kind===f.kind;});
        html += field(f.label,'fit-'+f.kind,fit ? fit.count : 0);
      });
      fields.innerHTML=html;
    } else {
      summary.textContent = object.elevationNeedsReview ? '高程待复核；位置或插值依据已变化' : object.elevationInterpolation ? '当前高程为插值估算，非实测' : '填写同一基准下的实测高程';
      html=field('实测高程(m)','elevation',object.elevationM);
      var direct=draft.operation && draft.operation.flowMode==='outlets';
      if (direct && segmentId) {
        var demand=(draft.network.outletDemands || []).find(function(d){var device=draft.devices.find(function(v){return v.id===d.valveDeviceId;});return device && device.nodeId===id;});
        html+=field('末端流量(m³/h)','flow',demand && demand.flowM3h)+field('所需压头(m，可留空初估)','pressure',demand && !demand.pressureAssumedForEstimate ? demand.requiredInletPressureM : null)+field('轮灌组','group',demand && demand.groupId,'text');
        html+='<div class="t-hintbox">快速初估只需填写流量；压力留空按初估默认值，不视为已确认的实际压力。未分组末端初估时同时运行。</div>';
      }
      fields.innerHTML=html;
    }
    $('mtnObjectFeedback').textContent='修改后保存；取消不会改变方案';
    return true;
  }
  function mountainSaveInspectedObject() {
    var inspected=mountainInspect; if (!inspected) return;
    if (inspected.revision !== state.mountain.revision || inspected.plotId !== state.mountain.boundPlotId) { mountainStatus('方案已变化，请取消当前修改后重新选择对象'); return; }
    var values={},bad=false;
    $('mtnObjectFields').querySelectorAll('[data-mtn-object-field]').forEach(function(input){
      var key=input.getAttribute('data-mtn-object-field'),raw=input.value.trim();
      if(input.validity && input.validity.badInput) bad=true;
      values[key]=input.type==='number' ? raw==='' ? null : Number(raw) : raw;
      if(input.type==='number' && raw!=='' && !isFinite(values[key])) bad=true;
    });
    if(bad) {mountainStatus('对象参数未保存：请修正无效数字');return;}
    var updated=null,parsed=null;
    if(inspected.kind==='zone' && !values.name) {mountainStatus('分区名称不能为空');return;}
    if(inspected.kind==='pipe') {
      parsed=MountainFT.parseCounts(MountainFT.LIBRARY.map(function(f){return f.kind+'='+values['fit-'+f.kind];}).join(','));
      if(!parsed.ok) {mountainStatus('管件数量须为0～999的整数');return;}
    }
    if(inspected.kind==='node') {
      updated=mountainClone(state.mountain);
      if(values.elevation !== null) {
        var elevated=MountainN.setNodeElevation(updated,inspected.id,values.elevation);
        if(!elevated.ok) {mountainStatus('高程未保存：'+elevated.error);return;} updated.network=elevated.network;
      }
      if(inspected.segmentId && state.mountain.operation.flowMode==='outlets') {
        var supplied=MountainN.setOutletDemand(updated,inspected.segmentId,inspected.id,{flowM3h:values.flow,requiredInletPressureM:values.pressure===null?0:values.pressure,groupId:values.group,pressureAssumedForEstimate:values.pressure===null});
        if(!supplied.ok){mountainStatus('末端需求未保存：'+supplied.error);return;}updated=supplied.draft;
      } else if(values.elevation===null) {mountainStatus('请填写实测高程，留空不会清除原证据');return;}
    }
    if(!mountainSaveMutation('对象参数已保存',function(draft){
      if(inspected.kind==='zone') draft.zones=draft.zones.map(function(z){return z.id===inspected.id ? Object.assign({},z,{name:values.name}) : z;});
      else if(inspected.kind==='pipe') draft.network.segments=draft.network.segments.map(function(s){return s.id===inspected.id ? Object.assign({},s,{fittings:parsed.fittings,fittingsNeedsReview:false}) : s;});
      else {draft.network=updated.network;draft.devices=updated.devices;draft.operation=updated.operation;}
    })) return;
    mountainInspect.dirty=false;mountainInspectObject(inspected.kind,inspected.id,inspected.segmentId);
    mountainHydraulicSummaryRefresh();
  }
  function mountainConnectionState(draft) {
    var net=draft.network || {},nodes=net.nodes || [],segs=net.segments || [];
    var source=(draft.devices || []).find(function(d){return d.kind==='reservoir';}),seen={},queue=[];
    if(source) {seen[source.nodeId]=true;queue.push(source.nodeId);}
    while(queue.length){var id=queue.shift();segs.forEach(function(s){var next=s.fromNodeId===id?s.toNodeId:s.toNodeId===id?s.fromNodeId:null;if(next&&!seen[next]){seen[next]=true;queue.push(next);}});}
    return {nodes:nodes,segments:segs,source:source,seen:seen};
  }
  function mountainInteractionIssues(draft) {
    var net=draft.network || {},graph=mountainConnectionState(draft),nodes=graph.nodes,segs=graph.segments,source=graph.source,seen=graph.seen,issues=[];
    if(!draft.site) return issues;
    if(segs.length&&!source) issues.push({kind:'node',id:segs[0].fromNodeId,message:'未标记水源：点击定位到起点',action:'source'});
    segs.forEach(function(s){if(source&&!seen[s.fromNodeId])issues.push({kind:'pipe',id:s.id,message:'管段未连到水源：'+s.id});});
    if(!(draft.operation && draft.operation.flowMode==='outlets')) (draft.zones || []).forEach(function(z){
      if(!(net.zoneInlets || []).some(function(i){return i.zoneId===z.id;}))issues.push({kind:'zone',id:z.id,message:'分区“'+(z.name||z.id)+'”尚未连接支管',action:'inlet'});
    });
    var limits=draft.operation && draft.operation.designLimits || {};
    if(!limits.flatMode) nodes.forEach(function(n){
      var device=(draft.devices || []).some(function(d){return d.nodeId===n.id;});
      if(n.elevationNeedsReview || device && typeof n.elevationM!=='number') issues.push({kind:'node',id:n.id,message:n.elevationNeedsReview?'节点高程待复核：'+n.id:'节点未填实测高程：'+n.id});
    });
    var flow=MountainNF && MountainNF.calculate(draft);
    if(flow && flow.ok) (flow.supplyPathIssues || []).forEach(function(p){
      var inlet=(net.outletDemands || []).concat(net.zoneInlets || []).find(function(i){return i.id===p.demandId || i.zoneId===p.demandId;});
      var device=inlet && (draft.devices || []).find(function(d){return d.id===inlet.valveDeviceId;});
      issues.push({kind:device?'node':'zone',id:device?device.nodeId:p.demandId,message:p.message});
    });
    if(mountainHydraulicsResult && mountainHydraulicsResult.revision===draft.revision) (mountainHydraulicsResult.result.errors || []).forEach(function(e){
      var kind=nodes.some(function(n){return n.id===e.objectId;})?'node':segs.some(function(s){return s.id===e.objectId;})?'pipe':(draft.zones || []).some(function(z){return z.id===e.objectId;})?'zone':null;
      if(kind) issues.push({kind:kind,id:e.objectId,message:'校核待处理：'+e.code});
    });
    return issues;
  }
  function mountainFocusObject(kind,id) {
    var draft=state.mountain,net=draft.network || {},points=[];
    if(kind==='zone'){var zone=(draft.zones || []).find(function(z){return z.id===id;});if(zone)points=zone.polygon.outer;}
    else if(kind==='pipe'){var seg=(net.segments || []).find(function(s){return s.id===id;});if(seg)points=seg.vertices;}
    else {var node=(net.nodes || []).find(function(n){return n.id===id;});if(node)points=[node.point];}
    if(!points.length) return false;
    if(!mountainInspectObject(kind,id)) return false;
    mountainCancelDrawing();mountainMode='select';
    if(canvasView){var xy=points.map(function(p){var w=mountainWorldPoint(p);return [w[0],mountainFlip-w[1]];}),xs=xy.map(function(p){return p[0];}),ys=xy.map(function(p){return p[1];});
      var minX=Math.min.apply(null,xs),maxX=Math.max.apply(null,xs),minY=Math.min.apply(null,ys),maxY=Math.max.apply(null,ys),ratio=canvasView.w/canvasView.h;
      var w=Math.max(20,(maxX-minX)*1.5,(maxY-minY)*ratio*1.5);canvasView.x=(minX+maxX-w)/2;canvasView.y=(minY+maxY-w/ratio)/2;canvasView.w=w;canvasView.h=w/ratio;canvasApplyView();}
    drawCanvas();
    $('mtnObjectCard').scrollIntoView({block:'nearest'});
    return true;
  }
  /* [v1224] 初估「图上定位」轻量版：只把视图放大到该管段并橙色闪烁 3.5 秒——
     用户实测「不用图上定位就单独把管道放大，只要在总图上能看到是哪段就行，这样比较直观」。
     与 mountainFocusObject 的区别：不走 mountainInspectObject（不弹「所选对象」卡）、
     不 mountainCancelDrawing/不改 mountainMode/不 scrollIntoView——地图交互状态完全不动。
     视野机制：只改 canvasView 后 drawCanvas()，fitKey（几何）未变 → 视图保留 → canvasApplyView 生效。 */
  function mountainLocatePipe(segmentId) {
    var draft = state.mountain, seg = draft && draft.network && Array.isArray(draft.network.segments)
      ? draft.network.segments.find(function (s) { return s.id === segmentId; }) : null;
    if (!seg || !Array.isArray(seg.vertices) || !seg.vertices.length) return false;
    if (canvasView) {
      var xy = seg.vertices.map(function (p) { var w = mountainWorldPoint(p); return [w[0], mountainFlip - w[1]]; });
      var xs = xy.map(function (p) { return p[0]; }), ys = xy.map(function (p) { return p[1]; });
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
      var ratio = canvasView.w / canvasView.h;
      var w = Math.max(20, (maxX - minX) * 2.2, (maxY - minY) * ratio * 2.2);
      canvasView.x = (minX + maxX - w) / 2; canvasView.y = (minY + maxY - w / ratio) / 2;
      canvasView.w = w; canvasView.h = w / ratio;
    }
    mountainLocateFlash = { id: segmentId, until: Date.now() + 3500 };
    clearTimeout(mountainLocateTimer);
    mountainLocateTimer = setTimeout(function () { mountainLocateFlash = null; drawCanvas(); }, 3500);
    drawCanvas();
    mountainStatus('已在图上放大并高亮该管段（橙色闪烁）；3.5 秒后自动恢复');
    return true;
  }
  function mountainRefreshEditorUI() {
    mountainDrawActionsRefresh();
    mountainRenderOutletFlows(false);
    var estimateBox = $('mtnEstimateSummary');
    if (estimateBox && estimateBox.getAttribute('data-estimate-plan') && estimateBox.getAttribute('data-estimate-plan') !== JSON.stringify([state.mountain.projectId,state.mountain.boundPlotId,state.mountain.revision])) {
      estimateBox.textContent = '方案已修改，初估结果已过期，请重新点击“一键初估”'; estimateBox.removeAttribute('data-estimate-plan');
    }
    if(!$('mtnObjectCard'))return;
    if(mountainInspect && mountainInspect.plotId!==state.mountain.boundPlotId){mountainInspect=null;$('mtnObjectCard').hidden=true;}
    if(mountainInspect && !mountainInspect.dirty && (mountainInspect.revision!==state.mountain.revision || mountainInspect.kind==='zone' && !$('mtnObjectZoneSlot').firstElementChild)) {
      var old=mountainInspect;mountainInspectObject(old.kind,old.id,old.segmentId);
    }
    var graph=mountainConnectionState(state.mountain),svg=$('tCanvas');
    if(svg) {
      svg.querySelectorAll('[data-mtn-graph-node]').forEach(function(el){el.classList.toggle('t-network-island',!!graph.source&&!graph.seen[el.getAttribute('data-mtn-graph-node')]);});
      svg.querySelectorAll('[data-mtn-pipe]').forEach(function(el){var segment=graph.segments.find(function(s){return s.id===el.getAttribute('data-mtn-pipe');});el.classList.toggle('t-network-island',!!graph.source&&!!segment&&!graph.seen[segment.fromNodeId]);});
      if(mountainInspect){var attr=mountainInspect.kind==='zone'?'data-mtn-zone':mountainInspect.kind==='pipe'?'data-mtn-pipe':'data-mtn-graph-node';svg.querySelectorAll('['+attr+']').forEach(function(el){el.classList.toggle('t-object-focused',el.getAttribute(attr)===mountainInspect.id);});}
    }
    var issues=mountainInteractionIssues(state.mountain),card=$('mtnIssueCard'),box=$('mtnIssueList');
    /* [v1227] 待完善事项只属第③步「连接管网」，第④步计算结果不再显示。 */
    if(!card||!box)return;card.hidden=mountainStep!==3||(!issues.length&&!graph.segments.length);
    box.innerHTML='<div class="t-hintbox">绿点：实际连接节点；橙点：自由端；红色：未连到水源。线条交叉不代表连接。</div>'+(issues.length?'':'<div>水路检查暂无待处理事项；最终结果以水力校核为准</div>')+issues.slice(0,12).map(function(issue){return '<button class="t-issue-link" type="button" data-mtn-issue-kind="'+issue.kind+'" data-mtn-issue-id="'+esc(issue.id)+'" data-mtn-issue-action="'+(issue.action||'')+'">'+esc(issue.message)+'</button>';}).join('')+(issues.length>12?'<div>另有'+(issues.length-12)+'项；修正后自动更新</div>':'');
  }
  function mountainInitInteractionTools() {
    if ($('mtnDrawFinish')) $('mtnDrawFinish').addEventListener('click',function(){if(mountainCut)mountainFinishCut(!!mountainCutPreview);else if(mountainPipe)mountainFinishPipe();else if(mountainRoad)mountainFinishRoad();});
    if ($('mtnDrawEdit')) $('mtnDrawEdit').addEventListener('click', function () {
      if (!mountainCut || !mountainCutPreview) return;
      mountainCutPreview = null; mountainCut.pendingDbl = false; mountainCut.lastClick = null;
      drawCanvas(); mountainStatus('已返回画线：继续落点，或撤销上一点；完成后点“结束画线并预览”');
    });
    if ($('mtnDrawBack')) $('mtnDrawBack').addEventListener('click',function(){var d=mountainCut||mountainPipe||mountainRoad;if(!d)return;d.points.pop();d.pendingDbl=false;d.lastClick=null;mountainCutPreview=null;if(!d.points.length)mountainCancelDrawing();else drawCanvas();});
    if ($('mtnDrawCancel')) $('mtnDrawCancel').addEventListener('click',mountainCancelDrawingTool);
    if ($('mtnDrawRepick')) $('mtnDrawRepick').addEventListener('click',function () {
      /* [v1244] 目标选错了：清掉当前折线回到「选目标」状态，不必取消整个模式重来。 */
      mountainCut = null; mountainCutPreview = null; mountainSplitTargetPicked = false;
      mountainDrawingPointerId = null;
      drawCanvas();
      mountainStatus('已清空当前折线；请重新点击要切分的分区（这一下只选目标、不落点）');
    });
    if(!$('mtnObjectCard')) return;
    $('mtnObjectFields').addEventListener('input',function(){if(mountainInspect)mountainInspect.dirty=true;});
    $('mtnObjectSave').addEventListener('click',mountainSaveInspectedObject);
    $('mtnObjectCancel').addEventListener('click',function(){if(mountainInspect){var old=mountainInspect;old.dirty=false;mountainInspectObject(old.kind,old.id,old.segmentId);}});
    root.addEventListener('click',function(e){
      var issue=e.target.closest && e.target.closest('[data-mtn-issue-id]');
      if(issue){if(!mountainFocusObject(issue.getAttribute('data-mtn-issue-kind'),issue.getAttribute('data-mtn-issue-id')))return;var action=issue.getAttribute('data-mtn-issue-action');if(action==='source')$('mtnSourceMode').click();else if(action==='inlet')$('mtnInletMode').click();return;}
    });
  }
  function initMountainEditor() {
    if ($('mtnExcludeMode')) $('mtnExcludeMode').addEventListener('click', function () {
      if (!state.mountain || !state.mountain.site) { mountainStatus('请先建立园区'); return; }
      var entering = mountainMode !== 'exclude';
      mountainCancelDrawing('已取消未完成的绘制');
      mountainExitDrawingMode();
      mountainMode = entering ? 'exclude' : 'select';
      $('mtnExcludeMode').classList.toggle('on', entering);
      drawCanvas();
      mountainStatus(entering ? '扣除区域：在园区内沿道路、山石或池塘边界逐点画面，至少三个点；点“完成绘制”或按 Enter 闭合保存，Esc 取消' : '已退出扣除区域绘制');
    });
    if ($('mtnExclusionList')) $('mtnExclusionList').addEventListener('click', function (e) {
      var button = e.target.closest('[data-mtn-remove-exclusion]');
      if (!button) return;
      var id = button.getAttribute('data-mtn-remove-exclusion');
      var feature = (state.mountain.site.features || []).find(function (f) { return f.id === id; });
      if (!feature || feature.locked) { mountainStatus('该扣除区域已锁定，未删除'); return; }
      mountainSaveMutation('扣除区域已删除，面积与滴灌流量已重算（可撤销）', function (draft) {
        draft.site.features = draft.site.features.filter(function (f) { return f.id !== id; });
        if (typeof mountainAssertComponentsSafe === 'function') mountainAssertComponentsSafe(draft.site);
      });
      if (typeof mountainCommitComponentReport === 'function') mountainCommitComponentReport();
      if (typeof drawCanvas === 'function') drawCanvas();
    });
    /* [阶段 2] 有效灌溉块选择与块内独立网格/角度 */
    if ($('mtnComponentList')) $('mtnComponentList').addEventListener('click', function (e) {
      var item = e.target.closest('[data-mtn-component-select]');
      if (!item) return;
      mountainSelectedComponentId = item.getAttribute('data-mtn-component-select');
      mountainRenderComponentList();
      drawCanvas();
      var comp = mountainSelectedComponent();
      if (comp) mountainStatus('已选块 ' + (comp.name || comp.id) + '：设置独立角度与网格后点「生成该块网格」；其它块不受影响');
    });
    /* [阶段 4] 尺寸模式切换：默认区显示对应参数组，覆盖区跟随同一模式 */
    function mountainSyncGridModeVisibility() {
      var sel = $('mtnGridDefaultMode'); if (!sel) return;
      var hyd = sel.value === 'hydraulic';
      [['mtnGridDefaultAreaRows', !hyd], ['mtnGridDefaultHydRows', hyd], ['mtnGridAreaRows', !hyd], ['mtnGridHydRows', hyd]].forEach(function (pair) {
        var el = $(pair[0]); if (!el) return;
        el.classList.toggle('t-mtn-hide', !pair[1]);
      });
    }
    if ($('mtnGridDefaultMode')) $('mtnGridDefaultMode').addEventListener('change', function () {
      mountainSyncGridModeVisibility();
      mountainSyncSelectedGridInputs();
    });
    mountainSyncGridModeVisibility();
    /* [v1378] 删除分区：块网格工作流的必要出口——未挂块的旧分区既无产出也无删除手段，
       会永久挡住任何块网格生成。守卫与折线切分同口径：锁定拒、已接阀门拒；走事务可撤销。 */
    if ($('mtnDeleteZone')) $('mtnDeleteZone').addEventListener('click', function () {
      var m = state.mountain;
      var zid = m && m.selectedZoneId;
      var z = zid && (m.zones || []).find(function (q) { return q && q.id === zid; });
      if (!z) { mountainStatus('先在画布上点选一个分区，再点「删除分区」'); return; }
      if (z.locked) { mountainStatus('分区「' + (z.name || z.id) + '」已锁定：请先用「锁定/解锁」解锁，再删除'); return; }
      if (z.valveId || m.network && Array.isArray(m.network.zoneInlets) && m.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === z.id; })) {
        mountainStatus('分区「' + (z.name || z.id) + '」已接支管阀门：请先删除对应支管，再删除分区'); return;
      }
      var name = z.name || z.id;
      var ok = mountainSaveMutation('分区「' + name + '」已删除（可撤销）', function (draft) {
        draft.zones = draft.zones.filter(function (q) { return q.id !== zid; });
        draft.selectedZoneId = null;
      });
      if (ok) { drawCanvas(); mountainRenderComponentList(); }
    });
    if ($('mtnGridGenerate')) $('mtnGridGenerate').addEventListener('click', function () {
      var comp = mountainSelectedComponent();
      if (!comp) { mountainStatus('请先建立园区并选中一个有效灌溉块'); return; }
      var ov = {}, fields = [['mtnGridMu', 'targetAreaMu'], ['mtnGridCols', 'cols'], ['mtnGridRows', 'rows'], ['mtnGridAngle', 'angleDeg'], ['mtnGridTape', 'tapeLenM'], ['mtnGridManifold', 'manifoldLenM']];
      fields.forEach(function (pair) { var v = mountainNum(pair[0]); if (v !== undefined) ov[pair[1]] = v; });
      /* 水力与面积参数不混存：填了带长/支管长走水力，否则走面积，避免内核 conflict 报错 */
      if (ov.tapeLenM !== undefined || ov.manifoldLenM !== undefined) { delete ov.targetAreaMu; delete ov.cols; delete ov.rows; }
      else { delete ov.tapeLenM; delete ov.manifoldLenM; }
      mountainComponentOverrides[comp.id] = ov;
      mountainApplySelectedGrid();
    });
    if ($('mtnGridAnglePlus90')) $('mtnGridAnglePlus90').addEventListener('click', function () {
      var el = $('mtnGridAngle');
      var cur = mountainNum('mtnGridAngle');
      if (cur === undefined) cur = mountainNum('mtnGridDefaultAngle') || 0;
      var next = ((cur + 90 + 90) % 180 + 180) % 180 - 90;
      el.value = next;
    });
    if ($('mtnGridClearOverride')) $('mtnGridClearOverride').addEventListener('click', function () {
      if (!mountainSelectedComponentId) return;
      delete mountainComponentOverrides[mountainSelectedComponentId];
      mountainSyncSelectedGridInputs();
      if ($('mtnGridStatus')) $('mtnGridStatus').textContent = '已恢复全地块默认参数（尚未重新生成网格）';
    });
    mountainInitInteractionTools();
    /* [v1212] 保存支管流量并计算：算完（无论成败）自动跳到第④步「计算结果」，反馈不再落在看不见的面板里。 */
    if ($('mtnQuickEstimate')) $('mtnQuickEstimate').addEventListener('click', function () {
      if (!mountainSaveOutletFlows()) return;
      mountainQuickEstimate();
      mountainGotoStep(4);
    });
    /* [v1211 接手山地简化批次] 步骤④统一计算入口：两种流量来源（分区滴灌参数 / 支管末端流量）
       共用同一估算管线；不保存任何输入，直接按当前已保存方案计算，结果同样不写回。 */
    if ($('mtnCalculateNetwork')) $('mtnCalculateNetwork').addEventListener('click', mountainQuickEstimate);
    if ($('mtnOutletFlowReload')) $('mtnOutletFlowReload').addEventListener('click', function () { mountainRenderOutletFlows(true); });
    if ($('mtnOutletFlowList')) {
      $('mtnOutletFlowList').addEventListener('input', function () {
        $('mtnOutletFlowList').setAttribute('data-outlet-dirty', 'true');
        $('mtnOutletFlowStatus').textContent = '流量尚未保存；填完后点击“保存支管流量并计算”';
        var summary = $('mtnEstimateSummary'); if (summary) { summary.textContent = '支管流量已修改，初估结果已过期'; summary.removeAttribute('data-estimate-plan'); }
      });
      $('mtnOutletFlowList').addEventListener('click', function (e) {
        var button = e.target.closest && e.target.closest('[data-outlet-locate]');
        if (button) mountainFocusObject('node', button.getAttribute('data-outlet-locate'));
      });
    }
    /* [v1221→v1224] 初估结果行「图上定位」：data-est-locate 存管段 ID；v1224 用户实测改轻量版——
       只放大视图+橙色闪烁（mountainLocatePipe），不弹「所选对象」卡、不改当前选择 */
    if ($('mtnEstimateSummary')) $('mtnEstimateSummary').addEventListener('click', function (e) {
      var button = e.target.closest && e.target.closest('[data-est-locate]');
      if (button) mountainLocatePipe(button.getAttribute('data-est-locate'));
    });
    ['mtnEstimatePressure', 'mtnEstimateRise'].forEach(function (id) { var input = $(id); if (input) input.addEventListener('input',function () {
      var box = $('mtnEstimateSummary'); if (box) { box.textContent = '初估假设已修改，请重新计算'; box.removeAttribute('data-estimate-plan'); }
    }); });
    if (root.addEventListener) { root.addEventListener('input', mountainTrackPendingInputs); root.addEventListener('change', mountainTrackPendingInputs); }
    mountainRestoreImage();
    mountainSyncFlowInputs();
    if ($('mtnGoPipes')) $('mtnGoPipes').addEventListener('click', function () { mountainGotoStep(3); });
    if ($('mtnGoHydraulics')) $('mtnGoHydraulics').addEventListener('click', function () { mountainGotoStep(4); });
    if ($('mtnDemandMode')) $('mtnDemandMode').addEventListener('change', function () {
      var mode = this.value === 'outlets' ? 'outlets' : 'zones';
      if (!state.mountain.site) { mountainStatus('先用当前地块建立园区，将按所选流量来源开始设计'); return; }
      var switched = window.RyMountainNetworkDraft.switchFlowMode(state.mountain, mode);
      if (!switched.ok) { this.value = state.mountain.operation.flowMode || 'zones'; mountainStatus('流量来源未切换：接入记录或设备冲突，请先检查管网'); return; }
      mountainCancelDrawing(); mountainMode = 'select';
      var savedMode = mountainSaveMutation('流量来源已切换；已有计算结果失效', function (m) {
        m.operation = switched.draft.operation;
        m.network = switched.draft.network;
        if (mode === 'zones' && !m.zones.length) {
          var id = 'zone-' + Date.now().toString(36);
          m.zones = [{ id: id, name: '分区1', polygon: mountainClone(m.site.boundary),
            status: 'geometry-valid', locked: false, valveId: null, targetAreaM2: null }];
          m.selectedZoneId = id;
        }
      });
      if (savedMode !== false) mountainGotoStep(2, true); /* [v1212] 留在第②步刷新分栏（灌溉参数卡 ⇄ 支管末端流量卡） */
    });
    if ($('mtnAddVertexMode')) $('mtnAddVertexMode').addEventListener('click', function () {
      mountainCancelDrawing(); mountainMode = mountainMode === 'add-vertex' ? 'select' : 'add-vertex';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode'].forEach(function (id) {
        var b = $(id); if (b) b.classList.remove('on');
      });
      this.classList.toggle('on', mountainMode === 'add-vertex'); drawCanvas();
      mountainStatus(mountainMode === 'add-vertex' ? '增加顶点：先选分区，再点边中点；完成后自动返回移动顶点，Esc 取消' : '已返回移动顶点');
    });
    /* [v1164] 分步向导；[v1255] 逐区参数 UI 取消，保存=全局三项+清空逐区覆盖 */
    var stepNav = $('mtnStepNav');
    if (stepNav) stepNav.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-mtn-goto]') : null;
      if (b) mountainGotoStep(Number(b.getAttribute('data-mtn-goto')));
    });
    if ($('mtnZoneParamApply')) $('mtnZoneParamApply').addEventListener('click', function () {
      var read = mountainZoneParamsFromUI();
      if (!read.ok) { mountainStatus('分区参数未保存：' + read.error + '；原方案保持不变'); return; }
      if (!mountainSaveMutation('灌溉参数已保存', function (draft) {
        draft.operation = Object.assign({}, draft.operation || { groups: [] }, {
          agronomy: Object.assign({}, draft.operation && draft.operation.agronomy || {}, read.agronomy),
          zoneParams: read.zoneParams
        });
      })) return;
      mountainPendingInputs.flow = false;
      mountainStepSummary(2);
      mountainStatus('分区流量已重算：设计流量 ' + read.flow.designFlowM3h.toFixed(2) + ' m³/h');
    });
    /* [v1236] 「定位到绘图工具轨」按钮（#mtnStep3Focus）已随 HTML 取消（用户：没什么实际用处）：
       工具轨常驻顶部、无滚动配合场景，scrollIntoView + .is-flash 闪光接线一并删除。 */
    mountainGotoStep(1, true);
    if ($('mtnSizeApply')) $('mtnSizeApply').addEventListener('click', function () {
      var inputs = mountainHydraulicsInputsFromUI();
      if (!inputs.ok) { mountainStatus('管径初选未执行：' + inputs.error); return; }
      var velocity = Number($('mtnTargetVelocity').value), flow = MountainNF && MountainNF.calculate(state.mountain);
      var sizing = MountainPS && MountainPS.calculate(flow, velocity, { network: state.mountain.network, designLimits: inputs.designLimits });
      if (!sizing || !sizing.ok) { mountainStatus('管径初选未完成：' + (sizing && sizing.error || flow && flow.error || '计算模块不可用') + '；原草稿保持不变'); return; }
      mountainSaveMutation('管径初选参数已保存，扬程仍需校核', function (draft) {
        draft.operation = Object.assign({}, draft.operation || {}, { designLimits: Object.assign({}, draft.operation && draft.operation.designLimits || {}, inputs.designLimits, { targetVelocity: velocity }) });
      });
    });
    if ($('mtnHeadApply')) $('mtnHeadApply').addEventListener('click', function () {
      var fields = [['mtnSourcePressureHead', 'sourcePressureHeadM'], ['mtnOutletPressureHead', 'outletPressureHeadM'], ['mtnLocalLossAllowance', 'localLossAllowanceM']];
      var limits = {};
      for (var i = 0; i < fields.length; i++) {
        var input = $(fields[i][0]), raw = input && input.value.trim();
        if (i === 1 && !raw) { limits[fields[i][1]] = undefined; continue; }
        if (!raw || !isFinite(Number(raw)) || Number(raw) < 0) { mountainStatus('请填写非负的水源压头和局部损失预留；无逐末端需求时还需默认入口压头；原草稿保持不变'); return; }
        limits[fields[i][1]] = Number(raw);
      }
      var flow = MountainNF && MountainNF.calculate(state.mountain);
      var sizing = MountainPS && MountainPS.calculate(flow, state.mountain && state.mountain.operation && state.mountain.operation.designLimits && (state.mountain.operation.designLimits.targetVelocityMps || state.mountain.operation.designLimits.targetVelocity), mountainPipeOptions(state.mountain));
      var loss = MountainHL && MountainHL.calculate(state.mountain, flow, sizing);
      var elevated = MountainHL && MountainHL.withElevation(state.mountain, loss);
      var supply = MountainHL && MountainHL.checkSupply(elevated, limits);
      if (!supply || !supply.ok) { mountainStatus('供水压头试算未完成：' + (supply && supply.error || elevated && elevated.error || loss && loss.error || sizing && sizing.error || flow && flow.error || '计算模块不可用') + '；原草稿保持不变'); return; }
      mountainSaveMutation('供水压头试算参数已保存（局部损失为人工预留，非最终水力验算）', function (draft) {
        draft.operation = Object.assign({}, draft.operation || {}, { designLimits: Object.assign({}, draft.operation && draft.operation.designLimits || {}, limits) });
      });
    });
    if ($('mtnFlowApply')) $('mtnFlowApply').addEventListener('click', function () {
      if (!MountainF || !state.mountain.site || !Array.isArray(state.mountain.zones) || !state.mountain.zones.length) {
        mountainStatus('请先建立园区和分区，再计算流量'); return;
      }
      var agronomy = {
        tapeSpacingM: Number($('mtnTapeSpacing').value), emitterSpacingM: Number($('mtnEmitterSpacing').value),
        emitterFlowLh: Number($('mtnEmitterFlow').value)
      };
      var currentOperation = state.mountain.operation || { groups: [] };
      var calculated = MountainF.calculate(state.mountain.zones, agronomy, currentOperation.groups, currentOperation.zoneParams, state.mountain.site);
      if (!calculated.ok) { mountainStatus('流量未计算：' + calculated.error + '；原草稿保持不变'); return; }
      var flowSaved = mountainSaveMutation('分区流量参数已保存', function (draft) {
        draft.operation = Object.assign({}, draft.operation || { groups: [] }, {
          agronomy: Object.assign({}, draft.operation && draft.operation.agronomy || {}, agronomy)
        });
      });
      if (flowSaved !== false) mountainPendingInputs.flow = false;
      mountainStepSummary(2);
    });
    if ($('mtnGroupApply')) $('mtnGroupApply').addEventListener('click', function () {
      var zoneId = state.mountain && state.mountain.selectedZoneId;
      if (!zoneId || !state.mountain.zones.some(function (zone) { return zone.id === zoneId; })) {
        mountainStatus('先在画布上选择一个分区'); return;
      }
      var groupId = $('mtnGroupId').value.trim();
      var groups = state.mountain.operation && state.mountain.operation.groups || [];
      var assigned = MountainF && MountainF.assignZoneGroup(groups, zoneId, groupId);
      if (!assigned || !assigned.ok) { mountainStatus('轮灌组未修改：' + (assigned && assigned.error || '分组模块不可用')); return; }
      if (JSON.stringify(assigned.groups) === JSON.stringify(groups)) { mountainStatus('轮灌组没有变化'); return; }
      mountainSaveMutation(groupId ? '分区已加入轮灌组 ' + groupId : '分区已改为单区轮灌', function (draft) {
        draft.operation = Object.assign({}, draft.operation || {}, { groups: assigned.groups });
      });
    });
    /* ── [v1190 B] 按流量上限自动分组 ──────────────────────────────────────────
       FFD 装箱：分区按流量从大到小，依次放入第一个还有余量的组，放不下开新组；
       一个分区只属一组（不拆区）；单区流量本身超上限 = 如实报错，不硬塞。
       纯函数 mountainAutoGroupPlan 便于单测；落库走 mountainSaveMutation 抬修订，
       上限本身随方案存档（designLimits.groupFlowCapM3h），重开页面回显。 */
    function mountainAutoGroupPlan(zoneFlows, cap) {
      if (!Array.isArray(zoneFlows) || !zoneFlows.length) return { ok: false, error: '没有分区流量可分' };
      if (!(typeof cap === 'number' && isFinite(cap) && cap > 0)) return { ok: false, error: '流量上限必须是大于 0 的数字' };
      var items = zoneFlows.filter(function (z) { return z && typeof z.zoneId === 'string' && typeof z.flowM3h === 'number' && isFinite(z.flowM3h) && z.flowM3h >= 0; });
      if (items.length < zoneFlows.length) return { ok: false, error: '有分区流量未算出（先点「保存并计算分区流量」）' };
      items = items.slice().sort(function (a, b) { return b.flowM3h - a.flowM3h; });
      var over = items.filter(function (z) { return z.flowM3h > cap + 1e-9; });
      if (over.length) {
        return { ok: false, error: '单区流量超过上限，无法分组：' + over.map(function (z) { return z.zoneId + ' ' + z.flowM3h.toFixed(2); }).join('、') + '（上限 ' + cap + ' m³/h——请提高上限或调整该区灌溉参数）' };
      }
      var groups = []; /* {id, zoneIds, load} */
      items.forEach(function (z) {
        var placed = null;
        for (var i = 0; i < groups.length; i++) {
          if (groups[i].load + z.flowM3h <= cap + 1e-9) { placed = groups[i]; break; }
        }
        if (!placed) { placed = { id: 'G' + (groups.length + 1), zoneIds: [], load: 0 }; groups.push(placed); }
        placed.zoneIds.push(z.zoneId);
        placed.load += z.flowM3h;
      });
      return { ok: true, groups: groups.map(function (g) { return { id: g.id, zoneIds: g.zoneIds, load: Math.round(g.load * 1000) / 1000 }; }) };
    }
    function mountainAutoGroupRun() {
      var box = $('mtnAutoGroupSummary'); if (!box) return;
      var draft = state.mountain;
      if (!draft || !Array.isArray(draft.zones) || !draft.zones.length) { box.textContent = '先建立分区'; return; }
      var cap = mountainInputNumber('mtnAutoGroupCap');
      if (cap === null || !(cap > 0)) { box.textContent = '先填「单组流量上限」（m³/h）'; return; }
      var flow = MountainF && MountainF.calculate ? MountainF.calculate(draft.zones, draft.operation && draft.operation.agronomy, draft.operation && draft.operation.groups, draft.operation && draft.operation.zoneParams, draft.site) : null;
      if (!flow || !flow.ok || !Array.isArray(flow.zoneFlows)) {
        box.textContent = '分区流量未就绪：' + (flow && flow.error || '先点「保存并计算分区流量」'); return;
      }
      var plan = mountainAutoGroupPlan(flow.zoneFlows, cap);
      if (!plan.ok) { box.textContent = '未能自动分组：' + plan.error; return; }
      var nameById = {};
      draft.zones.forEach(function (z) { if (z && z.id) nameById[z.id] = z.name || z.id; });
      var current = draft.operation && draft.operation.groups || [];
      var normalized = plan.groups.map(function (g) { return { id: g.id, zoneIds: g.zoneIds }; });
      if (JSON.stringify(normalized) === JSON.stringify(current)) { box.textContent = '当前分组已满足上限 ' + cap + ' m³/h，没有变化'; return; }
      if (!mountainSaveMutation('已按流量上限 ' + cap + ' m³/h 自动分组（' + plan.groups.length + ' 组）', function (d) {
        d.operation = Object.assign({}, d.operation || {}, { groups: normalized });
        d.operation.designLimits = Object.assign({}, d.operation && d.operation.designLimits || {}, { groupFlowCapM3h: cap });
      })) return;
      var rows = plan.groups.map(function (g) {
        return '<b>' + esc(g.id) + '</b> ' + g.load.toFixed(2) + ' m³/h（' + g.zoneIds.map(function (id) { return esc(nameById[id] || id); }).join('、') + '）';
      });
      box.innerHTML = '已生成 ' + plan.groups.length + ' 个轮灌组：<br>' + rows.join('<br>');
    }
    if ($('mtnAutoGroupBtn')) { $('mtnAutoGroupBtn').addEventListener('click', mountainAutoGroupRun); window.__autoGroupBound = true; } else { window.__autoGroupBound = 'missing-btn'; }
    /* ── [v1156 管网水力校核（工作包 C）] ───────────────────────────────────────
       C 的输入契约比上方「试算供水压头」严格得多：种植/滴头参数必须人工核实（勾选才置 confirmed）、
       管系列/SDR/Hazen-C/最大流速/安全系数逐项显式、水源与分区高程取节点实测记录（没录就是缺项）、
       逐段局部损失必须给出（0 = 该段确无）。本按钮顺序是「先存输入（抬 revision）→ 再在新修订上算」，
       所以结果天然与当前方案同修订；status 四态如实展示，missingInputs/errors 一字不藏，
       requiredHeadM 为 null 就写「未知」，绝不以 0 充当已知。 */
    if ($('mtnHydraulicVerify')) $('mtnHydraulicVerify').addEventListener('click', function () {
      if (mountainActiveDemandFormChanged()) { mountainStatus('请先保存第②步修改的分区流量参数，再重新水力校核；未保存的值不会被当成已保存方案'); return; }
      if (!MountainH || typeof MountainH.analyze !== 'function') {
        mountainStatus('水力校核未执行：mountain-network-hydraulics.js 未加载（检查脚本顺序与 SW 缓存）'); return;
      }
      if (!state.mountain || !state.mountain.site || (!(state.mountain.operation && state.mountain.operation.flowMode === 'outlets') && (!Array.isArray(state.mountain.zones) || !state.mountain.zones.length))) {
        mountainStatus('水力校核未执行：请先用地块建立园区；分区方式还需有效分区'); return;
      }
      var inputs = mountainHydraulicsInputsFromUI();
      if (!inputs.ok) { mountainStatus('水力校核未执行：' + inputs.error + '；原草稿保持不变'); return; }
      if (!mountainSaveMutation('水力校核输入已保存', function (draft) {
        draft.operation = Object.assign({}, draft.operation || { groups: [] }, {
          agronomy: Object.assign({}, draft.operation && draft.operation.agronomy || {}, inputs.agronomy),
          designLimits: Object.assign({}, draft.operation && draft.operation.designLimits || {}, inputs.designLimits)
        });
      })) return;
      var prepared = mountainHydraulicsPlan();
      if (!prepared.ok) { mountainStatus('水力校核未执行：' + prepared.error); return; }
      var result;
      try { result = MountainH.analyze(prepared.plan, { currentRevision: prepared.plan.revision, fittings: MountainFT }); }
      catch (err) { mountainStatus('水力校核未完成：' + (err && err.message || '计算异常') + '；原草稿保持不变'); return; }
      mountainHydraulicsResult = { revision: prepared.plan.revision, result: result };
      mountainPendingInputs.water = false;
      mountainHydraulicSummaryRefresh();
      /* [v1188 ④] 校核结果一变，泵选型摘要同步失效重读（未校核/过期时它如实显示暂不可选）。 */
      mountainPumpSelect();
      var warn = inputs.warnings.length ? '；提示：' + inputs.warnings.join('；') : '';
      var blocker = prepared.blockers.length ? '；方案就绪拦项：' + prepared.blockers.join(' / ') : '';
      if (result.status === 'hydraulics-verified') {
        mountainStatus('水力已校核 · 最不利需压头 ' + mountainFixed(result.requiredHeadM, 2) + ' m · 修订 '
          + prepared.plan.revision + '；出图将按工程图输出' + warn);
      } else {
        var miss = (result.missingInputs || []).length ? '缺 ' + result.missingInputs.length + ' 项输入' : '';
        var errs = (result.errors || []).length ? '错误 ' + result.errors.length + ' 条' : '';
        mountainStatus('水力未校核（' + mountainHydraulicStatusText(result.status) + '）'
          + ([miss, errs].filter(Boolean).length ? '：' + [miss, errs].filter(Boolean).join(' · ') : '')
          + '；结果见参数卡下方' + blocker + warn);
      }
    });
    /* [v1188 ④] 泵选型：显式动作，从最新校核缓存读控制组工作点（未校核/过期如实提示）。 */
    if ($('mtnPumpBtn')) $('mtnPumpBtn').addEventListener('click', mountainSavePumpSettings);
    $('mtnImport').addEventListener('click', function () { $('mtnFile').click(); });
    /* ── [v1155 出图接线（工作包 D）] ───────────────────────────────────────────
       模块 terrain/mountain-drawing.js 只读方案（不写页面/方案/地块库），原先声明为
       「独立模块代码与样本验收；尚未接入主站」，本版接到山地页工具轨。
       门槛：planReadiness（项目身份 + 园区边界 + 底图校准证据 + 几何有效）——缺项就如实报
       缺什么，不拿半成品出图；D 的 build 内部还会再过结构契约与「比例是否装得下园区」。
       水力：[v1156] C（管网水力）已接线 ⇒ 只有「同修订 + hydraulics-verified」的结果才交给
       build(plan, hydraulics)；其余一律 build(plan, null) ⇒ status='schematic-unverified'，
       图纸自动标注「规划示意图 · 水力未校核」——绝不冒充工程图。 */
    function mountainDrawingPlan() {
      if (!MountainD || typeof MountainD.build !== 'function') return { ok: false, error: '出图模块未加载' };
      var assembly = window.RyMountainPlanAssembly;
      if (!assembly || typeof assembly.planReadiness !== 'function') return { ok: false, error: '方案组装模块未加载' };
      var plotId = (state.mountain && state.mountain.boundPlotId) || activeMountainPlotId || null;
      var ready = assembly.planReadiness(state.mountain, plotId);
      if (!ready || !ready.ok) return { ok: false, error: '方案未就绪，暂不出图：' + (((ready && ready.blockers) || ['unknown']).join(' / ')) };
      var paperInput = $('mtnDrawingPaper');
      var hydraulics = mountainHydraulicsForDrawing(ready.plan);
      var drawing = MountainD.build(ready.plan, hydraulics, { paper: (paperInput && paperInput.value) || 'A3', title: '山地灌溉规划总图' });
      if (!drawing || !drawing.ok) {
        var codes = ((drawing && drawing.errors) || []).map(function (e) {
          var detail = e && e.detail;
          return (e && e.code || 'unknown') + (detail == null ? '' : '(' + (typeof detail === 'object' ? JSON.stringify(detail) : detail) + ')');
        }).join('、');
        return { ok: false, error: '出图未完成：' + (codes || '未知原因') };
      }
      return { ok: true, drawing: drawing, plan: ready.plan };
    }
    function mountainDrawingSummary(result) {
      var page = result.drawing.page, unverified = result.drawing.status === 'schematic-unverified';
      var warn = (result.drawing.warnings || []).length;
      return page.paper + ' 横向 1:' + page.scaleDenominator
        + (unverified ? '；图上标注「规划示意图 · 水力未校核」' : '；水力已校核')
        + (unverified && mountainHydraulicsResult ? '（已有水力结果但修订或状态不符，本次未采用）' : '')
        + (warn ? '；提示 ' + warn + ' 条' : '');
    }
    if ($('mtnDrawingPreview')) $('mtnDrawingPreview').addEventListener('click', function () {
      var result = mountainDrawingPlan();
      if (!result.ok) { mountainStatus(result.error); return; }
      var html = MountainD.printHtml(result.drawing);
      if (!html) { mountainStatus('出图未完成：矢量渲染失败'); return; }
      var win = window.open('', '_blank');
      if (!win) { mountainStatus('浏览器拦截了新窗口：允许弹出窗口后重试'); return; }
      win.document.open(); win.document.write(html); win.document.close();
      mountainStatus('已出图：' + mountainDrawingSummary(result) + '；浏览器打印即单页 PDF');
    });
    if ($('mtnDrawingDxf')) $('mtnDrawingDxf').addEventListener('click', function () {
      var result = mountainDrawingPlan();
      if (!result.ok) { mountainStatus(result.error); return; }
      var text = MountainD.dxf(result.drawing, result.plan);
      if (!text) { mountainStatus('DXF 导出失败：图纸与方案修订不一致或图纸未成立'); return; }
      var fileName = 'mountain-plan-' + String(result.plan.plotId || result.plan.projectId || 'draft') + '-r' + result.plan.revision + '.dxf';
      try {
        var url = URL.createObjectURL(new Blob([text], { type: 'application/dxf' }));
        var link = document.createElement('a');
        link.href = url; link.download = fileName; link.rel = 'noopener';
        document.body.appendChild(link); link.click(); document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      } catch (e) { mountainStatus('DXF 下载失败：' + (e && e.message || '浏览器不支持')); return; }
      mountainStatus('已导出 ' + fileName + '（' + mountainDrawingSummary(result) + '）；DXF 不含标题栏/图例/底图影像');
    });
    if ($('mtnBasemapPick') && $('mtnBasemapFile') && $('mtnCalPreview')) {
    $('mtnBasemapPick').addEventListener('click', function () { $('mtnBasemapFile').click(); });
    $('mtnBasemapFile').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0]; event.target.value = '';
      if (!file) return;
      var operation = ++mountainImageOperation;
      var sourceId = 'basemap-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      mountainAssetWrite(sourceId, file).then(function () {
        if (operation !== mountainImageOperation) return mountainAssetDelete(sourceId).then(function () { return false; });
        return mountainSetImageBlob(file, operation);
      }).then(function (imageReady) {
        if (!imageReady || operation !== mountainImageOperation) return;
        mountainImagePairs = []; mountainImagePoint = null;
        if ($('mtnCalPreview')) $('mtnCalPreview').src = mountainImageUrl;
        $('mtnBasemapCalibrate').disabled = false;
        var previous = state.mountain.basemap && state.mountain.basemap.calibration || {};
        if (!mountainSaveMutation('底图已上传；待控制点配准', function (m) {
          m.basemap = { kind: 'calibrated-image', sourceId: sourceId, crs: m.frame && m.frame.sourceCrs || null,
            calibration: { status: 'not-calibrated', method: 'affine', controlPoints: 0,
              controlPointPairs: previous.controlPointPairs || null, rmsMeters: null, maxMeters: null } };
        })) throw new Error('草稿或地块保存失败');
        drawCanvas();
      }).catch(function (error) {
        if (operation !== mountainImageOperation) {
          mountainAssetDelete(sourceId).catch(function () {});
          return;
        }
        if ($('mtnBasemapCalibrate')) $('mtnBasemapCalibrate').disabled = true;
        var cleanupError = null;
        mountainAssetDelete(sourceId).catch(function (e) { cleanupError = e; }).then(function () { return mountainRestoreImage(); }).then(function () {
          mountainStatus('底图上传失败：' + error.message + '；现有方案保持不变' + (cleanupError ? '；新图片清理失败，请稍后重试' : ''));
        });
      });
    });
    $('mtnBasemapCalibrate').addEventListener('click', function () {
      if (!mountainImageUrl || !mountainImageSize) { mountainStatus('请先上传底图图片'); return; }
      mountainImagePairs = []; mountainImagePoint = null;
      $('mtnCalPointList').textContent = '控制点：0'; $('mtnCalImagePoint').textContent = '尚未选择图片点';
      $('mtnCalPreview').src = mountainImageUrl; $('mtnCalPanel').hidden = false;
    });
    $('mtnCalClose').addEventListener('click', function () { $('mtnCalPanel').hidden = true; });
    /* [v1248] 卫星底图 + 图上取水源 */
    /* [v1249] 轮灌演示：注入只读取数上下文，不碰持久化；drawCanvas 每次重绘后补回动画层 */
    if (MountainFlowDemo && typeof MountainFlowDemo.init === 'function') {
      MountainFlowDemo.init({
        getSvg: function () { return $('tCanvas'); },
        getDraft: function () { return state.mountain; },
        getResults: function () { return mountainHydraulicResults(); },
        toSvg: function (point) { var w = mountainWorldPoint(point); return [w[0], mountainFlip - w[1]]; },
        tip: function (msg) { mountainStatus(msg); },
        onGroupChange: function () { mountainApplyDemoZoneClasses(); }
      });
    }
    if ($('mtnFlowDemoBtn')) $('mtnFlowDemoBtn').addEventListener('click', function () {
      if (!MountainFlowDemo) { mountainStatus('演示模块未加载，请刷新页面后重试。'); return; }
      if (MountainFlowDemo.isActive()) { MountainFlowDemo.stop(); return; }
      MountainFlowDemo.start();
    });
    if ($('mtnSatToggle')) $('mtnSatToggle').addEventListener('click', mountainSatToggle);
    /* [v1365] 「图上取水源」按钮 #mtnSatPick 已撤（与「标记水源」重复，用户拍板）；
       mountainSatPick* 函数族守卫保留（Esc/确认条仅在 mtnSat.picking 时生效，当前不可达）。 */
    if ($('mtnSatConfirm')) $('mtnSatConfirm').addEventListener('click', mountainSatPickConfirm);
    if ($('mtnSatCancel')) $('mtnSatCancel').addEventListener('click', function () { mountainSatPickCancel(); });
    if ($('mtnSatRemove')) $('mtnSatRemove').addEventListener('click', mountainSatPinRemove);
    $('mtnCalPreview').addEventListener('click', function (event) {
      var rect = event.currentTarget.getBoundingClientRect();
      mountainImagePoint = { x: (event.clientX - rect.left) / rect.width * mountainImageSize.width,
        y: (event.clientY - rect.top) / rect.height * mountainImageSize.height };
      $('mtnCalImagePoint').textContent = '图片像素：' + mountainImagePoint.x.toFixed(1) + ', ' + mountainImagePoint.y.toFixed(1);
    });
    $('mtnCalAddPoint').addEventListener('click', function () {
      var x = Number($('mtnCalX').value), y = Number($('mtnCalY').value);
      if (!mountainImagePoint || !Number.isFinite(x) || !Number.isFinite(y)) { mountainStatus('先点选图片位置，并填写对应的工程局部 X、Y'); return; }
      mountainImagePairs.push({ id: 'img-' + (mountainImagePairs.length + 1), image: [mountainImagePoint.x, mountainImagePoint.y], local: [x, y], weight: 1 });
      mountainImagePoint = null; $('mtnCalImagePoint').textContent = '图片点已加入';
      $('mtnCalPointList').textContent = '控制点：' + mountainImagePairs.length;
    });
    $('mtnCalUndoPoint').addEventListener('click', function () {
      mountainImagePairs.pop(); $('mtnCalPointList').textContent = '控制点：' + mountainImagePairs.length;
    });
    $('mtnCalSolve').addEventListener('click', function () {
      if (mountainImagePairs.length < 3) { mountainStatus('至少需要 3 对控制点'); return; }
      var bm = state.mountain.basemap, cal = bm && bm.calibration;
      var framePairs = cal && Array.isArray(cal.controlPointPairs) ? cal.controlPointPairs : null;
      var frame = state.mountain.frame;
      if (!frame || frame.engineeringEligible !== true || !Array.isArray(framePairs) || framePairs.length < 3) {
        mountainStatus('当前工程帧没有可复核的测绘控制点；请先导入已校准的地块帧，再做底图配准'); return;
      }
      var frameProof = MountainA.verifyFrame(frame.localToSource, framePairs, { minPoints: 3 });
      if (!frameProof.ok || frameProof.rmsMeters > 0.5) { mountainStatus('工程帧控制点复核失败，底图未应用'); return; }
      var fit = MountainA.calibrate(mountainImagePairs, { mode: 'image', target: 'local', method: 'affine', minPoints: 3, maxRmsMeters: 0.5 });
      if (!fit.ok || !Array.isArray(fit.imageToLocal)) {
        mountainStatus('底图配准失败：' + ((fit.errors || []).map(function (e) { return e.code + (e.detail ? ' ' + JSON.stringify(e.detail) : ''); }).join('、') || '控制点几何退化')); return;
      }
      var nextCal = { evidenceSchema: 'runye-basemap-calibration/v2', status: 'calibrated', method: 'affine',
        controlPoints: framePairs.length, controlPointPairs: framePairs, frameRmsMeters: frameProof.rmsMeters,
        imageControlPointPairs: mountainImagePairs.slice(), imageToLocal: fit.imageToLocal,
        rmsMeters: fit.rmsMeters, maxMeters: fit.maxMeters };
      if (mountainSaveMutation('底图配准完成 · 图像 RMS ' + fit.rmsMeters.toFixed(3) + ' m', function (m) { m.basemap.calibration = nextCal; })) {
        $('mtnCalPanel').hidden = true; drawCanvas();
      }
    });
    }
    $('mtnFile').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0]; event.target.value = '';
      if (!file) return;
      var reader = new FileReader();
      reader.onerror = function () { mountainStatus('文件读取失败；当前草稿保持不变'); };
      reader.onload = function () {
        var incoming, importedPlanPlotId = null;
        try {
          incoming = JSON.parse(String(reader.result));
          if (incoming && incoming.schema === 'runye-mountain-plan' && incoming.version === '0.1') {
            var sourceCheck = MountainPlan && MountainPlan.validate(incoming);
            if (!sourceCheck || !sourceCheck.ok)
              throw new Error('导入方案结构校验失败：' + ((sourceCheck && sourceCheck.errors || []).map(function (e) { return e.code + '@' + e.at; }).join('、') || '校验器不可用'));
            importedPlanPlotId = incoming.plotId;
            var targetPlot = mountainPlotForIdentity(activeMountainPlotId);
            if (!activeMountainPlotId || !targetPlot) throw new Error('请先在地块库选择要导入到的实际地块');
            var binding = window.RyMountainPlanAssembly.bindPlanToPlot(incoming, activeMountainPlotId, targetPlot.poly,
              targetPlot.sourceCrs || targetPlot.crs || targetPlot._cs, function () {
              return confirm('将独立演示方案绑定到当前地块“' + (targetPlot.name || activeMountainPlotId) + '”吗？系统会先核对校准后的园区边界。');
            });
            if (!binding.ok) {
              if (binding.error === 'plot-id-mismatch') throw new Error('导入方案属于地块 ' + importedPlanPlotId + '，请先在地块库选择同一地块');
              if (binding.error === 'site-boundary-mismatch') throw new Error('方案园区边界与当前地块工程坐标不一致；请核对底图校准和地块选择');
              if (binding.error === 'target-crs-unknown' || binding.error === 'target-crs-mismatch')
                throw new Error('地块坐标系未明确或与方案坐标系不同；请先将地块转换到 ' + incoming.frame.sourceCrs + ' 并登记精确 EPSG/CRS');
              if (binding.error === 'placeholder-binding-not-confirmed') return;
              throw new Error('无法绑定导入方案：' + binding.error);
            }
            incoming = binding.plan;
            incoming = mountainDraftFromPlan(incoming);
          }
          if (!incoming || incoming.draftOf !== 'runye-mountain-plan/v0.1' || typeof incoming.projectId !== 'string' || !incoming.projectId)
            throw new Error('文件不是 runye-mountain-plan/v0.1 草稿或方案');
          var siteCheck = MountainA.validateSite(incoming.site);
          if (!siteCheck.ok) throw new Error('园区校验失败：' + siteCheck.errors.map(function (e) { return e.code; }).join('、'));
          incoming.site = Object.assign({}, incoming.site, siteCheck.site);
          if (!Array.isArray(incoming.zones) || (!incoming.zones.length && !(incoming.operation && incoming.operation.flowMode === 'outlets'))) throw new Error('方案没有有效分区');
          var accepted = [];
          incoming.zones.forEach(function (zone) {
            var checked = MountainG.validateZone(zone, { site: incoming.site, others: accepted,
              lockedOriginal: zone.locked ? zone.polygon : null });
            if (!checked.ok) throw new Error('分区 ' + (zone.name || zone.id) + ' 校验失败：' + checked.errors.map(function (e) { return e.code; }).join('、'));
            accepted.push(checked.zone);
          });
          incoming.zones = accepted;
          var cal = incoming.basemap && incoming.basemap.calibration;
          if (cal && cal.status === 'calibrated') {
            /* 统一格式（stage2 复审）：calibration.controlPoints 是点数量（A 模块 API 口径），
               calibration.controlPointPairs 才是点对数组（{local,world} 契约东/北序）。
               兼容旧版把数组直接塞在 controlPoints 的方案；只有数量没有点对时拒绝，
               因为接收端无法独立复核 localToSource。 */
            var controlPairs = Array.isArray(cal.controlPointPairs) ? cal.controlPointPairs
              : (Array.isArray(cal.controlPoints) ? cal.controlPoints : null);
            if (!incoming.frame || incoming.frame.engineeringEligible !== true || !controlPairs)
              throw new Error('校准状态缺少工程帧或控制点证据');
            /* [stage2 收尾] 自报 RMS 不能代替复核，也不能是空/字符串/负数/无穷大。
               与 mod/inline-16.js 接收端同一条 0.5 m 工程门槛；等于 0.5 放行。 */
            var claimedRms = cal.rmsMeters;
            var splitEvidence = cal.evidenceSchema === 'runye-basemap-calibration/v2';
            var claimedFrameRms = splitEvidence ? cal.frameRmsMeters : claimedRms;
            if (typeof claimedRms !== 'number' || !Number.isFinite(claimedRms) || claimedRms < 0 || claimedRms > 0.5)
              throw new Error('校准状态缺少有效的自报 RMS（rmsMeters 必须是 0~0.5 m 的有限数值，实际 ' + String(claimedRms) + '）');
            if (splitEvidence && (typeof claimedFrameRms !== 'number' || !Number.isFinite(claimedFrameRms) || claimedFrameRms < 0 || claimedFrameRms > 0.5))
              throw new Error('v2 校准证据缺少有效 frameRmsMeters');
            var frameCheck = MountainA.verifyFrame(incoming.frame.localToSource, controlPairs, { minPoints: 3 });
            var computedRms = frameCheck && frameCheck.rmsMeters;
            if (!frameCheck || !frameCheck.ok || typeof computedRms !== 'number' || !Number.isFinite(computedRms))
              throw new Error('校准控制点复核失败：' + ((frameCheck && frameCheck.errors) || []).map(function (e) { return e.code + '@' + e.at; }).join('、'));
            if (computedRms > 0.5) throw new Error('校准残差未通过 0.5 m 工程门槛（复算 ' + computedRms.toFixed(4) + ' m）');
            if (Math.abs(computedRms - claimedFrameRms) > MOUNTAIN_IMPORT_RMS_TOLERANCE_M)
              throw new Error(splitEvidence ? '帧控制点 RMS 与声明值不一致（声明 ' + String(claimedFrameRms) + ' / 复算 ' + computedRms.toFixed(4) + ' m）'
                : '方案自报 RMS 与控制点复算结果不一致（自报 ' + String(claimedRms) + ' / 复算 ' + computedRms.toFixed(4) + ' m，容差 ' + MOUNTAIN_IMPORT_RMS_TOLERANCE_M + ' m）');
            if (splitEvidence) {
              if (typeof MountainA.verifyImagePlacement !== 'function' || !Array.isArray(cal.imageToLocal) || !Array.isArray(cal.imageControlPointPairs) || cal.imageControlPointPairs.length < 3)
                throw new Error('v2 图像校准证据缺少 imageToLocal 或 imageControlPointPairs');
              var imageCheck = MountainA.verifyImagePlacement(cal.imageToLocal, cal.imageControlPointPairs, { minPoints: 3, maxRmsMeters: 0.5 });
              var imageRms = imageCheck && imageCheck.rmsMeters;
              if (!imageCheck || !imageCheck.ok || typeof imageRms !== 'number' || !Number.isFinite(imageRms))
                throw new Error('图像定位控制点复核失败：' + ((imageCheck && imageCheck.errors) || []).map(function (e) { return e.code + '@' + e.at; }).join('、'));
              if (Math.abs(imageRms - claimedRms) > MOUNTAIN_IMPORT_RMS_TOLERANCE_M)
                throw new Error('图像定位 RMS 与声明值不一致（声明 ' + String(claimedRms) + ' / 复算 ' + imageRms.toFixed(4) + ' m）');
            }
          }
          if (activeMountainPlotId && window.__runyeCurrentMountainPlan &&
              String(window.__runyeCurrentMountainPlan.projectId) !== String(incoming.projectId))
            throw new Error('当前地块已绑定其他 projectId；为避免覆盖，先另存/清理旧项目后再导入');
          var contractDraft = window.RyMountainPlanAssembly.mountainPlanFromDraft(incoming, activeMountainPlotId || 'unbound');
          var contractResult = MountainPlan.validate(contractDraft);
          if (!contractResult.ok) throw new Error('方案契约校验失败：' + contractResult.errors.map(function (e) { return e.code + '@' + e.at; }).join('、'));
          if (activeMountainPlotId) {
            var importTarget = mountainPlotForIdentity(activeMountainPlotId);
            if (!importTarget || !Array.isArray(importTarget.poly)) throw new Error('当前地块缺少工程边界，不能导入绑定草稿');
            if (incoming.boundPlotId && String(incoming.boundPlotId) !== String(activeMountainPlotId))
              throw new Error('草稿绑定地块与当前地块不同，请先切换到其原地块');
            var hasVerifiedFrame = contractDraft.frame && contractDraft.frame.engineeringEligible === true;
            if (!window.RyMountainPlanAssembly.matchesDraftToPlot(incoming, activeMountainPlotId, importTarget)) throw new Error(hasVerifiedFrame
              ? '草稿园区边界或坐标系与当前地块不一致；请核对校准和地块选择'
              : '未校准草稿的原始边界与当前地块不一致；请先选择原地块，或导入已校准方案');
          }
        } catch (error) { mountainStatus('导入拒绝：' + error.message + '；当前草稿保持不变'); return; }
        var baseline = mountainClone(state.mountain);
        if (mountainSaveMutation('已导入并校验山地草稿', function (m) {
          Object.keys(m).forEach(function (key) { delete m[key]; });
          Object.keys(incoming).forEach(function (key) { m[key] = incoming[key]; });
          m.revision = baseline.revision;
          m.draftOf = 'runye-mountain-plan/v0.1';
        })) mountainRestoreImage();
      };
      reader.readAsText(file);
    });
    $('mtnInitSite').addEventListener('click', mountainInitSite);
    $('mtnRoadMode').addEventListener('click', function () {
      if (!state.mountain.site) { mountainStatus('请先用当前地块建立园区'); return; }
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'road' ? 'select' : 'road';
      $('mtnRoadMode').classList.toggle('on', mountainMode === 'road');
      $('mtnSplitMode').classList.toggle('on', mountainMode === 'split');
      ['mtnExcludeMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) { var b = $(id); if (b) b.classList.remove('on'); });
      drawCanvas();
      mountainStatus(mountainMode === 'road' ? '道路绘制：逐点点击，双击/Enter 或“完成”保存，Backspace 撤点，Esc 取消；越界不保存' : '已退出道路绘制');
    });
    $('mtnRename').addEventListener('click', function () {
      var target = (state.mountain.zones || []).find(function (z) { return z.id === state.mountain.selectedZoneId; });
      if (!target) { mountainStatus('先点击一个分区'); return; }
      if (!mountainFocusObject('zone', target.id)) return;
      var input = $('mtnObjectFields').querySelector('[data-mtn-object-field="name"]');
      if (input) { input.focus(); input.select(); }
    });
    $('mtnLock').addEventListener('click', function () {
      var target = (state.mountain.zones || []).find(function (z) { return z.id === state.mountain.selectedZoneId; });
      if (!target) { mountainStatus('先点击一个分区'); return; }
      mountainSaveMutation(target.locked ? '分区已解锁' : '分区已锁定', function (m) {
        var z = m.zones.find(function (item) { return item.id === target.id; });
        if (z) z.locked = !z.locked;
      });
    });
    $('mtnSnap').addEventListener('click', function () {
      var zones = state.mountain.zones || [];
      if (zones.length < 2) { mountainStatus('至少需要两个分区才能归一共享边'); return; }
      var snapped = MountainG.snapSharedEdges(zones, { toleranceM: 0.05 });
      if (!snapped.ok || !snapped.zones) { mountainStatus('共享边吸附失败，原分区保留'); return; }
      var valid = snapped.zones.every(function (z, i) {
        return MountainG.validateZone(z, { site: state.mountain.site,
          others: snapped.zones.filter(function (_, j) { return i !== j; }),
          lockedOriginal: z.locked ? zones[i].polygon : null }).ok;
      });
      if (!valid) { mountainStatus('吸附后未通过分区校验，原分区保留'); return; }
      mountainSaveMutation('共享边已归一（移动 ' + snapped.moved.length + ' 个顶点）', function (m) { m.zones = snapped.zones; });
      if (snapped.warnings && snapped.warnings.length) mountainStatus('吸附完成，但有冲突需检查：' + snapped.warnings.map(function (w) { return w.code; }).join('、'));
    });
    $('mtnSplitMode').addEventListener('click', function () {
      if (!state.mountain.site || !state.mountain.zones.length) { mountainStatus('请先用当前地块建立园区'); return; }
      mountainCancelDrawing('已取消未完成的绘制');
      mountainSplitTargetPicked = false;
      mountainMode = mountainMode === 'split' ? 'select' : 'split';
      $('mtnSplitMode').classList.toggle('on', mountainMode === 'split');
      $('mtnRoadMode').classList.toggle('on', mountainMode === 'road');
      ['mtnExcludeMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) { var b = $(id); if (b) b.classList.remove('on'); });
      drawCanvas();
      mountainStatus(mountainMode === 'split' ? '折线分区：先点目标分区，再画切分线；点“结束画线并预览”，检查后点“确认分区并结束”。双击末点或 Enter 也可预览，Esc 退出' : '已退出折线分区');
    });
    /* [v1175] 原 mtnPolygonMode 点击处理器整块删除：功能取消，见 mountainFinishRoad 上方注释。 */
    if ($('mtnMergeMode')) $('mtnMergeMode').addEventListener('click', function () {
      if (!state.mountain.site || state.mountain.zones.length < 2) { mountainStatus('至少需要两个分区才能合并'); return; }
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'merge' ? 'select' : 'merge';
      mountainMergeFirstId = null;
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnMergeMode' && mountainMode === 'merge');
      });
      drawCanvas(); mountainStatus(mountainMode === 'merge' ? '依次点击两个相邻分区合并；已接阀门或轮灌组不同的分区需先调整' : '已退出分区合并');
    });
    [['branch','mtnBranchMode','支管'],['main','mtnMainMode','主管'],['trunk','mtnTrunkMode','总管']].forEach(function (item) {
      var button = $(item[1]); if (!button) return;
      button.addEventListener('click', function () {
        if (!state.mountain.site) { mountainStatus('请先建立园区，再画管路'); return; }
        mountainCancelDrawing('已取消未完成的绘制');
        mountainMode = mountainMode === item[0] ? 'select' : item[0];
        if (mountainMode === item[0]) {
          mountainGotoStep(3, true); /* [v1212] 画管路固定切到第③步；末端流量卡已移入第②步，不再滚动定位 */
        }
        ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) { var b = $(id); if (b) b.classList.toggle('on', id === item[1] && mountainMode === item[0]); });
        drawCanvas();
        mountainStatus(mountainMode === item[0] ? '画' + item[2] + '路由：逐点点击画折线，点击上方“完成绘制”保存，也可双击末点或按 Enter；Backspace 撤点，Esc 取消；端点靠近既有管路/节点会自动吸附连接（绿圈提示）' : '已退出管路绘制');
      });
    });
    /* [v1235] 「画管 ▾」下拉开合：总管/主管/支管三钮收进一个菜单（对齐「分区与布管」配件 ▾ 口径）。
       菜单项复用原 id（mtnTrunkMode/mtnMainMode/mtnBranchMode），上方接线/高亮/撤销清单零改动；
       这里只管开合：点触发钮开/关、点菜单项选完即收、点外部或 Esc 收；
       任一管路模式激活时触发钮同步点亮（MutationObserver 监听菜单项 .on）。
       定位与浮层出口同 #tlWsFitMenuList 实测口径：菜单挂 body（躲开 .t-stage 潜在堆叠
       上下文与工具轨图标钮规则越界），开启时按触发钮 rect 定位（left=rect.left、top=rect.bottom+4）。 */
    (function () {
      var btn = $('mtnPipeMenuBtn'), menu = $('mtnPipeMenuList');
      if (!btn || !menu) return;
      if (menu.parentNode !== document.body) document.body.appendChild(menu);
      function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
      function open() {
        if (!btn.getClientRects().length) return;
        var r = btn.getBoundingClientRect();
        menu.style.left = Math.round(r.left) + 'px';
        menu.style.top = Math.round(r.bottom + 4) + 'px';
        menu.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
      }
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (menu.hidden) open(); else close();
      });
      menu.addEventListener('click', function (e) { e.stopPropagation(); });
      var items = menu.querySelectorAll('.t-mtn-menu-item');
      Array.prototype.forEach.call(items, function (item) {
        item.addEventListener('click', function () { close(); });
      });
      document.addEventListener('click', close);
      document.addEventListener('keydown', function (e) {
        if ((e.key === 'Escape' || e.key === 'Esc') && !menu.hidden) { close(); e.stopPropagation(); }
      });
      function syncTrigger() {
        var active = menu.querySelector('.t-mtn-menu-item.on');
        btn.classList.toggle('on', !!active);
      }
      if (typeof MutationObserver === 'function') {
        var mo = new MutationObserver(syncTrigger);
        Array.prototype.forEach.call(items, function (item) {
          mo.observe(item, { attributes: true, attributeFilter: ['class'] });
        });
        syncTrigger();
      }
    })();
    if ($('mtnDeletePipeMode')) $('mtnDeletePipeMode').addEventListener('click', function () {
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'delete-pipe' ? 'select' : 'delete-pipe';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnDeletePipeMode' && mountainMode === 'delete-pipe');
      });
      drawCanvas(); mountainStatus(mountainMode === 'delete-pipe' ? '点击要删除的管段；关联的失效阀门或水源会一并清理，可撤销' : '已退出管段删除');
    });
    if ($('mtnInletMode')) $('mtnInletMode').addEventListener('click', function () {
      /* [v1181] 不再强制"先选分区才能进模式"：没选分区也能进，进去直接点分区选目标。 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'inlet' ? 'select' : 'inlet';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnInletMode' && mountainMode === 'inlet');
      });
      drawCanvas();
      mountainStatus(mountainMode === 'inlet'
        ? (state.mountain.operation && state.mountain.operation.flowMode === 'outlets' ? '点击支管末端填写流量、压力和轮灌组；再次点击可修改' : state.mountain.selectedZoneId
          ? '点支管端点白色圆点连接「' + (state.mountain.zones.find(function (z) { return z.id === state.mountain.selectedZoneId; }) || {}).name + '」；点其他分区可切换目标'
          : '先点画布上的一个分区，再点支管端点白色圆点连接')
        : '已退出分区接驳');
    });
    if ($('mtnSourceMode')) $('mtnSourceMode').addEventListener('click', function () {
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'source' ? 'select' : 'source';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnSourceMode' && mountainMode === 'source');
      });
      drawCanvas(); mountainStatus(mountainMode === 'source' ? '点击总管末端的白色圆点标记水源' : '已退出水源标记');
    });
    if ($('mtnElevationMode')) $('mtnElevationMode').addEventListener('click', function () {
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'elevation' ? 'select' : 'elevation';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnElevationMode' && mountainMode === 'elevation');
      });
      drawCanvas(); mountainStatus(mountainMode === 'elevation' ? '点击水源、阀门或中途管路节点，填写同一基准的实测高程；高点须设节点后登记' : '已退出高程填写');
    });
    if ($('mtnPipeEditMode')) $('mtnPipeEditMode').addEventListener('click', function () {
      /* [v1191 C 管段端点拖拽] 拖动管网节点调整端点：拖到节点并入 / 拖到管段中段 T 接拆分 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'pipe-edit' ? 'select' : 'pipe-edit';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnPipeEditMode' && mountainMode === 'pipe-edit');
      });
      drawCanvas(); mountainStatus(mountainMode === 'pipe-edit' ? '拖动管路端点（圆点手柄）调整走向：拖到既有节点并入 · 拖到管段中段 T 接 · 松手提交，Esc 取消' : '已退出端点拖拽');
    });
    if ($('mtnFittingsMode')) $('mtnFittingsMode').addEventListener('click', function () {
      /* [v1192 G 管件清单] 点管段挂管件清单（弯头/三通/变径 ζ 值），校核时自动算局部损失 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'fittings' ? 'select' : 'fittings';
      ['mtnExcludeMode','mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnFittingsMode' && mountainMode === 'fittings');
      });
      drawCanvas(); mountainStatus(mountainMode === 'fittings' ? '点一根管段挂管件清单（格式：90°弯头=3,三通分支=1,变径=1，留空清除）；水力校核时「逐段局部损失」留空即按清单自动算' : '已退出管件清单');
    });
    $('mtnUndo').addEventListener('click', function () { mountainUndoRedo(mountainUndo, mountainRedo, '撤销'); });
    $('mtnRedo').addEventListener('click', function () { mountainUndoRedo(mountainRedo, mountainUndo, '重做'); });
    var svg = $('tCanvas');
    /* [v1173] 手柄命中仲裁：SVG 事件只会打到「最上面」的那个元素，
       顶点/中点重叠或靠近时，用户明明想拖顶点却经常被 ⊕ 抢走。
       这里改为按「像素距离 + 顶点优先」挑最近手柄，比 e.target.closest 更贴近操作意图。 */
    function mountainPickZoneHandle(e) {
      var els = svg.querySelectorAll('[data-mtn-vertex],[data-mtn-mid]');
      if (!els.length) return null;
      var best = null, bestScore = Infinity;
      for (var i = 0; i < els.length; i++) {
        var el = els[i], rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        var d = Math.hypot(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2));
        if (d > rect.width / 2 + 6) continue;   /* 视觉半径外 6px 内也算有效命中 */
        var score = d - (el.hasAttribute('data-mtn-vertex') ? 5 : 0);
        if (score < bestScore) { bestScore = score; best = el; }
      }
      return best;
    }
    svg.addEventListener('pointerdown', function (e) {
      /* [v1171] 折线也是「逐点点击」（与 v1166 的多边形同理）：mountainCut 激活时
         pointerdown 必须继续落到 split 分支加下一个顶点。旧守卫把 mountainCut 一并拦掉，
         导致画完第一个点后续点击全部失效（真凶）。只有拖画类的 road/vertex 才拦重入。
         [v1185] 管路同样改「逐点点击」：mountainPipe 激活时 pointerdown 继续落到管路分支
         加下一个顶点（与 mountainCut 同理），不再拦重入。 */
      if (mountainVertexDrag || mountainMidInsert || mountainPipeNodeDrag) return;
      if (mountainCut && mountainMode !== 'split') return;
      if (mountainMode === 'merge') {
        var mergeTarget = e.target.closest && e.target.closest('[data-mtn-zone]');
        if (!mergeTarget) return;
        var nextId = mergeTarget.getAttribute('data-mtn-zone');
        if (!mountainMergeFirstId) {
          mountainMergeFirstId = nextId; state.mountain.selectedZoneId = nextId; mountainSyncGroupInput(); drawCanvas();
          mountainStatus('已选第一个分区；请点击相邻的第二个分区');
          e.preventDefault(); e.stopPropagation(); return;
        }
        if (nextId === mountainMergeFirstId) { mountainStatus('请选择另一个相邻分区'); e.preventDefault(); e.stopPropagation(); return; }
        var first = state.mountain.zones.find(function (zone) { return zone.id === mountainMergeFirstId; });
        var second = state.mountain.zones.find(function (zone) { return zone.id === nextId; });
        if (!first || !second) { mountainMergeFirstId = null; mountainStatus('分区已变化，请重新选择'); e.preventDefault(); e.stopPropagation(); return; }
        if (first.componentId !== second.componentId) {
          mountainMergeFirstId = null;
          mountainStatus('分属不同有效灌溉块的分区不能合并；块与块之间互不干扰');
          e.preventDefault(); e.stopPropagation(); return;
        }
        var inlets = state.mountain.network && state.mountain.network.zoneInlets || [];
        if (!Array.isArray(inlets) || inlets.some(function (inlet) { return !inlet || typeof inlet.zoneId !== 'string'; })) {
          mountainStatus('分区接驳数据无效，未合并分区'); e.preventDefault(); e.stopPropagation(); return;
        }
        if (first.valveId || second.valveId || inlets.some(function (inlet) { return inlet.zoneId === first.id || inlet.zoneId === second.id; })) {
          mountainStatus('分区已连接支管阀门；请先删除对应支管再合并'); e.preventDefault(); e.stopPropagation(); return;
        }
        var groups = state.mountain.operation && state.mountain.operation.groups || [];
        if (!Array.isArray(groups) || groups.some(function (group) { return !group || !Array.isArray(group.zoneIds); })) {
          mountainStatus('轮灌分组数据无效，未合并分区'); e.preventDefault(); e.stopPropagation(); return;
        }
        var membership = function (id) { return groups.map(function (group, at) { return group.zoneIds.indexOf(id) >= 0 ? at : -1; }).filter(function (at) { return at >= 0; }).join(','); };
        if (membership(first.id) !== membership(second.id)) {
          mountainStatus('两区轮灌组不同，先调整轮灌分组再合并'); e.preventDefault(); e.stopPropagation(); return;
        }
        var operation = state.mountain.operation || {};
        var mergedParams = MountainF && MountainF.mergeZoneParams(operation.zoneParams, operation.agronomy, first.id, second.id);
        if (!mergedParams || !mergedParams.ok) {
          mountainStatus('两区灌溉方式或参数不同，请先在第②步统一参数再合并'); e.preventDefault(); e.stopPropagation(); return;
        }
        var merged = MountainG && MountainG.mergeZones(first, second, { newId: first.id, newName: (first.name || first.id) + '+' + (second.name || second.id) });
        if (!merged || !merged.ok || !merged.zone) {
          var mergeError = merged && merged.errors && merged.errors[0];
          mountainStatus(mergeError && mergeError.detail && mergeError.detail.reason === 'shared-edge-not-snapped'
            ? '两区边界尚未贴合，请先点“共享边吸附”' : '合并未提交：' + (mergeError && mergeError.code || '请检查相邻边界和锁定状态'));
          e.preventDefault(); e.stopPropagation(); return;
        }
        var otherZones = state.mountain.zones.filter(function (zone) { return zone.id !== first.id && zone.id !== second.id; });
        var checkedMerge = MountainG.validateZone(merged.zone, { site: state.mountain.site, others: otherZones });
        if (!checkedMerge.ok) { mountainStatus('合并后未通过园区或重叠校验，原分区保留'); e.preventDefault(); e.stopPropagation(); return; }
        if (mountainSaveMutation('两个分区已合并', function (draft) {
          draft.operation = Object.assign({}, draft.operation || {}, { zoneParams: mergedParams.zoneParams });
          draft.zones = draft.zones.map(function (zone) { return zone.id === first.id ? checkedMerge.zone : zone; }).filter(function (zone) { return zone.id !== second.id; });
          if (draft.operation && Array.isArray(draft.operation.groups)) draft.operation.groups = draft.operation.groups.map(function (group) {
            return Object.assign({}, group, { zoneIds: group.zoneIds.filter(function (id) { return id !== second.id; }) });
          });
          draft.selectedZoneId = first.id;
        })) mountainMergeFirstId = null;
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (mountainMode === 'delete-pipe') {
        var pipeTarget = e.target.closest && e.target.closest('[data-mtn-pipe]');
        if (!pipeTarget) return;
        var removed = MountainN && MountainN.removeRoute(state.mountain, pipeTarget.getAttribute('data-mtn-pipe'));
        if (!removed || !removed.ok) { mountainStatus('管段未删除：' + (removed && removed.error || '模块不可用')); return; }
        mountainSaveMutation('管段已删除', function (m) {
          m.zones = removed.draft.zones; m.devices = removed.draft.devices; m.network = removed.draft.network;
        });
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (mountainMode === 'fittings') {
        var targetPipe=e.target.closest && e.target.closest('[data-mtn-pipe]');
        if(targetPipe) mountainInspectObject('pipe',targetPipe.getAttribute('data-mtn-pipe'));
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (mountainMode === 'elevation') {
        var targetNode=e.target.closest && e.target.closest('[data-mtn-elevation-node],[data-mtn-graph-node]');
        if(targetNode) mountainInspectObject('node',targetNode.getAttribute('data-mtn-elevation-node') || targetNode.getAttribute('data-mtn-graph-node'));
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (mountainMode === 'source') {
        var sourceTarget = e.target.closest && e.target.closest('[data-mtn-source-node]');
        if (!sourceTarget) return;
        var source = MountainN && MountainN.markSource(state.mountain, sourceTarget.getAttribute('data-mtn-source-node'));
        if (!source || !source.ok) { mountainStatus('水源未保存：' + (source && source.error || '模块不可用')); return; }
        mountainSaveMutation('已标记水源', function (m) { m.devices = source.draft.devices; m.network = source.draft.network; });
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (mountainMode === 'inlet') {
        var inlet = e.target.closest && e.target.closest('[data-mtn-inlet-node]');
        if (!inlet) {
          /* [v1181] 模式内直接点分区切换连接目标，不用退出再进；
             已接的分区点了只提示，不改变选中（防误触打乱批量节奏）。 */
          var inletZoneHit = e.target.closest && e.target.closest('[data-mtn-zone]');
          if (!inletZoneHit) return;
          var inletZone = state.mountain.zones.find(function (z) { return z.id === inletZoneHit.getAttribute('data-mtn-zone'); });
          if (!inletZone) return;
          var inletZoneLinked = inletZone.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
            state.mountain.network.zoneInlets.some(function (item) { return item && item.zoneId === inletZone.id; });
          if (inletZoneLinked) {
            mountainStatus('「' + (inletZone.name || inletZone.id) + '」已接支管阀门；要重接请先删除对应支管');
          } else {
            state.mountain.selectedZoneId = inletZone.id; mountainSyncGroupInput(); drawCanvas();
            mountainStatus('已选「' + (inletZone.name || inletZone.id) + '」（未接）· 点支管端点白色圆点连接');
          }
          e.preventDefault(); e.stopPropagation(); return;
        }
        if (state.mountain.operation && state.mountain.operation.flowMode === 'outlets') {
          mountainInspectObject('node',inlet.getAttribute('data-mtn-inlet-node'),inlet.getAttribute('data-mtn-inlet-segment'));
          e.preventDefault(); e.stopPropagation(); return;
        }
        if (!state.mountain.selectedZoneId) { mountainStatus('先点画布上的一个分区，再点支管端点连接'); e.preventDefault(); e.stopPropagation(); return; }
        var linked = MountainN && MountainN.linkZoneInlet(state.mountain, state.mountain.selectedZoneId,
          inlet.getAttribute('data-mtn-inlet-segment'), inlet.getAttribute('data-mtn-inlet-node'));
        if (!linked || !linked.ok) { mountainStatus('分区接驳未保存：' + (linked && linked.error || '模块不可用')); return; }
        if (linked.warnings && linked.warnings.some(function (w) { return w.code === 'inlet-outside-zone'; })) {
          if (!confirm('该支管末端位于所选分区之外，请核对是否选错分区。确认按现场特殊接法连接吗？')) { mountainStatus('已取消区外接入，原分区和管路保持不变'); return; }
          linked.draft.network.zoneInlets[linked.draft.network.zoneInlets.length - 1].outsideZoneConfirmed = true;
        }
        var savedInlet = mountainSaveMutation('分区已接到支管阀门', function (m) {
          m.zones = linked.draft.zones; m.devices = linked.draft.devices; m.network = linked.draft.network;
        });
        /* [v1181] 接入成功后自动选下一个未接分区：批量接驳 = 连点空闲端点即可，不用反复进出模式 */
        if (savedInlet !== false && state.mountain && Array.isArray(state.mountain.zones)) {
          var zsAfter = state.mountain.zones, insAfter = state.mountain.network && state.mountain.network.zoneInlets || [];
          var linkedCount = zsAfter.filter(function (z) {
            return z.valveId || insAfter.some(function (item) { return item && item.zoneId === z.id; });
          }).length;
          var nextZone = zsAfter.find(function (z) {
            return !z.valveId && !insAfter.some(function (item) { return item && item.zoneId === z.id; });
          });
          if (nextZone) {
            state.mountain.selectedZoneId = nextZone.id; mountainSyncGroupInput(); drawCanvas();
            mountainStatus('已接 ' + linkedCount + '/' + zsAfter.length + ' · 已自动选下一个未接「' + (nextZone.name || nextZone.id) + '」· 点下一根支管端点继续');
          } else {
            mountainStatus('全部分区已接驳（' + linkedCount + '/' + zsAfter.length + '）· 可进入水力校核');
          }
        }
        e.preventDefault(); e.stopPropagation(); return;
      }
      if(mountainMode==='select') {
        var objectNode=e.target.closest && e.target.closest('[data-mtn-graph-node]'),objectPipe=e.target.closest && e.target.closest('[data-mtn-pipe]');
        if(objectNode || objectPipe) {
          var selectedNodeId=objectNode && objectNode.getAttribute('data-mtn-graph-node');
          var leaf=(state.mountain.network.segments || []).filter(function(s){return s.fromNodeId===selectedNodeId || s.toNodeId===selectedNodeId;});
          mountainInspectObject(objectNode?'node':'pipe',objectNode?selectedNodeId:objectPipe.getAttribute('data-mtn-pipe'),leaf.length===1 && leaf[0].kind==='branch'?leaf[0].id:null);
          e.preventDefault();e.stopPropagation();drawCanvas();return;
        }
      }
      var handleEl = mountainPickZoneHandle(e);
      if (mountainMode === 'pipe-edit' && e.button === 0) {
        /* [v1191] 端点拖拽：命中节点手柄开拖（手柄在 pipe-edit 模式最上层，closest 即可） */
        var nodeDragTarget = e.target.closest && e.target.closest('[data-mtn-node]');
        if (!nodeDragTarget) return;
        var dragNodeId = nodeDragTarget.getAttribute('data-mtn-node');
        var dragNode = state.mountain.network && Array.isArray(state.mountain.network.nodes) &&
          state.mountain.network.nodes.find(function (item) { return item && item.id === dragNodeId && Array.isArray(item.point); });
        if (!dragNode) return;
        mountainPipeNodeDrag = { nodeId: dragNodeId, origin: dragNode.point.slice(), point: dragNode.point.slice(), snap: null };
        mountainDrawingPointerId = e.pointerId;
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* document fallback */ }
        e.preventDefault(); e.stopPropagation(); drawCanvas();
        return;
      }
      if (mountainMode === 'select' && handleEl && e.button === 0 && handleEl.hasAttribute('data-mtn-vertex')) {
        /* [v1173] 顶点命中由像素距离仲裁（顶点优先），不再被中点 ⊕ 抢走。 */
        var vertexZoneId = handleEl.getAttribute('data-mtn-zone');
        var vertexZone = (state.mountain.zones || []).find(function (z) { return z.id === vertexZoneId; });
        if (!vertexZone) return;
        if (vertexZone.locked) { mountainStatus('此分区已锁定，先解锁再编辑'); e.stopPropagation(); return; }
        var vertexIndex = Number(handleEl.getAttribute('data-mtn-vertex'));
        var origin = vertexZone.polygon.outer[vertexIndex];
        if (!origin) return;
        var previewZones = state.mountain.zones.map(function (z) {
          var indices = [];
          z.polygon.outer.forEach(function (pt, at) { if (Math.hypot(pt[0] - origin[0], pt[1] - origin[1]) <= 1e-6) indices.push(at); });
          return { id: z.id, ring: z.polygon.outer.map(function (pt) { return pt.slice(); }), indices: indices };
        }).filter(function (item) { return item.indices.length; });
        mountainVertexDrag = { zoneId: vertexZoneId, vertexIndex: vertexIndex, origin: origin.slice(), point: origin.slice(), previewZones: previewZones };
        mountainDrawingPointerId = e.pointerId;
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* document fallback */ }
        e.preventDefault(); e.stopPropagation();
        return;
      }
      if (mountainMode === 'add-vertex' && handleEl && e.button === 0 && handleEl.hasAttribute('data-mtn-mid')) {
        /* [v1171] 中点 ⊕：按下记录目标边，抬起在该边插点；拖动时实时预览（落点吸附到边）。 */
        var midZoneId = handleEl.getAttribute('data-mtn-zone');
        var midZone = (state.mountain.zones || []).find(function (z) { return z.id === midZoneId; });
        if (!midZone) return;
        if (midZone.locked) { mountainStatus('此分区已锁定，先解锁再编辑'); e.stopPropagation(); return; }
        var midEdge = Number(handleEl.getAttribute('data-mtn-mid'));
        var midRing = midZone.polygon.outer;
        var ma = midRing[midEdge], mb = midRing[(midEdge + 1) % midRing.length];
        if (!ma || !mb) return;
        var midDefault = [(ma[0] + mb[0]) / 2, (ma[1] + mb[1]) / 2];
        mountainMidInsert = { zoneId: midZoneId, edgeIndex: midEdge, point: midDefault.slice(), origin: midDefault.slice() };
        mountainDrawingPointerId = e.pointerId;
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* document fallback */ }
        e.preventDefault(); e.stopPropagation(); drawCanvas();
        return;
      }
      var zoneEl = e.target.closest && e.target.closest('[data-mtn-zone]');
      if (mountainMode === 'road' || mountainMode === 'exclude') {
        if (!state.mountain.site) { mountainStatus('请先用当前地块建立园区'); return; }
        var rp = svgPointFromEvent(e); if (!rp) return;
        var roadStart = mountainLocalPoint([rp.x, mountainFlip - rp.y]);
        if (!mountainRoad) mountainRoad = { points: [], cursor: null, pendingDbl: false, exclusion: mountainMode === 'exclude' };
        var roadDone = mountainAddDrawingPoint(mountainRoad, roadStart, e);
        if (roadDone && mountainRoad.points.length >= 2) mountainFinishRoad();
        else drawCanvas();
        e.preventDefault(); e.stopPropagation();
        return;
      }
      if (mountainMode === 'branch' || mountainMode === 'main' || mountainMode === 'trunk') {
        /* [v1185] 管路折线化（用户：画总管/主管/支管都用折线画，一段一段直线段，
           不要任意曲线——现实里水管就是一段一段接起来的）：
           落点只由 pointerdown 产生——首点开线，其后每次点击加一个顶点；
           移动只更新橡皮筋预览；原地双击/Enter 提交，Backspace 撤点，Esc 取消。 */
        var pipePt = svgPointFromEvent(e); if (!pipePt) return;
        var pipeLocal = mountainLocalPoint([pipePt.x, mountainFlip - pipePt.y]);
        if (!mountainPipe) mountainPipe = { kind: mountainMode, points: [], cursor: null, pendingDbl: false };
        var pipeDone = mountainAddDrawingPoint(mountainPipe, pipeLocal, e);
        e.preventDefault(); e.stopPropagation();
        if (pipeDone && mountainPipe.points.length >= 2) mountainFinishPipe();
        else drawCanvas();
        return;
      }
      if (mountainMode !== 'split') {
        if (!zoneEl) return;
        var selectedId = zoneEl.getAttribute('data-mtn-zone');
        if(!mountainInspectObject('zone',selectedId))return;
        state.mountain.selectedZoneId = selectedId; mountainSyncGroupInput(); drawCanvas();
        e.stopPropagation();
        return;
      }
      if (mountainCutPreview) {
        mountainStatus('画线已结束，请点“确认分区并结束”保存，或“继续画线”修改');
        e.preventDefault(); e.stopPropagation(); return;
      }
      /* [v1172] 折线分区＝先点目标、再逐点画。v1171 把「点目标分区」同时当成第 1 个顶点：
         二次切“留下来的区”时先点它选目标，再从外侧起笔，折线会先回到区内再穿出，
         形成折返尖刺被 splitCommit 判 self-intersect（现场报 invalid-split-line）。
         现在第 1 下点分区只选目标（不落点），之后所有落点固定切这个目标，
         首点落在相邻分区/空白也不会把目标跳走。 */
      var p = svgPointFromEvent(e); if (!p) return;
      var at = mountainLocalPoint([p.x, mountainFlip - p.y]);
      if (!mountainCut && !mountainSplitTargetPicked) {
        if (!zoneEl) {
          mountainStatus('先点一下要切分的分区作为目标（这一下不落点）');
          mountainFlashStatus(); e.preventDefault(); e.stopPropagation(); return;
        }
        var pickId = zoneEl.getAttribute('data-mtn-zone');
        var pickZone = state.mountain.zones.find(function (z) { return z.id === pickId; });
        if (!pickZone) { mountainStatus('目标分区已变化，请重新点选'); e.preventDefault(); e.stopPropagation(); return; }
        var selectedComp = typeof mountainSelectedComponentId !== 'undefined' ? mountainSelectedComponentId : null;
        if (selectedComp && pickZone.componentId && pickZone.componentId !== selectedComp) {
          mountainStatus('该分区属于其它有效灌溉块；折线分区只作用于当前所选块，请先在左侧「有效灌溉块」切换所选块');
          e.preventDefault(); e.stopPropagation(); return;
        }
        if (pickZone.locked) { mountainStatus('此分区已锁定，先解锁再编辑'); e.preventDefault(); e.stopPropagation(); return; }
        if (pickZone.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
            state.mountain.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === pickZone.id; })) {
          mountainStatus('此分区已连接支管阀门；先删除对应支管，再调整分区边界'); e.preventDefault(); e.stopPropagation(); return;
        }
        state.mountain.selectedZoneId = pickId;
        mountainSplitTargetPicked = true;
        mountainSyncGroupInput(); drawCanvas();
        mountainStatus('已选「' + (pickZone.name || pickId) + '」；现在逐点画线，两端到边界或外侧，再点“结束画线并预览”（或双击末点 / Enter）；选错分区可点“重选分区”');
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (!mountainCut) {
        var id = state.mountain.selectedZoneId;
        var zone = state.mountain.zones.find(function (z) { return z.id === id; });
        if (!zone) {
          mountainSplitTargetPicked = false;
          mountainStatus('目标分区已变化，请重新点选目标'); e.preventDefault(); e.stopPropagation(); return;
        }
        if (zone.locked) { mountainStatus('此分区已锁定，先解锁再编辑'); e.preventDefault(); e.stopPropagation(); return; }
        if (zone.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
            state.mountain.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === zone.id; })) {
          mountainStatus('此分区已连接支管阀门；先删除对应支管，再调整分区边界'); e.preventDefault(); e.stopPropagation(); return;
        }
        /* [v1172] 首点可在分区外：目标由上一步点选的分区锁定，不随落点跳到相邻分区。
           真正「能否切成两块」由提交时的 splitCommit 几何判定，不在落点阶段拦。 */
        mountainCut = { zoneId: id, points: [], cursor: null, pendingDbl: false };
      }
      var cutDone = mountainAddDrawingPoint(mountainCut, at, e);
      e.preventDefault(); e.stopPropagation(); drawCanvas();
      if (cutDone && mountainCut.points.length >= 2) {
        mountainCut.pendingDbl = false; /* 原生 dblclick 随后到达时不得绕过预览确认。 */
        mountainFinishCut(false);
      }
    });
    svg.addEventListener('pointermove', function (e) {
      if (!mountainCut && !mountainRoad && !mountainPipe && !mountainVertexDrag && !mountainMidInsert && !mountainPipeNodeDrag) return;
      if (mountainDrawingPointerId != null && e.pointerId !== mountainDrawingPointerId) return;
      var p = svgPointFromEvent(e); if (!p) return;
      var local = mountainLocalPoint([p.x, mountainFlip - p.y]);
      if (mountainPipeNodeDrag) {
        /* [v1191] 端点拖拽：跟手 + 吸附预览（排除被拖节点自身及其相邻管段，防自环） */
        mountainPipeNodeDrag.point = local;
        var dragNet = state.mountain.network;
        var dragExSegs = dragNet && Array.isArray(dragNet.segments)
          ? dragNet.segments.filter(function (s) { return s && (s.fromNodeId === mountainPipeNodeDrag.nodeId || s.toNodeId === mountainPipeNodeDrag.nodeId); }).map(function (s) { return s.id; })
          : [];
        var nodeSnapHit = mountainSnapTarget({ x: local[0], y: local[1] }, { excludeNode: mountainPipeNodeDrag.nodeId, excludeSegmentIds: dragExSegs });
        mountainPipeNodeDrag.snap = nodeSnapHit ? { x: nodeSnapHit.x, y: nodeSnapHit.y, kind: nodeSnapHit.kind } : null;
        mountainStatus('端点拖拽中：松手提交' + (nodeSnapHit ? ' · ★将' + (nodeSnapHit.kind === 'node' ? '并入既有节点' : 'T 接拆分管段') : '') + ' · Esc 取消');
        e.preventDefault(); e.stopPropagation(); drawCanvas(); return;
      }
      if (mountainMidInsert) {
        /* [v1171] ⊕ 拖动：记录光标位置，渲染层投影吸附到边并预览插点。 */
        mountainMidInsert.point = local;
        mountainStatus('边上插点：拖动到边上合适位置松手即增加边界点（会吸附到边）· Esc 取消');
        e.preventDefault(); e.stopPropagation(); drawCanvas(); return;
      }
      if (mountainVertexDrag) {
        mountainVertexDrag.point = local;
        mountainVertexDrag.previewZones.forEach(function (item) { item.indices.forEach(function (index) { item.ring[index] = local; }); });
        e.preventDefault(); e.stopPropagation(); drawCanvas(); return;
      }
      if (mountainCut) {
        /* [v1171] 逐点模式：移动只更新橡皮筋预览，不采点；落点由 pointerdown 负责。 */
        if (mountainCutPreview) return; /* 预览阶段固定折线，不再把鼠标移动解释为继续画线。 */
        mountainCut.cursor = { x: local[0], y: local[1] };
        mountainStatus('折线分区：' + mountainCut.points.length + ' 点 · 继续点击让折线两端穿出分区边界'
          + ' · 双击/Enter 提交 · Backspace 撤销上一点 · Esc 取消');
        e.preventDefault(); e.stopPropagation(); drawCanvas(); return;
      }
      if (mountainPipe) {
        /* [v1186] 逐点管路：移动只更新橡皮筋预览，不采点（落点由 pointerdown 负责）；
           端点接近既有节点/管路时给出磁吸预览（提交时 addRoute 会按同一容差吸附）。 */
        mountainPipe.cursor = { x: local[0], y: local[1] };
        var snapHit = mountainSnapTarget({ x: local[0], y: local[1] });
        mountainPipe.snap = snapHit ? { x: snapHit.x, y: snapHit.y, kind: snapHit.kind } : null;
        mountainStatus('画' + (mountainPipe.kind === 'trunk' ? '总管' : mountainPipe.kind === 'main' ? '主管' : '支管') + '：' + mountainPipe.points.length + ' 点 · 继续点击加一段直线 · 双击/Enter 提交 · Backspace 撤点 · Esc 取消'
          + (snapHit ? ' · ★端点将吸附' + (snapHit.kind === 'node' ? '既有节点' : '管路并生成节点') : ''));
        e.preventDefault(); e.stopPropagation(); drawCanvas(); return;
      }
      if (mountainRoad) {
        mountainRoad.cursor = { x: local[0], y: local[1] };
      }
      e.preventDefault(); e.stopPropagation(); drawCanvas();
    });
    svg.addEventListener('pointerup', function (e) {
      if (!mountainCut && !mountainRoad && !mountainPipe && !mountainVertexDrag && !mountainMidInsert && !mountainPipeNodeDrag) return;
      if (mountainDrawingPointerId != null && e.pointerId !== mountainDrawingPointerId) return;
      e.preventDefault(); e.stopPropagation();
      /* [v1171] 逐点折线是「逐点点击」而不是拖画，抬起鼠标不能提交；落点由 pointerdown 处理。 */
      if (mountainCut) return;
      /* [v1185] 逐点管路同理：抬起不提交，提交走原地双击/Enter。 */
      if (mountainPipe || mountainRoad) return;
      mountainCaptureReleasePoint(e);
      if (mountainPipeNodeDrag) mountainFinishPipeNodeDrag();
      else if (mountainMidInsert) mountainFinishMidInsert();
      else if (mountainVertexDrag) mountainFinishVertexDrag(); else if (mountainRoad) mountainFinishRoad();
    });
    svg.addEventListener('pointercancel', function (e) {
      if (mountainDrawingPointerId == null || e.pointerId === mountainDrawingPointerId) mountainCancelDrawing();
    });
    /* Pointer capture is not universal; document fallback completes a sketch released outside SVG. */
    document.addEventListener('pointermove', function (e) {
      if (mountainDrawingPointerId == null || e.pointerId !== mountainDrawingPointerId || svg.contains(e.target)) return;
      if (!mountainCut && !mountainRoad && !mountainPipe && !mountainVertexDrag && !mountainMidInsert && !mountainPipeNodeDrag) return;
      /* [v1171] 逐点模式下折线在 document fallback 只更新橡皮筋预览，不采点。 */
      if (mountainCut) {
        var cp = svgPointFromEvent(e); if (!cp) return;
        var cl = mountainLocalPoint([cp.x, mountainFlip - cp.y]);
        mountainCut.cursor = { x: cl[0], y: cl[1] };
        e.preventDefault(); drawCanvas(); return;
      }
      var p = svgPointFromEvent(e); if (!p) return;
      var local = mountainLocalPoint([p.x, mountainFlip - p.y]);
      if (mountainPipeNodeDrag) {
        /* [v1191] fallback 同 svg 主路：跟手 + 吸附预览 */
        mountainPipeNodeDrag.point = local;
        var fbNet = state.mountain.network;
        var fbExSegs = fbNet && Array.isArray(fbNet.segments)
          ? fbNet.segments.filter(function (s) { return s && (s.fromNodeId === mountainPipeNodeDrag.nodeId || s.toNodeId === mountainPipeNodeDrag.nodeId); }).map(function (s) { return s.id; })
          : [];
        var fbSnapHit = mountainSnapTarget({ x: local[0], y: local[1] }, { excludeNode: mountainPipeNodeDrag.nodeId, excludeSegmentIds: fbExSegs });
        mountainPipeNodeDrag.snap = fbSnapHit ? { x: fbSnapHit.x, y: fbSnapHit.y, kind: fbSnapHit.kind } : null;
        e.preventDefault(); drawCanvas(); return;
      }
      if (mountainMidInsert) {
        mountainMidInsert.point = local;
        e.preventDefault(); drawCanvas(); return;
      }
      if (mountainVertexDrag) {
        mountainVertexDrag.point = local;
        mountainVertexDrag.previewZones.forEach(function (item) { item.indices.forEach(function (index) { item.ring[index] = local; }); });
        e.preventDefault(); drawCanvas(); return;
      }
      if (mountainPipe) {
        /* [v1185] 逐点管路同理：fallback 移动只更新橡皮筋。 */
        mountainPipe.cursor = { x: local[0], y: local[1] };
        e.preventDefault(); drawCanvas(); return;
      }
      if (mountainRoad) {
        mountainRoad.cursor = { x: local[0], y: local[1] };
      }
      e.preventDefault(); drawCanvas();
    });
    document.addEventListener('pointerup', function (e) {
      if (mountainDrawingPointerId == null || e.pointerId !== mountainDrawingPointerId || (!mountainCut && !mountainRoad && !mountainPipe && !mountainVertexDrag && !mountainMidInsert && !mountainPipeNodeDrag)) return;
      e.preventDefault();
      /* [v1171] 逐点折线抬起不提交（落点已由 pointerdown 完成）。 */
      if (mountainCut) return;
      /* [v1185] 逐点管路同理：抬起不提交，提交走原地双击/Enter。 */
      if (mountainPipe || mountainRoad) return;
      mountainCaptureReleasePoint(e);
      if (mountainPipeNodeDrag) mountainFinishPipeNodeDrag();
      else if (mountainMidInsert) mountainFinishMidInsert();
      else if (mountainVertexDrag) mountainFinishVertexDrag(); else if (mountainRoad) mountainFinishRoad();
    });
    window.addEventListener('blur', function () { mountainCancelDrawing(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) mountainCancelDrawing(); });
    svg.addEventListener('dblclick', function (e) {
      if (mountainCut) {
        /* [v1171] 逐点折线：浏览器会把「快速点两个不同位置」也判成 dblclick。
           只有 pointerdown 已判定为「原地重复落点」（pendingDbl）才是真双击⇒提交；
           否则忽略，继续逐点绘制。Enter 始终可提交。 */
        e.preventDefault();
        if (mountainCut.pendingDbl) { e.stopPropagation(); mountainFinishCut(); }
        return;
      }
      if (mountainPipe) {
        /* [v1185] 与折线分区同款（v1171）：只有「原地重复落点」（pendingDbl）的真双击才提交；
           快速点两个不同位置被浏览器判成 dblclick 时继续逐点绘制。Enter 始终可提交。 */
        e.preventDefault();
        if (mountainPipe.pendingDbl) { e.stopPropagation(); mountainFinishPipe(); }
        return;
      }
      if (mountainRoad && mountainRoad.pendingDbl) { e.preventDefault(); e.stopPropagation(); mountainFinishRoad(); }
    });
    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      /* [v1169] Esc 取消任何绘制中的状态（此前完全没有键盘取消途径，画错只能乱画一气）。 */
      if (e.key === 'Escape' && mtnSat.picking) { e.preventDefault(); mountainSatPickCancel(); return; }
      if (e.key === 'Escape' && mountainMode === 'add-vertex') {
        e.preventDefault(); mountainCancelDrawing(); mountainMode = 'select';
        if ($('mtnAddVertexMode')) $('mtnAddVertexMode').classList.remove('on');
        drawCanvas(); mountainStatus('已返回移动顶点'); return;
      }
      if (e.key === 'Escape' && (mountainMode === 'trunk' || mountainMode === 'main' || mountainMode === 'branch' || mountainMode === 'road' || mountainMode === 'exclude' || mountainMode === 'split')) {
        e.preventDefault(); mountainCancelDrawingTool(); return;
      }
      if (e.key === 'Escape' && (mountainCut || mountainRoad || mountainPipe || mountainVertexDrag || mountainPipeNodeDrag)) {
        e.preventDefault(); mountainCancelDrawing(); return;
      }
      /* [v1171] Enter 提交：逐点折线的「确认键」。[v1185] 逐点管路同样用 Enter 提交。 */
      if (e.key === 'Enter' && e.repeat) { e.preventDefault(); return; }
      if (e.key === 'Enter') {
        if (mountainCut) { e.preventDefault(); mountainFinishCut(!!mountainCutPreview); return; }
        if (mountainPipe) { e.preventDefault(); mountainFinishPipe(); return; }
        if (mountainRoad) { e.preventDefault(); mountainFinishRoad(); return; }
        return;
      }
      /* [v1171] Backspace/Delete 撤销上一点：画错一个点不再被迫全部重来。
         [v1185] 逐点管路同样支持撤点；撤完全部点即取消本次绘制。 */
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (!mountainCut && !mountainPipe && !mountainRoad) return;
        e.preventDefault();
        var drawing = mountainCut || mountainPipe || mountainRoad;
        mountainCutPreview = null;
        if (!drawing.points.length) return;
        drawing.points.pop();
        drawing.pendingDbl = false; drawing.lastClick = null;
        var left = drawing.points.length;
        if (!left) {
          if (drawing === mountainCut) {
            mountainCut = null; mountainSplitTargetPicked = false; drawCanvas();
            mountainStatus('已撤完全部点，折线分区取消；请重新点选目标分区');
          } else {
            mountainPipe = null; mountainRoad = null; drawCanvas();
            mountainStatus('已撤完全部点，管路绘制取消');
          }
          return;
        }
        drawCanvas();
        var bkLabel = drawing === mountainCut ? '折线分区' : drawing === mountainRoad ? (drawing.exclusion ? '扣除区域' : '道路')
          : (drawing.kind === 'trunk' ? '总管' : drawing.kind === 'main' ? '主管' : '支管');
        mountainStatus(bkLabel + '：已撤销一个点，剩 ' + left + ' 点 · 双击/Enter 提交 · Esc 取消');
      }
    });
  }

  function mountainCaptureReleasePoint(e) {
    var point = svgPointFromEvent(e);
    if (!point) return;
    var local = mountainLocalPoint([point.x, mountainFlip - point.y]);
    if (!Array.isArray(local) || !isFinite(local[0]) || !isFinite(local[1])) return;
    if (mountainMidInsert) { mountainMidInsert.point = local; return; }
    if (mountainVertexDrag) {
      mountainVertexDrag.point = local;
      mountainVertexDrag.previewZones.forEach(function (item) {
        item.indices.forEach(function (index) { item.ring[index] = local; });
      });
      return;
    }
    /* [v1171] 折线逐点模式：抬起不补点，落点只在 pointerdown 产生。
       [v1185] 逐点管路同理（pointerup 已提前 return）；本函数现在只服务道路拖画。 */
    var drawing = mountainRoad;
    if (!drawing || !drawing.points.length) return;
    var last = drawing.points[drawing.points.length - 1];
    if (Math.hypot(local[0] - last.x, local[1] - last.y) > 1e-6) drawing.points.push({ x: local[0], y: local[1] });
  }

  function svgPointFromEvent(e) {
    var svg = $('tCanvas');
    var pt = svg.createSVGPoint ? svg.createSVGPoint() : null;
    if (!pt) return null;
    pt.x = e.clientX; pt.y = e.clientY;
    var ctm = svg.getScreenCTM();
    if (!ctm) return null;
    return pt.matrixTransform(ctm.inverse());
  }

  function initCanvasNav() {
    var wrap = $('canvasWrap'), svg = $('tCanvas');
    if (!wrap || !svg) return;

    /* 滚轮缩放（以鼠标位置为锚） */
    wrap.addEventListener('wheel', function (e) {
      if (!canvasView) return;
      e.preventDefault();
      var p = svgPointFromEvent(e);
      if (p) canvasZoomAt(p, e.deltaY > 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });

    /* 拖拽平移（grab / grabbing；拖拽期间缩放比例不变，用起点 CTM 换算） */
    var pan = null;
    wrap.addEventListener('pointerdown', function (e) {
      if (!canvasView || e.button !== 0) return;
      var ctm = svg.getScreenCTM();
      if (!ctm || !ctm.a) return;
      pan = { x: e.clientX, y: e.clientY, vx: canvasView.x, vy: canvasView.y, sx: ctm.a };
      wrap.classList.add('t-panning');
      if (e.preventDefault) e.preventDefault();
    });
    document.addEventListener('pointermove', function (e) {
      if (!pan) return;
      canvasView.x = pan.vx - (e.clientX - pan.x) / pan.sx;
      canvasView.y = pan.vy - (e.clientY - pan.y) / pan.sx;
      canvasApplyView();
    });
    document.addEventListener('pointerup', function () { if (pan) { pan = null; wrap.classList.remove('t-panning'); } });
    document.addEventListener('pointercancel', function () { if (pan) { pan = null; wrap.classList.remove('t-panning'); } });

    /* +/−/复位 按钮 */
    $('zoomIn').addEventListener('click', function () {
      if (canvasView) canvasZoomAt({ x: canvasView.x + canvasView.w / 2, y: canvasView.y + canvasView.h / 2 }, 1 / 1.3);
    });
    $('zoomOut').addEventListener('click', function () {
      if (canvasView) canvasZoomAt({ x: canvasView.x + canvasView.w / 2, y: canvasView.y + canvasView.h / 2 }, 1.3);
    });
    $('zoomReset').addEventListener('click', function () {
      if (canvasView) { canvasView = { x: canvasView.fx, y: canvasView.fy, w: canvasView.fw, h: canvasView.fh, w0: canvasView.fw, fx: canvasView.fx, fy: canvasView.fy, fw: canvasView.fw, fh: canvasView.fh }; canvasApplyView(); }
    });
  }

  /* ---------------- 回传主页 ---------------- */

  function elevationProfiles() {
    var pts = [];
    state.elevations.forEach(function (r) {
      if (r && r.data_type === 'rtk_xyz' && Array.isArray(r.point_list)) pts = pts.concat(r.point_list);
    });
    return state.plots.map(function (plot) {
      var inside = pts.filter(function (p) { return Number.isFinite(p && p.z) && D.pointInPolygon(p.x, p.y, plot.poly); });
      if (!inside.length) return { id: plot.id, pointCount: 0, minZ: null, maxZ: null };
      var zs = inside.map(function (p) { return p.z; });
      return { id: plot.id, pointCount: inside.length, minZ: Math.min.apply(null, zs), maxZ: Math.max.apply(null, zs) };
    });
  }

  function sendHome() {
    var total = D.plotsTotalAreaM2(state.plots);
    if (total <= 0) return;
    /* 主环用最大子多边形（兼容旧版主页单环消费方）；全部子多边形另经 subPlots 多环回传
       （v298 P0-3：主页二级管路「成组地块」按各子环分别布管，不再吞掉块间空隙）。
       ★ isXY: terrain 的 poly 是 CGCS2000 平面米坐标（画布口径 y 向下），
         主页必须跳过经纬度投影与 v217 垂直镜像，直接入画。 */
    var boundPlotId = activeMountainPlotId || state.mountain && state.mountain.boundPlotId;
    var best = mountainPlotForIdentity(boundPlotId), bestIdx = best ? state.plots.indexOf(best) : 0, bestA = -1;
    if (!best) state.plots.forEach(function (p, i) {
      var a = D.polygonAreaM2(p.poly);
      if (a > bestA) { bestA = a; best = p; bestIdx = i; }
    });
    if (state.mode !== 'engineering') {
      banner('danger', '✕ 预览模式下不回传。请先切换到「工程模式」（明确成果用于工程）。');
      return;
    }
    var csList = state.plots.map(function (p) { return p._cs || 'unknown'; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    if (csList.length > 1) {
      banner('danger', '✕ 当前地块混用了坐标基准（' + esc(csList.join(' / ')) + '），不能合并回传水力计算。请仅保留同一坐标系的地块。');
      return;
    }
    var payload = {
      plotId: best.id || ('st' + bestIdx),
      sqm: Math.round(total * 100) / 100,
      mu: D.sqmToMu(total),
      poly: best.poly,
      isXY: true,
      subPlots: state.plots.map(function (p, i) {
        var a = D.polygonAreaM2(p.poly);
        return {
          id: p.id || ('st' + i),
          name: p.name || ('子地块' + (i + 1)),
          sqm: Math.round(a * 100) / 100,
          mu: D.sqmToMu(a),
          poly: p.poly, _cs: p._cs || 'unknown'
        };
      }),
      source: 'terrain', coordinateSystem: csList[0] || 'unknown', sourceCrs: best.sourceCrs || best.crs || null,
      terrainProfile: { source: 'rtk_xyz', plots: elevationProfiles() }
    };
    var mountainZones = state.mountain && Array.isArray(state.mountain.zones) ? state.mountain.zones : [];
    if ((mountainZones.length || state.mountain && state.mountain.operation && state.mountain.operation.flowMode === 'outlets') && window.RyMountainPlanAssembly) {
      var targetPlotId = best.id || ('st' + bestIdx);
      var draftPlotId = state.mountain.boundPlotId || activeMountainPlotId || null;
      var samePlotIdentity = !draftPlotId || String(draftPlotId) === String(targetPlotId);
      var sameSiteBoundary = mountainBoundaryMatchesPlot(state.mountain, best);
      var readiness = window.RyMountainPlanAssembly.planReadiness(state.mountain, targetPlotId);
      if (state.plots.length !== 1 || !samePlotIdentity || !sameSiteBoundary) {
        var reason = state.plots.length !== 1 ? '当前回传包含多个独立地块' : (!samePlotIdentity ? '方案绑定地块与当前回传地块不同' : '方案园区边界与回传地块边界不同');
        banner('danger', '✕ 山地方案未随本次回传：' + reason + '，无法证明为同一园区。请单独回传绑定地块或重新建立园区。草稿已保留。');
      } else if (readiness.ok || state.mountain.operation && state.mountain.operation.flowMode === 'outlets') {
        var contractCheck = MountainPlan && MountainPlan.validate(readiness.plan);
        if (contractCheck && contractCheck.ok) {
          payload.mountainPlan = readiness.plan;
        }
        else banner('danger', '✕ 山地方案未通过结构契约校验：' + ((contractCheck && contractCheck.errors || []).map(function (e) { return e.code + '@' + e.at; }).join('、') || '校验器不可用') + '。草稿已保留。');
      }
      else banner('warn', '⚠ 山地分区草稿已保留，但暂未随本次回传：' + readiness.blockers.join(' / ') + '。请完成底图校准与方案校验。');
    }
    try {
      var transferStore = window.RyMeasuredAreaBridgeStore;
      var transferId = (transferStore && typeof transferStore.write === 'function') ? transferStore.write(payload) : null;
      if (!transferId) throw new Error('地块回传存储服务未加载或写入失败');
      banner('ok', '✓ 已回传主页（' + fmtArea(total) + '）。正在打开地块规划…');
      setTimeout(function () {
        if (document.getElementById('pipePlanSection')) {
          if (typeof window.runyeApplyMapPayload === 'function' && window.runyeApplyMapPayload(transferId)) return;
          banner('danger', '✕ 回传已写入，但主页接收端未消费；请保留交接编号 ' + esc(transferId) + ' 后重试。');
          return;
        }
        window.location.href = '../index.html?ryPlotTransfer=' + encodeURIComponent(transferId) + '#pipePlanSection';
      }, 900);
    } catch (e) {
      banner('danger', '✕ 回传失败：' + esc(e.message));
    }
  }

  /* ---------------- 左栏宽度拖拽（复刻主页 .pp-grip 行为） ----------------
     拖动改写 --t-side-w；localStorage 记忆（越界夹回）；双击恢复默认。
     rAF 节流派发 resize，画布 SVG preserveAspectRatio 自适应，无需重算。 */

  var GRIP_KEY = 'runye_terrain_grip_w';
  /* [v1373] 拖拽上限对齐大田 #ryCadWGrip 口径（46vw-16，ry-cad-toolbar.js W_MAX 同式）：
     原 GRIP_MAX 520 是独立页时代拍板值，与大田同屏拖两栏时上限不一致；
     GRIP_MIN 220 与大田 W_MIN 一致保留；CANVAS_MIN 360 是本页画布下限缓冲，保留。 */
  var GRIP_MIN = 220, CANVAS_MIN = 360;

  function gripClamp(px, maxPx) { return Math.max(GRIP_MIN, Math.min(px, maxPx)); }
  function gripMax() {
    var body = root.querySelector('.t-body');
    var byVw = Math.max(GRIP_MIN, Math.floor((window.innerWidth || 1600) * 0.46) - 16);   /* 大田同式 */
    var byCanvas = Math.max(GRIP_MIN, Math.min(byVw, (body ? body.clientWidth : 1200) - 28 - CANVAS_MIN));
    return byCanvas;
  }
  function gripApply(px) {
    var body = root.querySelector('.t-body');
    if (body) body.style.setProperty('--t-side-w', px + 'px');
  }
  function initGrip() {
    var grip = $('tGrip'), side = root.querySelector('.t-side');
    if (!grip || !side) return;
    /* 恢复上次宽度（越界夹回） */
    try {
      var saved = parseInt(localStorage.getItem(GRIP_KEY), 10);
      if (Number.isFinite(saved)) gripApply(gripClamp(saved, gripMax()));
    } catch (e) { /* 无痕模式等忽略 */ }

    var EV = window.PointerEvent
      ? { down: 'pointerdown', move: 'pointermove', up: 'pointerup', cancel: 'pointercancel' }
      : { down: 'mousedown', move: 'mousemove', up: 'mouseup', cancel: 'blur' };
    var drag = null, pend = false;
    function refit() {
      if (pend) return; pend = true;
      var run = function () { pend = false; try { window.dispatchEvent(new Event('resize')); } catch (e) {} };
      if (window.requestAnimationFrame) window.requestAnimationFrame(run); else setTimeout(run, 16);
    }
    grip.addEventListener(EV.down, function (e) {
      if (e.button != null && e.button !== 0) return;
      drag = { x: e.clientX, w: side.getBoundingClientRect().width };
      grip.classList.add('dragging');
      classRoot.classList.add('t-col-resizing');
      if (e.preventDefault) e.preventDefault();
    });
    document.addEventListener(EV.move, function (e) {
      if (!drag) return;
      gripApply(gripClamp(drag.w + (e.clientX - drag.x), gripMax()));
      refit();
    });
    document.addEventListener(EV.up, function () {
      if (!drag) return;
      drag = null;
      grip.classList.remove('dragging');
      classRoot.classList.remove('t-col-resizing');
      try {
        var px = side.getBoundingClientRect().width;
        localStorage.setItem(GRIP_KEY, String(Math.round(px)));
      } catch (e) {}
    });
    document.addEventListener(EV.cancel, function () {
      if (!drag) return;
      drag = null; grip.classList.remove('dragging');
      classRoot.classList.remove('t-col-resizing');
    });
    grip.addEventListener('dblclick', function () {
      var body = root.querySelector('.t-body');
      if (body) body.style.removeProperty('--t-side-w');
      try { localStorage.removeItem(GRIP_KEY); } catch (e) {}
    });
  }

  /* ---------------- 事件绑定与启动 ---------------- */

  function persistAndRender() {
    var saved = D.saveState(state);
    renderPlots();
    renderElev();
    drawCanvas();
    applyMode();
    return saved;
  }

  function bind() {
    $('modePreview').addEventListener('click', function () { setMode('preview'); });
    $('modeEng').addEventListener('click', function () { setMode('engineering'); });
    /* [v1318] 单位按钮已移入折叠卡 summary：须挡住 details 默认折叠与冒泡，避免点「㎡/亩」把卡收起 */
    $('unitSqm').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setUnit('sqm'); });
    $('unitMu').addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setUnit('mu'); });

    bindFile('fileSHP', importSHP, ['.shp']);
    bindFile('filePRJ', importPRJ, ['.prj']);
    bindFile('fileBoundaryCSV', importBoundaryCSV, ['.csv', '.txt']);
    bindFile('fileElevCSV', importElevCSV, ['.csv', '.txt']);
    bindFile('fileDTM', function (f) { importRaster(f, 'dtm_raster'); }, ['.tif', '.tiff']);
    bindFile('fileDSM', function (f) { importRaster(f, 'dsm_raster'); }, ['.tif', '.tiff']);

    /* 高程数据源 3 个 tab 切换 */
    [['tabRtk', 'panelRtk'], ['tabDtm', 'panelDtm'], ['tabDsm', 'panelDsm']].forEach(function (pr) {
      $(pr[0]).addEventListener('click', function () {
        ['tabRtk', 'tabDtm', 'tabDsm'].forEach(function (t) { $(t).classList.toggle('on', t === pr[0]); });
        ['panelRtk', 'panelDtm', 'panelDsm'].forEach(function (p) { $(p).classList.toggle('on', p === pr[1]); });
      });
    });

    /* [v1307] 回传主页按钮已撤（地块全部在在线地图页存储）；sendHome 函数与 RyTerrainUI.sendHome API 保留 */
    $('btnAddManual').addEventListener('click', addManual);
    $('elevDots').addEventListener('change', drawCanvas);
    /* [v410-fix] 着色/等高线开关同样触发重绘（v410 遗漏监听，勾选后画面不刷新） */
    $('elevShade').addEventListener('change', drawCanvas);
    $('elevContours').addEventListener('change', drawCanvas);
    initCanvasNav();
    if ($('mtnInitSite') && MountainG) initMountainEditor();
    /* [v1214] 园区管理入口（独立模式）；plot 绑定模式下 loadMountainPlan/initTerrainUI 会隐藏按钮 */
    var parkBtn = $('mtnParkBtn');
    if (parkBtn) parkBtn.addEventListener('click', mountainParkDialog);
    /* [v1215] DEM 一键填高程入口 */
    var demBtn = $('mtnDemSampleBtn');
    if (demBtn) demBtn.addEventListener('click', mountainDemSampleFill);
    /* [v1307] 「清空」按钮已随地块清单撤除（地块全部在在线地图页存储）；
       高程登记如需批量清理，直接清 localStorage runye_terrain_module_v1 或在在线地图页管理。 */

    document.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-del],[data-edelete]');
      if (!t) return;
      if (t.dataset.del != null) state.plots.splice(+t.dataset.del, 1);
      if (t.dataset.edelete != null) state.elevations.splice(+t.dataset.edelete, 1);
      persistAndRender();
    });
  }

  function bindFile(inputId, handler, accept) {
    var el = $(inputId);
    el.accept = accept.join(',');
    el.addEventListener('change', function () {
      if (el.files && el.files[0]) { handler(el.files[0]); el.value = ''; }
    });
  }

  /* 手动添加子多边形（梯田分层预留：level 输入，空 = 未分层） */
  function addManual() {
    var txt = prompt('粘贴边界顶点，每行一个点，格式「X,Y」或「X,Y,Z」（逗号分隔），至少 3 行：\n示例：\n3546789.2,512345.6\n3546801.5,512360.1\n3546795.0,512372.8');
    if (!txt) return;
    var r = D.parseCSV(txt, { minPoints: 3 });
    if (!r.ok) { banner('danger', '✕ 顶点解析失败：' + esc(r.error)); return; }
    var s = D.sanitizeRing(r.points);
    if (!s.ok) { banner('danger', '✕ 边界环无效：' + esc(s.error)); return; }
    var lv = prompt('梯田层级（可留空 = 不分层；填 1/2/3… 表示第几级台面）：', '');
    var level = lv && /^\d+$/.test(lv.trim()) ? +lv.trim() : null;
    state.plots.push({
      id: 'man_' + Date.now(),
      name: '手动地块' + (state.plots.length + 1),
      poly: s.pts.map(function (pt) { return { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }; }),
      level: level, source: '手动'
    });
    persistAndRender();
    if (s.warn.length) banner('warn', '手动地块已导入，但：' + esc(s.warn.join('；')));
  }

  /* ---------------- 接住在线地图「回传地形模块」 ----------------
     契约（map-measure sendPlotToTerrain 写入）：runye_terrain_incoming =
     buildPlotPayload 的结构 —— { name, poly:[{lat,lng}], subPlots:[{name,polyLatLng,sqm}], sqm, mu }。
     导入：经纬度环 → 局部米制投影（core.lonlatToLocalMeters）→ 加入地块清单；
     预读后验证、持久化，提交成功才确认消费；失败保留交接以便重试。 */

  function consumeIncoming() {
    var previousPlots = state.plots, previousUnit = state._unit;
    var committed = false;
    try {
      var bridge = window.RyTerrainBridgeStore;
      if (!bridge || typeof bridge.readIncoming !== 'function' || typeof bridge.acknowledgeIncoming !== 'function') return;
      var receipt = bridge.readIncoming(), d = receipt && receipt.value;
      if (!d || typeof d !== 'object') return;
      var rings = [];
      if (Array.isArray(d.subPlots) && d.subPlots.length) {
        d.subPlots.forEach(function (s) {
          if (s && Array.isArray(s.polyLatLng) && s.polyLatLng.length >= 3)
            rings.push({ ring: s.polyLatLng, name: s.name || '', sqm: s.sqm });
        });
      } else if (Array.isArray(d.poly) && d.poly.length >= 3) {
        rings.push({ ring: d.poly, name: d.name || '', sqm: d.sqm });
      }
      if (!rings.length) { banner('danger', '在线地图回传没有可用的地块边界；已有地块保持不变。'); return; }
      /* 校验并投影全部有效环后再替换旧地图地块；无效载荷不能先清掉已有数据。 */
      var imported = [], bad = 0;
      rings.forEach(function (r, i) {
        var c = D.lonlatToLocalMeters(r.ring);
        if (!c.ok) { bad++; return; }
        var base = r.name || d.name || '在线地图地块';
        var name = base + (rings.length > 1 ? '#' + (imported.length + 1) : '');
        var poly = c.points.map(function (pt) { return { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }; });
        imported.push({
          id: 'map_' + (receipt.tabToken || Date.now()) + '_' + i,
          name: name,
          /* 每一环以自身首点建局部投影，多个环并不天然共用一个工程坐标原点。 */
          poly: poly, _cs: 'local-wgs84@' + c.origin.lat.toFixed(6) + ',' + c.origin.lng.toFixed(6),
          level: null, source: '在线地图',
          _mapSqm: isFinite(r.sqm) ? r.sqm : null
        });
      });
      if (!imported.length) {
        if (bad) banner('danger', '在线地图回传没有可用的地块边界；已有地块保持不变。');
        return;
      }
      var beforeCnt = state.plots.length;
      var retained = state.plots.filter(function (p) { return p.source !== '在线地图'; });
      var replaced = beforeCnt - retained.length;
      state.plots = retained.concat(imported);
      state._unit = 'mu';
      var saved = D.saveState(state);
      if (!saved || !saved.ok) throw new Error(saved && saved.error || '地块持久化失败');
      committed = true;
      var acknowledged = bridge.acknowledgeIncoming(receipt);
      setUnit('mu', true); /* 已提交后只更新控件和画布，不重复写库。 */
      incomingBannerShown = true;
      banner('warn',
        '✓ 在线地图回传已导入 <b>' + imported.length + '</b> 个地块（WGS-84 经纬度已按局部米制投影，面积已按<b>亩</b>显示）。' +
        (replaced ? '本次为<b>替换导入</b>：已移除之前回传的 <b>' + replaced + '</b> 个在线地图地块（其他来源地块不受影响）。' : '') +
        '注意：<b>非 CGCS2000 平面坐标</b>——工程放样/水力计算前请以 CGCS2000 成果文件导入为准。' +
        (bad ? '另有 ' + bad + ' 个无效环已跳过。' : '') +
        (acknowledged ? '' : '地块已保存，但交接清理未完成；载荷保留，可重试。'));
    } catch (e) {
      if (committed) { banner('warn', '地块已保存，但界面刷新未完成；请重新打开页面。'); return; }
      state.plots = previousPlots;
      state._unit = previousUnit;
      banner('danger', '在线地图回传未保存：' + esc(e && e.message || '存储异常') + '；原地块保持不变，交接已保留，请重试。');
    }
  }

  /* 同名、同面积不证明同一地块；历史边界不可自动删除。 */
  var incomingBannerShown = false;

  /* ============================================================
     [v512 安全] L2 门控（feat=pro-others）
     ------------------------------------------------------------
     为什么加在这里：本文件是「独立入口 terrain/index.html」与「主页内
     #terrainSection」唯一的共用实现 —— 一处补齐两个入口。
     为什么必须补：地形模块在导航里是 feat:'pro-others'（L2 高级会员），
     但在此之前 (a) 独立 URL 直接打开、 (b) 在主页地址栏敲 index.html#terrainSection
     两条路径都是零校验（实测见 _sec_audit.mjs 向量 E / I）。
     三态语义与 runye-nav.js / 各插件一致：pending 等待、denied 拦截、allowed 放行。
     上限：与其它纯前端门控一样挡不住「控制台覆写判定函数」，但把上面两条
     零校验旁路封死（真正付费墙仍是服务端 entitlement）。
     ============================================================ */
  function terrainAccess() {
    if (window.RY_MEMBERSHIP_PAUSED === true) return 'allowed';
    var E = (typeof window !== 'undefined') ? window.RyEntitle : null;
    if (!E) { try { if (window.parent !== window) E = window.parent.RyEntitle; } catch (e) { } }
    if (E && typeof E.access === 'function') return E.access('pro-others');
    if (E && typeof E.can === 'function') {
      if (typeof E.ready === 'function' && !E.ready()) return 'pending';
      return E.can('pro-others') ? 'allowed' : 'denied';
    }
    return 'denied';   /* fail-closed：取不到权益层就不放行（与导航的兼容放行刻意不同） */
  }
  var terrainGateEl = null;
  function terrainGateRemove() {
    if (terrainGateEl && terrainGateEl.parentNode) terrainGateEl.parentNode.removeChild(terrainGateEl);
    terrainGateEl = null;
  }
  /* 遮罩范围必须与「本页是否就是地形模块」一致：
       · 独立页 terrain/index.html（无 #terrainSection，root===document）
         → 整页就是地形模块，用 fixed 全屏遮罩；
       · 主页内 #terrainSection（root===该 section）
         → 只能用 absolute 区块内遮罩！否则无权用户一打开主页就被全屏遮罩盖住，
           整个软件不可用（这是本次修复过程中发现并纠正的设计缺陷）。
         区块自身 display:none 时遮罩随之不可见，等价于「没进这个功能就不打扰」。 */
  function terrainGateShow(status) {
    var inApp = !!(root && root !== document);
    if (!terrainGateEl) {
      terrainGateEl = document.createElement('div');
      terrainGateEl.id = 'terrainEntitlementGate';
      terrainGateEl.setAttribute('role', 'status');
      terrainGateEl.setAttribute('aria-live', 'polite');
      terrainGateEl.style.cssText =
        'position:' + (inApp ? 'absolute' : 'fixed') + ';left:0;right:0;top:0;bottom:0;z-index:100000;' +
        'display:flex;align-items:center;justify-content:center;background:rgba(247,245,240,.98);' +
        'font:14px sans-serif;color:#243b33;text-align:center;padding:24px';
      if (inApp) {
        try { if (getComputedStyle(root).position === 'static') root.style.position = 'relative'; } catch (e) { }
        root.appendChild(terrainGateEl);
      } else {
        (document.body || document.documentElement).appendChild(terrainGateEl);
      }
    }
    terrainGateEl.innerHTML = '';
    var box = document.createElement('div');
    box.style.cssText = 'max-width:420px;padding:28px;border:1px solid #d7e4dc;border-radius:12px;background:#fff;box-shadow:0 8px 30px rgba(0,0,0,.08)';
    var title = document.createElement('h2');
    title.textContent = status === 'pending' ? '正在同步会员权益' : '地形模块为高级会员功能';
    var desc = document.createElement('p');
    desc.textContent = status === 'pending' ? '请稍候，页面会在权益同步完成后自动打开。' : '请从润野主程序登录并开通高级会员后使用。';
    box.appendChild(title); box.appendChild(desc);
    if (status !== 'pending') {
      var upgrade = document.createElement('button');
      upgrade.type = 'button'; upgrade.textContent = '查看会员权益';
      upgrade.style.cssText = 'margin-top:8px;padding:8px 16px;border:1px solid #2f6f5e;border-radius:8px;background:#2f6f5e;color:#fff;cursor:pointer';
      upgrade.onclick = function () {
        var ui = null;
        try { ui = window.RyMemberUI || (window.parent !== window ? window.parent.RyMemberUI : null); } catch (e) { }
        if (ui && typeof ui.showUpgrade === 'function') ui.showUpgrade('地形模块');
        else window.location.href = (root && root !== document) ? 'index.html' : '../index.html';
      };
      box.appendChild(upgrade);
    }
    terrainGateEl.appendChild(box);
  }
  /* 权益是异步就绪的：pending 期间轮询（上限 20s），就绪后自动放行；
     之后再变（升级/登录）由 RyEntitle.onChange 兜底（与 runye-hydraulics.html 同款三态）。 */
  var terrainBooted = false, terrainGateTries = 0;
  function terrainGateSync() {
    if (terrainBooted) return;
    var st = terrainAccess();
    if (st === 'allowed') {
      terrainBooted = true;
      terrainGateRemove();
      initTerrainUI();
      return;
    }
    terrainGateShow(st);
    terrainGateTries++;
    if (terrainGateTries < 40) setTimeout(terrainGateSync, 500);
  }

  function initTerrainUI() {
    bind();
    initGrip();
    // Legacy standalone sprinkler workflow is retired from this page.
    setUnit(areaUnit); /* 同步单位按钮初始态（含持久化偏好恢复） */
    persistAndRender();
    consumeIncoming(); /* 必须在 persistAndRender 之后：用自己的导入提示条收尾 */
    /* The project restore hook can run before this UI boots (for example while
       the entitlement gate is retrying). Reconcile once after handoff consumption
       so a restored library plan, or the active plot's local draft, wins over any
       stale unbound draft loaded during startup. */
    if (window.currentPlotId || Object.prototype.hasOwnProperty.call(window, '__runyeCurrentMountainPlan')) {
      loadMountainPlan(window.__runyeCurrentMountainPlan || null, window.currentPlotId || null);
    }
    mountainParkBtnSync(); /* [v1214] 独立启动也要同步园区按钮显隐 */
  }
  function loadMountainPlan(plan, plotId) {
    /* Restore is another receiving boundary: schema validation alone cannot
       reject crossed rings, overlapping zones or forged calibration evidence. */
    var candidate;
    try {
      if (plan) {
        if (plan.schema !== 'runye-mountain-plan' || plan.version !== '0.1' ||
            String(plan.plotId) !== String(plotId || '') || !MountainPlan || !MountainPlan.validate(plan).ok)
          throw new Error('方案身份或结构不匹配');
        candidate = mountainDraftFromPlan(plan);
      } else candidate = D.loadMountainDraft(plotId || mountainActiveParkIdSafe());
      candidate = mountainClone(candidate);
      if (candidate.site) {
        if (!MountainA || !MountainG) throw new Error('几何校验模块未就绪');
        var siteCheck = MountainA.validateSite(candidate.site);
        if (!siteCheck.ok) throw new Error('园区几何无效：' + siteCheck.errors.map(function (e) { return e.code; }).join('、'));
        candidate.site = Object.assign({}, candidate.site, siteCheck.site);
        var accepted = [];
        (candidate.zones || []).forEach(function (zone) {
          var check = MountainG.validateZone(zone, { site: candidate.site, others: accepted, lockedOriginal: zone.locked ? zone.polygon : null });
          if (!check.ok) throw new Error('分区几何无效：' + check.errors.map(function (e) { return e.code; }).join('、'));
          accepted.push(check.zone);
        });
        candidate.zones = accepted;
      } else if ((candidate.zones || []).length) throw new Error('分区缺少园区边界');
      var calibration = candidate.basemap && candidate.basemap.calibration;
      var assembly = window.RyMountainPlanAssembly;
      if (calibration && calibration.status === 'calibrated' &&
          (!assembly || !assembly.isCalibrationReady(candidate))) throw new Error('底图校准证据未通过复核');
      if (plan && plan.status !== 'draft' && (plan.status !== 'geometry-valid' ||
          !candidate.frame || candidate.frame.engineeringEligible !== true || !assembly || !assembly.isCalibrationReady(candidate)))
        throw new Error('方案状态与工程证据不一致');
    } catch (error) {
      mountainStatus('恢复拒绝：' + (error && error.message || '方案无效') + '；当前草稿保持不变');
      return null;
    }
    // Revisions are local to each plot. Equal revision numbers across plots
    // must never make the previous plot's hydraulic/pump result look current.
    mountainHydraulicsResult = null;
    activeMountainPlotId = plotId || null;
    state.mountain = candidate;
    if (activeMountainPlotId && !state.mountain.boundPlotId) state.mountain.boundPlotId = activeMountainPlotId;
    mountainUndo = []; mountainRedo = []; mountainCut = null; mountainRoad = null; mountainPipe = null; mountainMergeFirstId = null; mountainVertexDrag = null; mountainMidInsert = null; mountainPipeNodeDrag = null; mountainDrawingPointerId = null; mountainMode = 'select'; mountainSplitTargetPicked = false;
    if (mountainImageUrl) { URL.revokeObjectURL(mountainImageUrl); mountainImageUrl = null; mountainImageSize = null; }
    mountainRestoreImage();
    mountainSyncFlowInputs();
    if ($('mtnRoadMode')) $('mtnRoadMode').classList.remove('on');
    if ($('mtnSplitMode')) $('mtnSplitMode').classList.remove('on');
    ['mtnMergeMode', 'mtnBranchMode', 'mtnMainMode', 'mtnTrunkMode', 'mtnDeletePipeMode', 'mtnInletMode', 'mtnSourceMode', 'mtnElevationMode'].forEach(function (id) { var button = $(id); if (button) button.classList.remove('on'); });
    if ($('mtnStatus')) {
      mountainStatus(activeMountainPlotId ? '已载入地块 ' + activeMountainPlotId + ' 的山地草稿' : '当前没有选中的地块');
      drawCanvas();
    }
    mountainParkBtnSync(); /* [v1214] plot 绑定模式隐藏园区按钮 */
    return state.mountain;
  }

  /* ---------------- [v1214] 多园区（独立模式）：列表 / 切换 / 改名 / 新建 / 复制 / 删除。
     plot 绑定模式不受影响（按钮隐藏）；遗留 'unbound' 草稿作为「默认园区」向后兼容。 ---------------- */
  function mountainParkBtnSync() {
    var btn = $('mtnParkBtn');
    if (btn) btn.style.display = activeMountainPlotId ? 'none' : '';
  }
  /* [v1215] DEM/RTK 采样：4 近邻 IDW。离点云过远（>50m，节点在数据范围外）不采。 */
  function mountainSampleZ(pts, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: 'invalid-point' };
    var best = [];
    for (var i = 0; i < pts.length; i++) {
      if (!pts[i] || !Number.isFinite(pts[i].x) || !Number.isFinite(pts[i].y) || !Number.isFinite(pts[i].z)) continue;
      var dx = pts[i].x - x, dy = pts[i].y - y, d2 = dx * dx + dy * dy;
      if (d2 < 1e-9) return { ok: true, z: pts[i].z };
      if (best.length < 4) { best.push({ d2: d2, z: pts[i].z }); best.sort(function (a, b) { return a.d2 - b.d2; }); }
      else if (d2 < best[3].d2) { best[3] = { d2: d2, z: pts[i].z }; best.sort(function (a, b) { return a.d2 - b.d2; }); }
    }
    if (!best.length || Math.sqrt(best[0].d2) > 50) return { ok: false, error: 'out-of-range' };
    var w = 0, z = 0;
    best.forEach(function (b) { var wi = 1 / b.d2; w += wi; z += wi * b.z; });
    var sampled = z / w;
    return Number.isFinite(sampled) ? { ok: true, z: sampled } : { ok: false, error: 'invalid-elevation' };
  }
  /* [v1215] 一键 DEM 填高程：只填「缺高程/待复核」的节点；已有实测值不覆盖（dem-sample 来源） */
  function mountainDemSampleFill() {
    if (!state.mountain) { mountainStatus('草稿未初始化'); return; }
    var pts = usableElevPoints();
    if (!pts.length) { mountainStatus('没有可用高程数据：先导入 RTK XYZ，或在左侧「无人机影像」导入 GeoTIFF DTM'); return; }
    var targets = [], skipped = 0;
    var nodes = state.mountain.network && Array.isArray(state.mountain.network.nodes) ? state.mountain.network.nodes : [];
    nodes.forEach(function (n) {
      if (!n || !n.point) return;
      if (typeof n.elevationM === 'number' && isFinite(n.elevationM) && !n.elevationNeedsReview) { skipped++; return; }
      targets.push(n);
    });
    if (!targets.length) { mountainStatus(skipped ? '所有节点都已有实测高程，未改动' : '管网还没有节点，先画管路再填高程'); return; }
    var samples = targets.map(function (n) {
      var p = n.point;
      if (!Array.isArray(p) || p.length !== 2) return null;
      if (state.mountain.frame) {
        if (!MountainA) return null;
        try { p = MountainA.toWorld(p, state.mountain.frame); }
        catch (e) { return null; }
      }
      var s = mountainSampleZ(pts, p[0], p[1]);
      return s.ok && Number.isFinite(s.z) ? { id: n.id, z: Math.round(s.z * 100) / 100 } : null;
    })
      .filter(Boolean);
    if (!samples.length) { mountainStatus('节点都落在高程数据覆盖范围之外（>50m），未改动'); return; }
    var applied = mountainSaveMutation('DEM 填高程', function (m) {
      samples.forEach(function (s) {
        for (var i = 0; i < m.network.nodes.length; i++) {
          if (m.network.nodes[i].id === s.id) {
            m.network.nodes[i] = Object.assign({}, m.network.nodes[i],
              { elevationM: s.z, elevationSource: 'dem-sample', elevationNeedsReview: false, elevationInterpolation: null });
          }
        }
      });
    });
    if (applied) {
      mountainStatus('已按高程数据填充 ' + samples.length + ' 个节点高程' + (skipped ? ' · 跳过 ' + skipped + ' 个已有实测值' : '') + ' · 来源 dem-sample，正式校核前建议实测复核');
    }
  }
  function mountainGenParkId() {
    try {
      var c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
      if (c && typeof c.randomUUID === 'function') return 'park-' + c.randomUUID();
    } catch (e) { /* 回退 */ }
    return 'park-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function mountainSaveNewPark(parkId, draft, name) {
    draft.revision = 1;
    if (name) draft.parkName = name;
    var saved = D.saveMountainDraft(parkId, draft, 0);
    if (!saved || !saved.ok) return saved || { ok: false, error: '存储接口不可用' };
    return { ok: true, parkId: parkId };
  }
  function mountainCreatePark(name) {
    var clean = String(name || '').trim().slice(0, 40) || '未命名园区';
    var parkId = mountainGenParkId();
    var saved = mountainSaveNewPark(parkId, D.createMountainDraft(), clean);
    if (!saved.ok) { mountainStatus('新建园区失败：' + (saved.error || '存储异常')); return null; }
    var activated = D.setActiveParkId(parkId);
    if (!activated || !activated.ok) {
      mountainStatus('园区「' + clean + '」已创建，但切换失败：' + (activated && activated.error || '存储异常') + '；当前园区未变，可在园区列表重试');
      return null;
    }
    loadMountainPlan(null, null);
    mountainStatus('已新建园区「' + clean + '」');
    return parkId;
  }
  function mountainDuplicatePark() {
    var src = mountainClone(state.mountain);
    if (!src) { mountainStatus('当前没有可复制的园区草稿'); return null; }
    src.boundPlotId = null;
    var clean = ((src && src.parkName) || '当前园区') + ' 副本';
    var parkId = mountainGenParkId();
    var saved = mountainSaveNewPark(parkId, src, clean);
    if (!saved.ok) { mountainStatus('复制园区失败：' + (saved.error || '存储异常')); return null; }
    var activated = D.setActiveParkId(parkId);
    if (!activated || !activated.ok) {
      mountainStatus('副本「' + clean + '」已保存，但切换失败：' + (activated && activated.error || '存储异常') + '；当前园区未变，可在园区列表重试');
      return null;
    }
    loadMountainPlan(null, null);
    mountainStatus('已复制为「' + clean + '」并切换');
    return parkId;
  }
  function mountainSwitchPark(parkId) {
    var saved = D.setActiveParkId(parkId);
    if (!saved || !saved.ok) { mountainStatus('园区切换失败：' + (saved && saved.error || '存储异常')); return false; }
    loadMountainPlan(null, null);
    var cur = null;
    if (typeof D.listMountainDrafts === 'function') D.listMountainDrafts().forEach(function (p) { if (p.parkId === String(parkId)) cur = p; });
    mountainStatus('已切换到园区「' + (cur && cur.parkName || String(parkId)) + '」');
    return true;
  }
  function mountainParkDialog() {
    if (activeMountainPlotId) return; /* plot 绑定模式不提供园区切换 */
    if (document.querySelector('.mp-mask')) return;
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function fmtTime(iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      return isNaN(d.getTime()) ? '—' : (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function rowHtml(p, activeId) {
      var isActive = p.parkId === activeId;
      return '<div class="mp-row' + (isActive ? ' on' : '') + '">' +
        '<div class="mp-info"><b>' + esc(p.parkName) + '</b>' + (isActive ? '<span class="mp-tag">当前</span>' : '') +
        '<span class="mp-meta">分区 ' + p.zoneCount + ' · 修订 ' + p.revision + ' · ' + fmtTime(p.updatedAt) + '</span></div>' +
        '<div class="mp-acts">' +
        (isActive ? '' : '<button type="button" data-mp-act="switch" data-mp-id="' + esc(p.parkId) + '">切换</button>') +
        '<button type="button" data-mp-act="rename" data-mp-id="' + esc(p.parkId) + '" data-mp-name="' + esc(p.parkName) + '">改名</button>' +
        (p.parkId === 'unbound' ? '' : '<button type="button" data-mp-act="remove" data-mp-id="' + esc(p.parkId) + '" data-mp-name="' + esc(p.parkName) + '">删除</button>') +
        '</div></div>';
    }
    var mask = document.createElement('div');
    mask.className = 'mp-mask';
    mask.innerHTML =
      '<div class="mp-panel" role="dialog" aria-label="园区管理">' +
      '<div class="mp-head"><b>🏞 园区</b><button type="button" class="mp-close" data-mp-act="close">✕</button></div>' +
      '<div class="mp-body"><div class="mp-list"></div>' +
      '<div class="mp-foot">' +
      '<button type="button" class="mp-btn" data-mp-act="create">＋ 新建空白园区</button>' +
      '<button type="button" class="mp-btn" data-mp-act="dup">复制当前园区</button>' +
      '</div></div></div>';
    document.body.appendChild(mask);
    function render() {
      var activeId = mountainActiveParkIdSafe() || 'unbound';
      var list = (typeof D.listMountainDrafts === 'function' ? D.listMountainDrafts() : [])
        .filter(function (p) { return !p.boundPlotId; }); /* 地块草稿归地块库管，不进园区列表 */
      var body = mask.querySelector('.mp-list');
      body.innerHTML = list.length ? list.map(function (p) { return rowHtml(p, activeId); }).join('')
        : '<div class="mp-empty">还没有园区，点下方「新建空白园区」开始。</div>';
    }
    render();
    mask.addEventListener('click', function (ev) {
      if (ev.target === mask) { mask.remove(); return; }
      var btn = ev.target.closest('[data-mp-act]');
      if (!btn) return;
      var act = btn.dataset.mpAct, id = btn.dataset.mpId, name = btn.dataset.mpName;
      if (act === 'close') { mask.remove(); return; }
      if (act === 'switch') { if (mountainSwitchPark(id)) mask.remove(); else render(); return; }
      if (act === 'create') { var nid = prompt('新园区名称（留空＝未命名园区）：', ''); if (nid === null) return; if (mountainCreatePark(nid)) mask.remove(); else render(); return; }
      if (act === 'dup') { if (mountainDuplicatePark()) mask.remove(); else render(); return; }
      if (act === 'rename') {
        var nn = prompt('改名园区：', name || ''); if (nn === null) return;
        var r = D.renameMountainDraftPark(id, nn);
        if (!r || !r.ok) mountainStatus('改名失败：' + (r && r.error || '存储异常'));
        render(); return;
      }
      if (act === 'remove') {
        if (!confirm('删除园区「' + (name || id) + '」及其全部草稿内容？（不可恢复）')) return;
        var rd = D.removeMountainDraftPark(id);
        if (!rd || !rd.ok) { mountainStatus('删除失败：' + (rd && rd.error || '存储异常')); render(); return; }
        if ((mountainActiveParkIdSafe() || 'unbound') === id) { D.setActiveParkId('unbound'); loadMountainPlan(null, null); }
        mountainStatus('园区「' + (name || id) + '」已删除');
        render(); return;
      }
    });
  }
  /* [v512 安全] 改为经门控启动；hash 变化时也先复查权益（防止绕开门控直达区块） */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', terrainGateSync, { once: true });
  else terrainGateSync();
  /* 权益稍后才变化（登录/升级/管理态）→ 补一次复查；已启动则不再打扰 */
  try {
    if (window.RyEntitle && typeof window.RyEntitle.onChange === 'function') {
      window.RyEntitle.onChange(function () { if (!terrainBooted) terrainGateSync(); });
    }
  } catch (e) { }
  window.addEventListener('hashchange', function () {
    if (terrainAccess() !== 'allowed') { terrainGateSync(); return; }
    if (window.location.hash === '#terrainSection') setTimeout(function () { consumeIncoming(); persistAndRender(); }, 80);
  });

  /* [v1332-terrain-merge] 主页宿主：terrainSection 由 ryShowSection 唯一收口切 display（none↔flex），
     不触发 window resize —— Leaflet 影像垫层（v1248）与 SVG 图面需要在切换显示后主动同步一次。
     独立页（root===document）整页常显无此需求，Observer 仅主页模式挂；独立页语义零改动。 */
  try {
    if (root !== document && typeof MutationObserver === 'function') {
      var __mtnShowObs = new MutationObserver(function () {
        if (!root.classList.contains('ry-active')) return;
        setTimeout(function () {
          try { if (mtnSat.on) mountainSatSync(); } catch (eSatSync) { }
          try { drawCanvas(); } catch (eShowDraw) { }
        }, 60);
      });
      __mtnShowObs.observe(root, { attributes: true, attributeFilter: ['class'] });
    }
  } catch (eShowObs) { }

  /* 供测试/自动化探针使用 */
  window.RyTerrainUI = { state: state, sendHome: sendHome, setUnit: setUnit, setMode: setMode, refresh: drawCanvas,
    loadMountainPlan: loadMountainPlan };
})();
