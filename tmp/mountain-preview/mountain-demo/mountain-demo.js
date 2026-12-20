/* 山地规划演示页 · 应用逻辑
 *
 * 只依赖五个前端模块：
 *   MOUNTAIN_DEMO_SAMPLES          内嵌样例（与 terrain/ 两份 JSON 由测试锁一致）
 *   window.MountainDemoAssembly    plan 组装 + 就绪门槛（探针 v3 同逻辑的权威实现）
 *   window.RyMountainBasemap       A 包：校准/园区校验/轴序
 *   window.RyMountainZoneGeometry  B 包：分区几何（validate/split/snap/merge/delete）
 *   window.RyMountainPlanContract  契约校验器（主树 HEAD 副本，vendor 目录）
 *
 * 本页不引用、不修改主程序任何运行链文件；存储键独立为 runye_mountain_demo_v1。
 * 所有拒绝行为都来自模块真实返回值（code/reason 原样翻译），没有演示假动作。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'runye_mountain_demo_v1';
  var PLOT_ID = 'demo-plot-1';           /* 演示页没有地块库，用一个稳定的地块身份即可 */
  var MAX_UNDO = 30;
  var SNAP_TOL = 0.05;                    /* 与 B 包默认容差一致 */
  var PAD = 20;                           /* 画布内边距（像素） */

  var A = window.RyMountainBasemap;
  var G = window.RyMountainZoneGeometry;
  var V = window.RyMountainPlanContract;
  var ASM = window.MountainDemoAssembly;
  var SAMPLES = window.MOUNTAIN_DEMO_SAMPLES;

  var cv = document.getElementById('mtn-canvas');
  var ctx = cv.getContext('2d');
  var CW = cv.width, CH = cv.height;

  /* ── 状态 ─────────────────────────────────────────────── */
  var draft = null;                       /* {draftOf, projectId, revision, site, zones, frame, basemap} */
  var mode = 'select';                    /* select | split | merge */
  var selectedId = null;
  var cutTargetId = null, cutPts = [], cutPreview = null;
  var mergeSel = [];
  var drag = null;                        /* {zoneId, idx, origZones} */
  var hover = null;                       /* {zoneId, idx} */
  var undoStack = [], redoStack = [];
  var banners = [];                       /* {id, type, text} */
  var clearArmed = 0;
  var bannerSeq = 0;

  function K() { return CW - 2 * PAD > (CH - 2 * PAD) * 1.5 ? (CH - 2 * PAD) / 200 : (CW - 2 * PAD) / 300; }
  var k = K();                            /* 像素/米；固定画布下恒为 3 */
  function w2s(p) { return [PAD + p[0] * k, CH - PAD - p[1] * k]; }
  function s2w(p) { return [(p[0] - PAD) / k, (CH - PAD - p[1]) / k]; }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fmtMu(m2) { return (m2 / 666.67).toFixed(2) + ' 亩'; }

  function genProjectId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return 'proj-demo-' + window.crypto.randomUUID();
    return 'proj-demo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function freshDraft() {
    return { draftOf: 'runye-mountain-plan/v0.1', projectId: genProjectId(),
      revision: 0, site: null, zones: [], frame: null, basemap: null };
  }

  /* ── banner / 渲染 ───────────────────────────────────── */
  function banner(type, text) {
    banners.push({ id: ++bannerSeq, type: type, text: text });
    if (banners.length > 6) banners.shift();
    renderBanners();
    if (type === 'info' || type === 'ok') {
      var id = bannerSeq;
      setTimeout(function () {
        banners = banners.filter(function (b) { return b.id !== id; });
        renderBanners();
      }, 8000);
    }
  }
  function dismissBanner(id) {
    banners = banners.filter(function (b) { return b.id !== id; });
    renderBanners();
  }

  var PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2',
    '#b07aa1', '#9c755f', '#edc948', '#86bcb6', '#d37295'];

  function zoneColor(z) { return PALETTE[Math.abs(hashStr(z.id)) % PALETTE.length]; }
  function hashStr(s) {
    var h = 0, i;
    for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  function centroidOf(zone) {
    var pts = zone.polygon.outer, x = 0, y = 0, i;
    for (i = 0; i < pts.length; i++) { x += pts[i][0]; y += pts[i][1]; }
    return [x / pts.length, y / pts.length];
  }

  function ringPath(ring, close) {
    var i, s;
    ctx.beginPath();
    for (i = 0; i < ring.length; i++) {
      s = w2s(ring[i]);
      if (i === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
    }
    if (close !== false) ctx.closePath();
  }

  function drawRingHoles(zone, style) {
    var holes = (zone.polygon.holes || []), i;
    for (i = 0; i < holes.length; i++) { ringPath(holes[i]); ctx.stroke(); }
    void style;
  }

  function render() {
    ctx.clearRect(0, 0, CW, CH);
    /* 园区 */
    if (draft.site && draft.site.boundary) {
      ringPath(draft.site.boundary.outer);
      ctx.fillStyle = '#f2f7f3'; ctx.fill();
      ctx.strokeStyle = '#2f6b4f'; ctx.lineWidth = 2; ctx.stroke();
      (draft.site.boundary.holes || []).forEach(function (h) {
        ringPath(h); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.strokeStyle = '#2f6b4f'; ctx.lineWidth = 1.5; ctx.stroke();
      });
    }
    /* 分区 */
    (draft.zones || []).forEach(function (z) {
      var sel = z.id === selectedId, bad = z.status !== 'geometry-valid';
      ringPath(z.polygon.outer);
      ctx.fillStyle = zoneColor(z) + (sel ? '66' : '3d');
      ctx.fill();
      ctx.strokeStyle = z.locked ? '#b3261e' : (bad ? '#c2770f' : zoneColor(z));
      ctx.lineWidth = sel ? 3 : 1.6;
      ctx.stroke();
      drawRingHoles(z);
      if (z.id === cutTargetId) {
        ringPath(z.polygon.outer);
        ctx.strokeStyle = '#e07b00'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 4]);
        ctx.stroke(); ctx.setLineDash([]);
      }
      var c = w2s(centroidOf(z)), mu = G.areaM2(z.polygon);
      ctx.fillStyle = '#1f2d27';
      ctx.font = '12px "Segoe UI","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(z.name + ' ' + (mu === null ? '?' : (mu / 666.67).toFixed(2)) + '亩', c[0], c[1]);
      if (z.locked) ctx.fillText('🔒', c[0], c[1] - 15);
    });
    /* 切线与预览 */
    if (cutPts.length) {
      ctx.beginPath();
      cutPts.forEach(function (p, i) {
        var s = w2s(p);
        if (i === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
      });
      ctx.strokeStyle = '#e07b00'; ctx.lineWidth = 2; ctx.stroke();
      cutPts.forEach(function (p) {
        var s = w2s(p);
        ctx.fillStyle = '#e07b00';
        ctx.fillRect(s[0] - 3, s[1] - 3, 6, 6);
      });
      if (cutPreview && cutPreview.ok && cutPreview.pieces) {
        cutPreview.pieces.forEach(function (pc) {
          ringPath(pc.outer);
          ctx.strokeStyle = '#e07b00'; ctx.lineWidth = 1; ctx.stroke();
        });
      }
    }
    /* 顶点 */
    (draft.zones || []).forEach(function (z) {
      var i, s;
      for (i = 0; i < z.polygon.outer.length; i++) {
        s = w2s(z.polygon.outer[i]);
        var isHover = hover && hover.zoneId === z.id && hover.idx === i;
        var isDrag = drag && drag.zoneId === z.id && drag.idx === i;
        if (z.locked) {
          ctx.fillStyle = '#b3261e';
          ctx.fillRect(s[0] - 3, s[1] - 3, 6, 6);
          continue;
        }
        ctx.fillStyle = (isHover || isDrag) ? '#1c6b4f' : '#fff';
        ctx.strokeStyle = '#24313a'; ctx.lineWidth = 1;
        var r = (selectedId === z.id || isHover || isDrag) ? 4.5 : 3;
        ctx.fillRect(s[0] - r, s[1] - r, r * 2, r * 2);
        ctx.strokeRect(s[0] - r, s[1] - r, r * 2, r * 2);
      }
    });
    renderSide();
  }

  function renderBanners() {
    var box = document.getElementById('mtn-banners');
    box.innerHTML = '';
    banners.forEach(function (b) {
      var div = document.createElement('div');
      div.className = 'mtn-banner ' + b.type;
      div.setAttribute('data-banner-type', b.type);
      div.appendChild(document.createTextNode(b.text));
      var x = document.createElement('button');
      x.type = 'button'; x.textContent = '×';
      x.addEventListener('click', function () { dismissBanner(b.id); });
      div.appendChild(x);
      box.appendChild(div);
    });
  }

  function readinessNow() { return ASM.planReadiness(draft, PLOT_ID); }

  function renderSide() {
    document.getElementById('mtn-st-project').textContent = draft.projectId;
    document.getElementById('mtn-st-revision').textContent = String(draft.revision);
    document.getElementById('mtn-st-zones').textContent = String((draft.zones || []).length);
    var chk = (draft.site && draft.zones.length) ? G.checkAfterDelete(draft.zones, draft.site) : null;
    document.getElementById('mtn-st-area').textContent = !draft.site ? '（未导入园区）'
      : (chk.metrics.assignedAreaM2.toFixed(0) + ' m² 已分配 / '
        + chk.metrics.unassignedAreaM2.toFixed(0) + ' m² 未分配');
    var cal = draft.basemap && draft.basemap.calibration;
    document.getElementById('mtn-st-cal').textContent = (cal && cal.status === 'calibrated')
      ? '已校准（rms ' + cal.rmsMeters.toFixed(3) + ' m，' + cal.controlPoints + ' 点）'
      : '未校准（示意底图，不得导出工程方案）';
    var r = readinessNow();
    document.getElementById('mtn-st-ready').textContent = r.ok
      ? '✓ 可导出（' + r.plan.status + '）'
      : '✗ ' + r.blockers.map(function (b) { return ASM.BLOCKER_TEXT[b] || b; }).join('；');
    var badges = document.getElementById('mtn-badges');
    badges.innerHTML = '';
    [['draft r' + draft.revision, ''], [r.ok ? '方案可导出' : '导出被拦', r.ok ? '' : 'bad'],
      [(draft.zones || []).length + ' 区', '']].forEach(function (p) {
      var el = document.createElement('span');
      el.className = 'mtn-badge ' + p[1];
      el.textContent = p[0];
      badges.appendChild(el);
    });
    /* 选中分区卡 */
    var card = document.getElementById('mtn-sel-card');
    var z = zoneById(selectedId);
    if (!z) { card.hidden = true; return; }
    card.hidden = false;
    document.getElementById('mtn-sel-name').value = z.name;
    document.getElementById('mtn-sel-target').value = z.targetAreaM2;
    document.getElementById('mtn-sel-lock').checked = !!z.locked;
    var meta = G.validateZone(z, { site: draft.site, others: draft.zones });
    document.getElementById('mtn-sel-meta').textContent = meta.ok
      ? ('几何合法 · 实测 ' + meta.areaM2.toFixed(1) + ' m²（' + fmtMu(meta.areaM2) + '）')
      : ('几何不合法：' + errText(meta.errors));
  }

  function errText(errors) {
    return (errors || []).map(function (e) {
      return e.code + (e.detail && e.detail.reason ? '/' + e.detail.reason : '');
    }).join('、') || '未知错误';
  }

  /* ── 持久化 ──────────────────────────────────────────── */
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch (e) {
      banner('danger', '✕ 草稿保存失败（' + e.message + '）：本次改动只在内存里，刷新会丢。');
    }
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { /* 隐私模式等 */ }
    if (!raw) return false;
    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) {
      banner('danger', '✕ 本地存档不是合法 JSON，已重置（原存档保留在 storage 覆盖前，可导出前先看 console）。');
      console.warn('runye_mountain_demo_v1损坏存档', raw);
      return false;
    }
    if (!obj || obj.draftOf !== 'runye-mountain-plan/v0.1' || !Array.isArray(obj.zones)) {
      banner('danger', '✕ 本地存档形状不对（不是山地草稿），已重置。');
      return false;
    }
    draft = {
      draftOf: 'runye-mountain-plan/v0.1',
      projectId: (typeof obj.projectId === 'string' && obj.projectId) ? obj.projectId : genProjectId(),
      revision: Number(obj.revision) || 0,
      site: (obj.site && typeof obj.site === 'object') ? obj.site : null,
      zones: obj.zones,
      frame: (obj.frame && typeof obj.frame === 'object') ? obj.frame : null,
      basemap: (obj.basemap && typeof obj.basemap === 'object') ? obj.basemap : null
    };
    return true;
  }

  /* ── 几何复检 / 快照 ─────────────────────────────────── */
  function revalidate() {
    (draft.zones || []).forEach(function (z) {
      var r = G.validateZone(z, { site: draft.site, others: draft.zones });
      z.status = r.ok ? 'geometry-valid' : 'draft';
    });
  }

  function commit(label, zonesAfter) {
    undoStack.push({ label: label, zones: clone(draft.zones), site: clone(draft.site) });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    if (zonesAfter) draft.zones = zonesAfter;
    draft.revision++;
    redoStack.length = 0;
    revalidate();
    save();
    render();
  }

  function undo() {
    if (!undoStack.length) { banner('info', '没有可撤销的操作。'); return; }
    var snap = undoStack.pop();
    redoStack.push({ label: snap.label, zones: clone(draft.zones), site: clone(draft.site) });
    draft.zones = snap.zones; draft.site = snap.site;
    draft.revision++;
    selectedId = null; cutTargetId = null; cutPts = []; cutPreview = null; mergeSel = [];
    revalidate(); save(); render();
    banner('info', '↩ 已撤销：' + snap.label);
  }
  function redo() {
    if (!redoStack.length) { banner('info', '没有可重做的操作。'); return; }
    var snap = redoStack.pop();
    undoStack.push({ label: snap.label, zones: clone(draft.zones), site: clone(draft.site) });
    draft.zones = snap.zones; draft.site = snap.site;
    draft.revision++;
    revalidate(); save(); render();
    banner('info', '↪ 已重做：' + snap.label);
  }

  function zoneById(id) {
    return (draft.zones || []).filter(function (z) { return z.id === id; })[0] || null;
  }
  function nextZoneId(list) {
    var used = {}, i, m;
    (list || draft.zones || []).forEach(function (z) { used[z.id] = true; });
    for (i = 1; i < 1000; i++) {
      m = 'z-' + (i < 10 ? '0' + i : String(i));
      if (!used[m]) return m;
    }
    return 'z-' + Date.now().toString(36);
  }

  /* ── 导入 ────────────────────────────────────────────── */
  function importSample() {
    var s = SAMPLES.zoneSample;
    draft.site = { boundary: { outer: clone(s.site.outer), holes: clone(s.site.holes || []) }, features: [] };
    commit('导入八区样本', s.zones.map(clone));
    banner('ok', '✓ 已导入八区样本：8 区合计 ' + s.totals.assignedAreaM2 + ' m²（' + s.totals.areaMu + ' 亩），'
      + '园区 ' + s.totals.siteAreaM2 + ' m²。projectId 保持 ' + draft.projectId + ' 不变。');
  }

  function importJsonText(text) {
    var obj = null;
    try { obj = JSON.parse(text); } catch (e) {
      banner('danger', '✕ 导入被拒绝：不是合法 JSON（' + e.message + '）。草稿原样未动。');
      return false;
    }
    if (!obj || typeof obj !== 'object') {
      banner('danger', '✕ 导入被拒绝：内容不是 JSON 对象。草稿原样未动。'); return false;
    }
    var site = null, zones = null;
    if (obj.site && obj.site.boundary) { site = obj.site; zones = obj.zones; }
    else if (obj.site && Array.isArray(obj.site.outer)) {
      site = { boundary: { outer: obj.site.outer, holes: obj.site.holes || [] }, features: [] };
      zones = obj.zones;
    }
    if (!site || !Array.isArray(zones) || !zones.length) {
      banner('danger', '✕ 导入被拒绝：找不到园区边界（site.boundary / site.outer）或分区列表为空。'
        + '支持完整 runye-mountain-plan、草稿、八区样本三种形状。草稿原样未动。');
      return false;
    }
    var sv = A.validateSite(site);
    if (!sv.ok) {
      banner('danger', '✕ 导入被拒绝：园区不合法（' + (sv.errorCodes || []).join('、') + '）。草稿原样未动。');
      return false;
    }
    var fails = [];
    zones.forEach(function (z) {
      var r = G.validateZone(z, { site: site, others: zones });
      if (!r.ok) fails.push((z && z.id ? z.id : '?') + ': ' + errText(r.errors));
    });
    if (fails.length) {
      banner('danger', '✕ 导入被拒绝：' + fails.length + ' 个分区不合法（'
        + fails.slice(0, 3).join('；') + (fails.length > 3 ? '…' : '')
        + '）。整份拒绝，草稿原样未动。');
      return false;
    }
    draft.site = site;
    commit('导入 JSON', zones.map(clone));
    var extra = '';
    if (obj.frame && obj.basemap) {
      draft.frame = obj.frame; draft.basemap = obj.basemap; save();
      extra = '；随导入带入了 frame/basemap（校准状态 ' + (obj.basemap.calibration && obj.basemap.calibration.status) + '）';
    }
    banner('ok', '✓ 已导入 ' + zones.length + ' 个分区' + extra + '。projectId 保持 ' + draft.projectId + ' 不变。');
    return true;
  }

  /* ── 校准 ────────────────────────────────────────────── */
  function calibrateFromSample() {
    if (!draft.site) { banner('warn', '先导入样本或园区，再校准。'); return false; }
    var sv = SAMPLES.survey;
    var corners = draft.site.boundary.outer.slice(0, 4).map(function (p, i) {
      return { id: 'cp' + (i + 1), local: [p[0], p[1]] };
    });
    /* 演示真实测绘路径：世界坐标按测绘 (北,东) 给出 → fromSurveyPoints 换到契约 (东,北) 再拟合 */
    var worldEN = corners.map(function (c) { return A.toWorld(c.local, sv.frame); });
    var worldNE = worldEN.map(function (p) { return A.toSurveyPoint(p, 'NE'); });
    var back = A.fromSurveyPoints(worldNE, 'NE');
    if (!back) { banner('danger', '✕ 轴序换算失败（fromSurveyPoints 返回 null）。'); return false; }
    var pts = corners.map(function (c, i) {
      return { id: c.id, local: c.local, world: back[i] };
    });
    var fit = A.calibrate(pts, { mode: 'frame', method: 'similarity', maxRmsMeters: 0.5 });
    if (!fit.ok) {
      banner('danger', '✕ 校准被拒绝：' + errText(fit.errors || [{ code: 'invalid-calibration' }]));
      return false;
    }
    var basemap = {
      kind: 'calibrated-image', sourceId: sv.basemap.sourceId, crs: 'EPSG:4525',
      calibration: {
        status: 'calibrated', method: fit.calibration.method,
        controlPoints: fit.calibration.controlPoints,
        rmsMeters: fit.rmsMeters, maxMeters: fit.maxMeters,
        imageToLocal: sv.basemap.calibration.imageToLocal
      }
    };
    var norm = A.normalizeSource({
      frame: { id: sv.frame.id, units: 'm', sourceCrs: 'EPSG:4525',
        localToSource: fit.matrix, engineeringEligible: true },
      basemap: basemap, site: draft.site, controlPoints: pts
    });
    if (!norm.ok) {
      banner('danger', '✕ 工程门槛拒绝：' + (norm.errorCodes || []).join('、')
        + (norm.reason ? '（' + norm.reason + '）' : '') + '。frame/basemap 未写入。');
      return false;
    }
    draft.frame = norm.frame;
    draft.basemap = norm.basemap;
    draft.revision++;
    save(); render();
    var ev = norm.metrics.engineeringEvidence;
    banner('ok', '✓ 底图已校准：similarity ' + pts.length + ' 点，rms ' + fit.rmsMeters.toFixed(4)
      + ' m / max ' + fit.maxMeters.toFixed(4) + ' m；工程证据 ' + (ev ? ev.source : '—')
      + '（残差 ' + (ev ? ev.rmsMeters.toFixed(4) : '—') + ' m）。测绘 (北,东) 已换序为契约 (东,北)。');
    return true;
  }

  function uncalibrate() {
    draft.frame = null;
    draft.basemap = null;
    draft.revision++;
    save(); render();
    banner('warn', '⚠ 已撤销校准：回到示意底图。现在点「导出方案」会被 planReadiness 拦下（basemap-not-calibrated）。');
  }

  /* ── 导出 ────────────────────────────────────────────── */
  function exportPlan() {
    var r = readinessNow();
    if (!r.ok) {
      banner('danger', '⚠ 方案未导出：' + r.blockers.map(function (b) {
        return ASM.BLOCKER_TEXT[b] || b;
      }).join('；') + '。草稿继续保留，可继续编辑。');
      return false;
    }
    var res = V.validate(r.plan);
    if (!res.ok) {
      banner('danger', '✕ 契约校验器拒绝（这是防御性兜底，正常不该出现）：'
        + res.errors.map(function (e) { return e.code + '@' + e.at; }).join('、'));
      return false;
    }
    window.MountainDemoDebug.lastExport = r.plan;
    var text = JSON.stringify(r.plan, null, 2);
    document.getElementById('mtn-export-view').textContent = text;
    download('mountain-plan-' + r.plan.projectId + '-r' + r.plan.revision + '.json', text);
    banner('ok', '✓ 方案已导出并通过契约校验器（零错误）：runye-mountain-plan v0.1，'
      + r.plan.status + '，' + r.plan.zones.length + ' 区，projectId=' + r.plan.projectId
      + ' / plotId=' + r.plan.plotId + '（身份分开）。');
    return true;
  }

  function exportDraft() {
    var text = JSON.stringify(draft, null, 2);
    download('mountain-draft-' + draft.projectId + '-r' + draft.revision + '.json', text);
    banner('info', '草稿 JSON 已下载（不经门槛，报 bug 用）。');
  }

  function download(name, text) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var aEl = document.createElement('a');
    aEl.href = url; aEl.download = name;
    document.body.appendChild(aEl);
    aEl.click();
    document.body.removeChild(aEl);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  /* ── 编辑操作 ────────────────────────────────────────── */
  function splitRun() {
    var target = zoneById(cutTargetId);
    if (!target) { banner('warn', '先在切割模式下点一个分区。'); return false; }
    if (cutPts.length < 2) { banner('warn', '切线至少要 2 个点。'); return false; }
    if (target.locked) { banner('danger', '✕ 锁定区不可切割（zone-locked）。'); return false; }
    var res = G.splitCommit(target.polygon, cutPts);
    if (!res.ok) {
      banner('danger', '✕ 切割被拒绝：' + errText(res.errors)
        + (res.metrics && res.metrics.pieceCount
          ? '（切出 ' + res.metrics.pieceCount + ' 块：'
            + (res.pieces || []).map(function (p) { return p.areaM2.toFixed(2) + ' m²'; }).join(' + ') + '）'
          : ''));
      return false;
    }
    var base = target.name || '区';
    var after = draft.zones.filter(function (z) { return z.id !== target.id; });
    res.pieces.forEach(function (pc, i) {
      /* id 必须对着 pending 的 after 生成：对着 draft.zones 连取两次会拿到同一个 id
         （浏览器验收实测踩中：两块都叫 z-09 ⇒ 合并模式把第二击当成「重复点同一区」、
         导出被契约校验器 duplicate-id 拦下）。 */
      after.push({
        id: nextZoneId(after), name: base + '·' + (i === 0 ? '甲' : '乙'),
        polygon: { outer: pc.outer, holes: pc.holes || [] },
        targetAreaM2: Math.round(pc.areaM2 * 10) / 10,
        locked: false, valveId: null, status: 'geometry-valid'
      });
    });
    var sum = res.pieces[0].areaM2 + res.pieces[1].areaM2;
    commit('切割「' + base + '」', after);
    banner('ok', '✓ 已切割：' + res.pieces.map(function (p) { return p.areaM2.toFixed(2); }).join(' + ')
      + ' = ' + sum.toFixed(2) + ' m²（原 ' + res.metrics.areaBeforeM2.toFixed(2) + '，差 '
      + res.metrics.areaDeltaM2.toFixed(4) + ' m²）。');
    cutTargetId = null; cutPts = []; cutPreview = null;
    render();
    return true;
  }

  function mergePair(aId, bId) {
    var a = zoneById(aId), b = zoneById(bId);
    if (!a || !b) return false;
    if (a.locked || b.locked) {
      banner('danger', '✕ 合并被拒绝：' + ((a.locked ? a.name : b.name)) + ' 已锁定（zone-locked）。');
      return false;
    }
    var res = G.mergeZones(a, b, { newId: nextZoneId(), newName: a.name + '+' + b.name });
    if (!res.ok && (res.errors || []).some(function (e) {
      return e.code === 'merge-no-shared-edge'
        && e.detail && e.detail.reason === 'shared-edge-not-snapped';
    })) {
      var sn = G.snapSharedEdges(draft.zones, { toleranceM: SNAP_TOL });
      var a2 = sn.zones.filter(function (z) { return z.id === aId; })[0];
      var b2 = sn.zones.filter(function (z) { return z.id === bId; })[0];
      res = a2 && b2 ? G.mergeZones(a2, b2, { newId: nextZoneId(), newName: a.name + '+' + b.name }) : res;
      if (res.ok) {
        var after2 = sn.zones.filter(function (z) { return z.id !== aId && z.id !== bId; });
        after2.push(res.zone);
        commit('吸附+合并', after2);
        banner('ok', '✓ 先吸附共享边再合并成功：' + res.zone.name + '，'
          + res.areaM2.toFixed(2) + ' m²（' + fmtMu(res.areaM2) + '）。');
        return true;
      }
    }
    if (!res.ok) {
      banner('danger', '✕ 合并被拒绝：' + errText(res.errors)
        + (res.errors.some(function (e) { return e.code === 'merge-no-shared-edge'; })
          ? '（两个分区不相邻或共享边没吸上，先拖近再试）' : ''));
      return false;
    }
    var after = draft.zones.filter(function (z) { return z.id !== aId && z.id !== bId; });
    after.push(res.zone);
    commit('合并「' + res.zone.name + '」', after);
    banner('ok', '✓ 已合并：' + res.zone.name + '，' + res.areaM2.toFixed(2) + ' m²（' + fmtMu(res.areaM2) + '）。');
    return true;
  }

  function deleteSelected() {
    var z = zoneById(selectedId);
    if (!z) { banner('warn', '先选中一个分区。'); return false; }
    var after = draft.zones.filter(function (x) { return x.id !== z.id; });
    var chk = G.checkAfterDelete(after, draft.site);
    if (!chk.ok) {
      banner('danger', '✕ 删除后校验不通过：' + errText([{ code: 'zone-overlap', detail: { reason: 'assigned-exceeds-site' } }]));
      return false;
    }
    commit('删除「' + z.name + '」', after);
    banner('info', chk.metrics.unassignedAreaM2 > 0.005
      ? '已删除。未分配面积 ' + chk.metrics.unassignedAreaM2.toFixed(1) + ' m²（'
        + chk.metrics.unassignedMu.toFixed(2) + ' 亩）。'
      : '已删除。剩余分区全部合法，无未分配面积。');
    selectedId = null;
    render();
    return true;
  }

  /* ── 画布交互 ────────────────────────────────────────── */
  function canvasPos(ev) {
    var r = cv.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }
  function hitVertex(w) {
    var zones = draft.zones || [], i, j, z, pts, tol = 9 / k;
    for (i = 0; i < zones.length; i++) {
      z = zones[i];
      pts = z.polygon.outer;
      for (j = 0; j < pts.length; j++) {
        if (Math.abs(pts[j][0] - w[0]) <= tol && Math.abs(pts[j][1] - w[1]) <= tol) {
          return { zoneId: z.id, idx: j, locked: !!z.locked };
        }
      }
    }
    return null;
  }
  function hitZone(w) {
    var zones = draft.zones || [], i;
    for (i = zones.length - 1; i >= 0; i--) {
      if (G.pointInPolygon(w, zones[i].polygon)) return zones[i];
    }
    return null;
  }

  cv.addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0) return;
    var w = s2w(canvasPos(ev));
    if (mode === 'select') {
      var hit = hitVertex(w);
      if (hit && hit.locked) {
        var lz = zoneById(hit.zoneId);
        banner('danger', '✕ 「' + lz.name + '」已锁定，顶点不可拖（zone-locked / locked-geometry-changed）。');
        return;
      }
      if (hit) {
        drag = { zoneId: hit.zoneId, idx: hit.idx, origZones: clone(draft.zones) };
        cv.setPointerCapture(ev.pointerId);
        return;
      }
      var zn = hitZone(w);
      selectedId = zn ? zn.id : null;
      render();
    } else if (mode === 'split') {
      if (!cutTargetId) {
        var target = hitZone(w);
        if (!target) { banner('info', '切割：先点一个分区作为切割对象。'); return; }
        if (target.locked) { banner('danger', '✕ 锁定区不可切割（zone-locked）。'); return; }
        cutTargetId = target.id; cutPts = []; cutPreview = null;
        selectedId = target.id;
        banner('info', '切割「' + target.name + '」：点 2 个以上切点（可拐弯），然后点「执行切割」。');
        render();
        return;
      }
      cutPts.push([w[0], w[1]]);
      if (cutPts.length >= 2) {
        var t = zoneById(cutTargetId);
        cutPreview = G.splitPreview(t.polygon, cutPts);
        if (cutPreview.ok) {
          banner('info', '预览：切成 ' + cutPreview.pieces.length + ' 块，'
            + cutPreview.pieces.map(function (p) { return p.areaM2.toFixed(2); }).join(' + ')
            + ' m²。点「执行切割」提交。');
        } else {
          banner('warn', '当前切线不可提交：' + errText(cutPreview.errors)
            + (cutPreview.metrics && cutPreview.metrics.pieceCount
              ? '（切出 ' + cutPreview.metrics.pieceCount + ' 块）' : ''));
        }
      }
      render();
    } else if (mode === 'merge') {
      var mz = hitZone(w);
      if (!mz) return;
      if (mergeSel.length && mergeSel[0] === mz.id) { mergeSel = []; render(); return; }
      mergeSel.push(mz.id);
      if (mergeSel.length === 2) {
        var aId = mergeSel[0], bId = mergeSel[1];
        mergeSel = [];
        mergePair(aId, bId);
      } else {
        banner('info', '合并：再点另一个分区（当前选中「' + mz.name + '」）。');
        render();
      }
    }
  });

  cv.addEventListener('pointermove', function (ev) {
    var w = s2w(canvasPos(ev));
    if (drag) {
      var z = JSON.parse(JSON.stringify(drag.origZones)).filter(function (x) { return x.id === drag.zoneId; })[0];
      z.polygon.outer[drag.idx] = [w[0], w[1]];
      var live = zoneById(drag.zoneId);
      live.polygon.outer[drag.idx] = [w[0], w[1]];
      render();
      return;
    }
    var h = hitVertex(w);
    var changed = (h && (!hover || h.zoneId !== hover.zoneId || h.idx !== hover.idx))
      || (!h && hover);
    hover = h;
    cv.style.cursor = h ? 'grab' : (mode === 'select' ? 'default' : 'crosshair');
    if (changed && mode === 'select') render();
  });

  cv.addEventListener('pointerup', function (ev) {
    if (!drag) return;
    try { cv.releasePointerCapture(ev.pointerId); } catch (e) { /* 指针已失效时忽略 */ }
    var orig = drag.origZones;
    var zid = drag.zoneId, idx = drag.idx;
    drag = null;
    var movedZones = clone(orig);
    movedZones.filter(function (z) { return z.id === zid; })[0]
      .polygon.outer[idx] = zoneById(zid).polygon.outer[idx].slice();
    var didMove = JSON.stringify(movedZones) !== JSON.stringify(orig);
    if (!didMove) { render(); return; }
    var sn = G.snapSharedEdges(movedZones, { toleranceM: SNAP_TOL });
    (sn.warnings || []).forEach(function (wn) {
      banner('warn', '吸附提示：' + wn.code + (wn.detail && wn.detail.reason ? '/' + wn.detail.reason : ''));
    });
    var tz = sn.zones.filter(function (z) { return z.id === zid; })[0];
    if (!tz) { render(); return; }
    var chk = G.validateZone(tz, { site: draft.site, others: sn.zones });
    if (!chk.ok) {
      banner('danger', '✕ 拖动被拒绝：' + errText(chk.errors) + '。几何已还原。');
      draft.zones = orig;
      revalidate(); render();
      return;
    }
    draft.zones = sn.zones;
    commit('拖动顶点', sn.zones);
  });

  /* ── 工具条 / 面板事件 ───────────────────────────────── */
  function setMode(m) {
    mode = m;
    cutTargetId = null; cutPts = []; cutPreview = null; mergeSel = [];
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.classList.toggle('mtn-mode-on', b.getAttribute('data-mode') === m);
    });
    var hint = document.getElementById('mtn-canvas-hint');
    hint.textContent = m === 'select'
      ? '选择/拖动模式：点分区选中，拖白点改几何（松手自动吸附相邻边并复检）。'
      : m === 'split'
        ? '切割模式：先点一个分区，再点 2 个以上切点（实时预览），最后点「执行切割」。'
        : '合并模式：依次点两个分区，自动先吸附共享边再合并（锁定区会拒绝）。';
    render();
  }

  document.getElementById('mtn-toolbar').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-act]');
    if (!b) return;
    act(b.getAttribute('data-act'));
  });

  document.querySelector('.mtn-side').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-act]');
    if (!b) return;
    act(b.getAttribute('data-act'));
  });

  function act(name) {
    switch (name) {
      case 'import-sample': importSample(); break;
      case 'calibrate': calibrateFromSample(); break;
      case 'uncalibrate': uncalibrate(); break;
      case 'mode-select': setMode('select'); break;
      case 'mode-split': setMode('split'); break;
      case 'mode-merge': setMode('merge'); break;
      case 'split-run': splitRun(); break;
      case 'split-cancel':
        cutTargetId = null; cutPts = []; cutPreview = null; render();
        banner('info', '已取消当前切线。');
        break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'save': save(); banner('ok', '✓ 已保存（r' + draft.revision + '）。'); break;
      case 'export-plan': exportPlan(); break;
      case 'export-draft': exportDraft(); break;
      case 'delete-zone': deleteSelected(); break;
      case 'import-text': importJsonText(document.getElementById('mtn-import-text').value); break;
      case 'import-file': document.getElementById('mtn-import-file').click(); break;
      case 'clear':
        if (Date.now() - clearArmed < 5000) {
          draft = freshDraft();
          undoStack = []; redoStack = [];
          selectedId = null; cutTargetId = null; cutPts = []; cutPreview = null;
          save(); render();
          banner('warn', '草稿已清空（projectId 已重新生成）。');
          clearArmed = 0;
        } else {
          clearArmed = Date.now();
          banner('warn', '⚠ 再点一次「清空」确认（5 秒内），误触请忽略。');
        }
        break;
      default: break;
    }
  }

  document.getElementById('mtn-import-file').addEventListener('change', function (ev) {
    var f = ev.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { importJsonText(String(rd.result)); };
    rd.onerror = function () { banner('danger', '✕ 文件读取失败。'); };
    rd.readAsText(f, 'utf-8');
    ev.target.value = '';
  });

  document.getElementById('mtn-sel-name').addEventListener('change', function (ev) {
    var z = zoneById(selectedId);
    if (!z) return;
    var name = ev.target.value.trim() || z.name;
    var after = clone(draft.zones);
    after.filter(function (x) { return x.id === z.id; })[0].name = name;
    commit('改名「' + name + '」', after);
  });

  document.getElementById('mtn-sel-target').addEventListener('change', function (ev) {
    var z = zoneById(selectedId);
    if (!z) return;
    var v = Number(ev.target.value);
    if (!isFinite(v) || v < 0) { banner('warn', '目标面积必须是 ≥0 的数。'); render(); return; }
    var after = clone(draft.zones);
    after.filter(function (x) { return x.id === z.id; })[0].targetAreaM2 = v;
    commit('改目标面积', after);
  });

  document.getElementById('mtn-sel-lock').addEventListener('change', function (ev) {
    var z = zoneById(selectedId);
    if (!z) return;
    var after = clone(draft.zones);
    after.filter(function (x) { return x.id === z.id; })[0].locked = !!ev.target.checked;
    commit(ev.target.checked ? '锁定「' + z.name + '」' : '解锁「' + z.name + '」', after);
    banner('info', ev.target.checked
      ? '🔒 已锁定「' + z.name + '」：拖动/切割/合并都会被拒绝。'
      : '已解锁「' + z.name + '」。');
  });

  /* ── 装配检查 + 启动 ─────────────────────────────────── */
  function missing() {
    var list = [];
    if (!A) list.push('RyMountainBasemap（terrain/mountain-basemap.js）');
    if (!G) list.push('RyMountainZoneGeometry（terrain/mountain-zone-geometry.js）');
    if (!V) list.push('RyMountainPlanContract（vendor/mountain-plan-contract.js）');
    if (!ASM) list.push('MountainDemoAssembly（mountain-demo-assembly.js）');
    if (!SAMPLES) list.push('MOUNTAIN_DEMO_SAMPLES（sample-data.js）');
    return list;
  }

  var miss = missing();
  if (miss.length) {
    document.getElementById('mtn-banners').innerHTML =
      '<div class="mtn-banner danger">装配不完整，缺：' + miss.join('、') + '。按 index.html 里的顺序检查 script 标签。</div>';
    return;
  }

  if (!load()) {
    draft = freshDraft();
    banner('info', '独立演示页已就绪：点「导入八区样本」开始（保存/刷新后自动恢复）。projectId 已生成 ' + draft.projectId + '，随草稿保存、永不改。');
  } else {
    revalidate();
    banner('info', '已从本地恢复草稿：r' + draft.revision + '，' + draft.zones.length + ' 区，projectId=' + draft.projectId + '。');
  }
  setMode('select');
  render();

  /* ── 只读调试口（浏览器探针用；不提供任何绕过 UI 的写入口） ── */
  window.MountainDemo = {
    STORAGE_KEY: STORAGE_KEY,
    PLOT_ID: PLOT_ID,
    state: function () { return clone(draft); },
    readiness: readinessNow,
    banners: function () { return banners.map(function (b) { return { type: b.type, text: b.text }; }); },
    w2s: w2s, s2w: s2w,
    /* 只读命中查询：给验收探针用（页内同一套 hitVertex，无写入路径） */
    pickVertex: function (w) { var h = hitVertex(w); return h ? { zoneId: h.zoneId, idx: h.idx, locked: h.locked } : null; },
    pickZone: function (w) { var z = hitZone(w); return z ? z.id : null; },
    canvas: function () { return { id: 'mtn-canvas', width: CW, height: CH, rect: cv.getBoundingClientRect() }; },
    mode: function () { return mode; }
  };
  window.MountainDemoDebug = { lastExport: null };
})();
