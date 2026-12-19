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
  state.mountain = D.loadMountainDraft(activeMountainPlotId);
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
  /* [v1171] 边线编辑：中点 ⊕ 手柄拖动（松手＝在边上插点）。与顶点拖拽共用 pointer 事务。 */
  var mountainMidInsert = null;
  var mountainHydraulicCache = null;
  /* [v1156] C 的校核结果：{ revision, result }。只认「同修订 + hydraulics-verified」，
     方案任何改动都会抬 revision ⇒ 旧结果自动失效（面板显示过期、出图不采用）。 */
  var mountainHydraulicsResult = null;
  var mountainPendingInputs = { water: false, flow: false, zones: false };
  var mountainCutPreview = null, mountainInspect = null;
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
    if (!state.plots.length) {
      box.innerHTML = '<div class="t-empty">暂无地块。请「导入 shp 边界」「导入 RTK 边界 CSV」或「手绘/粘贴顶点」。</div>';
    } else {
      box.innerHTML = state.plots.map(function (p, i) {
        var a = D.polygonAreaM2(p.poly);
        return '<div class="t-plot" data-i="' + i + '">' +
          '<b>' + esc(p.name || ('地块' + (i + 1))) + '</b>' +
          (p.level ? '<span class="t-lv">梯田第' + esc(p.level) + '级</span>' : '') +
          '<span class="t-src">' + esc(p.source || '') + '</span>' +
          '<span class="t-area">' + fmtArea(a) + '</span>' +
          '<button class="t-del" data-del="' + i + '" title="删除该子多边形">✕</button></div>';
      }).join('');
    }
    /* 子多边形单独统计 + 汇总（梯田分层预留：level 字段） */
    var total = D.plotsTotalAreaM2(state.plots);
    $('areaProj').textContent = fmtArea(total);
    $('areaProjNote').textContent = state.plots.length > 1
      ? '共 ' + state.plots.length + ' 个子多边形（含梯台预留位），已汇总'
      : '鞋带公式 · 水平投影';
    /* 地表斜面面积卡（v298 P1-5）：有 RTK 高程 → 平均坡度近似开放；无 → 置灰锁定 */
    var surf = $('areaSurfCard');
    var has = hasElevation();
    surf.classList.toggle('t-locked', !has);
    var surfTxt = '—', surfNote = '需要上传高程数据才可计算';
    if (has) {
      var rtkPts = [];
      state.elevations.forEach(function (r) {
        if (r.data_type === 'rtk_xyz' && Array.isArray(r.point_list)) rtkPts = rtkPts.concat(r.point_list);
      });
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
    $('btnSendHome').disabled = total <= 0;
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

  function setUnit(u) {
    areaUnit = u;
    state._unit = u;
    D.saveState(state);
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

  function importRaster(file, forcedType) {
    var cls = D.classifyElevFile(file.name);
    if (!cls.ok) { banner('danger', '✕ ' + esc(cls.error)); return; }
    var dtype = forcedType || cls.data_type;
    var previewOnly = dtype === 'dsm_raster';
    var built = D.buildElevRecord({
      data_type: dtype,
      point_list: [], /* tif 像素尚不解析：只登记文件，绝不作为已可用高程 */
      raster_info: { format: 'tif', note: '阶段1 仅登记元信息，像素读取阶段2实现' },
      file_name: file.name, file_size: file.size
    });
    if (!built.ok) { banner('danger', '✕ ' + esc(built.error)); return; }
    if (previewOnly) built.record.meta.preview_only = true;
    built.record.meta.hydraulic_usable = false;
    state.elevations.push(built.record);
    persistAndRender();
    if (previewOnly) {
      banner('warn', '⚠ <b>DSM（数字表面模型）已登记 —— 仅可预览，不可用于工程水力计算</b>（含树冠/建筑高程，会高估地形起伏）。工程水力请改用 DTM 或 RTK 点。');
    } else if (cls.needConfirm) {
      banner('warn', '✓ 栅格已登记（暂按 DTM）。' + esc(cls.note));
    } else {
      banner('warn', '✓ ' + esc(D.ELEV_TYPES[dtype].label) + ' 文件已登记，但当前版本尚未读取 tif 像素，<b>不会用于水力或表面积计算</b>。请先导入 RTK XYZ，或待栅格解析功能接入后使用。');
    }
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
    var flow = MountainF && MountainF.calculate(zones, operation.agronomy, operation.groups, operation.zoneParams);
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
    /* [v410] 高程数据收集（rtk_xyz 抽稀 ≤3000）+ 可视化开关 + 地块坡度缓存（数据坐标，旋转不改变坡度） */
    var rtkPts = [];
    state.elevations.forEach(function (r) {
      if (r && r.data_type === 'rtk_xyz' && Array.isArray(r.point_list) && r.point_list.length) {
        var stp = Math.ceil(r.point_list.length / 3000);
        r.point_list.forEach(function (pt, i) { if (i % stp === 0) rtkPts.push(pt); });
      }
    });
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
      if ($('mtnFlowSummary')) $('mtnFlowSummary').textContent = '流量待计算';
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
    /* 喷灌布置叠加（v289）：勾选时按山地喷灌当前参数直接绘制
       分区（喷头按轮灌组着色）/ 管道布置（干管+支管）/ 喷头 / 喷射范围圆 */
    var spCount = 0, spGroups = 0;
    if ($('spOverlay') && $('spOverlay').checked) {
      var lay = D.sprinklerLayout(polys, spRead());
      if (lay.ok) {
        /* 分区范围多边形自 v296 起不再绘制：分区完全由喷头辐射圆着色呈现（core 仍输出 zonePolys 备用） */
        lay.heads.forEach(function (h) {  /* 喷射范围：按轮灌组着色（v295 分区改用辐射范围区分） */
          var cc = SP_COLORS[(h.g - 1) % SP_COLORS.length];
          out.push('<circle class="t-sp-circle" data-g="' + h.g + '" fill="' + cc + '" stroke="' + cc + '" cx="' + h.x.toFixed(1) + '" cy="' + (flip - h.y).toFixed(1) + '" r="' + lay.range_m.toFixed(1) + '"/>');
        });
        lay.laterals.forEach(function (l) {  /* 支管（沿行） */
          var latPts = l.pts.map(function (pt) { return pt.x.toFixed(1) + ',' + (flip - pt.y).toFixed(1); }).join(' ');
          out.push('<polyline class="t-sp-lateral" points="' + latPts + '"/>');
          /* 水流走向叠加线（v298c）：data-gs = 该行包含的轮灌组集合（行内可跨组），
             演示态下激活组命中该行时点亮流动虚线（干管→支管→喷头的水到达叙事） */
          var gs = {};
          lay.heads.forEach(function (h) { if (Math.abs(h.y - l.pts[0].y) < 0.01) gs[h.g] = 1; });
          out.push('<polyline class="t-sp-latflow" data-gs="' + Object.keys(gs).join(',') + '" points="' + latPts + '"/>');
        });
        var mainPts = lay.mainline.pts.map(function (pt) { return pt.x.toFixed(1) + ',' + (flip - pt.y).toFixed(1); }).join(' ');
        out.push('<polyline class="t-sp-main" points="' + mainPts + '"/>');  /* 干管 */
        out.push('<polyline class="t-sp-mainflow" points="' + mainPts + '"/>');  /* 干管水流叠加线（v298c）：演示态常流 */
        lay.heads.forEach(function (h, i) {  /* 喷头：颜色 = 轮灌组 */
          var hx = h.x.toFixed(1), hy = (flip - h.y).toFixed(1);
          out.push('<circle class="t-sp-head" data-g="' + h.g + '" fill="' + SP_COLORS[(h.g - 1) % SP_COLORS.length] +
            '" cx="' + hx + '" cy="' + hy + '" r="' + (vh * 0.005).toFixed(2) +
            '"><title>' + esc('第 ' + h.g + ' 轮灌组 · 喷头 ' + (i + 1) + ' · R=' + lay.range_m + 'm') + '</title></circle>');
          /* v384 P1 立管符号（任务书 §3.3）：每个喷头上方竖短线 + 顶圆点，数量 = heads.length */
          var rLen = vh * 0.012, rW = Math.max(0.6, vh * 0.002), rDot = Math.max(1, vh * 0.003);
          out.push('<line class="t-sp-riser" x1="' + hx + '" y1="' + hy + '" x2="' + hx + '" y2="' + (flip - h.y - rLen).toFixed(1) +
            '" stroke="#475569" stroke-width="' + rW.toFixed(2) + '"/>');
          out.push('<circle class="t-sp-risertop" cx="' + hx + '" cy="' + (flip - h.y - rLen).toFixed(1) + '" r="' + rDot.toFixed(2) + '" fill="#475569"/>');
        });
        spCount = lay.heads.length; spGroups = lay.groupCount;
        buildSpLegend(lay); /* 图例随布置结果刷新管径/流量 */
      }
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
      : '流量待计算';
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
      var previewValid=!preview || MountainG.validateZone(Object.assign({},z,{polygon:shownPolygon}),{site:state.mountain.site,others:[]}).ok;
      out.push('<polygon class="t-mountain-zone' + (z.id === state.mountain.selectedZoneId ? ' selected' : '') + (!previewValid?' t-mountain-invalid':'') + '" data-mtn-zone="' + esc(z.id) + '" points="' + xy + '"><title>' + esc(z.name || z.id) + ' · ' + (MountainG ? (MountainG.areaM2(shownPolygon) / 666.67).toFixed(2) : '—') + ' 亩</title></polygon>');
      /* [v1181] 接入状态上标签：已接恒显；「待接」只在接驳模式提示目标，避免平时噪声。 */
      var inletLinked = z.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
        state.mountain.network.zoneInlets.some(function (item) { return item && item.zoneId === z.id; });
      out.push('<text class="t-mountain-label" x="' + cx.toFixed(2) + '" y="' + cy.toFixed(2) + '">' + esc(z.name || z.id) + ' ' + (MountainG ? (MountainG.areaM2(shownPolygon) / 666.67).toFixed(2) : '—') + '亩' + (groupByZone[z.id] ? ' · 组' + esc(groupByZone[z.id]) : '') + (flowByZone[z.id] ? ' · ' + flowByZone[z.id].toFixed(2) + 'm³/h' : '') + (inletLinked ? ' · 已接' : ' · 待接') + '</text>');
      if (headByZone[z.id]) {
        var headLabel = supply && supply.ok ? '需压头' : elevationHead && elevationHead.ok ? '沿程+高差' : '沿程损失';
        out.push('<text class="t-mountain-head-label" x="' + cx.toFixed(2) + '" y="' + (cy + 4).toFixed(2) + '">' + headLabel + ' ' + headByZone[z.id].value.toFixed(1) + 'm（试算）</text>');
      }
    });
    var mtnFeatures = state.mountain && state.mountain.site && Array.isArray(state.mountain.site.features) ? state.mountain.site.features : [];
    mtnFeatures.forEach(function (feature) {
      var geom = feature && feature.geometry;
      if (!geom || geom.type !== 'polyline' || !Array.isArray(geom.vertices)) return;
      var roadPts = geom.vertices.map(function (pt) { var wpt = mountainWorldPoint(pt); return Number(wpt[0]).toFixed(2) + ',' + (mountainFlip - Number(wpt[1])).toFixed(2); }).join(' ');
      out.push('<polyline class="t-mountain-feature t-mountain-feature-' + esc(feature.kind) + '" data-mtn-feature="' + esc(feature.id) + '" points="' + roadPts + '"><title>' + esc(feature.kind === 'road' ? '道路' : feature.kind) + '</title></polyline>');
    });
    if (pipeSegments.length && (!pipeFlows || !pipeFlows.ok) && $('mtnFlowSummary')) {
      var flowHints = { 'source-required': '请在总管端点标记水源', 'inlets-incomplete': '请为每个分区连接支管阀门',
        'network-disconnected': '有未连通管段', 'network-cycle': '管网有环路，当前仅支持树状供水',
        'design-inputs-missing': '请填写滴灌参数', 'invalid-inlet': '支管接驳无效' };
      $('mtnFlowSummary').textContent += ' · 管路流量待计算：' + (flowHints[pipeFlows && pipeFlows.error] || '请检查水源、管段和分区接驳');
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
      out.push('<polyline class="t-mountain-pipe t-mountain-pipe-' + esc(segment.kind) + (mountainMode === 'delete-pipe' || mountainMode === 'fittings' ? ' delete-target' : '') + '" data-mtn-pipe="' + esc(segment.id) + '" points="' + pts + '"><title>' + esc(segment.kind === 'trunk' ? '总管' : segment.kind === 'main' ? '主管' : '支管') + '路由 · ' + (pipeFlows && pipeFlows.ok ? '峰值流量 ' + peakByPipe[segment.id].toFixed(2) + ' m³/h · ' : '') + (size && size.status === 'preliminary' ? '初选外径 Ø' + size.outerDiameterMm + ' mm；扬程待校核' : '管径待水力计算') + (Array.isArray(segment.fittings) && segment.fittings.length && MountainFT ? ' · 管件：' + MountainFT.formatCounts(segment.fittings) + '（校核时自动算局部损失）' : '') + '</title></polyline>');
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
    var spLg = $('spLegend'); if (spLg) spLg.hidden = !spCount; /* 图例随叠加层显隐 */
    if (spDemoTimer) applySpDemo(); /* 动画进行中重绘后恢复当前组高亮 */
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
    if (typeof mountainRefreshEditorUI === 'function') mountainRefreshEditorUI();
    svg.removeAttribute('hidden');
    emptyBox.style.display = 'none';
    meta.textContent = polys.length + ' 个地块 · ' + fmtArea(D.plotsTotalAreaM2(state.plots)) +
      (dotCount ? ' · 高程点 ' + dotCount : '') + (spCount ? ' · 喷头 ' + spCount + ' · 轮灌组 ' + spGroups : '') + ' · 坐标 ' + (state._cs && state._cs.label ? state._cs.label : '未校验');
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
    mountainPendingInputs = { water: false, flow: false, zones: false };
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
    if (typeof mountainRenderZoneParams === 'function') mountainRenderZoneParams(true);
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
  /* ---------------- [v1164] 分步向导 + 逐区灌溉参数 ---------------- */
  var mountainStep = 1, mountainZoneParamsSig = '';
  var ZP_LABEL = { drip: '滴灌', sprinkler: '喷灌' };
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
    var flow = MountainF && MountainF.calculate(draft.zones || [], op.agronomy, op.groups, op.zoneParams);
    if (!flow || !flow.ok) { box.textContent = '分区流量待计算：' + (flow && flow.error || '填好逐区参数后点「保存并计算分区流量」'); return; }
    var byMode = {}, zoneFlow = Object.create(null);
    (flow.zoneFlows || []).forEach(function (z) { byMode[z.mode || 'drip'] = (byMode[z.mode || 'drip'] || 0) + 1; zoneFlow[z.zoneId] = z.flowM3h; });
    var bits = Object.keys(byMode).map(function (k) { return ZP_LABEL[k] + ' ' + byMode[k] + ' 区'; });
    box.innerHTML = bits.join(' · ') + ' · 最大轮灌组 ' + (flow.designFlowM3h || 0).toFixed(2) + ' m³/h';
    var sprinklerRows = (flow.zoneFlows || []).filter(function (z) { return z.mode === 'sprinkler'; });
    if (sprinklerRows.length) box.innerHTML += '<br>' + sprinklerRows.map(function (z) {
      return esc(z.zoneId) + '：' + (z.countSource === 'actual' ? '实际 ' + z.headCount : '估算约 ' + z.headCount.toFixed(1)) + ' 个喷头';
    }).join('；');
  }
  function mountainGotoStep(step, quiet) {
    mountainStep = Number(step) || 1;
    if (mountainStep === 2 && state.mountain && state.mountain.operation && state.mountain.operation.flowMode === 'outlets') mountainStep = 3;
    if (mountainStep === 3 && $('mtnEstimateCard')) { $('mtnEstimateCard').open = true; mountainRenderOutletFlows(false); }
    var nav = $('mtnStepNav');
    if (nav) Array.prototype.forEach.call(nav.querySelectorAll('button[data-mtn-goto]'), function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-mtn-goto')) === mountainStep);
    });
    var cards = document.querySelectorAll('aside.t-side [data-mtn-step]');
    Array.prototype.forEach.call(cards, function (card) {
      card.hidden = Number(card.getAttribute('data-mtn-step')) !== mountainStep;
    });
    if (mountainStep === 2) mountainRenderZoneParams(false);
    if (mountainStep === 3 || mountainStep === 2) mountainStepSummary(mountainStep);
    if (!quiet && mountainStep === 1) mountainStatus('第①步：在线地图回传地块 → 设为园区 → 用「折线分区」划区');
    if (!quiet && mountainStep === 2) mountainStatus('第②步：先看各分区面积，再逐区定灌溉方式（滴灌/喷灌）并填参数；留空的滴灌区用全局默认值');
    if (!quiet && mountainStep === 3) mountainStatus('第③步：在画布上方工具轨画总管/主管/支管，接好分区与水路');
    if (!quiet && mountainStep === 4) mountainStatus('第④步：水路连通后做水力计算；工程校核参数在下方折叠卡里');
  }
  function mountainZoneParamDefaults(zoneId) {
    var draft = state.mountain || {}, op = draft.operation || {};
    var own = op.zoneParams && op.zoneParams[zoneId];
    if (own) return own;
    var a = op.agronomy || {};
    return { mode: 'drip', tapeSpacingM: a.tapeSpacingM, emitterSpacingM: a.emitterSpacingM,
      emitterFlowLh: a.emitterFlowLh, spacingM: null, headFlowM3h: null, layout: 'square' };
  }
  function mountainRenderZoneParams(force) {
    var box = $('mtnZoneParamList'); if (!box) return;
    var zones = (state.mountain && state.mountain.zones) || [];
    var operation = state.mountain && state.mountain.operation || {};
    var sig = JSON.stringify({ zones: zones.map(function (z) { return [z.id, z.name, z.polygon]; }),
      zoneParams: operation.zoneParams, agronomy: operation.agronomy,
      plotId: state.mountain && state.mountain.boundPlotId });
    if (!force && sig === mountainZoneParamsSig) return;
    if ($('mtnObjectZoneSlot')) $('mtnObjectZoneSlot').innerHTML='';
    mountainZoneParamsSig = sig;
    if (!zones.length) { box.innerHTML = '<div class="t-hintbox">先在地图上导入地块并建立园区、划分分区。</div>'; return; }
    box.innerHTML = zones.map(function (z) {
      var p = mountainZoneParamDefaults(z.id), mode = p.mode === 'sprinkler' ? 'sprinkler' : 'drip';
      var val = function (v) { return (v == null || !isFinite(Number(v))) ? '' : String(v); };
      /* [v1168] 主线口径：先分区面积 → 再按面积定灌溉方式。面积与地图标注同源（MountainG.areaM2 现算）。 */
      var areaMu = (typeof MountainG !== 'undefined' && MountainG && typeof MountainG.areaM2 === 'function')
        ? (MountainG.areaM2(z.polygon) / 666.67) : null;
      return '<div class="t-zone-param-row" data-zp-zone="' + esc(z.id) + '">'
        + '<div class="t-zp-head"><input type="checkbox" data-zp-batch aria-label="勾选批量参数目标 '+esc(z.name || z.id)+'"><button type="button" data-zp-select="'+esc(z.id)+'">' + esc(z.name || z.id) + '</button>'
        + (areaMu != null && isFinite(areaMu) ? '<span class="t-zp-area">' + areaMu.toFixed(2) + ' 亩</span>' : '')
        + '<select data-zp-mode aria-label="灌溉方式">'
        + '<option value="drip"' + (mode === 'drip' ? ' selected' : '') + '>滴灌</option>'
        + '<option value="sprinkler"' + (mode === 'sprinkler' ? ' selected' : '') + '>喷灌</option></select></div>'
        + '<div class="t-zp-fields" data-zp-drip' + (mode === 'drip' ? '' : ' hidden') + '>'
        + '<label>滴带距(m)<input type="number" min="0" step="0.01" data-zp-tape value="' + val(p.tapeSpacingM) + '" placeholder="默认"></label>'
        + '<label>滴头距(m)<input type="number" min="0" step="0.01" data-zp-emitter value="' + val(p.emitterSpacingM) + '" placeholder="默认"></label>'
        + '<label>滴头流量(L/h)<input type="number" min="0" step="0.01" data-zp-flow value="' + val(p.emitterFlowLh) + '" placeholder="默认"></label></div>'
        + '<div class="t-zp-fields" data-zp-sprinkler' + (mode === 'sprinkler' ? '' : ' hidden') + '>'
        + '<label>喷头间距(m)<input type="number" min="0" step="0.1" data-zp-spacing value="' + val(p.spacingM) + '" placeholder="必填"></label>'
        + '<label>单喷头流量(m³/h)<input type="number" min="0" step="0.01" data-zp-headflow value="' + val(p.headFlowM3h) + '" placeholder="必填"></label>'
        + '<label>实际喷头数量<input type="number" min="1" step="1" data-zp-count value="' + val(p.headCount) + '" placeholder="' + (p.countNeedsReview ? '切分后请重新确认数量' : '留空按间距估算') + '"></label>'
        + '<label>布置<select data-zp-layout><option value="square"' + (p.layout !== 'tri' ? ' selected' : '') + '>正方形</option>'
        + '<option value="tri"' + (p.layout === 'tri' ? ' selected' : '') + '>正三角形</option></select></label></div>'
        + '<label>本区入口压力(m)<input type="number" min="0" step="0.1" data-zp-pressure value="' + val(p.requiredInletPressureM) + '" placeholder="留空用统一值"></label></div>';
    }).join('');
  }
  function mountainZoneParamsFromUI() {
    var globals = {
      tapeSpacingM: Number($('mtnTapeSpacing').value), emitterSpacingM: Number($('mtnEmitterSpacing').value),
      emitterFlowLh: Number($('mtnEmitterFlow').value)
    };
    var out = {}, box = $('mtnZoneParamList');
    if (!box) return { ok: true, agronomy: globals, zoneParams: out };
    var rows = (typeof root !== 'undefined' && root.querySelectorAll ? root : box).querySelectorAll('[data-zp-zone]');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], zoneId = row.getAttribute('data-zp-zone');
      var mode = row.querySelector('[data-zp-mode]').value === 'sprinkler' ? 'sprinkler' : 'drip';
      var num = function (sel) {
        var v = row.querySelector(sel), raw = v && v.value.trim();
        if (v && v.validity && v.validity.badInput) return NaN;
        if (!raw) return null;
        return isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : NaN;
      };
      var pressureInput = row.querySelector('[data-zp-pressure]');
      var pressureRaw = pressureInput && pressureInput.value.trim();
      var zonePressure = pressureRaw ? Number(pressureRaw) : null;
      if (zonePressure !== null && (!isFinite(zonePressure) || zonePressure < 0)) return { ok: false, error: '分区入口压力须为非负数', zoneId: zoneId };
      if (mode === 'sprinkler') {
        var countInput = row.querySelector('[data-zp-count]'), countRaw = countInput && countInput.value.trim();
        var count = countRaw ? Number(countRaw) : null;
        if (count !== null && (!Number.isSafeInteger(count) || count <= 0)) return { ok: false, error: '实际喷头数量须为正整数', zoneId: zoneId };
        var spacing = num('[data-zp-spacing]'), headFlow = num('[data-zp-headflow]');
        if (isNaN(spacing) || isNaN(headFlow)) return { ok: false, error: '喷头间距与流量须为正数，填错不能按留空处理', zoneId: zoneId };
        if ((count === null && spacing == null) || headFlow == null) return { ok: false, error: '喷灌分区必须填喷头间距与单喷头流量', zoneId: zoneId };
        out[zoneId] = { mode: 'sprinkler', spacingM: spacing, headCount: count, headFlowM3h: headFlow,
          layout: row.querySelector('[data-zp-layout]').value === 'tri' ? 'tri' : 'square' };
      } else {
        var tape = num('[data-zp-tape]'), emitter = num('[data-zp-emitter]'), flowLh = num('[data-zp-flow]');
        if (isNaN(tape) || isNaN(emitter) || isNaN(flowLh)) return { ok: false, error: '滴灌间距与流量须为正数，填错不能使用全局默认值', zoneId: zoneId };
        if (tape == null && emitter == null && flowLh == null && zonePressure === null) continue;   /* 全空 = 用全局默认 */
        if (tape == null && emitter == null && flowLh == null) { tape = globals.tapeSpacingM; emitter = globals.emitterSpacingM; flowLh = globals.emitterFlowLh; }
        if (tape == null || emitter == null || flowLh == null) return { ok: false, error: '滴灌分区三项参数必须填齐（或全部留空用默认值）', zoneId: zoneId };
        out[zoneId] = { mode: 'drip', tapeSpacingM: tape, emitterSpacingM: emitter, emitterFlowLh: flowLh };
      }
      if (zonePressure !== null && out[zoneId]) out[zoneId].requiredInletPressureM = zonePressure;
    }
    var zones = (state.mountain && state.mountain.zones) || [];
    var groups = state.mountain && state.mountain.operation && state.mountain.operation.groups || [];
    var check = MountainF && MountainF.calculate(zones, globals, groups, out);
    if (!check || !check.ok) return { ok: false, error: check && check.error || '流量模块不可用' };
    return { ok: true, agronomy: globals, zoneParams: out, flow: check };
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
      if (areaStep) { areaStep.disabled = !!direct; areaStep.title = direct ? '末端流量模式直接进入画管路，按端点填写流量' : ''; }
    }
    if ($('mtnInletMode')) {
      if (window.RyIcons) window.RyIcons.setLabel($('mtnInletMode'), direct ? '设置末端流量' : '连接分区支管');
      else $('mtnInletMode').textContent = direct ? '设置末端流量' : '连接分区支管';
    }
    /* 水力结果的「是否过期」是方案的派生读数：右键/撤销/保存都会进这里，统一在此刷新，
       避免方案改了 revision 而面板还挂着上一次的「已校核」。 */
    mountainHydraulicSummaryRefresh();
    if (!input) return;
    mountainRenderZoneParams(false);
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
    if (mountainInspect && mountainInspect.dirty) { box.textContent = '先保存支管末端流量，再进行初估'; return; }
    var pressure = mountainInputNumber('mtnEstimatePressure'), rise = mountainInputNumber('mtnEstimateRise');
    if (Number.isNaN(pressure) || Number.isNaN(rise) || pressure !== null && pressure < 0) { box.textContent = '初估未执行：压头须为非负数，高差须为有效数字'; return; }
    var result = MountainHL && MountainHL.estimate(state.mountain, { outletPressureHeadM: pressure, unmeasuredElevationRiseM: rise });
    if (!result || !result.ok) {
      var errors = { 'site-required':'请先建立真实地块园区', 'outlet-mode-required':'先将流量来源切换为“按支管末端流量”',
        'outlet-flow-required':'请填写支管末端流量', 'branch-flow-missing':'还有支管末端未填写流量，请逐个补齐', 'network-disconnected':'管路未全部连通水源', 'source-required':'请标记唯一水源',
        'supply-path-invalid':'请检查总管、主管、支管的供水顺序', 'source-missing':'请先标记水源' };
      box.textContent = '初估未完成：' + (errors[result && result.error] || result && result.error || '计算模块未就绪');
      box.removeAttribute('data-estimate-plan'); return;
    }
    box.setAttribute('data-estimate-plan', JSON.stringify([state.mountain.projectId, state.mountain.boundPlotId, state.mountain.revision]));
    var names = { trunk:'总管', main:'主管', branch:'支管' };
    var html = '<b>初步预估 · 非正式水力校核</b><br>最大同时供水流量 ' + result.designFlowM3h.toFixed(2)
      + ' m³/h · 最大需求扬程 ' + result.requiredHeadM.toFixed(2) + ' m（未扣已有供水压头）';
    result.sizing.pipePicks.forEach(function (p) {
      var seg = state.mountain.network.segments.find(function (s) { return s.id === p.segmentId; });
      html += '<br>' + esc(names[seg.kind] || seg.kind) + ' ' + esc(p.segmentId) + (p.status === 'no-demand' ? '：无需求，未选管径'
        : '：Q ' + p.peakFlowM3h.toFixed(2) + ' m³/h · 外径 Ø' + p.outerDiameterMm + ' mm · 流速 ' + p.velocityMps.toFixed(2) + ' m/s');
    });
    result.paths.forEach(function (p) { html += '<br>工况 ' + esc(p.groupId) + ' / ' + esc(p.zoneId) + '：沿程损失 ' + p.frictionLossM.toFixed(2) + ' m · 管件损失 ' + p.localLossM.toFixed(2) + ' m · 需求扬程 ' + p.requiredHeadM.toFixed(2) + ' m'; });
    html += '<br>选径参数：目标流速 ' + result.defaults.targetVelocityMps + '、最大流速 ' + result.defaults.maxVelocityMps + ' m/s；SDR ' + result.defaults.sdr + '；Hazen C ' + result.defaults.hazenC;
    html += '<br>本次假设：' + result.assumptions.map(esc).join('；');
    box.innerHTML = html;
    mountainStatus('快速初估完成；没有改写高程、管径或正式校核状态');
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
    /* 种植密度保留供旧工程使用。当前方案的水力流量复用第②步的逐区灌溉参数，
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
    return op.flowMode !== 'outlets' && (mountainPendingInputs.flow || mountainPendingInputs.zones);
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
    else if (target.closest && target.closest('[data-zp-zone]')) mountainPendingInputs.zones = true;
    else return;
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
    try { mutate(state.mountain); }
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
    try { saved = D.saveMountainDraft(null, state.mountain, before.revision); }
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
    ['mtnRoadMode', 'mtnSplitMode', 'mtnMergeMode', 'mtnBranchMode', 'mtnMainMode', 'mtnTrunkMode',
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
    if (target.valveId || m.network && Array.isArray(m.network.zoneInlets) && m.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === target.id; })) {
      drawCanvas(); mountainStatus('此分区已连接支管阀门；先删除对应支管，再调整分区边界'); return;
    }
    var result = MountainG.splitCommit(target.polygon, drawing.points.map(function (p) { return [p.x, p.y]; }));
    if (!result.ok || !Array.isArray(result.pieces) || result.pieces.length !== 2) {
      drawCanvas(); mountainStatus('切割未提交：' + ((result.errors || []).map(function (e) { return e.code; }).join('、') || '没有形成恰好两个有效分区')); return;
    }
    if (confirmPreview !== true) {
      mountainCutPreview = { revision: m.revision, zoneId: target.id, pieces: result.pieces };
      drawCanvas(); mountainStatus('切分预览：' + result.pieces.map(function (p) { return (MountainG.areaM2(p) / 666.67).toFixed(2) + '亩'; }).join(' + ') + '；确认切分后保存，继续落点可调整'); return;
    }
    if (!mountainCutPreview || mountainCutPreview.revision !== m.revision || mountainCutPreview.zoneId !== target.id) {
      mountainCutPreview = null; mountainStatus('方案已变化，请重新预览切分'); return;
    }
    var first = Object.assign({}, target, { targetAreaM2: null, polygon: { outer: result.pieces[0].outer, holes: result.pieces[0].holes || [] }, status: 'geometry-valid' });
    var newIdBase = 'zone-' + Date.now().toString(36), newId = newIdBase, suffix = 1;
    while (m.zones.some(function (zone) { return zone.id === newId; })) newId = newIdBase + '-' + suffix++;
    var second = Object.assign({}, target, { id: newId, name: target.name + '-2', targetAreaM2: null,
      polygon: { outer: result.pieces[1].outer, holes: result.pieces[1].holes || [] }, status: 'geometry-valid', locked: false, valveId: null });
    var others = m.zones.filter(function (z) { return z.id !== target.id; });
    var v1 = MountainG.validateZone(first, { site: m.site, others: others });
    var v2 = MountainG.validateZone(second, { site: m.site, others: others.concat([first]) });
    if (!v1.ok || !v2.ok) { drawCanvas(); mountainStatus('切割结果未通过园区/重叠校验，原分区保留'); return; }
    var splitGroups = MountainF && MountainF.inheritSplitGroup(m.operation && m.operation.groups || [], target.id, second.id);
    if (!splitGroups || !splitGroups.ok) { drawCanvas(); mountainStatus('轮灌分组数据无效，原分区保留'); return; }
    mountainCut = null; mountainCutPreview = null; mountainDrawingPointerId = null; mountainSplitTargetPicked = false;
    mountainSaveMutation('分区切割完成，两侧区域均已自动保存为分区（含剩余区域）', function (draft) {
      var at = draft.zones.findIndex(function (z) { return z.id === target.id; });
      draft.zones.splice(at, 1, v1.zone, v2.zone);
      draft.operation = Object.assign({}, draft.operation || {}, { groups: splitGroups.groups,
        zoneParams: MountainF.inheritSplitParams(draft.operation && draft.operation.zoneParams, target.id, second.id) });
      draft.selectedZoneId = v2.zone.id;
    });
  }

  /* [v1175] 「画多边形分区」已取消：原 mountainFinishPolygon（splitByRing 环内成新区）
     整条链路删除。几何模块 mountain-zone-geometry.js 的 splitByRing 保留（纯计算层，
     仍被 v1164/v1166/v1167 几何测试守护）；折线分区走 mountainFinishCut，不受影响。 */
  function mountainFinishRoad() {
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
    ['mtnTrunkMode', 'mtnMainMode', 'mtnBranchMode', 'mtnRoadMode', 'mtnSplitMode'].forEach(function (id) {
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
    bar.hidden = !drawing && !pipeMode && mountainMode !== 'road';
    if (bar.hidden) return;
    $('mtnDrawFinish').textContent = mountainCutPreview ? '确认切分' : mountainCut ? '预览切分' : '完成绘制';
    $('mtnDrawFinish').disabled = !drawing || drawing.points.length < 2;
    $('mtnDrawBack').disabled = !drawing || !drawing.points.length;
    if (!drawing) { $('mtnDrawHint').textContent = '点击画布设置起点，再逐点画线；点击“完成绘制”保存，Esc 取消'; return; }
    $('mtnDrawHint').textContent = mountainCutPreview ? '预览面积：' + mountainCutPreview.pieces.map(function (p) { return (MountainG.areaM2(p)/666.67).toFixed(2)+'亩'; }).join(' + ')
      : (mountainCut ? '折线分区' : mountainRoad ? '绘制道路' : '绘制管路') + ' · 已落 '+drawing.points.length+' 点 · Enter 完成 / Esc 取消';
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
    var slot = $('mtnObjectZoneSlot'), list = $('mtnZoneParamList');
    if (slot.firstElementChild && list) list.appendChild(slot.firstElementChild);
    mountainInspect = { kind: kind, id: id, segmentId: segmentId, revision: draft.revision, plotId: draft.boundPlotId, dirty: false };
    $('mtnObjectCard').hidden = false; $('mtnObjectCard').open = true;
    $('mtnObjectTitle').textContent = kind === 'zone' ? object.name || id : kind === 'pipe' ? ({trunk:'总管',main:'主管',branch:'支管'}[object.kind] || object.kind) : '管路节点';
    var fields = $('mtnObjectFields'), summary = $('mtnObjectSummary');
    function field(label, name, value, type) { return '<label class="t-sprow">'+esc(label)+'<input data-mtn-object-field="'+name+'" type="'+(type||'number')+'" value="'+esc(value == null ? '' : value)+'" step="any"></label>'; }
    var html = '';
    if (kind === 'zone') {
      draft.selectedZoneId = id;
      summary.textContent = (MountainG.areaM2(object.polygon)/666.67).toFixed(2)+'亩 · '+(object.locked?'已锁定':'可编辑');
      html = field('分区名称','name',object.name || id,'text');
      fields.innerHTML = html;
      mountainRenderZoneParams(false);
      var row = Array.prototype.find.call(root.querySelectorAll('[data-zp-zone]'),function (r) { return r.getAttribute('data-zp-zone') === id; });
      if (row) slot.appendChild(row);
      var saveParams = document.createElement('button'); saveParams.type='button'; saveParams.className='t-btn ghost'; saveParams.textContent='保存并计算已编辑的分区参数';
      saveParams.addEventListener('click',function(){ $('mtnZoneParamApply').click(); }); fields.appendChild(saveParams);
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
    var formValues=[];
    if(mountainPendingInputs.zones || mountainPendingInputs.flow) root.querySelectorAll('[data-zp-zone]').forEach(function(row){
      var values={};['mode','tape','emitter','flow','spacing','headflow','count','layout','pressure','batch'].forEach(function(k){var el=row.querySelector('[data-zp-'+k+']');if(el)values[k]={value:el.value,checked:el.checked};});
      formValues.push({id:row.getAttribute('data-zp-zone'),values:values});
    });
    if(!mountainSaveMutation('对象参数已保存',function(draft){
      if(inspected.kind==='zone') draft.zones=draft.zones.map(function(z){return z.id===inspected.id ? Object.assign({},z,{name:values.name}) : z;});
      else if(inspected.kind==='pipe') draft.network.segments=draft.network.segments.map(function(s){return s.id===inspected.id ? Object.assign({},s,{fittings:parsed.fittings,fittingsNeedsReview:false}) : s;});
      else {draft.network=updated.network;draft.devices=updated.devices;draft.operation=updated.operation;}
    })) return;
    formValues.forEach(function(old){var row=Array.prototype.find.call(root.querySelectorAll('[data-zp-zone]'),function(r){return r.getAttribute('data-zp-zone')===old.id;});if(!row)return;
      Object.keys(old.values).forEach(function(k){var el=row.querySelector('[data-zp-'+k+']');if(el){el.value=old.values[k].value;el.checked=old.values[k].checked;}});
      var sprinkler=row.querySelector('[data-zp-mode]').value==='sprinkler';row.querySelector('[data-zp-drip]').hidden=sprinkler;row.querySelector('[data-zp-sprinkler]').hidden=!sprinkler;
    });
    mountainInspect.dirty=false;mountainInspectObject(inspected.kind,inspected.id,inspected.segmentId);
    mountainHydraulicSummaryRefresh();
  }
  function mountainBatchZoneParams() {
    var rows=Array.prototype.slice.call(root.querySelectorAll('[data-zp-zone]'));
    var source=rows.find(function(r){return r.getAttribute('data-zp-zone')===state.mountain.selectedZoneId;});
    if(!source) {mountainStatus('先点选一个分区作为参数来源');return;}
    if(Array.prototype.some.call(source.querySelectorAll('input'),function(input){return input.validity && input.validity.badInput;})) {mountainStatus('来源分区有无效数字，请先修正');return;}
    var attrs=['mode','tape','emitter','flow','spacing','headflow','layout','pressure'],count=0;
    rows.forEach(function(row){
      var check=row.querySelector('[data-zp-batch]'),zone=(state.mountain.zones || []).find(function(z){return z.id===row.getAttribute('data-zp-zone');});
      if(row===source || !check || !check.checked || zone && zone.locked) return;
      attrs.forEach(function(attr){var a=source.querySelector('[data-zp-'+attr+']'),b=row.querySelector('[data-zp-'+attr+']');if(a&&b)b.value=a.value;});
      var sprinkler=row.querySelector('[data-zp-mode]').value==='sprinkler';
      row.querySelector('[data-zp-drip]').hidden=sprinkler;row.querySelector('[data-zp-sprinkler]').hidden=!sprinkler;
      count++;
    });
    if(count) {mountainPendingInputs.zones=true;mountainHydraulicSummaryRefresh();}
    mountainStatus(count ? '已应用到'+count+'区（锁定区跳过），实际喷头数量和组别保留；请保存并计算分区流量' : '请勾选目标分区；锁定区不能批量覆盖');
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
    if(!card||!box)return;card.hidden=!issues.length&&!graph.segments.length;
    box.innerHTML='<div class="t-hintbox">绿点：实际连接节点；橙点：自由端；红色：未连到水源。线条交叉不代表连接。</div>'+(issues.length?'':'<div>水路检查暂无待处理事项；最终结果以水力校核为准</div>')+issues.slice(0,12).map(function(issue){return '<button class="t-issue-link" type="button" data-mtn-issue-kind="'+issue.kind+'" data-mtn-issue-id="'+esc(issue.id)+'" data-mtn-issue-action="'+(issue.action||'')+'">'+esc(issue.message)+'</button>';}).join('')+(issues.length>12?'<div>另有'+(issues.length-12)+'项；修正后自动更新</div>':'');
  }
  function mountainInitInteractionTools() {
    if ($('mtnDrawFinish')) $('mtnDrawFinish').addEventListener('click',function(){if(mountainCut)mountainFinishCut(!!mountainCutPreview);else if(mountainPipe)mountainFinishPipe();else if(mountainRoad)mountainFinishRoad();});
    if ($('mtnDrawBack')) $('mtnDrawBack').addEventListener('click',function(){var d=mountainCut||mountainPipe||mountainRoad;if(!d)return;d.points.pop();d.pendingDbl=false;d.lastClick=null;mountainCutPreview=null;if(!d.points.length)mountainCancelDrawing();else drawCanvas();});
    if ($('mtnDrawCancel')) $('mtnDrawCancel').addEventListener('click',mountainCancelDrawingTool);
    if(!$('mtnObjectCard')) return;
    $('mtnObjectFields').addEventListener('input',function(){if(mountainInspect)mountainInspect.dirty=true;});
    $('mtnObjectSave').addEventListener('click',mountainSaveInspectedObject);
    $('mtnObjectCancel').addEventListener('click',function(){if(mountainInspect){var old=mountainInspect;old.dirty=false;mountainInspectObject(old.kind,old.id,old.segmentId);}});
    if ($('mtnBatchApply')) $('mtnBatchApply').addEventListener('click',mountainBatchZoneParams);
    if ($('mtnBatchAll')) $('mtnBatchAll').addEventListener('click',function(){var rows=root.querySelectorAll('[data-zp-batch]'),all=Array.prototype.every.call(rows,function(c){return c.checked;});rows.forEach(function(c){c.checked=!all;});});
    root.addEventListener('click',function(e){
      var issue=e.target.closest && e.target.closest('[data-mtn-issue-id]');
      if(issue){if(!mountainFocusObject(issue.getAttribute('data-mtn-issue-kind'),issue.getAttribute('data-mtn-issue-id')))return;var action=issue.getAttribute('data-mtn-issue-action');if(action==='source')$('mtnSourceMode').click();else if(action==='inlet')$('mtnInletMode').click();return;}
      var selected=e.target.closest && e.target.closest('[data-zp-select]');if(selected)mountainFocusObject('zone',selected.getAttribute('data-zp-select'));
    });
  }
  function initMountainEditor() {
    mountainInitInteractionTools();
    if ($('mtnQuickEstimate')) $('mtnQuickEstimate').addEventListener('click', function () { if (mountainSaveOutletFlows()) mountainQuickEstimate(); });
    if ($('mtnOutletFlowReload')) $('mtnOutletFlowReload').addEventListener('click', function () { mountainRenderOutletFlows(true); });
    if ($('mtnOutletFlowList')) {
      $('mtnOutletFlowList').addEventListener('input', function () {
        $('mtnOutletFlowList').setAttribute('data-outlet-dirty', 'true');
        $('mtnOutletFlowStatus').textContent = '流量尚未保存；填完后点击“保存支管流量并初估”';
        var summary = $('mtnEstimateSummary'); if (summary) { summary.textContent = '支管流量已修改，初估结果已过期'; summary.removeAttribute('data-estimate-plan'); }
      });
      $('mtnOutletFlowList').addEventListener('click', function (e) {
        var button = e.target.closest && e.target.closest('[data-outlet-locate]');
        if (button) mountainFocusObject('node', button.getAttribute('data-outlet-locate'));
      });
    }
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
      if (savedMode !== false && mode === 'outlets') mountainGotoStep(3);
    });
    if ($('mtnAddVertexMode')) $('mtnAddVertexMode').addEventListener('click', function () {
      mountainCancelDrawing(); mountainMode = mountainMode === 'add-vertex' ? 'select' : 'add-vertex';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode'].forEach(function (id) {
        var b = $(id); if (b) b.classList.remove('on');
      });
      this.classList.toggle('on', mountainMode === 'add-vertex'); drawCanvas();
      mountainStatus(mountainMode === 'add-vertex' ? '增加顶点：先选分区，再点边中点；完成后自动返回移动顶点，Esc 取消' : '已返回移动顶点');
    });
    /* [v1164] 分步向导 + 逐区参数事件（表体会重建，勾选方式用委托） */
    var stepNav = $('mtnStepNav');
    if (stepNav) stepNav.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-mtn-goto]') : null;
      if (b) mountainGotoStep(Number(b.getAttribute('data-mtn-goto')));
    });
    var zpList = $('mtnZoneParamList');
    if (zpList) root.addEventListener('change', function (ev) {
      var sel = ev.target && ev.target.matches ? ev.target.matches('[data-zp-mode]') : false;
      if (!sel) return;
      var row = ev.target.closest('[data-zp-zone]'); if (!row) return;
      var spr = ev.target.value === 'sprinkler';
      var dripBox = row.querySelector('[data-zp-drip]'), sprBox = row.querySelector('[data-zp-sprinkler]');
      if (dripBox) dripBox.hidden = spr;
      if (sprBox) sprBox.hidden = !spr;
    });
    if ($('mtnZoneParamApply')) $('mtnZoneParamApply').addEventListener('click', function () {
      var read = mountainZoneParamsFromUI();
      if (!read.ok) { mountainStatus('分区参数未保存：' + read.error + '；原方案保持不变'); return; }
      if (!mountainSaveMutation('逐区灌溉参数已保存', function (draft) {
        draft.operation = Object.assign({}, draft.operation || { groups: [] }, {
          agronomy: Object.assign({}, draft.operation && draft.operation.agronomy || {}, read.agronomy),
          zoneParams: read.zoneParams
        });
      })) return;
      mountainPendingInputs.flow = false; mountainPendingInputs.zones = false;
      mountainStepSummary(2);
      mountainStatus('分区流量已按逐区参数重算：设计流量 ' + read.flow.designFlowM3h.toFixed(2) + ' m³/h');
    });
    if ($('mtnStep3Focus')) $('mtnStep3Focus').addEventListener('click', function () {
      var tools = document.querySelector('.t-mountain-tools');
      if (!tools) { mountainStatus('未找到绘图工具轨'); return; }
      if (tools.scrollIntoView) tools.scrollIntoView({ block: 'center', behavior: 'smooth' });
      tools.classList.add('is-flash');
      setTimeout(function () { tools.classList.remove('is-flash'); }, 1600);
    });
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
      if (mountainPendingInputs.zones) { mountainStatus('逐区参数尚未保存，请先点「保存并计算分区流量」，避免默认值覆盖正在填写的内容'); return; }
      if (!MountainF || !state.mountain.site || !Array.isArray(state.mountain.zones) || !state.mountain.zones.length) {
        mountainStatus('请先建立园区和分区，再计算流量'); return;
      }
      var agronomy = {
        tapeSpacingM: Number($('mtnTapeSpacing').value), emitterSpacingM: Number($('mtnEmitterSpacing').value),
        emitterFlowLh: Number($('mtnEmitterFlow').value)
      };
      var currentOperation = state.mountain.operation || { groups: [] };
      var calculated = MountainF.calculate(state.mountain.zones, agronomy, currentOperation.groups, currentOperation.zoneParams);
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
      var flow = MountainF && MountainF.calculate ? MountainF.calculate(draft.zones, draft.operation && draft.operation.agronomy, draft.operation && draft.operation.groups, draft.operation && draft.operation.zoneParams) : null;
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
      ['mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) { var b = $(id); if (b) b.classList.remove('on'); });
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
      ['mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) { var b = $(id); if (b) b.classList.remove('on'); });
      drawCanvas();
      mountainStatus(mountainMode === 'split' ? '折线分区：先点一下要切分的分区作为目标（这一下不落点），再逐点点击；首末点可落在分区外形成交叉闭环；双击/Enter 提交，Backspace 撤点，Esc 取消' : '已退出折线分区');
    });
    /* [v1175] 原 mtnPolygonMode 点击处理器整块删除：功能取消，见 mountainFinishRoad 上方注释。 */
    if ($('mtnMergeMode')) $('mtnMergeMode').addEventListener('click', function () {
      if (!state.mountain.site || state.mountain.zones.length < 2) { mountainStatus('至少需要两个分区才能合并'); return; }
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'merge' ? 'select' : 'merge';
      mountainMergeFirstId = null;
      ['mtnRoadMode','mtnSplitMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach(function (id) {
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
          mountainGotoStep(3, true);
          if ($('mtnEstimateCard') && $('mtnEstimateCard').scrollIntoView) $('mtnEstimateCard').scrollIntoView({block:'nearest'});
        }
        ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) { var b = $(id); if (b) b.classList.toggle('on', id === item[1] && mountainMode === item[0]); });
        drawCanvas();
        mountainStatus(mountainMode === item[0] ? '画' + item[2] + '路由：逐点点击画折线，点击上方“完成绘制”保存，也可双击末点或按 Enter；Backspace 撤点，Esc 取消；端点靠近既有管路/节点会自动吸附连接（绿圈提示）' : '已退出管路绘制');
      });
    });
    if ($('mtnDeletePipeMode')) $('mtnDeletePipeMode').addEventListener('click', function () {
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'delete-pipe' ? 'select' : 'delete-pipe';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnDeletePipeMode' && mountainMode === 'delete-pipe');
      });
      drawCanvas(); mountainStatus(mountainMode === 'delete-pipe' ? '点击要删除的管段；关联的失效阀门或水源会一并清理，可撤销' : '已退出管段删除');
    });
    if ($('mtnInletMode')) $('mtnInletMode').addEventListener('click', function () {
      /* [v1181] 不再强制"先选分区才能进模式"：没选分区也能进，进去直接点分区选目标。 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'inlet' ? 'select' : 'inlet';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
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
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnSourceMode' && mountainMode === 'source');
      });
      drawCanvas(); mountainStatus(mountainMode === 'source' ? '点击总管末端的白色圆点标记水源' : '已退出水源标记');
    });
    if ($('mtnElevationMode')) $('mtnElevationMode').addEventListener('click', function () {
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'elevation' ? 'select' : 'elevation';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnElevationMode' && mountainMode === 'elevation');
      });
      drawCanvas(); mountainStatus(mountainMode === 'elevation' ? '点击水源、阀门或中途管路节点，填写同一基准的实测高程；高点须设节点后登记' : '已退出高程填写');
    });
    if ($('mtnPipeEditMode')) $('mtnPipeEditMode').addEventListener('click', function () {
      /* [v1191 C 管段端点拖拽] 拖动管网节点调整端点：拖到节点并入 / 拖到管段中段 T 接拆分 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'pipe-edit' ? 'select' : 'pipe-edit';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
        var button = $(id); if (button) button.classList.toggle('on', id === 'mtnPipeEditMode' && mountainMode === 'pipe-edit');
      });
      drawCanvas(); mountainStatus(mountainMode === 'pipe-edit' ? '拖动管路端点（圆点手柄）调整走向：拖到既有节点并入 · 拖到管段中段 T 接 · 松手提交，Esc 取消' : '已退出端点拖拽');
    });
    if ($('mtnFittingsMode')) $('mtnFittingsMode').addEventListener('click', function () {
      /* [v1192 G 管件清单] 点管段挂管件清单（弯头/三通/变径 ζ 值），校核时自动算局部损失 */
      mountainCancelDrawing('已取消未完成的绘制');
      mountainMode = mountainMode === 'fittings' ? 'select' : 'fittings';
      ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode','mtnPipeEditMode','mtnFittingsMode','mtnAddVertexMode'].forEach(function (id) {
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
      if (mountainMode === 'road') {
        if (!state.mountain.site) { mountainStatus('请先用当前地块建立园区'); return; }
        var rp = svgPointFromEvent(e); if (!rp) return;
        var roadStart = mountainLocalPoint([rp.x, mountainFlip - rp.y]);
        if (!mountainRoad) mountainRoad = { points: [], cursor: null, pendingDbl: false };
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
        if (pickZone.locked) { mountainStatus('此分区已锁定，先解锁再编辑'); e.preventDefault(); e.stopPropagation(); return; }
        if (pickZone.valveId || state.mountain.network && Array.isArray(state.mountain.network.zoneInlets) &&
            state.mountain.network.zoneInlets.some(function (inlet) { return inlet && inlet.zoneId === pickZone.id; })) {
          mountainStatus('此分区已连接支管阀门；先删除对应支管，再调整分区边界'); e.preventDefault(); e.stopPropagation(); return;
        }
        state.mountain.selectedZoneId = pickId;
        mountainSplitTargetPicked = true;
        mountainSyncGroupInput(); drawCanvas();
        mountainStatus('已选「' + (pickZone.name || pickId) + '」为切割目标；现在逐点画折线（首末点可在分区外），双击/Enter 提交');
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
        mountainCut = { zoneId: id, points: [{ x: at[0], y: at[1] }], cursor: null, pendingDbl: false };
      } else {
        /* 防重复落点：双击的第二下落在同一点，不追加；只在这一支标记「原地双击」，
           dblclick handler 据此提交，避免浏览器把「快速点两个不同点」误判成双击提前提交。 */
        var lastPt = mountainCut.points[mountainCut.points.length - 1];
        var dup = Math.hypot(lastPt.x - at[0], lastPt.y - at[1]) <= 1e-6;
        mountainCut.pendingDbl = dup;
        if (!dup) { mountainCut.points.push({ x: at[0], y: at[1] }); mountainCutPreview = null; }
      }
      e.preventDefault(); e.stopPropagation(); drawCanvas();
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
      if (e.key === 'Escape' && mountainMode === 'add-vertex') {
        e.preventDefault(); mountainCancelDrawing(); mountainMode = 'select';
        if ($('mtnAddVertexMode')) $('mtnAddVertexMode').classList.remove('on');
        drawCanvas(); mountainStatus('已返回移动顶点'); return;
      }
      if (e.key === 'Escape' && (mountainMode === 'trunk' || mountainMode === 'main' || mountainMode === 'branch' || mountainMode === 'road' || mountainMode === 'split')) {
        e.preventDefault(); mountainCancelDrawingTool(); return;
      }
      if (e.key === 'Escape' && (mountainCut || mountainRoad || mountainPipe || mountainVertexDrag || mountainPipeNodeDrag)) {
        e.preventDefault(); mountainCancelDrawing(); return;
      }
      /* [v1171] Enter 提交：逐点折线的「确认键」。[v1185] 逐点管路同样用 Enter 提交。 */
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
        var bkLabel = drawing === mountainCut ? '折线分区'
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
  var GRIP_MIN = 220, GRIP_MAX = 520, CANVAS_MIN = 360;

  function gripClamp(px, maxPx) { return Math.max(GRIP_MIN, Math.min(GRIP_MAX, px, maxPx)); }
  function gripMax() {
    var body = root.querySelector('.t-body');
    return Math.max(GRIP_MIN, Math.min(GRIP_MAX, (body ? body.clientWidth : 1200) - 28 - 10 - CANVAS_MIN));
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
    $('unitSqm').addEventListener('click', function () { setUnit('sqm'); });
    $('unitMu').addEventListener('click', function () { setUnit('mu'); });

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

    $('btnSendHome').addEventListener('click', sendHome);
    $('btnAddManual').addEventListener('click', addManual);
    $('elevDots').addEventListener('change', drawCanvas);
    /* [v410-fix] 着色/等高线开关同样触发重绘（v410 遗漏监听，勾选后画面不刷新） */
    $('elevShade').addEventListener('change', drawCanvas);
    $('elevContours').addEventListener('change', drawCanvas);
    initCanvasNav();
    if ($('mtnInitSite') && MountainG) initMountainEditor();
    $('btnClear').addEventListener('click', function () {
      if (!state.plots.length && !state.elevations.length) return;
      if (confirm('清空全部地块与高程登记记录？（不可恢复）')) { state.plots = []; state.elevations = []; persistAndRender(); }
    });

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

  /* ---------------- 山地喷灌设计 · 参数区（v287） ----------------
     表单持久化独立 key；「估算」与地块汇总面积联动；
     输入变更后若已有结果则自动重算。 */

  var SP_KEY = 'runye_terrain_sprinkler_v1';
  var SP_BRIDGE_KEY = 'runyeSprinklerResult';   /* v384 任务书 P0：喷灌成果数据桥（plugins/sprinkler 消费） */
  var SP_COLORS = ['#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#be185d', '#4d7c0f']; /* 轮灌组着色 */
  var SP_DEFAULTS = { crop: '', etc: 4.5, eta: 0.7, soil: 'loam', slope: 8,
                      range: 8.5, flow: 0.35, pressure: 250, ratedFlow: '', ratedPressure: '', sourceFlow: '', layout: 'square', k: 1.1, heads: 255,
                      spacing: 12, riserOd: 25, riserH: 3, zoneMin: 50, zoneMax: 60, macroMin: 200, macroMax: 250, tankV: '', boostQ: '', boostH: '', boostSplit: '',
                      trenchD: 0.5, twMain: 0.5, twSub: 0.4, twLat: 0.3, filterOn: true, filterN: 1, fertOn: true, fertN: 1 };

  function spRead() {
    var sm = parseFloat($('spSpacing').value);
    return {
      crop: ($('spCrop').value || '').trim(),
      etc: parseFloat($('spEtc').value), eta: parseFloat($('spEta').value),
      soil: $('spSoil').value, slope: parseFloat($('spSlope').value),
      range_m: parseFloat($('spRange').value), flow_m3h: parseFloat($('spFlow').value),
      pressure_kpa: parseFloat($('spPressure').value), layout: $('spLayout').value,
      rated_flow_m3h: parseFloat($('spRatedFlow').value), rated_pressure_kpa: parseFloat($('spRatedPressure').value),
      source_flow_m3h: parseFloat($('spSourceFlow').value),
      spacing_k: parseFloat($('spK').value), heads_per_shift: parseInt($('spHeads').value, 10),
      spacing_m: (isFinite(sm) && sm > 0) ? sm : null,   /* 留空 = 用间距系数 k（core 内 Number(null)=0 → factor 模式） */
      zone_min_mu: parseFloat($('spZoneMin').value), zone_max_mu: parseFloat($('spZoneMax').value),
      macro_min_mu: parseFloat($('spMacroMin').value), macro_max_mu: parseFloat($('spMacroMax').value),
      riser_od_mm: parseFloat($('spRiserOd').value) || 25,
      riser_height_m: parseFloat($('spRiserH').value) || 3,
      tank_v: parseFloat($('spTankV').value) || null,
      boost_q: parseFloat($('spBoostQ').value) || null,
      boost_h: parseFloat($('spBoostH').value) || null,
      boost_split: parseFloat($('spBoostSplit').value) || null,
      trench_depth_m: parseFloat($('spTrenchD').value) || 0.5,
      trench_w_main_m: parseFloat($('spTwMain').value) || 0.5,
      trench_w_sub_m: parseFloat($('spTwSub').value) || 0.4,
      trench_w_lat_m: parseFloat($('spTwLat').value) || 0.3,
      filter_on: $('spFilterOn').checked,
      filter_n: parseInt($('spFilterN').value, 10) || 1,
      fert_on: $('spFertOn').checked,
      fert_n: parseInt($('spFertN').value, 10) || 1
    };
  }
  function spFill(v) {
    $('spCrop').value = v.crop || '';
    $('spEtc').value = v.etc; $('spEta').value = v.eta; $('spSoil').value = v.soil;
    $('spSlope').value = v.slope; $('spRange').value = v.range_m; $('spFlow').value = v.flow_m3h;
    $('spPressure').value = v.pressure_kpa; $('spLayout').value = v.layout;
    $('spRatedFlow').value = v.rated_flow_m3h || v.ratedFlow || '';
    $('spRatedPressure').value = v.rated_pressure_kpa || v.ratedPressure || '';
    $('spSourceFlow').value = v.source_flow_m3h || v.sourceFlow || '';
    $('spK').value = v.spacing_k; $('spHeads').value = v.heads_per_shift;
    $('spSpacing').value = (v.spacing_m != null && isFinite(v.spacing_m) && v.spacing_m > 0) ? v.spacing_m : '';
    $('spZoneMin').value = v.zone_min_mu || v.zoneMin || 50; $('spZoneMax').value = v.zone_max_mu || v.zoneMax || 60;
    $('spMacroMin').value = v.macro_min_mu || v.macroMin || 200; $('spMacroMax').value = v.macro_max_mu || v.macroMax || 250;
    $('spRiserOd').value = v.riser_od_mm || v.riserOd || 25;
    $('spRiserH').value = v.riser_height_m || v.riserH || 3;
    $('spTankV').value = (v.tank_v != null && isFinite(v.tank_v)) ? v.tank_v : (v.tankV || '');
    $('spBoostQ').value = (v.boost_q != null && isFinite(v.boost_q)) ? v.boost_q : (v.boostQ || '');
    $('spBoostH').value = (v.boost_h != null && isFinite(v.boost_h)) ? v.boost_h : (v.boostH || '');
    $('spBoostSplit').value = (v.boost_split != null && isFinite(v.boost_split)) ? v.boost_split : (v.boostSplit || '');
    $('spTrenchD').value = (v.trench_depth_m != null && isFinite(v.trench_depth_m)) ? v.trench_depth_m : (v.trenchD || 0.5);
    $('spTwMain').value = (v.trench_w_main_m != null && isFinite(v.trench_w_main_m)) ? v.trench_w_main_m : (v.twMain || 0.5);
    $('spTwSub').value = (v.trench_w_sub_m != null && isFinite(v.trench_w_sub_m)) ? v.trench_w_sub_m : (v.twSub || 0.4);
    $('spTwLat').value = (v.trench_w_lat_m != null && isFinite(v.trench_w_lat_m)) ? v.trench_w_lat_m : (v.twLat || 0.3);
    $('spFilterOn').checked = v.filter_on !== false && v.filterOn !== false;
    $('spFilterN').value = v.filter_n || v.filterN || 1;
    $('spFertOn').checked = v.fert_on !== false && v.fertOn !== false;
    $('spFertN').value = v.fert_n || v.fertN || 1;
  }
  function spSave() { try { localStorage.setItem(SP_KEY, JSON.stringify(spRead())); } catch (e) {} }
  function spBridgeWarning(message) {
    var box = $('spWarn');
    if (!box) return;
    var line = document.createElement('div');
    line.textContent = message;
    box.appendChild(line);
    box.hidden = false;
  }
  function spClearBridgeSnapshot() {
    var bridge = window.RySprinklerBridgeStore;
    return !!(bridge && typeof bridge.removeSnapshot === 'function' && bridge.removeSnapshot(SP_BRIDGE_KEY));
  }

  function calcSprinkler() {
    var area = D.plotsTotalAreaM2(state.plots);
    var input = spRead();
    spSave();
    var res = D.sprinklerEstimate(input, area);
    var box = $('spResult'), warnBox = $('spWarn');
    if (!res.ok) {
      box.hidden = true;
      warnBox.hidden = false; warnBox.className = 't-spwarn';
      warnBox.textContent = res.error;
      /* 输入已无效时清掉旧 BOM 与共享快照，避免下游插件继续展示上一轮的过期方案。 */
      var staleBom = $('spBomCard'); if (staleBom) staleBom.hidden = true;
      if (!spClearBridgeSnapshot())
        spBridgeWarning('喷灌成果插件中的旧方案未能清除，请不要把它当作本次结果。');
      return;
    }
    var rows = [
      '喷头间距 <b>' + res.spacing.toFixed(1) + ' m</b> × 行距 ' + res.rowSpacing.toFixed(1) + ' m（' + (res.layout === 'tri' ? '正三角形' : '正方形') + (res.spacingMode === 'fixed' ? ' · 直接填间距' : '') + '）',
      '单喷头控制面积 <b>' + Math.round(res.headArea) + ' ㎡</b>',
      '总灌溉面积 <b>' + fmtArea(area) + '</b> → 需喷头约 <b>' + res.headCount + '</b> 个',
      '轮灌组数 <b>' + res.shiftCount + '</b> 组（每组 ' + res.headsPerShift + ' 个同时工作）',
      '系统流量 <b>' + res.systemFlow.toFixed(1) + ' m³/h</b>',
      '组合喷灌强度 <b>' + res.precipRate.toFixed(1) + ' mm/h</b>（' + D.soilLabel(res.soil) + '允许 ' + res.precipAllow + '）' + (res.precipOk ? ' ✓' : ' ✗')
    ];
    var projectPlan = D.sprinklerProjectPlan(input, area / 666.67, null);
    if (projectPlan && projectPlan.ok) {
      rows.push('地理灌溉小区建议 <b>' + projectPlan.zones.recommended + '</b> 个，平均 ' + projectPlan.zones.average_mu + ' 亩/区' + (projectPlan.zones.feasible ? '（符合 50–60 亩）' : '（总面积无法整分到目标范围，请调整边界）'));
      rows.push('200–250 亩大灌溉区：' + (projectPlan.macrozones.feasible ? projectPlan.macrozones.min + (projectPlan.macrozones.max > projectPlan.macrozones.min ? '–' + projectPlan.macrozones.max : '') + ' 个' : '当前总面积无法按该范围划分'));
      rows.push('<b>任务书固定管径：</b>主管 PE DN160 · 干管 PE DN110 · 小区支管 PE DN50（规格记录，不等于水力校核通过）');
      rows.push('配套要求：380V 三相四线 · PE 热熔 · 每个地理小区独立阀 · 板框过滤 · 溶肥容器/中转池 · 二次加压');
    }
    if (res.sourceFlow != null) rows.push('水源流量校核 <b>' + res.sourceFlow.toFixed(1) + ' m³/h</b> → ' + (res.sourceFlowOk ? '满足当前轮灌组 ✓' : '不足 ✗'));
    if (res.expectedFlow != null) rows.push('喷嘴曲线换算流量 <b>' + res.expectedFlow.toFixed(2) + ' m³/h</b> → ' + (res.nozzleOk ? '与输入一致 ✓' : '偏差过大 ✗'));
    if (res.dailyHours != null) rows.push('满足日耗水 ' + input.etc + ' mm/d 需日喷洒约 <b>' + res.dailyHours.toFixed(1) + ' 小时</b>（η=' + input.eta + '）');
    box.innerHTML = rows.join('<br>');
    box.hidden = false;
    warnBox.hidden = res.warn.length === 0;
    warnBox.className = 't-spwarn';
    warnBox.innerHTML = res.warn.map(esc).join('<br>');
    /* v298e：参数生效后重绘制图区——分区（辐射圆着色）/管道/喷头/图例管径
       全部按新参数重建（drawCanvas 内部 spRead() 实时读参数）。
       无效参数（res.ok=false）已在上方 return，画布保留旧布置只报警告。 */
    drawCanvas();

    /* v384 任务书 P0：布置 → BOM → 写数据桥 localStorage['runyeSprinklerResult']。
       与地图回传同款套路：写前 removeItem 再 set，确保每次是全新快照。
       桥接失败不阻断估算展示（估算结果已在上面渲染完成）。 */
    var bridgeWarning = '';
    try {
      var lay = D.sprinklerLayout(state.plots, input);
      if (lay && lay.ok) {
        var plan = D.sprinklerProjectPlan(input, area / 666.67, lay);
        /* P1：蓄水池/二次加压填了参数就随 BOM 落桥（core 内 tankVolumeEstimate/boostModel 口径） */
        var tankOpt = null, boostOpt = null;
        if (input.tank_v > 0) tankOpt = { volume_m3: input.tank_v, note: '蓄水池（手填/按参数估算）' };
        if (input.boost_h > 0 && input.boost_split > 0 && input.boost_split < input.boost_h) {
          var bq = input.boost_q > 0 ? input.boost_q : (res.headsPerShift * input.flow_m3h);
          boostOpt = D.boostModel({ q_m3h: bq, total_head_m: input.boost_h, split_at_m: input.boost_split });
        }
        var bom = D.sprinklerBom(lay, {
          flow_m3h: input.flow_m3h, riser_od_mm: input.riser_od_mm, riser_height_m: input.riser_height_m, project: plan,
          tank: tankOpt, boost: boostOpt,
          trench_depth_m: input.trench_depth_m, trench_w_main_m: input.trench_w_main_m,
          trench_w_sub_m: input.trench_w_sub_m, trench_w_lat_m: input.trench_w_lat_m,
          filter: { enabled: input.filter_on, sets: input.filter_n },
          fert: { enabled: input.fert_on, sets: input.fert_n }
        });
        if (bom && bom.ok && plan && plan.ok) {
          bom.project = plan;
          bom.pipes.specified = plan.specifiedNetwork;
        }
        if (bom && bom.ok) {
          renderSpBom(bom);
          var names = state.plots.map(function (p) { return p.name || ''; }).filter(Boolean);
          var payload = {
            version: 1, ts: Date.now(),
            plotRef: {
              id: state.plots.map(function (p) { return p.id; }).join(','),
              name: names.join('、') || ('共 ' + state.plots.length + ' 块地块'),
              mu: Math.round(area / 666.67 * 100) / 100,
              sqm: Math.round(area * 100) / 100
            },
            bom: bom, layout: lay
          };
          var bridge = window.RySprinklerBridgeStore;
          if (!bridge || typeof bridge.writeSnapshot !== 'function' || !bridge.writeSnapshot(payload, SP_BRIDGE_KEY))
            bridgeWarning = '本页估算已更新，但喷灌成果插件未同步；插件可能仍显示上次保存的方案。';
        } else {
          var staleBom = $('spBomCard'); if (staleBom) staleBom.hidden = true;
          if (!spClearBridgeSnapshot()) bridgeWarning = '本次未生成有效材料清单，且喷灌成果插件中的旧方案未能清除。';
        }
      } else {
        var bomCard = $('spBomCard'); if (bomCard) bomCard.hidden = true;
        if (!spClearBridgeSnapshot()) bridgeWarning = '本次未生成有效布置，且喷灌成果插件中的旧方案未能清除。';
      }
    } catch (e) {
      bridgeWarning = '本页估算结果已显示，但喷灌成果未能同步到插件；插件可能仍显示上次保存的方案。';
    }
    if (bridgeWarning) spBridgeWarning(bridgeWarning);
  }

  /* v384 任务书 P0：喷灌材料清单（BOM）纯展示，样式沿用估算结果区 */
  function renderSpBom(bom) {
    var card = $('spBomCard'), box = $('spBom');
    if (!card || !box || !bom || !bom.ok) return;
    var rows = [];
    rows.push('喷头 <b>' + bom.heads.count + '</b> 个' +
      (bom.heads.flowLh ? ' × ' + bom.heads.flowLh + ' L/h' : '') +
      ' · R=' + bom.heads.radius_m + ' m · 间距 ' + bom.heads.spacing_m + ' m');
    rows.push('镀锌立管 <b>' + bom.risers.count + '</b> 根 · Φ' + bom.risers.od_mm + ' mm × ' + bom.risers.height_m + ' m');
    rows.push('布置图估算干管 Φ' + (bom.pipes.mainline.dn_mm || '—') + ' × <b>' + bom.pipes.mainline.len_m + '</b> m');
    rows.push('布置图估算支管 Φ' + (bom.pipes.laterals.dn_mm || '—') + ' × <b>' + bom.pipes.laterals.len_m + '</b> m');
    if (bom.project) {
      rows.push('<b>任务书指定规格（非水力校核结果）</b>：主管 PE DN160 · 干管 PE DN110 · 小区支管 PE DN50；以上布置线长度仅为示意量，不含全场主管路由。');
      rows.push('380V 三相四线 · PE 热熔连接 · 每个地理灌溉小区设独立总阀（沿道路定位需现场管线图）');
      rows.push('地理小区 <b>' + bom.project.zones.recommended + '</b> 个，平均 ' + bom.project.zones.average_mu + ' 亩/区' + (bom.project.zones.feasible ? '' : '（未落入 50–60 亩范围）'));
      rows.push('200–250 亩大灌溉区：' + (bom.project.macrozones.feasible ? bom.project.macrozones.min + (bom.project.macrozones.max > bom.project.macrozones.min ? '–' + bom.project.macrozones.max : '') + ' 个' : '当前面积无法满足范围'));
      rows.push('<b>待补资料/校核：</b>' + bom.project.notes.map(esc).join('<br>'));
    }
    rows.push('轮灌运行批次 <b>' + bom.shifts.groupCount + '</b> 组（每组 ' + bom.shifts.headsPerShift + ' 个同时工作）；地理小区总阀约 <b>' + (bom.valves.count == null ? '待按小区确定' : bom.valves.count + ' 个') + '</b>');
    if (bom.tank) rows.push('蓄水池 <b>' + bom.tank.volume_m3 + '</b> m³（' + esc(bom.tank.note || '') + '）');
    if (bom.boost) rows.push('二次加压：一段泵 <b>' + bom.boost.stage1.power_kw + '</b> kW + 二段泵 <b>' + bom.boost.stage2.power_kw + '</b> kW');
    if (bom.trench) rows.push('沟槽土方 <b>' + bom.trench.volume_m3 + '</b> m³（深 ' + bom.trench.depth_m + ' m · 干管宽 ' + bom.trench.widths.sub_m + ' / 支管宽 ' + bom.trench.widths.lat_m + ' m）');
    if (bom.filter) rows.push('板框过滤器 <b>' + bom.filter.sets + '</b> 套（' + esc(bom.filter.note || '') + '）');
    if (bom.fert) rows.push('溶肥容器 + 肥液中转池 <b>' + bom.fert.sets + '</b> 套');
    box.innerHTML = rows.join('<br>');
    card.hidden = false;
  }

  /* v384 P1：蓄水池按参数估算回填（V = 亩×667×ETc×days/1000/η，days 默认 2 供水中断缓冲） */
  function calcTank() {
    var area = D.plotsTotalAreaM2(state.plots);
    if (!(area > 0)) { banner('warn', '蓄水池估算需要先导入地块（按当前地块亩数计算）'); return; }
    var r = D.tankVolumeEstimate({
      area_mu: area / 666.67,
      etc_mm: parseFloat($('spEtc').value),
      eta: parseFloat($('spEta').value)
    });
    if (!r.ok) { banner('warn', esc(r.error)); return; }
    $('spTankV').value = r.volume_m3;
    spSave();
    banner('ok', '蓄水池建议 <b>' + r.volume_m3 + ' m³</b>（' + esc(r.formula) + '）——建议值，可按日轮灌制度调整');
  }

  /* v384 P1：两段泵选型展示（P=2.725×Q×H/η/1000，与主页 pump.power 同口径，不另写公式） */
  function calcBoost() {
    var box = $('spBoostResult');
    var th = parseFloat($('spBoostH').value), sp = parseFloat($('spBoostSplit').value);
    var q = parseFloat($('spBoostQ').value);
    if (!(q > 0)) {
      var fl = parseFloat($('spFlow').value), n = parseInt($('spHeads').value, 10);
      if (fl > 0 && n > 0) q = fl * n;   /* 泵流量留空 → 默认轮灌组流量（与估算同参） */
    }
    if (!(q > 0) || !(th > 0) || !(sp > 0) || sp >= th) {
      box.hidden = false;
      box.textContent = '请填「泵总扬程」与「二级起点扬程」（起点须小于总扬程）；泵流量留空则按轮灌组流量。';
      return;
    }
    var r = D.boostModel({ q_m3h: q, total_head_m: th, split_at_m: sp });
    if (!r.ok) { box.hidden = false; box.textContent = r.error; return; }
    box.hidden = false;
    box.innerHTML =
      '系统流量 <b>' + r.flow.toFixed(1) + ' m³/h</b> · η=' + r.eta + '<br>' +
      '一段泵（主加压 ' + r.stage1.head + ' m）：<b>' + r.stage1.power_kw + ' kW</b> → 电机 ' + (r.stage1.motor_kw != null ? r.stage1.motor_kw + ' kW' : '超标准序列') + '<br>' +
      '二段泵（二次加压 ' + r.stage2.head + ' m）：<b>' + r.stage2.power_kw + ' kW</b> → 电机 ' + (r.stage2.motor_kw != null ? r.stage2.motor_kw + ' kW' : '超标准序列') + '<br>' +
      esc(r.note);
    spSave();
  }

  /* 轮灌演示（v290）：分组依次点亮——当前组满亮、其余压暗；再点停止并清空高亮。
     v298c 水流叙事：演示态 #tCanvas.t-demo-on 下干管水流线常流；
     激活组所在行的支管水流线点亮（水沿干管→支管到达）；喷头弹出、
     喷射圆从喷头扩散弹出并叠加涟漪波纹（水洒开）。 */
  var spDemoTimer = null, spDemoStep = 0;
  function applySpDemo() {
    var svg = $('tCanvas');
    svg.classList.add('t-demo-on');
    svg.querySelectorAll('.t-sp-ripple').forEach(function (el) { el.remove(); });  /* 上一组涟漪清理（不依赖 animationend） */
    svg.querySelectorAll('[data-g]').forEach(function (el) {
      var on = +el.getAttribute('data-g') === spDemoStep;
      el.classList.toggle('t-sp-active', on);
      el.classList.toggle('t-sp-dim', !on);
    });
    svg.querySelectorAll('.t-sp-latflow').forEach(function (el) {
      var gs = ',' + (el.getAttribute('data-gs') || '') + ',';
      el.classList.toggle('t-sp-flow-on', gs.indexOf(',' + spDemoStep + ',') >= 0);
    });
    /* 涟漪波纹：激活组每个喷头一个扩散环（组色描边，扩散淡出） */
    var cc = SP_COLORS[(spDemoStep - 1) % SP_COLORS.length];
    svg.querySelectorAll('.t-sp-circle[data-g="' + spDemoStep + '"]').forEach(function (c) {
      var rp = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      rp.setAttribute('class', 't-sp-ripple');
      rp.setAttribute('cx', c.getAttribute('cx'));
      rp.setAttribute('cy', c.getAttribute('cy'));
      rp.setAttribute('r', c.getAttribute('r'));
      rp.setAttribute('stroke', cc);
      rp.addEventListener('animationend', function () { if (rp.parentNode) rp.parentNode.removeChild(rp); });
      svg.appendChild(rp);
    });
  }
  function stopSpDemo() {
    if (spDemoTimer) { clearInterval(spDemoTimer); spDemoTimer = null; }
    var btn = $('spDemo'); if (btn) btn.textContent = '\u25B6 \u8f6e\u704c\u6f14\u793a';
    var svg = $('tCanvas');
    svg.classList.remove('t-demo-on');
    svg.querySelectorAll('.t-sp-active, .t-sp-dim').forEach(function (el) {
      el.classList.remove('t-sp-active'); el.classList.remove('t-sp-dim');
    });
    svg.querySelectorAll('.t-sp-latflow.t-sp-flow-on').forEach(function (el) { el.classList.remove('t-sp-flow-on'); });
    svg.querySelectorAll('.t-sp-ripple').forEach(function (el) { el.remove(); });
  }
  function spDemoTick() {
    var gs = {};  /* 分区多边形已隐藏，组数按画布上 data-g 去重统计 */
    $('tCanvas').querySelectorAll('[data-g]').forEach(function (el) { gs[el.getAttribute('data-g')] = 1; });
    var total = Object.keys(gs).length;
    if (!total) { stopSpDemo(); return; }
    spDemoStep = spDemoStep % total + 1;
    applySpDemo();
  }

  /* 图例拖动（v291）：按住图例可在制图区内任意拖动，位置持久化；
     首次拖动把「底部居中」换成自由 left/top，指针捕获保证拖出元素也不丢事件 */
  function initLegendDrag() {
    var lg = $('spLegend'), wrap = $('canvasWrap');
    if (!lg || !wrap) return;
    var drag = null;
    function freePosition() {
      var lr = lg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      lg.style.left = (lr.left - wr.left) + 'px';
      lg.style.top = (lr.top - wr.top) + 'px';
      lg.style.right = 'auto'; lg.style.bottom = 'auto'; lg.style.transform = 'none';
    }
    lg.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      freePosition();
      var lr = lg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      drag = { dx: e.clientX - lr.left, dy: e.clientY - lr.top, w: lr.width, h: lr.height };
      lg.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    lg.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var wr = wrap.getBoundingClientRect();
      var x = Math.max(4, Math.min(e.clientX - wr.left - drag.dx, wr.width - drag.w - 4));
      var y = Math.max(4, Math.min(e.clientY - wr.top - drag.dy, wr.height - drag.h - 4));
      lg.style.left = x + 'px'; lg.style.top = y + 'px';
    });
    lg.addEventListener('pointerup', function () {
      if (!drag) return;
      drag = null;
      try { localStorage.setItem('runye_terrain_legend_pos', JSON.stringify({ left: lg.style.left, top: lg.style.top })); } catch (e) {}
    });
    /* 恢复上次拖动位置 */
    try {
      var pos = JSON.parse(localStorage.getItem('runye_terrain_legend_pos') || 'null');
      if (pos && pos.left && pos.top) {
        lg.style.left = pos.left; lg.style.top = pos.top;
        lg.style.right = 'auto'; lg.style.bottom = 'auto'; lg.style.transform = 'none';
      }
    } catch (e) {}
  }

  /* 图例（v289b）：内容由 SP_COLORS 单一来源生成，避免与画布配色两处维护 */
  function buildSpLegend(lay) {
    var lg = $('spLegend');
    if (!lg) return;
    var dots = SP_COLORS.map(function (c, i) {
      return '<span class="tl-dot" style="background:' + c + '">' + (i + 1) + '</span>';
    }).join('');
    /* 管径（v293）：有喷头流量参数时显示 Φ 与流量；无则退回纯线型说明 */
    var mainTxt = '干管', latTxt = '支管';
    if (lay && lay.ok && lay.mainDN && lay.latDN) {
      mainTxt = '布置图初估干管 Φ' + lay.mainDN.dn + '（' + lay.mainFlow.toFixed(1) + ' m³/h）';
      latTxt = '布置图初估支管 Φ' + lay.latDN.dn + '（' + lay.latFlow.toFixed(1) + ' m³/h）';
    }
    /* v384 P2：勾选启用才进图例（与 BOM 计入口径一致，不造假数） */
    var extras = '';
    if ($('spFilterOn') && $('spFilterOn').checked) {
      extras += '<span class="tl-item"><span class="tl-swatch" style="background:#94a3b8"></span>板框过滤器 ×' + (parseInt($('spFilterN').value, 10) || 1) + '</span>';
    }
    if ($('spFertOn') && $('spFertOn').checked) {
      extras += '<span class="tl-item"><span class="tl-swatch" style="background:#a16207"></span>溶肥容器+中转池 ×' + (parseInt($('spFertN').value, 10) || 1) + '</span>';
    }
    lg.innerHTML =
      '<span class="tl-item"><span class="tl-swatch tl-plot"></span>地块边界</span>' +
      '<span class="tl-item"><span class="tl-swatch tl-main"></span>' + mainTxt + '</span>' +
      '<span class="tl-item"><span class="tl-swatch tl-lat"></span>' + latTxt + '</span>' +
      '<span class="tl-item"><span class="tl-swatch" style="background:#475569"></span>立管 Φ' + spRead().riser_od_mm + '×' + spRead().riser_height_m + 'm</span>' +
      extras +
      '<span class="tl-item"><span class="tl-swatch tl-range"></span>喷射范围（半径 R）</span>' +
      '<span class="tl-item">喷头颜色 = 轮灌组' + dots + '<em>（第 9 组起颜色循环）</em></span>';
  }

  function bindSprinkler() {
    try {
      var saved = JSON.parse(localStorage.getItem(SP_KEY) || 'null');
      if (saved && typeof saved === 'object') spFill(Object.assign({}, SP_DEFAULTS, saved));
    } catch (e) { /* 损坏用默认 */ }
    $('spCalc').addEventListener('click', calcSprinkler);
    $('spTankCalc').addEventListener('click', calcTank);   /* v384 P1 蓄水池估算 */
    $('spBoostCalc').addEventListener('click', calcBoost); /* v384 P1 两段泵 */
    $('spReset').addEventListener('click', function () { spFill(SP_DEFAULTS); spSave(); calcSprinkler(); });
    $('spOverlay').addEventListener('change', drawCanvas); /* 切换喷灌布置叠加层 */
    buildSpLegend();
    initLegendDrag();
    $('spDemo').addEventListener('click', function () {
      if (spDemoTimer) { stopSpDemo(); return; }
      spDemoStep = 0;
      spDemoTick();
      spDemoTimer = setInterval(spDemoTick, 2200);
      $('spDemo').textContent = '\u23F8 \u505c\u6b62\u6f14\u793a';
    }); /* 轮灌演示动画 */
    /* v298e：参数改动即时生效——change（下拉/步进/失焦）立即重算；
       打字过程用 input 事件 + 350ms 防抖（合并中间态）。
       不再要求先点过「估算」：图上已按参数画布置，参数一改就必须重算分区与管径。
       无效输入（如清空再打字）由 calcSprinkler 报警告并保留旧布置。 */
    var spInputTimer = null;
    function spAutoCalc() { clearTimeout(spInputTimer); spInputTimer = setTimeout(calcSprinkler, 350); }
    ['spCrop', 'spEtc', 'spEta', 'spSoil', 'spSlope', 'spRange', 'spFlow', 'spPressure', 'spLayout', 'spK', 'spSpacing', 'spHeads', 'spZoneMin', 'spZoneMax', 'spMacroMin', 'spMacroMax']
      .forEach(function (id) {
        $(id).addEventListener('change', function () { clearTimeout(spInputTimer); calcSprinkler(); });
        $(id).addEventListener('input', spAutoCalc);
      });
  }

  /* ---------------- 接住在线地图「回传地形模块」 ----------------
     契约（map-measure sendPlotToTerrain 写入）：runye_terrain_incoming =
     buildPlotPayload 的结构 —— { name, poly:[{lat,lng}], subPlots:[{name,polyLatLng,sqm}], sqm, mu }。
     导入：经纬度环 → 局部米制投影（core.lonlatToLocalMeters）→ 加入地块清单；
     读到即清除 key，避免下次打开重复导入。 */

  function consumeIncoming() {
    try {
      var d = window.RyTerrainBridgeStore
        ? window.RyTerrainBridgeStore.consumeIncoming()
        : null;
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
      if (!rings.length) return;
      /* 校验并投影全部有效环后再替换旧地图地块；无效载荷不能先清掉已有数据。 */
      var imported = [], bad = 0;
      rings.forEach(function (r, i) {
        var c = D.lonlatToLocalMeters(r.ring);
        if (!c.ok) { bad++; return; }
        var base = r.name || d.name || '在线地图地块';
        var name = base + (rings.length > 1 ? '#' + (imported.length + 1) : '');
        var poly = c.points.map(function (pt) { return { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }; });
        imported.push({
          id: 'map_' + Date.now() + '_' + i,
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
      setUnit('mu'); /* 回传导入成功：面积显示默认切为亩（内部恒为平方米） */
      persistAndRender();
      incomingBannerShown = true;
      banner('warn',
        '✓ 在线地图回传已导入 <b>' + imported.length + '</b> 个地块（WGS-84 经纬度已按局部米制投影，面积已按<b>亩</b>显示）。' +
        (replaced ? '本次为<b>替换导入</b>：已移除之前回传的 <b>' + replaced + '</b> 个在线地图地块（其他来源地块不受影响）。' : '') +
        '注意：<b>非 CGCS2000 平面坐标</b>——工程放样/水力计算前请以 CGCS2000 成果文件导入为准。' +
        (bad ? '另有 ' + bad + ' 个无效环已跳过。' : ''));
    } catch (e) { /* 单次交接已消费；导入错误不应重复导入旧载荷。 */ }
  }

  /* v292b：清理历史版本积累的重复导入副本（同名+同源+面积差<1% 只留最早一份） */
  var incomingBannerShown = false;
  function dedupePlots() {
    var removed = 0;
    for (var i = state.plots.length - 1; i >= 0; i--) {
      var p = state.plots[i];
      if (p.source !== '在线地图' || !Array.isArray(p.poly) || p.poly.length < 3) continue;
      var sqm = D.polygonAreaM2(p.poly);
      for (var j = 0; j < i; j++) {
        var q = state.plots[j];
        if (q.name !== p.name || q.source !== '在线地图' || !Array.isArray(q.poly) || q.poly.length < 3) continue;
        var sqmQ = D.polygonAreaM2(q.poly);
        if (sqmQ > 0 && sqm > 0 && Math.abs(sqmQ - sqm) / sqmQ < 0.01) {
          state.plots.splice(i, 1); removed++; break;
        }
      }
    }
    if (removed) D.saveState(state);
    return removed;
  }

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
    bindSprinkler();
    setUnit(areaUnit); /* 同步单位按钮初始态（含持久化偏好恢复） */
    var dedupRemoved = dedupePlots(); /* 清理历史重复导入副本（v292b） */
    persistAndRender();
    consumeIncoming(); /* 必须在 persistAndRender 之后：用自己的导入提示条收尾 */
    /* The project restore hook can run before this UI boots (for example while
       the entitlement gate is retrying). Reconcile once after handoff consumption
       so a restored library plan, or the active plot's local draft, wins over any
       stale unbound draft loaded during startup. */
    if (window.currentPlotId || Object.prototype.hasOwnProperty.call(window, '__runyeCurrentMountainPlan')) {
      loadMountainPlan(window.__runyeCurrentMountainPlan || null, window.currentPlotId || null);
    }
    if (dedupRemoved > 0 && !incomingBannerShown) {
      banner('ok', '✓ 已自动清理 <b>' + dedupRemoved + '</b> 个重复导入的地块副本（同名同面积的在线地图地块只保留一个），总面积已修正。');
    }
  }
  function loadMountainPlan(plan, plotId) {
    // Revisions are local to each plot. Equal revision numbers across plots
    // must never make the previous plot's hydraulic/pump result look current.
    mountainHydraulicsResult = null;
    mountainZoneParamsSig = '';
    activeMountainPlotId = plotId || null;
    if (plan && plan.schema === 'runye-mountain-plan' && plan.version === '0.1' &&
        String(plan.plotId) === String(activeMountainPlotId || '') && MountainPlan && MountainPlan.validate(plan).ok) {
      state.mountain = mountainDraftFromPlan(plan);
      state.mountain.boundPlotId = plan.plotId;
    } else {
      state.mountain = D.loadMountainDraft(activeMountainPlotId);
      if (activeMountainPlotId && !state.mountain.boundPlotId) state.mountain.boundPlotId = activeMountainPlotId;
    }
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
    return state.mountain;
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

  /* 供测试/自动化探针使用 */
  window.RyTerrainUI = { state: state, sendHome: sendHome, setUnit: setUnit, setMode: setMode, refresh: drawCanvas,
    loadMountainPlan: loadMountainPlan };
})();
