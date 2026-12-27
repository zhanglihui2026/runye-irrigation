
/* —— 图面改径菜单（2026-09-16 阶段2e）：三级设计工作区右键自动管线 →
   选 PE 外径一步改径（琥珀 Ø 标注），或恢复水力计算值。菜单 body 级懒创建
   （不进 SVG、不改静态 DOM）；数据走共享层 RyTlAutoEdits.cals，只作显示标注，
   不参与水力计算、不进材料清单（红线同阶段2）。220 为用户点名非标规格。 —— */
(function () {
  /* 2026-10-02：档位改引全局单一来源 CAL_SERIES（含非标 Ø220，菜单里带「（非标）」角标），
     本处不再自带一份字面量。 */
  var AE = window.RyTlAutoEdits;
  var menu = null;
  var target = null;   /* {view:'ws', pid} */
  function baseCal(pid) {
    var d = window.tlDiagramData;
    var m = d && d.meta && d.meta.pipes;
    if (!m) return null;
    var key = pid === 'front' ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch');
    var mm = String(m[key] || '').match(/\d+(?:\.\d+)?/);
    return mm ? parseFloat(mm[0]) : null;
  }
  /* 选中管线管径文案：'管径 Ø110（图面改）' / '管径 Ø110（计算值）' / ''（无数据） */
  window.tlPipeCalText = function (pid) {
    if (!pid) return '';
    var od = AE && AE.caliberOf ? AE.caliberOf(pid) : null;
    var base = baseCal(pid);
    if (od) return '管径 Ø' + od + '（图面改' + (base ? '，计算值 Ø' + base : '') + '）';
    if (base) return '管径 Ø' + base + '（计算值）';
    return '';
  };
  /* —— 水头损失变化估算（2026-09-16 阶段2f）：改径前后 Hazen-Williams 对比，只作图面
     估算展示（选中卡 + 管上就近标注 + 画布汇总条），不回写水力计算/材料清单/水泵选型
     （红线同阶段2）。流量口径与 computeThreeLevel 一致：总管=联合流量，主管=单区流量
     （每根主管经阀门一次过一区流量），支管=单区流量/物理并联支管总数；管长取图面有效几何（含改长）。
     公式委托共享核心（C=150、SDR13.6 内径）；该估算仍只用于展示，不参与正式水泵选型。 —— */
  function flowModel() {
    var d = window.tlDiagramData;
    var fm = d && d.meta && d.meta.flowModel;
    function rd(id, def) { var el = document.getElementById(id); var v = el ? parseFloat(el.value) : NaN; return isFinite(v) && v > 0 ? v : def; }
    var nb = document.querySelector('#tl_branchGroup .selected');
    var selectedBranchCount = nb ? parseInt(nb.dataset.n, 10) : 2;
    var ls = document.querySelector('#tl_layoutGroup .selected');
    var selectedSides = ls ? parseInt(ls.dataset.sides, 10) : 1;
    if (fm && fm.zoneFlow > 0) {
      /* [v606] 根数/边数一律**以当前选择为准**，快照只作兜底：
         computeThreeLevel 读的就是 #tl_branchGroup / #tl_layoutGroup 的实时选择，
         若这里优先用 meta 快照，用户切了「双边」但没重生成管线图时，逐段表 / 管道卡 /
         损失估算仍按旧边数算（实测：双边单根仍显示 30 m，扬程那边已是 15 m）。
         快照只在该控件不存在（无图面 / 控件未挂载）时兜底。 */
      var branchCount = selectedBranchCount > 0 ? selectedBranchCount : (Number(fm.branchCount) > 0 ? Number(fm.branchCount) : 2);
      var layoutSides = selectedSides > 0 ? selectedSides : (Number(fm.layoutSides) > 0 ? Number(fm.layoutSides) : 1);
      var branchParallelCount = branchCount * layoutSides;
      return Object.assign({}, fm, { branchCount: branchCount, layoutSides: layoutSides,
        branchParallelCount: branchParallelCount, branchFlow: fm.zoneFlow / branchParallelCount });
    }
    var zoneAreas=d&&Array.isArray(d.zoneAreasM2)?d.zoneAreasM2:null;
    if(!Array.isArray(zoneAreas)||!zoneAreas.length||zoneAreas.some(function(a){return !isFinite(Number(a))||Number(a)<=0;}))return null;
    var areaM2=Math.max.apply(null,zoneAreas.map(Number));
    var zoneTapeLen = areaM2 / rd('tl_tapeSpacing', 1.2);
    var zoneFlow = zoneTapeLen / rd('tl_emitterSpacing', 0.3) * rd('tl_emitterFlow', 2) / 1000;
    var zcEl = document.getElementById('tl_zoneCount');
    var zcV = zcEl ? parseFloat(zcEl.value) : NaN;
    var zoneCount = isFinite(zcV) && zcV > 0 ? zcV : 2;
    var branchCount = selectedBranchCount;
    var layoutSides = selectedSides;
    var branchParallelCount = branchCount * layoutSides;
    return { zoneFlow: zoneFlow, branchFlow: zoneFlow / branchParallelCount, combinedFlow: zoneFlow * zoneCount,
      zoneCount: zoneCount, branchCount: branchCount, layoutSides: layoutSides, branchParallelCount: branchParallelCount };
  }
  function pipeLenM(pid) {
    if (!AE || !AE.effPts) return 0;
    /* [v604 2026-10-19 用户口径] 支管长度不再取图面折线：图面两端各缩进 gapV/gapH 只是显示约定，
       计算长度 = 设计满跨 ÷（每侧根数 × 敷设边数），与最不利路径水损同源；此 pid 代表每区同组支管。
       手动改长仍按「图面长度 − 图面基准」的增量叠加到满跨上（留边永远不算回来）。
       其余管道（总管/主管）继续取图面有效几何（含改长/平移）。 */
    var mBr = /^branch-(\d+)$/.exec(String(pid || ''));
    if (mBr) {
      var ziB = parseInt(mBr[1], 10);
      var infoB = (typeof window.tlBranchSpanInfo === 'function') ? window.tlBranchSpanInfo(ziB) : null;
      if (infoB && infoB.full > 0) {
        var fmB = flowModel() || {};
        var bcB = (fmB.branchCount > 0) ? fmB.branchCount : 2;
        var sdB = fmB.layoutSides > 0 ? fmB.layoutSides : 1;
        var physicalBranchCount = fmB.branchParallelCount > 0 ? fmB.branchParallelCount : bcB * sdB;
        var nowB = 0;
        try {
          var ptB = AE.effPts(pid, window.tlDiagramData);
          nowB = (ptB && AE.polylineLen) ? AE.polylineLen(ptB) : 0;
        } catch (eB) { nowB = 0; }
        var deltaB = Math.max(0, nowB - infoB.base);
        return (infoB.full + deltaB) / physicalBranchCount;
      }
    }
    var pts = AE.effPts(pid, window.tlDiagramData);
    if (!pts || pts.length < 2) return 0;
    if (AE.polylineLen) return AE.polylineLen(pts);
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += Math.sqrt(Math.pow(pts[i].x - pts[i - 1].x, 2) + Math.pow(pts[i].y - pts[i - 1].y, 2));
    return L;
  }
  function hfFor(pid, od) {
    if (!od || od <= 0) return null;
    var fm = flowModel(); if (!fm) return null;
    var L = pipeLenM(pid); if (!(L > 0)) return null;
    var Q = pid === 'front' ? fm.combinedFlow : (pid.indexOf('main-') === 0 ? fm.zoneFlow : fm.branchFlow);
    if (!(Q > 0)) return null;
    var core = window.RyHcCore;
    if (!core || typeof core.innerDiamForSdr !== 'function' || typeof core.hazen !== 'function') return null;
    var di = core.innerDiamForSdr(od, 13.6);
    return core.hazen(L, Q, di, 150);
  }
  function pumpHeadNow() {
    var d = window.tlDiagramData;
    var m = d && d.meta && d.meta.pump && d.meta.pump.head ? String(d.meta.pump.head).match(/\d+(?:\.\d+)?/) : null;
    return m ? parseFloat(m[0]) : null;
  }
  /* 选中卡文案：'本段水头损失 a→b m（减少 c m）'；未改径返回 '' */
  window.tlPipeHfText = function (pid) {
    if (!pid) return '';
    var od = AE && AE.caliberOf ? AE.caliberOf(pid) : null;
    if (!od) return '';
    var h1 = hfFor(pid, od);
    if (h1 == null) return '';
    var base = baseCal(pid);
    if (!base) return '本段水头损失 ≈' + h1.toFixed(2) + ' m（改径后，按图面流量估算）';
    var h0 = hfFor(pid, base);
    if (h0 == null) return '';
    var dlt = h1 - h0;
    return '本段水头损失 ' + h0.toFixed(2) + '→' + h1.toFixed(2) + ' m（' + (dlt <= 0 ? '减少 ' : '增加 ') + Math.abs(dlt).toFixed(2) + ' m）';
  };
  /* 管段信息卡数据（2026-09-17 第五十七轮，用户要求「点击一下管道，在鼠标旁边显示
     直径多少 / 多少米 / 水头损失多大」）：与「管段管径与损失」统计表、改径标注同一套口径
     （管长取图面有效几何含改长/平移、损失 Hazen-Williams、流量同 computeThreeLevel）。
     纯读取，不写任何水力数据。返回 null = pid 无效；字段可为 null（无数据时卡片显示「—」）。 */
  /* [v1350 段级改径] 'main-<i>:<k>' 段长：从全分区路由（tlWorstPathLen().zones[].mainSegs）
     汇总该段 len 取 max（同一物理段被多区路由共享，v1346 tlSegRoutesOf 同口径）。
     无路由数据 / 非段级 pid → null（卡片显示「—」，不编造）。 */
  function segLenOf(segPid) {
    try {
      var m = /^main-(\d+):(\d+)$/.exec(String(segPid || ''));
      if (!m) return null;
      var wp = (typeof window.tlWorstPathLen === 'function') ? window.tlWorstPathLen() : null;
      if (!wp || !Array.isArray(wp.zones)) return null;
      var key = 'main:' + m[1], seg = Number(m[2]), best = 0, seen = false;
      wp.zones.forEach(function (z) {
        (Array.isArray(z && z.mainSegs) ? z.mainSegs : []).forEach(function (g) {
          if (g && g.key === key && g.seg === seg) { var L = Number(g.len) || 0; if (L > best) best = L; seen = true; }
        });
      });
      return (seen && best > 0) ? best : null;
    } catch (eSeg) { return null; }
  }
  window.tlPipeCardInfo = function (pid) {
    if (!pid) return null;
    /* v163：总管段 'front-N' → 名称/长度/损失走分段模型（段流量口径，与路径测算同源）；
       管径沿用整管 front 的图面改径（AE 只认整管）。 */
    var mSeg = /^front-(\d+)$/.exec(String(pid));
    if (mSeg && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.segInfo === 'function') {
      var sg = window.RyTlPathMeasure.segInfo(pid);
      if (sg && sg.len != null) {
        return {
          pid: pid,
          name: sg.name || ('总管·第' + (Number(mSeg[1]) + 1) + '段'),
          od: sg.od || null,
          baseOd: (sg.baseOd != null) ? sg.baseOd : null,
          len: sg.len,
          hf: sg.hf,
          delta: (sg.hf != null && sg.baseHf != null) ? (sg.hf - sg.baseHf) : null
        };
      }
    }
    /* [v1350 段级改径] 'main-<i>:<k>'（均衡引擎段级改径写入，唯一合法写入方）：
       名称中文段级化（与 pp-trunk-panel changeName 同语义）、len=路由段长、
       od=段级覆盖、baseOd=设计档（baseCal 按类别前缀天然命中）。hf 不算——
       段流量口径未建（branch/front 段级同样未开放），显示「—」，不编造。 */
    var mMainSeg = /^main-(\d+):(\d+)$/.exec(String(pid));
    if (mMainSeg) {
      var odSeg = (AE && AE.caliberOf) ? AE.caliberOf(pid) : null;
      var baseSeg = baseCal(pid);
      return {
        pid: pid,
        name: '主管' + (Number(mMainSeg[1]) + 1) + '·第' + (Number(mMainSeg[2]) + 1) + '段',
        od: odSeg || baseSeg || null,
        baseOd: baseSeg || null,
        len: segLenOf(pid),
        hf: null,
        delta: null
      };
    }
    var od = (AE && AE.caliberOf) ? AE.caliberOf(pid) : null;
    var base = baseCal(pid);
    var use = od || base;
    var L = pipeLenM(pid);
    var h0 = base ? hfFor(pid, base) : null;
    var h1 = use ? hfFor(pid, use) : null;
    return {
      pid: pid,
      name: (AE && AE.pipeName) ? AE.pipeName(pid) : pid,
      od: use || null,
      baseOd: base || null,
      len: (L > 0) ? L : null,
      hf: h1,
      delta: (h0 != null && h1 != null) ? (h1 - h0) : null
    };
  };
  /* 管上就近标注（SVG text）：'hf 2.12→1.05 ↓1.07' */
  window.tlPipeHfMark = function (pid) {
    if (!pid) return null;
    var od = AE && AE.caliberOf ? AE.caliberOf(pid) : null;
    var base = baseCal(pid);
    if (!od || !base) return null;
    var h0 = hfFor(pid, base), h1 = hfFor(pid, od);
    if (h0 == null || h1 == null || h0 <= 0) return null;
    var dlt = h1 - h0;
    return { text: 'hf ' + h0.toFixed(2) + '\u2192' + h1.toFixed(2) + (dlt <= 0 ? ' \u2193' : ' \u2191') + Math.abs(dlt).toFixed(2), color: dlt <= 0 ? '#15803d' : '#b91c1c' };
  };
  /* 汇总条与右栏共用正式扬程计算；不得累加不同路径的损失作为水泵扬程。 */
  window.tlCalSummaryText = function () {
    if (!AE || !AE.calibersMap) return '';
    var cals = AE.calibersMap(), pids = Object.keys(cals);
    if (!pids.length) return '';
    var pair = pumpComparison(), r = pair.current;
    /* [v1328] 文案可操作化：只说「未就绪」用户无从下手。最常见缺因 = 手绘总管未画/未
       与主管接通（routesAll validation 门禁），一句话诊断直说缺什么。 */
    if (!r.hydraulicPath) {
      var whySum = null;
      try { whySum = (window.RyMapFlowDemo && typeof window.RyMapFlowDemo.whyNot === 'function') ? window.RyMapFlowDemo.whyNot() : null; } catch (eWhySum) { }
      var hintSum = (whySum && whySum.hint) ? whySum.hint
        : '请在在线地图绘制总管（与主管接通）后即可校核';
      return '图面路径未就绪，暂无法校核水泵扬程 —— ' + hintSum;
    }
    return '改径 <b>' + pids.length + '</b> 段 · 最大损失路径：第 ' + (r.hydraulicPath.zoneIndex + 1) + ' 区'
      + ' · 路径损失 ' + r.totalPipeLoss.toFixed(2) + ' m（总管 ' + r.frontPipeLoss.toFixed(2)
      + ' + 主管 ' + r.mainLoss.toFixed(2) + ' + 支管 ' + r.branchLoss.toFixed(2) + '）'
      + '<br>水泵扬程：设计 ' + pair.design.pumpHead.toFixed(1) + ' → 改径重算 <b>' + r.pumpHead.toFixed(1)
      + ' m</b>（已含安全系数，与右栏一致）';
  };
  /* [v1097 2026-11-16 用户要求] 「改径结果」面板：随时可调出、只读。
     背景：画布右上角的汇总条（tl-workspace 的 #tlWsCalChip）和管上的 Ø/hf 标注都是**渲染产物** ——
     切页面、重排、rerender 都会整块重建，用户离开再回来就找不到它们了。数据其实一直留在
     RyTlAutoEdits.cals 里，缺的只是一个「按需显示」的入口。
     面板内容与画布那两条**同一套来源**（汇总 tlCalSummaryText / 逐段 tlPipeCardInfo），
     绝不另算一份 —— 同屏两个数打架是这个项目反复踩过的坑。
     打开时顺带调 RyTlWs.rerenderKeepView()：把管上 Ø/hf 标注和右上角汇总条一起重画（只重建显示，
     不动任何水力数据）。按钮：分区与管路顶部工具栏「📋 改径结果」(#tlCalRecallBtn)。 */
  var recallBox = null;
  function recallRows() {
    if (!AE || !AE.calibersMap) return [];
    var cals = AE.calibersMap() || {}, out = [];
    Object.keys(cals).forEach(function (pid) {
      var info = (typeof window.tlPipeCardInfo === 'function') ? window.tlPipeCardInfo(pid) : null;
      if (info) out.push(info);
    });
    return out;
  }
  function recallBody() {
    var rows = recallRows();
    var sum = (typeof window.tlCalSummaryText === 'function') ? window.tlCalSummaryText() : '';
    if (!rows.length) {
      return '<div style="padding:2px 0 4px;color:#64748b;line-height:1.6">当前没有图面改径记录。<br>'
        + '在三级工作区右键管线（或选中后点「改直径」）改径后，这里会列出改了哪几段、每段口径与损失的变化。</div>';
    }
    var h = '<div style="padding:2px 0 6px;line-height:1.65">' + (sum || '（汇总暂不可用：图面路径未就绪）') + '</div>';
    var th = 'text-align:left;padding:2px 4px;border-bottom:1px solid #e2e8f0;font-weight:400';
    h += '<table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="color:#64748b">'
      + '<th style="' + th + '">管线</th><th style="' + th + '">口径</th>'
      + '<th style="' + th + ';text-align:right">长度</th><th style="' + th + ';text-align:right">本段损失</th>'
      + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var od = (r.baseOd ? 'Ø' + r.baseOd + ' → ' : '') + (r.od ? '<b>Ø' + r.od + '</b>' : '—');
      var len = (r.len != null) ? r.len.toFixed(1) + ' m' : '—';
      var lf = '—';
      if (r.hf != null) {
        lf = r.hf.toFixed(2) + ' m';
        if (r.delta != null && isFinite(r.delta)) {
          var dlt = Math.abs(r.delta).toFixed(2);
          lf += (r.delta <= 0)
            ? ' <span style="color:#15803d">↓' + dlt + '</span>'
            : ' <span style="color:#b91c1c">↑' + dlt + '</span>';
        }
      }
      var td = 'padding:2px 4px;border-bottom:1px solid #f1f5f9';
      h += '<tr><td style="' + td + '">' + esc(r.name) + '</td><td style="' + td + '">' + od + '</td>'
        + '<td style="' + td + ';text-align:right">' + len + '</td>'
        + '<td style="' + td + ';text-align:right">' + lf + '</td></tr>';
    });
    h += '</tbody></table>'
      + '<div style="margin-top:6px;color:#94a3b8;font-size:10.5px;line-height:1.5">'
      + '数据取自本次图面改径记录，参与当前材料统计及按图面口径的水损复算；不改原始设计口径，改径记录不随工程文件保存。</div>';
    return h;
  }
  window.tlCalRecall = {
    isOpen: function () { return !!(recallBox && recallBox.parentNode); },
    refresh: function () {
      if (!recallBox) return;
      var body = recallBox.querySelector('[data-tlcr-body]');
      if (body) body.innerHTML = recallBody();
    },
    /* 只重建显示：图上 Ø/hf 标注 + 右上角汇总条 */
    redraw: function () {
      var ok = false;
      try {
        if (window.RyTlWs && typeof window.RyTlWs.rerenderKeepView === 'function') {
          window.RyTlWs.rerenderKeepView(); ok = true;
        }
      } catch (e) { ok = false; }
      this.refresh();
      return ok;
    },
    open: function () {
      if (!recallBox || !recallBox.parentNode) {
        recallBox = document.createElement('div');
        recallBox.id = 'tlCalRecallPanel';
        /* [v1301 用户指令「都统一」] 并入 .ry-float-card 标准外壳：标题条/标题/正文/按钮全部走
           .ry-float-head / .ry-float-title / .ry-float-body / .ry-float-chip；琥珀描边属语义色，
           按规范用双类留在 mod/style-01.css，不写进本行。cssText 只留定位/尺寸；
           拖动、双击复位、折叠/展开记忆走 data-ry-*（mod/ry-panel.js 共用交互库）。 */
        recallBox.className = 'ry-float-card';
        recallBox.setAttribute('data-ry-panel', '');
        recallBox.setAttribute('data-ry-panel-key', 'tlCalRecallPanel');
        recallBox.setAttribute('data-ry-position-key', 'tlCalRecallPanelPos');
        recallBox.setAttribute('data-ry-keep-default', '1');
        recallBox.setAttribute('data-ry-drag-threshold', '4');
        recallBox.setAttribute('data-ry-drag-dblclick-reset', '1');
        recallBox.setAttribute('data-ry-drag-clamp', 'viewport');
        recallBox.setAttribute('data-ry-fold-key', 'runye_panel_tlCalRecallPanel:fold');
        /* 固定定位、可关闭：不挂进画布容器，切页面/重绘都不会把它一起冲掉。 */
        recallBox.style.cssText = 'position:fixed;top:64px;right:16px;z-index:9998;width:min(370px,calc(100vw - 32px));'
          + 'max-height:70vh;overflow:auto';
        recallBox.innerHTML = '<div class="ry-float-head" data-ry-drag title="按住拖动移动面板；双击回到默认位置；点 ▾ 折叠/展开">'
          + '<b class="ry-float-title">改径结果</b>'
          + '<button type="button" class="ry-float-chip" data-tlcr-redraw title="让工作区重画一次：管上的 Ø/损失标注与右上角汇总条会一起恢复">在图上重画</button>'
          + '<button type="button" class="ry-float-caret" data-ry-fold aria-expanded="true" title="折叠/展开悬浮面板">▾</button>'
          + '<button type="button" class="ry-float-chip" data-tlcr-close title="关闭（随时可从工具栏「📋 改径结果」再打开）">✕</button>'
          + '</div><div class="ry-float-body" data-tlcr-body data-ry-body></div>';
        document.body.appendChild(recallBox);
        if (typeof window.rypCollapsible === 'function') window.rypCollapsible(recallBox);
        if (typeof window.rypDraggable === 'function') window.rypDraggable(recallBox);
        var rd = recallBox.querySelector('[data-tlcr-redraw]');
        var cl = recallBox.querySelector('[data-tlcr-close]');
        if (rd) rd.addEventListener('click', function () { window.tlCalRecall.redraw(); });
        if (cl) cl.addEventListener('click', function () { window.tlCalRecall.close(); });
      }
      this.refresh();
      this.redraw();
      return recallBox;
    },
    close: function () {
      if (recallBox && recallBox.parentNode) recallBox.parentNode.removeChild(recallBox);
    },
    toggle: function () { return this.isOpen() ? this.close() : this.open(); }
  };

  /* [v1124 2026-12-05 用户要求] 「在顶部绘图工具栏放一个组件调出面板，将来我可能有
     各种各样的组件」：面板列出 RY_COMPONENTS 注册表里的组件与样式（当前只有阀门
     组件的 4 种样式），点选即全局生效（rySetComponentStyle → localStorage 持久化 →
     二级画布 ppRender / 三级简图 / 地图简图三处共用 ryValveCanvas/ryValveSVG 自动
     跟随），材料清单「分区××阀」行名同步。外壳与改径结果面板同款（白底/灰边/
     投影/标题+✕）。将来新增组件：往 RY_COMPONENTS 挂新 kind 即自动出现在本面板。 */
  var compBox = null;
  function compRows() {
    var comps = (typeof window !== 'undefined' && window.RY_COMPONENTS) ? window.RY_COMPONENTS : {};
    var cur = (typeof window !== 'undefined' && window.RY_COMPONENT_STYLE) ? window.RY_COMPONENT_STYLE : {};
    var h = '';
    Object.keys(comps).forEach(function (kind) {
      var comp = comps[kind];
      h += '<div style="font-weight:600;color:#334155;margin:6px 0 2px">' + esc(comp.name) + '</div>';
      comp.styles.forEach(function (st) {
        var sel = (cur[kind] === st.id);
        var glyph = '';
        try {
          if (kind === 'valve' && typeof window.ryValveGlyph === 'function') {
            /* [v1126] 预览按本行样式渲染（styleOverride），不随全局当前选择走 */
            glyph = '<svg width="30" height="30" viewBox="-10 -10 20 20" aria-hidden="true">' + window.ryValveGlyph(null, 0, 0, st.id) + '</svg>';
          }
        } catch (eGlyph) { }
        h += '<div data-comp-kind="' + kind + '" data-comp-style="' + esc(st.id) + '" style="display:flex;align-items:center;gap:8px;padding:4px 6px;margin:2px 0;cursor:pointer;border:1px solid '
          + (sel ? '#2563eb' : '#e2e8f0') + ';background:' + (sel ? '#eff6ff' : '#fff') + ';border-radius:5px">'
          + '<span style="flex:0 0 30px;display:inline-flex;justify-content:center">' + glyph + '</span>'
          + '<span style="flex:1 1 auto;line-height:1.45"><b style="font-weight:600;color:#1f2937">' + esc(st.name) + '</b>'
          + '<br><small style="color:#64748b">' + esc(st.desc || '') + '</small></span>'
          + (sel ? '<span style="color:#2563eb;font-weight:600">✓ 当前</span>' : '')
          + '</div>';
      });
    });
    if (!h) h = '<div style="padding:2px 0 4px;color:#64748b">组件注册表为空。</div>';
    return h;
  }
  window.ryComponentPanel = {
    isOpen: function () { return !!(compBox && compBox.parentNode); },
    refresh: function () {
      if (!compBox) return;
      var body = compBox.querySelector('[data-rycomp-body]');
      if (body) body.innerHTML = compRows();
    },
    open: function () {
      if (!compBox || !compBox.parentNode) {
        compBox = document.createElement('div');
        compBox.id = 'ryComponentPanel';
        /* [v1301 用户指令「都统一」] 与改径结果面板同批并入 .ry-float-card 标准外壳：
           标题条/标题/正文/按钮/caret 全走标准类，拖动与折叠由 data-ry-* 声明。 */
        compBox.className = 'ry-float-card';
        compBox.setAttribute('data-ry-panel', '');
        compBox.setAttribute('data-ry-panel-key', 'ryComponentPanel');
        compBox.setAttribute('data-ry-position-key', 'ryComponentPanelPos');
        compBox.setAttribute('data-ry-keep-default', '1');
        compBox.setAttribute('data-ry-drag-threshold', '4');
        compBox.setAttribute('data-ry-drag-dblclick-reset', '1');
        compBox.setAttribute('data-ry-drag-clamp', 'viewport');
        compBox.setAttribute('data-ry-fold-key', 'runye_panel_ryComponentPanel:fold');
        compBox.style.cssText = 'position:fixed;top:64px;right:16px;z-index:9998;width:min(290px,calc(100vw - 32px));'
          + 'max-height:70vh;overflow:auto';
        compBox.innerHTML = '<div class="ry-float-head" data-ry-drag title="按住拖动移动面板；双击回到默认位置；点 ▾ 折叠/展开">'
          + '<b class="ry-float-title">组件</b>'
          + '<button type="button" class="ry-float-caret" data-ry-fold aria-expanded="true" title="折叠/展开悬浮面板">▾</button>'
          + '<button type="button" class="ry-float-chip" data-rycomp-close title="关闭（随时可从工具栏「组件」再打开）">✕</button>'
          + '</div><div class="ry-float-body" data-ry-body>'
          + '<div data-rycomp-body></div>'
          + '<div class="ry-float-note" style="margin-top:6px">'
          + '点选样式即刻应用到画布 / 简图 / 地图三处，材料清单行名同步（数量口径不变）。将来新增组件会出现在本面板。</div>'
          + '</div>';
        document.body.appendChild(compBox);
        if (typeof window.rypCollapsible === 'function') window.rypCollapsible(compBox);
        if (typeof window.rypDraggable === 'function') window.rypDraggable(compBox);
        var cl = compBox.querySelector('[data-rycomp-close]');
        if (cl) cl.addEventListener('click', function () { window.ryComponentPanel.close(); });
        var body = compBox.querySelector('[data-rycomp-body]');
        if (body) body.addEventListener('click', function (e) {
          var row = e.target.closest ? e.target.closest('[data-comp-kind]') : null;
          if (!row) return;
          var kind = row.getAttribute('data-comp-kind'), st = row.getAttribute('data-comp-style');
          if (typeof window.rySetComponentStyle === 'function' && window.rySetComponentStyle(kind, st)) {
            window.ryComponentPanel.refresh();
            try { if (typeof window.ppRender === 'function') window.ppRender(); } catch (eR) { }
            try { if (window.RyDrawingWorkspace && window.RyDrawingWorkspace.rerenderKeepView) window.RyDrawingWorkspace.rerenderKeepView(); } catch (eW) { }
          }
        });
      }
      this.refresh();
      return compBox;
    },
    close: function () {
      if (compBox && compBox.parentNode) compBox.parentNode.removeChild(compBox);
    },
    toggle: function () { return this.isOpen() ? this.close() : this.open(); }
  };
  function apply(view, pid, od) {
    var mod = window.RyTlWs;
    if (!mod) return;
    if (Array.isArray(pid)) {   /* 同类型多选整体改径（第三十九轮） */
      if (od == null) { if (mod.clearAutoCaliberMulti) mod.clearAutoCaliberMulti(pid); else pid.forEach(function (p) { if (mod.clearAutoCaliber) mod.clearAutoCaliber(p); }); }
      else { if (mod.setAutoCaliberMulti) mod.setAutoCaliberMulti(pid, od); else pid.forEach(function (p) { if (mod.setAutoCaliber) mod.setAutoCaliber(p, od); }); }
      return;
    }
    if (od == null) { if (mod.clearAutoCaliber) mod.clearAutoCaliber(pid); return; }
    if (mod.setAutoCaliber) mod.setAutoCaliber(pid, od);
  }
  function hide() { if (menu) menu.style.display = 'none'; }
  function openMenu(view, pid, x, y) {
    if (!menu) {
      menu = document.createElement('div');
      menu.id = 'tlPipeCalMenu';
      menu.style.cssText = 'display:none;position:fixed;z-index:9999;background:#fff;border:1px solid #cbd5e1;'
        + 'border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:4px;min-width:150px;max-height:62vh;overflow:auto;'
        + 'font:12px/1.7 system-ui,sans-serif;color:#1f2937';
      document.body.appendChild(menu);
      menu.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button') : null;
        if (!b || !target) return;
        /* [v1324 用户指令] 「应用」：与管径反推明细面板「用」/「⇧ 更新水泵扬程」同一收口
           （window.tlPumpUpdateRun）——把当前图面改径写入 tlPipeOdOverride 重算扬程，
           轮灌动画演示卡片（tlGroupLossOf 实时读口）与损失卡同步刷新，
           应用结果随方案存档（save data.pipeOdOverride，零额外序列化改动）。 */
        if (b.getAttribute('data-apply') != null) {
          hide();
          var okApply = true;
          if (typeof window.tlPumpUpdateRun === 'function') {
            try { okApply = window.tlPumpUpdateRun() !== false; } catch (eApplyRun) { okApply = false; }
          }
          /* [v1339] 演示卡读冻结快照 flowPresentation.results（editSignature 含 AE 改径），
             只调 tlPumpUpdateRun 不会重建 ⇒ 卡停在「规划已修改，演示结果已过期」。
             显式应用时补一次发布快照重建，并让 toast 如实反映成败。 */
          var okPub = false;
          try {
            if (okApply && window.RyPpTrunkPanel && typeof window.RyPpTrunkPanel.refreshPublishedHead === 'function')
              okPub = window.RyPpTrunkPanel.refreshPublishedHead() === true;
          } catch (eApplyPub) { okPub = false; }
          if (typeof window.atShowToast === 'function') {
            try { window.atShowToast(!okApply ? '无图面路径，未能重算（请先生成管线图）'
              : (okPub ? '已按新管径重算扬程，轮灌演示与损失卡已同步刷新'
                       : '扬程已重算，但演示快照未重建（水路未闭环，请检查总管连接）')); } catch (eApplyToast) { }
          }
          return;
        }
        if (b.getAttribute('data-od')) {
          apply(target.view, target.pid, b.getAttribute('data-od') === 'base' ? null : parseFloat(b.getAttribute('data-od')));
          /* [v1324] 改径后菜单保持打开并原位重绘：当前档打勾、出现/刷新「应用」按钮；
             用户点「应用」才写 tlPipeOdOverride 重算（显式确认，不自动重算）。 */
          openMenu(target.view, target.pid, target.x, target.y);
          return;
        }
        /* v162：遮蔽/取消遮蔽（工作区右键菜单） */
        if (b.getAttribute('data-mask') != null) {
          var maskOn = b.getAttribute('data-mask') === '1';
          if (typeof window.tlPipeHiddenChanged === 'function') {
            window.tlPipeHiddenChanged(Array.isArray(target.pid) ? { pids: target.pid, on: maskOn } : { pid: target.pid, on: maskOn });
          }
          if (typeof setHint === 'function') setHint(maskOn ? '已遮蔽：该管灰色虚线显示，且不计入材料清单（右键「取消遮蔽」可恢复）' : '已取消遮蔽：恢复显示并重新计入材料清单');
          hide(); return;
        }
      });
      document.addEventListener('click', hide, true);
      window.addEventListener('blur', hide);
    }
    target = { view: view, pid: pid, x: x, y: y };
    var isMulti = Array.isArray(pid);
    var base, od, name;
    if (isMulti) { base = null; od = null; name = ''; }
    else { base = baseCal(pid); od = AE && AE.caliberOf ? AE.caliberOf(pid) : null; name = AE && AE.pipeName ? AE.pipeName(pid) : pid; }
    var btnCss = 'display:block;width:100%;text-align:left;border:0;background:none;padding:4px 10px;cursor:pointer;border-radius:4px;font:inherit;color:inherit';
    var h = '';
    if (isMulti) h += '<div style="padding:4px 10px;font-weight:700;border-bottom:1px solid #e5e7eb;margin-bottom:2px">整体改径 · 共 ' + pid.length + ' 段（同类型）</div>';
    else h += '<div style="padding:4px 10px;font-weight:700;border-bottom:1px solid #e5e7eb;margin-bottom:2px">' + name + ' · 计算值 ' + (base ? 'Ø' + base : '—') + '</div>';
    /* [v1328 用户指令] 「应用」按钮置顶：挪到标题正下方 —— 原位置在 19 档管径列表 +
       遮蔽项之后，菜单 max-height:62vh 内部滚动时被截断在屏外，用户「选完档找不到
       应用按钮」。选档 → 眼前就是应用，一屏闭环。显示条件与收口不变（v1324 契约）。 */
    var stApply = (typeof window.tlPumpOverrideStat === 'function') ? window.tlPumpOverrideStat() : null;
    if (stApply && stApply.n > 0) {
      var appliedNow = (typeof window.tlAppliedPipeOverride === 'function') ? window.tlAppliedPipeOverride() : null;
      var appliedCnt = appliedNow ? Object.keys(appliedNow.calibers).length : 0;
      h += '<button type="button" data-apply="1" title="等同「⇧ 更新水泵扬程」/管径反推面板「用」：按当前图面管径重算扬程，轮灌动画演示卡片同步刷新，结果随方案存档"'
        + ' style="' + btnCss + ';margin:2px 0;background:#2d604b;color:#fff;font-weight:700;border-bottom:1px solid #e5e7eb;border-radius:0">'
        + (appliedCnt ? '✔ 重新校核扬程（已应用 ' + appliedCnt + ' 段管径）' : '✔ 应用改径 · 重算扬程') + '</button>';
    }
    CAL_SERIES.forEach(function (odv) {
      var cur = (od == null && base === odv) || od === odv;
      h += '<button type="button" data-od="' + odv + '" style="' + btnCss + (cur ? ';background:#f0fdf4;font-weight:700' : '') + '">Ø' + odv + (odv === 220 ? '（非标）' : '') + (cur ? ' ✓' : '') + '</button>';
    });
    if (od != null || isMulti) h += '<button type="button" data-od="base" style="' + btnCss + ';color:#b45309">恢复计算值' + (base ? ' Ø' + base : '') + '</button>';
    /* v162：遮蔽 / 取消遮蔽（用户要求「管道被遮蔽、隐藏之后，材料清单不统计被遮蔽的内容」）
       单段与多选都支持：多选只给「遮蔽这些段 / 取消遮蔽这些段」两条整批操作，避免逐段判态混乱。 */
    h += '<div style="border-bottom:1px solid #e5e7eb;margin:2px 0"></div>';
    if (isMulti) {
      h += '<button type="button" data-mask="1" style="' + btnCss + ';color:#b45309">🚫 遮蔽这 ' + pid.length + ' 段（不计入材料清单）</button>'
        + '<button type="button" data-mask="0" style="' + btnCss + ';color:#0369a1">↩ 取消遮蔽这 ' + pid.length + ' 段（恢复计入）</button>';
    } else {
      var hidNow = (typeof window.tlIsPipeHidden === 'function') ? window.tlIsPipeHidden(pid) : false;
      /* v165：总管可以「整条遮」也可以「按主管接入点只遮一段」—— 右键这一项是整条语义，
         菜单里给一行提示指向工作区的分段遮蔽（否则用户会以为总管只能整条遮）。 */
      var fSt = (pid === 'front' && typeof window.tlFrontHideState === 'function') ? window.tlFrontHideState() : null;
      if (fSt) hidNow = (fSt === 'all');
      var maskTxt = (pid === 'front')
        ? (hidNow ? '↩ 取消遮蔽整条总管（恢复计入材料清单）'
                  : (fSt === 'part' ? '🚫 遮蔽整条总管（当前仅部分段被遮蔽）' : '🚫 遮蔽整条总管（不计入材料清单）'))
        : (hidNow ? '↩ 取消遮蔽（恢复计入材料清单）' : '🚫 遮蔽此管（不计入材料清单）');
      h += '<button type="button" data-mask="' + (hidNow ? '0' : '1') + '" style="' + btnCss + ';color:' + (hidNow ? '#0369a1' : '#b45309') + '">'
        + maskTxt + '</button>';
      if (pid === 'front' && !isMulti) {
        h += '<div style="padding:2px 10px 4px;color:#94a3b8;font-size:11px;line-height:1.5">'
          + '想只遮其中一段：在三级设计工作区点「遮蔽管道」，再点总管上要遮蔽的那一段（总管已按主管接入点自动分段）</div>';
      }
    }
    menu.innerHTML = h;
    menu.style.display = 'block';
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - 170)) + 'px';
    menu.style.top = Math.max(4, y) + 'px';
    var r = menu.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) menu.style.top = Math.max(4, window.innerHeight - r.height - 12) + 'px';
  }
  if (window.RyTlWs) window.RyTlWs.onAutoPipeContextMenu = function (pid, x, y) { openMenu('ws', pid, x, y); };
  /* ===== 更新水泵扬程（2026-09-17 第四十一轮，用户要求）=====
     背景：图面改径只作标注（红线），不进选型计算。但用户要"改不同管径 → 评估最经济的
     管径与水泵"，所以给一个显式确认动作：按管道编号保存已改外径，
     写入 tlPipeOdOverride 参与 computeThreeLevel 的轮灌组逐路径校核。
     要点：
       · 未点按钮 → 覆盖为空 → 计算等同旧版；
       · 只在"图面确实改过径"的管段上生效（其余仍按 selectPipe 理论选管）；
       · 按下后按钮转「已按图面管径更新」态，并列出扬程/功率的前后差，便于比选。 */
  function odGroupOf(pid) {
    if (pid === 'front') return 'front';
    return pid.indexOf('main-') === 0 ? 'main' : 'branch';
  }
  function pipeCaliberSnapshot() {
    if (!AE || !window.tlDiagramData) return null;
    var cals = AE.calibersMap(), live = {};
    AE.allPids(window.tlDiagramData).forEach(function (pid) {
      if (cals[pid]) live[pid] = cals[pid];
    });
    return tlNormalizePipeOverride({ version: 1, geoKey: AE.geometryKey(window.tlDiagramData), calibers: live });
  }
  /* inline-09 的分类选径需要在逐段快照上叠加分类覆盖；显式暴露窄接口，避免跨闭包隐式查找失败。 */
  window.tlPipeCaliberSnapshot = pipeCaliberSnapshot;
  function pumpComparison() {
    var saved = tlPipeOdOverride;
    var mcSave = window.tlManualCals;
    try {
      tlPipeOdOverride = null;
      /* [v972] 无图面手动选管也算「覆盖」：设计值必须剔除（有图面时 appliedPipes
         本来就为空、行为不变；无图面时不清空会让 before==after，差值卡恒为 0）。 */
      window.tlManualCals = { front: null, main: null, branch: null };
      var design = computeThreeLevel();
      window.tlManualCals = mcSave;
      /* 当前值必须与面板选径一致；快照单独读取图面改径，会漏掉 tlManualCals。 */
      if (typeof tlBuildPipeOverride === 'function') tlBuildPipeOverride();
      else tlPipeOdOverride = pipeCaliberSnapshot();
      return { design: design, current: computeThreeLevel() };
    } finally { tlPipeOdOverride = saved; window.tlManualCals = mcSave; }
  }
  /* 统计图面改径情况（供按钮状态与提示行） */
  window.tlPumpOverrideStat = function () {
    var cals = AE && AE.calibersMap ? AE.calibersMap() : {};
    var ids = Object.keys(cals);
    var n = 0, byKind = { front: 0, main: 0, branch: 0 };
    ids.forEach(function (pid) { if (AE.caliberOf && AE.caliberOf(pid)) { n++; byKind[odGroupOf(pid)]++; } });
    var applied = !!tlAppliedPipeOverride();
    return { n: n, byKind: byKind, applied: applied };
  };
  function pumpUpdateNote() {
    var box = document.getElementById('tlPumpUpdateBox');
    var note = document.getElementById('tlPumpUpdateNote');
    var btn = document.getElementById('tlPumpUpdateBtn');
    if (!box) return;
    var st = window.tlPumpOverrideStat();
    var hasFig = !!(window.measuredPolygon && window.measuredPolygon.length >= 3);
    box.style.display = hasFig ? '' : 'none';
    if (!hasFig) return;
    if (st.n <= 0) {
      if (note) note.textContent = '当前为设计管径，改径后重算';
      if (btn) { btn.textContent = st.applied ? '恢复扬程' : '更新扬程'; btn.disabled = !st.applied; btn.style.opacity = st.applied ? '1' : '0.5'; }
    } else if (st.applied) {
      var count = Object.keys(tlAppliedPipeOverride().calibers).length;
      var result = computeThreeLevel();
      if (note) note.textContent = '已应用 ' + count + ' 根管道的管径，按轮灌组逐段校核。' +
        (result.hydraulicPath ? '最大损失路径：第 ' + (result.hydraulicPath.zoneIndex + 1) + ' 区。' : '') + '调整管径后自动更新。';
      if (btn) { btn.textContent = '重新校核'; btn.disabled = false; btn.style.opacity = '1'; }
    } else {
      if (note) note.innerHTML = '图面已改径 <b>' + st.n + '</b> 段，点右侧按钮按这些管径重算扬程';
      if (btn) { btn.textContent = '更新扬程'; btn.disabled = false; btn.style.opacity = '1'; }
    }
  }
  /* ===== v137（2026-09-23 用户要求）：三级简图参数两行单一来源 =====
     「应用到图面」等改径重算后，简图/系统简图 SVG 里烤死的参数行也要跟着变——
     生成（tlAutoGenerate）与当前页面的扬程分解共用本构造，保证逐字同源。
     ods = 图面实际代表径（图面改径按管长加权，无改径退回水力计算值，v116 口径）。
     v138（用户要求）：水泵参数=当前重算 r 的流量/扬程/功率，1 位小数——与经济面板
     「当前选择」同源同精度（原取结果条文本被 fmt0 取整，39 m ≠ 面板 38.9 m）；
     r 值异常时退回结果条文本兜底。
     v140（用户澄清）：管长统计 = 全地块实际用量——AE.allPids→effPts（有效几何，含手工
     改长/平移）逐段累加，与经济面板「全地块管长」同口径；不用最不利路径长度
     （r.*LenUsed 只是扬程计算用的最远分区路径）；无图面数据时退回 r.*LenUsed。 */
  /* v143（用户纠偏）：物理主管归并计数——图面 mainPipes 每分区一段，同排共线的多段
     实为同一根主管（如 20 分区两排布置 = 2 根横向主管）。按「方向+共线坐标(0.5m 容差)」
     归并后计数，供材料清单三通/总管接入阀数量与简图交接符号共用同一口径。 */
  window.tlMainLineCount = function (pipes) {
    if (!pipes || !pipes.length) return 0;
    var seen = {}, n = 0;
    pipes.forEach(function (l) {
      var pa = l[0], pb = l[l.length - 1];
      var ddx = Math.abs(pa.x - pb.x), ddy = Math.abs(pa.y - pb.y), mk;
      if (ddy <= ddx * 0.25) mk = 'H' + (Math.round((pa.y + pb.y) * 2) / 2);      /* 水平：按 y 归并 */
      else if (ddx <= ddy * 0.25) mk = 'V' + (Math.round((pa.x + pb.x) * 2) / 2); /* 垂直：按 x 归并 */
      else mk = 'S' + pa.x.toFixed(1) + ',' + pa.y.toFixed(1);                    /* 斜线：逐段各算 */
      if (!seen[mk]) { seen[mk] = 1; n++; }
    });
    return n;
  };
  /* ═══ v162（2026-09-29 用户要求）：管道遮蔽 ═══════════════════════════════════════
     用户原话：「三级管线页面增加 管道遮蔽/隐藏功能，管道被遮蔽、隐藏之后，材料清单不统计
     被遮蔽/隐藏的内容。」
     状态本体在共享编辑层 RyTlAutoEdits.hidden（pid → true；随主方案存档 / localStorage
     兜底持久化，随几何签名变化清空）。本段放「宿主侧」的三件东西：
       ① tlIsPipeHidden(pid) —— 唯一读口（简图绘制 / 材料统计 / 右键菜单都走它，不各处直读 AE）；
       ② 材料清单口径的可见主管计数（tlMainCounts / tlVisibleMainPipes）；
       ③ tlApplyHiddenPipeStyles / tlPipeHiddenChanged —— 换样式与统一刷新。
     红线：遮蔽只动「图面显示 + 材料统计」，水力计算结果一字不变（computeThreeLevel 不读 hidden）。 */
  window.tlIsPipeHidden = function (pid) {
    try { return !!(window.RyTlAutoEdits && window.RyTlAutoEdits.isHidden && window.RyTlAutoEdits.isHidden(pid)); } catch (e) { return false; }
  };
  /* v165（2026-09-30）：段级遮蔽读口 —— 这是**所有渲染/统计侧**该用的那个口（不再是 tlIsPipeHidden）。
     · pid = 'front-N'（总管第 N 段）→ hidden['front-N'] || hidden['front']（整管遮蔽 ⇒ 逐段一并遮蔽）；
     · 其它 pid（front / main-i / branch-i）→ 原样走 tlIsPipeHidden。
     为什么合并「整管」而不要求写入侧展开：右键/工具轨的「遮蔽整管」只需一条状态，
     显示与统计侧在此处统一解释，避免同一事实存两份（展开态与整管态可能各自漂移）。 */
  window.tlIsPipeSegHidden = function (pid) {
    var p = String(pid == null ? '' : pid);
    if (!/^front-\d+$/.test(p)) return window.tlIsPipeHidden(p);
    try {
      var AEseg = window.RyTlAutoEdits;
      if (!AEseg || !AEseg.isHidden) return false;
      return !!(AEseg.isHidden(p) || AEseg.isHidden('front'));
    } catch (e) { return false; }
  };
  /* v165：总管遮蔽汇总态 —— 'all'（含整管遮蔽 / 逐段全遮蔽）/ 'part'（仅部分段）/ 'none'。
     供右键菜单与工具轨文案判断该显示「遮蔽」还是「取消遮蔽」。 */
  window.tlFrontHideState = function () {
    var AEst = window.RyTlAutoEdits;
    if (!AEst || !AEst.isHidden) return 'none';
    if (AEst.isHidden('front')) return 'all';
    var cuts = (window.RyTlPathMeasure && typeof window.RyTlPathMeasure.frontRatios === 'function') ? window.RyTlPathMeasure.frontRatios() : null;
    if (!cuts || cuts.length < 2) return 'none';
    var n = cuts.length - 1, hid = 0;
    for (var i = 0; i < n; i++) if (AEst.isHidden('front-' + i)) hid++;
    return hid === 0 ? 'none' : (hid === n ? 'all' : 'part');
  };
  /* v165：总管「未遮蔽长度占比」（0..1）—— 材料清单口径：分段遮蔽只扣被遮蔽那几段。
     无分段信息 / 无任何遮蔽 → null（调用方回退旧口径：整管整段计或整段不计）。 */
  window.tlFrontVisibleRatio = function () {
    try {
      var AEvr = window.RyTlAutoEdits;
      if (!AEvr || !AEvr.hiddenMap) return null;
      var hm = AEvr.hiddenMap();
      var anyFront = false, k;
      for (k in hm) { if (hm[k] && (k === 'front' || k.indexOf('front-') === 0)) { anyFront = true; break; } }
      if (!anyFront) return null;
      var cuts = (window.RyTlPathMeasure && typeof window.RyTlPathMeasure.frontRatios === 'function') ? window.RyTlPathMeasure.frontRatios() : null;
      if (!cuts || cuts.length < 2) return null;
      var v = 0;
      for (var i = 0; i + 1 < cuts.length; i++) {
        if (!window.tlIsPipeSegHidden('front-' + i)) v += (cuts[i + 1] - cuts[i]);
      }
      return v;
    } catch (e) { return null; }
  };
  /* 主管段计数：all = 图上全部段、visible = 未遮蔽段（= 计入材料清单的段）。
     ★ all 必须保持 `window.tlDiagramData.mainPipes.length` 这一既有字面（材料清单 v142 契约项）。 */
  window.tlMainCounts = function () {
    var all = (window.tlDiagramData && window.tlDiagramData.mainPipes) ? window.tlDiagramData.mainPipes.length : 0, vis = 0;
    for (var i = 0; i < all; i++) { if (!window.tlIsPipeHidden('main-' + i)) vis++; }
    return { all: all, visible: vis, hidden: all - vis };
  };
  /* 未被遮蔽的主管段（三通/总管接入阀按物理线归并计数时排除遮蔽管） */
  window.tlVisibleMainPipes = function () {
    var d = window.tlDiagramData, out = [];
    if (!d || !d.mainPipes) return out;
    for (var i = 0; i < window.tlDiagramData.mainPipes.length; i++) { if (!window.tlIsPipeHidden('main-' + i)) out.push(d.mainPipes[i]); }
    return out;
  };
  /* 简图 / 三级系统简图框图内 SVG 的遮蔽样式：只碰 [data-tlpipe] 那几个 path 的
     stroke / 虚线 / 透明度，**管宽一律不动** ⇒ 命中容差、几何、水力全不受影响。
     为什么不用重跑 tlAutoGenerate：那会重算分区网格与支管（重建级），只为换个颜色跑一次
     太重、还可能抹掉用户的手工划分；就地换样式是纯展示层操作。
     ov / forceVisible 用于「先改样式、后写状态」的时序（工作区底图是「克隆简图」，克隆发生在
     AE 广播触发的重渲染里 → 必须让简图先呈现新样式，否则工作区克隆到旧样式）。 */
  var TL_PIPE_ORIG = { front: { c: '#7c3aed', w: 6 }, main: { c: '#38bdf8', w: 5 }, branch: { c: '#16a34a', w: 3 } };
  function tlPipeOrigOf(pid) {
    var p = String(pid);
    /* v165：总管分段 pid 'front-N' 沿用整管 front 的原色/原宽 */
    var k = (p === 'front' || p.indexOf('front-') === 0) ? 'front' : (p.indexOf('main-') === 0 ? 'main' : 'branch');
    return TL_PIPE_ORIG[k];
  }
  window.tlApplyHiddenPipeStyles = function (ov, forceVisible) {
    var hosts = ['tlDiagramContent', 'tlSysPipeBoxBody'];
    for (var hi = 0; hi < hosts.length; hi++) {
      var host = document.getElementById(hosts[hi]);
      if (!host || !host.querySelectorAll) continue;
      var els = host.querySelectorAll('[data-tlpipe-seg],[data-tlpipe]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        /* v165：整管引用 path（data-tlpipe-ref，stroke:none，只为工作区分段定位而存在）不参与换色 */
        if (el.getAttribute('data-tlpipe-ref')) continue;
        var pid = el.getAttribute('data-tlpipe-seg') || el.getAttribute('data-tlpipe');
        if (!pid) continue;
        if (pid !== 'front' && pid.indexOf('front-') !== 0 && pid.indexOf('main-') !== 0 && pid.indexOf('branch-') !== 0) continue;
        var hid = forceVisible ? false : ((ov && ov[pid] !== undefined) ? !!ov[pid] : window.tlIsPipeSegHidden(pid));
        var og = tlPipeOrigOf(pid);
        if (hid) {
          el.setAttribute('stroke', '#64748b');
          el.setAttribute('stroke-dasharray', '8,5');
          el.setAttribute('opacity', '0.55');
        } else {
          el.setAttribute('stroke', og.c);
          el.removeAttribute('stroke-dasharray');
          el.removeAttribute('opacity');
        }
      }
    }
  };
  /* 遮蔽变化的统一收口（工具轨「遮蔽管道」点击 / Esc / 右键菜单 都走这里）：
     先按新状态重刷简图样式 → 再写状态并广播（工作区重渲染时会克隆到新简图）→ 最后重算材料清单。
     opts: {pid,on} 单条 | {pids,on} 多条同值 | {pids,toggleEach:true} 逐条取反 | {clearAll:true} 全部恢复。 */
  window.tlPipeHiddenChanged = function (opts) {
    opts = opts || {};
    var AE2 = window.RyTlAutoEdits, d = window.tlDiagramData || null;
    if (!AE2 || !AE2.setHidden) return false;
    var ov = {}, i, ok = false;
    /* v165（总管分段遮蔽）：「整管遮蔽」与「逐段遮蔽」两种表示**不能并存** ——
       并存时 hidden['front'] 会把「取消某一段」重新盖住（读口是 「段 || 整管」），点了没反应。
       规则（写入口唯一收口，故只在这里处理一次）：
       · 本次目标里出现段 pid（front-N）而当前处于整管遮蔽 → 先把整管展开成逐段，再应用本次切换；
       · 本次目标里出现整管 pid（front）→ 先清掉全部段项（整管语义 = 各段一视同仁）。 */
    function segKeys() {
      var hm = (AE2.hiddenMap ? AE2.hiddenMap() : {}), out = [], k;
      for (k in hm) { if (hm[k] && /^front-\d+$/.test(k)) out.push(k); }
      return out;
    }
    function expandFront() {
      if (!AE2.isHidden || !AE2.isHidden('front')) return false;
      var cuts = (window.RyTlPathMeasure && typeof window.RyTlPathMeasure.frontRatios === 'function') ? window.RyTlPathMeasure.frontRatios() : null;
      if (!cuts || cuts.length < 2) return false;
      if (AE2.beginBatch) AE2.beginBatch();
      AE2.setHidden('front', false, d, 'host-expand');
      for (var e2 = 0; e2 + 1 < cuts.length; e2++) AE2.setHidden('front-' + e2, true, d, 'host-expand');
      if (AE2.endBatch) AE2.endBatch();
      return true;
    }
    function dropSegs() {
      var sk = segKeys();
      if (!sk.length) return false;
      if (AE2.beginBatch) AE2.beginBatch();
      for (var s2 = 0; s2 < sk.length; s2++) AE2.setHidden(sk[s2], false, d, 'host-segdrop');
      if (AE2.endBatch) AE2.endBatch();
      return true;
    }
    if (opts.clearAll) {
      var allHid = (AE2.hiddenMap ? Object.keys(AE2.hiddenMap()) : []);
      for (i = 0; i < allHid.length; i++) ov[allHid[i]] = false;
      window.tlApplyHiddenPipeStyles(ov, true);
      ok = AE2.clearHidden('host');
    } else {
      var pids = opts.pids ? opts.pids.slice() : (opts.pid ? [opts.pid] : []);
      if (!pids.length) return false;
      var hasSeg = false, hasFront = false;
      for (i = 0; i < pids.length; i++) {
        if (/^front-\d+$/.test(String(pids[i]))) hasSeg = true;
        else if (pids[i] === 'front') hasFront = true;
      }
      if (hasSeg) { try { expandFront(); } catch (eEx) { } }
      if (hasFront) { try { dropSegs(); } catch (eDp) { } }
      var want0 = (opts.on === undefined) ? !window.tlIsPipeSegHidden(pids[0]) : !!opts.on;
      for (i = 0; i < pids.length; i++) {
        ov[pids[i]] = opts.toggleEach ? !window.tlIsPipeSegHidden(pids[i]) : want0;
      }
      window.tlApplyHiddenPipeStyles(ov, false);
      for (i = 0; i < pids.length; i++) { if (AE2.setHidden(pids[i], ov[pids[i]], d, 'host')) ok = true; }
    }
    try { window.tlApplyHiddenPipeStyles(); } catch (eS) { }        /* 全量对齐一次（兜底） */
    try { if (window.RyTlWs && window.RyTlWs.rerenderKeepView) window.RyTlWs.rerenderKeepView(); } catch (eW) { }  /* 工作区底图=克隆简图 */
    try { if (typeof window.render === 'function') window.render(); } catch (eR) { }   /* 材料清单重算 */
    return ok;
  };
  window.tlFigParamLines = function (r) {
    var d = window.tlDiagramData;
    function figOd(kind, designOd) {
      try {
        var AE = window.RyTlAutoEdits;
        if (!AE || !AE.calibersMap || !d) return designOd;
        var cals = AE.calibersMap() || {}, pids = [], i;
        if (kind === 'front') { pids.push('front'); }
        else {
          var arr = (kind === 'main') ? d.mainPipes : d.branchPipes;
          if (arr) for (i = 0; i < arr.length; i++) pids.push(kind + '-' + i);
        }
        var sw = 0, sl = 0;
        for (i = 0; i < pids.length; i++) {
          if (window.tlIsPipeHidden(pids[i])) continue;   /* v162：遮蔽管不参与加权（与材料清单同口径） */
          var od = cals[pids[i]]; if (!od) continue;
          var pts = AE.effPts(pids[i], d); if (!pts) continue;
          var L = AE.polylineLen(pts);
          sw += od * L; sl += L;
        }
        if (!(sl > 0)) return designOd;
        return Math.round(sw / sl * 10) / 10;
      } catch (eOd) { return designOd; }
    }
    /* [v1143] 显示口径：档位区间。加权均值（figOd）会算出 130.8 这种 PE 档位里
       不存在的「假规格」（用户实测：支管被改成多个不同档后左下角显示 Ø 130.8 mm，
       实为 Ø110/Ø160 混合加权），改显真实档位区间「110~160」。
       口径：逐管取有效档 = cals[pid] || designOd（未改径管按设计档计入，反映真实
       档位谱；与 figOd「只平均改过径的管」不同——区间必须覆盖全部管），跳过遮蔽管；
       无管 → 设计档；单档 → 该档；多档 → min~max。ods 数值口径保持不变（材料清单
       规格文案/系统图/水力页等既有消费方零感知）。 */
    function figOdTxt(kind, designOd) {
      try {
        var AE = window.RyTlAutoEdits;
        if (!AE || !AE.calibersMap || !d) return String(designOd);
        var pids = [], i;
        if (kind === 'front') { pids.push('front'); }
        else {
          var arr = (kind === 'main') ? d.mainPipes : d.branchPipes;
          if (arr) for (i = 0; i < arr.length; i++) pids.push(kind + '-' + i);
        }
        var vals = [];
        for (i = 0; i < pids.length; i++) {
          if (window.tlIsPipeHidden(pids[i])) continue;
          /* [v1342 数据唯一性] 有效覆盖档走唯一合成器（AE 逐管 || 整类档），无覆盖回落设计档。
             原实现 cals[pid]||designOd 漏掉面板整类档：整类档+逐管并存时状态条区间与演示卡分叉。 */
          var cov = (typeof window.tlEffectiveCaliberOf === 'function')
            ? window.tlEffectiveCaliberOf(pids[i])
            : ((AE.calibersMap() || {})[pids[i]] || null);
          var od = Number(cov != null ? cov : designOd);
          if (isFinite(od) && od > 0 && vals.indexOf(od) < 0) vals.push(od);
        }
        /* [v1350 段级改径] 档位区间纳入段级键：唯一合成器 tlEffectiveCalibers() 遍历，
           'main-<i>:<k>' 段级档（均衡引擎段级改径唯一写入方，v1345 normalize 放行）
           纳入 main 区间——未改径段已按整管键/设计档计入本循环，段级键只补增量档位；
           与 pipe-path-loss 段级取径优先链（段级→整管→设计）同一口径，状态条不再显示错档。
           遮蔽：段属整管 main-i，整管被遮蔽则其段级档不入区间（tlIsPipeSegHidden
           对 main 段级回落 tlIsPipeHidden，此处直接按整管判）。 */
        if (kind === 'main') {
          var eff = (typeof window.tlEffectiveCalibers === 'function') ? window.tlEffectiveCalibers() : null;
          if (eff) {
            for (var pk in eff) {
              if (!Object.prototype.hasOwnProperty.call(eff, pk)) continue;
              var mSegK = /^main-(\d+):\d+$/.exec(pk);
              if (!mSegK) continue;
              if (window.tlIsPipeHidden('main-' + mSegK[1])) continue;
              var odS = Number(eff[pk]);
              if (isFinite(odS) && odS > 0 && vals.indexOf(odS) < 0) vals.push(odS);
            }
          }
        }
        if (!vals.length) return String(designOd);
        vals.sort(function (a, b) { return a - b; });
        return (vals[0] === vals[vals.length - 1]) ? String(vals[0]) : (vals[0] + '~' + vals[vals.length - 1]);
      } catch (eOdT) { return String(designOd); }
    }
    function fmtLen(v) { if (!isFinite(v)) return '—'; var f = Math.pow(10, 1); return (Math.round(v * f) / f).toFixed(1); }
    function f1(v) { return isFinite(v) ? (Math.round(v * 10) / 10).toFixed(1) : null; }
    function barTxt(id) { var el = document.getElementById(id); return el ? el.textContent : ''; }
    var ods = { front: figOd('front', r.frontPipe.od), main: figOd('main', r.mainPipe.od), branch: figOd('branch', r.branchPipe.od) };
    var odsTxt = { front: figOdTxt('front', r.frontPipe.od), main: figOdTxt('main', r.mainPipe.od), branch: figOdTxt('branch', r.branchPipe.od) };
    var pump = {
      flow: f1(r.combinedFlow) !== null ? f1(r.combinedFlow) + ' m³/h' : barTxt('tlPlanPumpFlow'),
      head: f1(r.pumpHead) !== null ? f1(r.pumpHead) + ' m' : barTxt('tlPlanPumpHead'),
      power: f1(r.pumpPower) !== null ? f1(r.pumpPower) + ' kW' : barTxt('tlPlanPumpPower'),
      motor: f1(r.motorKW_rounded) !== null ? f1(r.motorKW_rounded) + ' kW' : barTxt('tlPlanMotorPower')
    };
    /* v140：全地块管长统计（与经济面板「全地块管长」同口径：有效几何逐段累加，含手工改动） */
    function plotLen(kind) {
      try {
        var AE = window.RyTlAutoEdits;
        if (!AE || !AE.allPids || !d) return null;
        var pids = AE.allPids(d), total = 0, i, seen = false, hidSeen = false;
        /* [v605] branch-* 是每区代表线，支管材料总长计全部物理并联管，等于「设计满跨」：
           图面两端各缩进 gapV/gapH（4m 级）只是显示约定，不进材料；
           用户手动改长的增量（effLen − 原始图面长）只叠加一次。 */
        for (i = 0; i < pids.length; i++) {
          var k = pids[i] === 'front' ? 'front' : (pids[i].indexOf('main-') === 0 ? 'main' : 'branch');
          if (k !== kind) continue;
          seen = true;
          /* v162：遮蔽管不计入材料清单（用户原话：「材料清单不统计被遮蔽/隐藏的内容」） */
          if (window.tlIsPipeHidden(pids[i])) { hidSeen = true; continue; }
          var pts = AE.effPts(pids[i], d); if (!pts || pts.length < 2) continue;
          /* v165（总管分段遮蔽）：总管只扣「被遮蔽段」的长度 —— 未遮蔽占比 × 总管有效长度。
             tlFrontVisibleRatio() 在「无分段信息 / 本管无任何遮蔽」时返回 null ⇒ 回退整管口径
             （旧行为逐字节不变）。占比 = 0（各段全遮蔽）等价于整管遮蔽：真实用量 0。 */
          if (kind === 'front') {
            var vr = window.tlFrontVisibleRatio();
            if (vr != null) {
              if (!(vr > 0)) { hidSeen = true; continue; }
              total += AE.polylineLen(pts) * vr;
              continue;
            }
          }
          if (kind === 'branch') {
            /* [v604] 满跨与图面基准统一走 tlBranchSpanInfo（旧存档按分区几何反推） */
            var bi2 = parseInt(String(pids[i]).replace('branch-', ''), 10);
            var info3 = isFinite(bi2) && (typeof window.tlBranchSpanInfo === 'function') ? window.tlBranchSpanInfo(bi2) : null;
            if (info3 && info3.full > 0) {
              var base2 = info3.base;
              total += info3.full + Math.max(0, AE.polylineLen(pts) - base2);
              continue;
            }
          }
          total += AE.polylineLen(pts);
        }
        /* [v1393 用户拍板「手绘补充管线两边都计入」] RyTlEditPipes 手工管线与材料清单
           同源：kind 匹配的图面长度直接累加，左下角统计与 BOM buckets 完全一致。
           手工管线不受遮蔽口径影响（独立图元）。 */
        try {
          var manPipes = window.RyTlEditPipes && window.RyTlEditPipes.list ? window.RyTlEditPipes.list() : [];
          for (var mi2 = 0; mi2 < manPipes.length; mi2++) {
            var mp2 = manPipes[mi2];
            if (mp2 && mp2.kind === kind && mp2.pts && mp2.pts.length > 1) total += AE.polylineLen(mp2.pts);
          }
        } catch (eManLen) { /* 手工管线统计失败不阻塞参数行 */ }
        if (total > 0) return total;
        /* ★ 有这类管、但全被遮蔽 → 真实用量 0。**不能**回退 r.*LenUsed 设计值，否则
           「全遮蔽后材料清单又冒出理论管长」，正是用户要消掉的现象。
           连这类管都没有 → null，由调用方回退 r.*LenUsed（既有行为一字不变）。 */
        return (seen && hidSeen) ? 0 : null;
      } catch (eL) { return null; }
    }
    var lF = plotLen('front'), lM = plotLen('main'), lB = plotLen('branch');
    if (lF === null) lF = r.frontLenUsed;
    if (lM === null) lM = r.mainLenUsed;
    if (lB === null) lB = r.branchLenUsed;
    var l1 = '总管 Ø ' + odsTxt.front + ' mm · ' + fmtLen(lF) + ' m · 主管 Ø ' + odsTxt.main + ' mm · ' + fmtLen(lM) + ' m · 支管 Ø ' + odsTxt.branch + ' mm · ' + fmtLen(lB) + ' m';
    var l2 = '联合灌溉 ' + (typeof tlGetZoneCount === 'function' ? tlGetZoneCount() : (r.zoneCount || 1)) + '区 · 水泵 ' + pump.flow + ' · ' + pump.head + ' · 轴功率 ' + pump.power + ' · 建议电机 ' + pump.motor;
    /* v142：lens = 总/主/支管全地块实际长度（plotLen 统计，无图面退回 r.*LenUsed）——
       材料清单页从三级简图口径取数用；加法扩展，既有消费方（lines/ods/pump）零感知。 */
    return { lines: [l1, l2], ods: ods, odsTxt: odsTxt, pump: pump, lens: { front: lF, main: lM, branch: lB } };
  };
  /* [v307 2026-10-08 用户反馈「改径结果未传递给水力计算页」] 把③ 管线编辑页最新改径结果
     （管径三项+扬程）同步进 localStorage 快照 runye_hydraulic_design_v1——水力计算页
     (runye-hydraulics.html) readDesign/computeDesign 的唯一数据源。只覆盖 pumpHead 与
     三类管 od + caliberAppliedAt 时间戳，其余字段保留生成管线图时的设计口径；水力页按
     新 od 自算逐段损失/流速，口径自然一致。调用点：① tlBindCalSels 管径下拉 change
     ② tlPumpUpdateRun（更新水泵扬程/经济面板应用/图面改径 三路收口）。 */
  window.tlSyncHydDesignSnapshot = function () {
    try {
      var raw = window.RyIrrigationDataStore.readHydraulicDesign();
      if (!raw || raw.version !== 1 || !raw.hydraulics) return false;
      var r = computeThreeLevel();
      if (!r || !r.frontPipe || !r.mainPipe || !r.branchPipe) return false;
      raw.hydraulics.pumpHead = r.pumpHead;
      raw.hydraulics.frontPipe = { od: r.frontPipe.od };
      raw.hydraulics.mainPipe = { od: r.mainPipe.od };
      raw.hydraulics.branchPipe = { od: r.branchPipe.od };
      raw.caliberAppliedAt = Date.now();
      window.RyIrrigationDataStore.writeHydraulicDesign(raw);
      return true;
    } catch (eSync) { return false; }
  };
  window.tlPumpUpdateRun = function () {
    var st = window.tlPumpOverrideStat();
    /* [v1328 规划页自足] 有图面改径但最不利路径未就绪时，先自动重发布（v1304 同款
       tlAutoGenerate publishSnapshot；同布局重发布 geometryKey 不变 ⇒ 已改径标注保留），
       复查仍不就绪才拒绝，且给一句可操作诊断（RyMapFlowDemo.whyNot）——
       不再让用户对着「无图面路径」无解。常见缺因：手绘总管未画/未与主管接通。 */
    if (st.n > 0 && (!window.RyPipePathLoss || !tlWorstPathLen().fromFigure)) {
      var healed = false;
      try {
        if (typeof window.tlAutoGenerate === 'function' && window.measuredPolygon && window.measuredPolygon.length >= 3) {
          healed = window.tlAutoGenerate({ scroll: false, publishSnapshot: true, rethrowError: true }) === true;
        }
      } catch (eHeal) { healed = false; }
      if (!healed || !tlWorstPathLen().fromFigure) {
        var why = null;
        try { why = (window.RyMapFlowDemo && typeof window.RyMapFlowDemo.whyNot === 'function') ? window.RyMapFlowDemo.whyNot() : null; } catch (eWhy) { }
        var hint = (why && why.hint) ? why.hint : '请在「大田规划」页生成管线图，并在在线地图绘制总管（与主管接通）后重试';
        try { if (typeof tip === 'function') tip('图面路径未就绪，暂无法校核扬程：' + hint); } catch (eTipRun) { }
        return false;
      }
    }
    var before = null;
    try {
      var r0 = pumpComparison().design;
      before = { head: r0.pumpHead, shaftKW: r0.pumpPower, motorKW: r0.motorKW_rounded, loss: r0.totalPipeLoss };
    } catch (e) { }
    /* 合并图面逐段改径和面板总/主/支管选径，确保重算实际采用的管径与 UI 相同。 */
    if (typeof tlBuildPipeOverride === 'function') tlBuildPipeOverride();
    else tlPipeOdOverride = pipeCaliberSnapshot();
    try { tlUpdatePlanBar(); } catch (e) { console.error('[tlPumpUpdate] 重算失败：', e); }
    try { tlRefreshLossCard(); } catch (e) { }
    try { if (typeof window.tlSyncHydDesignSnapshot === 'function') window.tlSyncHydDesignSnapshot(); } catch (eHydSync) { }
    try {
      var r1 = computeThreeLevel();
      var d = document.getElementById('tlPumpUpdateDelta');
      if (d && before) {
        var dh = r1.pumpHead - before.head, dp = r1.pumpPower - before.shaftKW, dm = r1.motorKW_rounded - before.motorKW, dl = r1.totalPipeLoss - before.loss;
        function sgn(v, u, dec) { return (v >= 0 ? '+' : '\u2212') + Math.abs(v).toFixed(dec === undefined ? 2 : dec) + u; }
        function col(v) { return v < -0.005 ? '#15803d' : (v > 0.005 ? '#b91c1c' : '#64748b'); }
        d.style.display = '';
        /* [v613] 四行改为 .tl-flat-line（22px 行 + 实线分隔），与三级面板其余行同一套网格；
           去掉原来那层「dashed 上边框 + padding-top」的自造分隔 —— 行分隔线现在由网格统一提供。 */
        d.innerHTML = '<div class="tl-flat-line">设计 → 改径重算 水泵扬程 <b>' + before.head.toFixed(1) + ' → ' + r1.pumpHead.toFixed(1) + ' m</b>'
          + ' <b style="color:' + col(dh) + '">(' + sgn(dh, ' m', 1) + ')</b></div>'
          + '<div class="tl-flat-line">计算轴功率 <b>' + before.shaftKW.toFixed(1) + ' → ' + r1.pumpPower.toFixed(1) + ' kW</b>'
          + ' <b style="color:' + col(dp) + '">(' + sgn(dp, ' kW', 2) + ')</b></div>'
          + '<div class="tl-flat-line">建议电机功率 <b>' + before.motorKW + ' → ' + r1.motorKW_rounded + ' kW</b>'
          + ' <b style="color:' + col(dm) + '">(' + sgn(dm, ' kW', 2) + ')</b></div>'
          + '<div class="tl-flat-line">设计估算 → 最大路径损失 ' + before.loss.toFixed(2) + ' → ' + r1.totalPipeLoss.toFixed(2) + ' m'
          + ' <b style="color:' + col(dl) + '">(' + sgn(dl, ' m', 2) + ')</b></div>';
      }
    } catch (e) { }
    pumpUpdateNote();
    return true;
  };
  (function bindPumpUpdate() {
    var btn = document.getElementById('tlPumpUpdateBtn');
    if (btn) btn.addEventListener('click', function () { window.tlPumpUpdateRun(); });
  })();
  window.tlPumpUpdateNote = pumpUpdateNote;

  /* ===== 工具轨宽度存档键（第四十四轮）=====
     [v1030 2026-11-09 用户「让系统简洁高效」分批清理第 2 步] 工具轨「管段管径与损失」
     统计表整套删除，其折叠态存档键 runye_tlWsStats_collapsed 随之作废（localStorage 里
     残留的旧值成为无读写方的孤儿，无碍）。下面这个键只服务 #tlWsSegStatsGrip 宽度拖拽。 */
  var WS_STATS_WKEY = 'runye_tlWsToolbar_w';   /* 第四十四轮：宽度改为工具轨宽度（旧 key 作废） */
  /* 点是否落在折线上（tol 米） */
  function wsPtOnPoly(pt, pts, tol) {
    var t2 = (tol || 0.5) * (tol || 0.5);
    for (var i = 0; i + 1 < pts.length; i++) {
      var a = pts[i], b = pts[i + 1];
      var dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
      var s = L2 > 0 ? ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L2 : 0;
      s = s < 0 ? 0 : (s > 1 ? 1 : s);
      var qx = a.x + dx * s - pt.x, qy = a.y + dy * s - pt.y;
      if (qx * qx + qy * qy <= t2) return true;
    }
    return false;
  }
  /* 点落在哪个分区矩形；**区号与地块分区标注同口径**（行主序 zi+1 →「37区」，
     见 tlDraw 的 (zi+1)+'区'）；不在任何分区返回 null。
     2026-09-17 第四十三轮：原先返回网格坐标 R{r+1}C{c+1}，与地块上的「N区」对不上。 */
  function wsRectZone(pt, zs) {
    if (!zs || !zs.xPos || !zs.yPos || !pt) return null;
    var E = 1e-6;
    var zcN = zs.cols || (zs.xPos.length - 1);   /* 列数：区号 = r * cols + c + 1 */
    for (var c = 0; c + 1 < zs.xPos.length; c++) {
      if (pt.x >= zs.xPos[c] - E && pt.x <= zs.xPos[c + 1] + E) {
        for (var r = 0; r + 1 < zs.yPos.length; r++) {
          if (pt.y >= zs.yPos[r] - E && pt.y <= zs.yPos[r + 1] + E) return (r * zcN + c + 1) + '区';
        }
      }
    }
    return null;
  }
  /* 管段 → 分区归属：阀门优先（与 buildModel.zoneOf 同口径），几何兜底（管段中点落分区矩形） */
  function wsZoneOf(pid) {
    var d = window.tlDiagramData;
    if (!d || pid === 'front') return null;
    var pts = AE && AE.pipePts ? AE.pipePts(pid, d) : null;
    if (!pts || pts.length < 2) return null;
    var isMain = pid.indexOf('main-') === 0;
    var vs = d.valves || [];
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (!v.zone) continue;
      /* 主管比的是阀门在主管上的连接点（斜拉点 ax/ay）；支管比的是阀门实际位置 */
      var q = isMain
        ? { x: (v.ax !== undefined ? v.ax : v.x), y: (v.ay !== undefined ? v.ay : v.y) }
        : { x: v.x, y: v.y };
      if (wsPtOnPoly(q, pts, isMain ? 0.6 : 1.0)) return v.zone;
    }
    return wsRectZone(pts[Math.floor(pts.length / 2)], d.zones);
  }
  /* 逐段收集：长度取图面有效几何（含改长/平移），管径取覆盖值 or 计算值 */
  function wsSegRows() {
    var d = window.tlDiagramData;
    if (!d || d.version !== 1 || !AE || !AE.allPids) return null;
    var rows = [];
    AE.allPids(d).forEach(function (pid) {
      var epts = AE.effPts(pid, d);
      if (!epts || epts.length < 2) return;
      /* [v604] 长度一律走 pipeLenM：支管 = 设计满跨 ÷ 根数 ÷ 边数（不吃图面留边），
         其余 = 图面有效几何。逐段表与改前/改后损失（hfFor 同源）因此必然自洽。 */
      var len = pipeLenM(pid); if (!(len > 0)) len = AE.polylineLen(epts);
      var base = baseCal(pid);
      var cur = AE.caliberOf(pid);
      var h0 = base ? hfFor(pid, base) : null;
      var h1 = cur ? hfFor(pid, cur) : h0;
      rows.push({
        pid: pid, name: AE.pipeName(pid),
        kind: pid === 'front' ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch'),
        zone: wsZoneOf(pid), len: len, base: base, cur: cur, changed: !!cur,
        h0: h0, h1: h1
      });
    });
    return rows.length ? rows : null;
  }
  /* ===== 管径经济性对比面板（v120，2026-09-23 用户要求）=====
     管径经济分析：比较总管/主管/支管组合对应的水泵扬程、功率、管材投入和年均总成本
     一表对比（按年均总成本升序，最低行=平衡点参考），可一键应用到图面。口径约定（用户明确）：
     · 总/主/支管长度 = 三级管线编辑的【全地块】图面有效长度（wsSegRows 汇总，含手工改动），
       不是最远点路径 —— 改径是整个地块一起改，评估的是整体费用；
     · 每组组合 = 整地块同类管道统一改径后 computeThreeLevel 重算（临时覆盖 tlPipeOdOverride，算完恢复）；
     · 六档：以水力计算设计管径为锚，向下 3 档 + 向上 2 档（不足则顺延），并强制 总≥主≥支
       （主管下限=支管设计管径、总管下限=主管设计管径、支管上限=主管设计管径 —— 「不可能比支管还小」）；
     · 管材单价为占位价（面板内可改，localStorage 记忆）；电价/年运行小时/折旧年限可改；
     · 年均总成本 = 管材投入 ÷ 折旧年限 + 功率 × 年运行小时 × 电价，升序排列即经济性排序。 */
  window.tlEconPanel = (function () {
    /* v184（P6）：默认单价表收敛为单一来源 TL_PIPE_PRICE_DEF（原此处另有第 2 份字面量副本） */
    var PRICES_DEFAULT = TL_PIPE_PRICE_DEF;
    var st = { open: false, sel: -1, selF: null, selM: null, selB: null, cache: null, cacheKey: '' };
    function assum() {
      var v = { price: 0.65, hours: 1200, years: 8, pf: 0, pm: 0, pb: 0 };
      var s = window.RyEconomicSettingsStore.readAssumptions();
      for (var k in v) { if (typeof s[k] === 'number' && isFinite(s[k]) && s[k] > 0) v[k] = s[k]; }
      return v;
    }
    function prices() {
      var p = {}, k;
      for (k in PRICES_DEFAULT) p[k] = PRICES_DEFAULT[k];
      var s = window.RyEconomicSettingsStore.readPriceOverrides();
      for (k in s) { if (typeof s[k] === 'number' && isFinite(s[k]) && s[k] > 0) p[k] = s[k]; }
      return p;
    }
    /* 管材投入：优先「按角色单价」（经济指标分析左侧所填 总/主/支 元/m）；
       该角色未填（<=0）则回退到按管径单价表。build 与 render 共用 → 两页数字必然一致。 */
    function matOf(len, c) {
      var pr = prices(), a = assum();
      var mf = a.pf > 0 ? len.front * a.pf : len.front * (pr[c.f] || 0);
      var mm = a.pm > 0 ? len.main * a.pm : len.main * (pr[c.m] || 0);
      var mb = a.pb > 0 ? len.branch * a.pb : len.branch * (pr[c.b] || 0);
      return mf + mm + mb;
    }
    function kindOf(pid) { return pid === 'front' ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch'); }
    function odOpts(design, minOd, maxOd) {
      var i = CAL_SERIES.indexOf(design);
      if (i < 0) { i = 0; for (var j = 0; j < CAL_SERIES.length; j++) { if (CAL_SERIES[j] <= design) i = j; } }
      var below = [], above = [], j2;
      for (j2 = i - 1; j2 >= 0 && below.length < 3; j2--) { var v = CAL_SERIES[j2]; if (minOd != null && v < minOd) break; below.unshift(v); }
      for (j2 = i + 1; j2 < CAL_SERIES.length && above.length < 2; j2++) { var v2 = CAL_SERIES[j2]; if (maxOd != null && v2 > maxOd) break; above.push(v2); }
      return below.concat([CAL_SERIES[i]]).concat(above);
    }
    function cacheKey() {
      var AE = window.RyTlAutoEdits, d = window.tlDiagramData;
      if (!AE || !d) return '';
      try { return AE.geometryKey(d) + '|' + AE.allPids(d).length; } catch (e) { return ''; }
    }
    function build() {
      var AE = window.RyTlAutoEdits, d = window.tlDiagramData;
      if (!AE || !d || !AE.allPids) return null;
      var rows = wsSegRows(); if (!rows) return null;
      var len = { front: 0, main: 0, branch: 0 };
      rows.forEach(function (r) { len[r.kind] += r.len; });
      var savedOv = tlPipeOdOverride, rDes;
      try { tlPipeOdOverride = null; rDes = computeThreeLevel(); } finally { tlPipeOdOverride = savedOv; }
      /* [v605] 支管的「成本长度」用每区全部物理并联管的材料总长（各单根求和后等于满跨），
         而逐段表的支管行是单根设计长。若沿用逐段表汇总，会漏掉其余并联支管。 */
      try {
        var tlLens3 = window.tlFigParamLines ? window.tlFigParamLines(rDes) : null;
        if (tlLens3 && tlLens3.lens && isFinite(tlLens3.lens.branch) && tlLens3.lens.branch > 0) {
          len.branch = tlLens3.lens.branch;
        }
      } catch (eLen3) { }
      var dF = Math.round(rDes.frontPipe.od), dM = Math.round(rDes.mainPipe.od), dB = Math.round(rDes.branchPipe.od);
      var oF = odOpts(dF, dM, null), oM = odOpts(dM, dB, null), oB = odOpts(dB, null, dM);
      var pids = AE.allPids(d), kinds = pids.map(function (pid) { return kindOf(pid); });
      var geoKey = AE.geometryKey(d);
      var combos = [];
      oF.forEach(function (f) { oM.forEach(function (m) { if (m > f) return; oB.forEach(function (b2) { if (b2 > m) return; combos.push({ f: f, m: m, b: b2 }); }); }); });
      combos.forEach(function (c) {
        var cal = {};
        pids.forEach(function (pid, idx) { cal[pid] = kinds[idx] === 'front' ? c.f : (kinds[idx] === 'main' ? c.m : c.b); });
        var ov = tlNormalizePipeOverride({ version: 1, geoKey: geoKey, calibers: cal });
        var saved = tlPipeOdOverride, r;
        try { tlPipeOdOverride = ov; r = computeThreeLevel(); } finally { tlPipeOdOverride = saved; }
        c.head = r.pumpHead; c.kw = r.pumpPower; c.motorKw = r.motorKW_rounded;
        /* 流速 m/s: Q(m3/h)/3600 / 截面积(m2) */
        function vOf(Q, odMm) { var d = odMm/1000*0.94; return (Q/3600)/(Math.PI*d*d/4); }
        c.vF = r.combinedFlow ? vOf(r.combinedFlow, c.f) : (r.zoneFlow ? vOf(r.zoneFlow, c.f) : 0);
        c.vM = r.zoneFlow ? vOf(r.zoneFlow, c.m) : 0;
        c.vB = r.branchFlow ? vOf(r.branchFlow, c.b) : 0;
        c.mat = matOf(len, c);
      });
      return { len: len, dF: dF, dM: dM, dB: dB, oF: oF, oM: oM, oB: oB, combos: combos, nPids: pids.length, combinedFlow: rDes.combinedFlow || 0, zoneFlow: rDes.zoneFlow || 0, branchFlow: rDes.branchFlow || 0 };
    }
    function fmtN(v, dec) { return (isFinite(v) ? v : 0).toFixed(dec == null ? 0 : dec); }
    function annualOf(c, a) { return c.mat / a.years + c.kw * a.hours * a.price; }
    function render() {
      var panelEl = document.getElementById('tlEconPanel'); if (!panelEl) return;
      var key = cacheKey();
      if (st.cacheKey !== key) { st.cache = build(); st.cacheKey = key; st.sel = -1; st.selF = null; st.selM = null; st.selB = null; }
      var D = st.cache;
      var lensEl = document.getElementById('teLens');
      if (!D) {
        if (lensEl) lensEl.innerHTML = '请先在三级管路编辑<b>生成管线图</b>（当前无图面数据），本面板按全地块管长做经济性对比。';
        document.getElementById('tePicks').innerHTML = ''; document.getElementById('teTbl').innerHTML = '';
        document.getElementById('teSum').textContent = '—'; return;
      }
      if (lensEl) lensEl.innerHTML = '全地块管长（总管/主管取图面几何、支管取设计满跨，均含手工改动）：总管 <b>' + fmtN(D.len.front) + '</b> m · 主管 <b>' + fmtN(D.len.main) + '</b> m · 支管 <b>' + fmtN(D.len.branch) + '</b> m（共 ' + D.nPids + ' 段）。改径按整地块同类管道统一生效。';
      var a = assum();
      /* 单价可在面板内改：材料投入必须在渲染时按当前单价重算（不能烤在 build 缓存里，否则改价无效） */
      D.combos.forEach(function (c) { c.mat = matOf(D.len, c); });
      if (st.selF == null) { st.selF = D.dF; st.selM = D.dM; st.selB = D.dB; }
      function opts(list, v) { return list.map(function (o) { return '<option value="' + o + '"' + (o === v ? ' selected' : '') + '>Ø' + o + '</option>'; }).join(''); }
      if (st.selM != null && st.selF < st.selM) st.selF = st.selM;
      if (st.selB != null && st.selM < st.selB) st.selM = st.selB;
      if (st.selF < st.selM) st.selF = st.selM;
      document.getElementById('tePicks').innerHTML =
        '总管 <select id="teSelF">' + opts(D.oF, st.selF) + '</select> 主管 <select id="teSelM">' + opts(D.oM, st.selM) + '</select> 支管 <select id="teSelB">' + opts(D.oB, st.selB) + '</select>'
        + '<span style="color:#94a3b8">（最多六档：设计值下 3 档 / 上 2 档，不足六档时按 总≥主≥支 约束截断）</span>'
        + (st.notice ? '<span id="teNotice" style="color:#b45309;font-weight:600">⚠ ' + st.notice + '</span>' : '');
      document.getElementById('teAssum').innerHTML =
        '电价 <input id="teAssumPrice" type="number" min="0.01" step="0.05" value="' + a.price + '"> 元/度 · 年运行 <input id="teAssumHours" type="number" min="1" step="100" value="' + a.hours + '"> h · 折旧 <input id="teAssumYears" type="number" min="1" step="1" value="' + a.years + '"> 年';
      var rows = D.combos.map(function (c) { var e = c.kw * a.hours * a.price; return { c: c, elec: e, annual: c.mat / a.years + e }; });
      rows.sort(function (x, y) { return x.annual - y.annual; });
      var selIdx = -1, minIdx = 0;
      rows.forEach(function (r, i) { if (r.c.f === st.selF && r.c.m === st.selM && r.c.b === st.selB) selIdx = i; });
      var html = '<table><thead><tr><th>组合 总/主/支</th><th>管材投入(元)</th><th>扬程(m)</th><th>轴功率 / 建议电机(kW)</th><th>年电费估算(元)</th><th>年均总(元/年)</th></tr></thead><tbody>';
      rows.forEach(function (r, i) {
        var cls = (i === selIdx ? 'sel ' : '') + (i === minIdx ? 'min ' : '') + (r.c.f === D.dF && r.c.m === D.dM && r.c.b === D.dB ? 'des' : '');
        html += '<tr data-i="' + i + '" class="' + cls.trim() + '">'
          + '<td>Ø' + r.c.f + ' / Ø' + r.c.m + ' / Ø' + r.c.b + '</td>'
          + '<td>' + fmtN(r.c.mat) + '</td><td>' + fmtN(r.c.head, 1) + '</td><td>' + fmtN(r.c.kw, 1) + ' / ' + fmtN(r.c.motorKw, 1) + '</td>'
          + '<td>' + fmtN(r.elec) + '</td><td class="te-annual">' + fmtN(r.annual) + '</td></tr>';
      });
      html += '</tbody></table>';
      document.getElementById('teTbl').innerHTML = html;
      document.getElementById('teNote').innerHTML = '扬程与轴功率 = 整地块统一改径后按最不利路径重算；建议电机为标准额定档位。年电费估算按计算轴功率 × 运行小时 × 电价，不使用电机额定功率代替耗电功率。管材投入 = 各类总长 × 单价；绿字年均总为最低项参考。若已在「经济指标分析」左侧填了总/主/支管材单价，则该角色优先使用角色单价。';
      var selRow = selIdx >= 0 ? rows[selIdx] : null;
      document.getElementById('teSum').innerHTML = selRow
        ? '当前选择：总 Ø' + selRow.c.f + ' · 主 Ø' + selRow.c.m + ' · 支 Ø' + selRow.c.b + ' → 扬程 <b>' + fmtN(selRow.c.head, 1) + ' m</b> · 轴功率 <b>' + fmtN(selRow.c.kw, 1) + ' kW</b> · 建议电机 <b>' + fmtN(selRow.c.motorKw, 1) + ' kW</b> · 管材 <b>' + fmtN(selRow.c.mat) + ' 元</b> · 年均总 <b>' + fmtN(selRow.annual) + ' 元/年</b>'
        : '点击表中任一行选择组合。';
      var pr = prices();
      document.getElementById('tePrices').innerHTML = CAL_SERIES.map(function (od) {
        return '<label>Ø' + od + '<input type="number" min="0" step="1" data-teprice="' + od + '" value="' + (pr[od] != null ? pr[od] : '') + '"></label>';
      }).join('');
      /* v134：下拉驱动的跳转滚动到可视区中央 + 闪黄一次；其他渲染（改价/点行等）维持 nearest 不抢滚动 */
      if (selIdx >= 0) { var tr = document.querySelector('#teTbl tr.sel'); if (tr && tr.scrollIntoView) try { tr.scrollIntoView({ block: st.flashSel ? 'center' : 'nearest' }); if (st.flashSel) { tr.style.animation = 'none'; void tr.offsetHeight; tr.style.animation = 'teflash 1s ease-out 1'; } } catch (e) { } }
      st.flashSel = false;
    }
    function applySel() {
      var h=window.RyUndo,action=function(){
        var result=applySelNow();
        try{if(typeof render==='function')render();}catch(eRender){console.warn('[econ-apply] 面板刷新失败',eRender);}
        return result;
      };
      return h&&typeof h.transact==='function'?h.transact('pipe.economic-combination',action):action();
    }
    function applySelNow() {
      var D = st.cache; if (!D) return false;
      if(st.cacheKey!==cacheKey()){st.notice='管网已变化，请重新计算后应用';return false;}
      var rows = D.combos.filter(function (c) { return c.f === st.selF && c.m === st.selM && c.b === st.selB; });
      if (!rows.length) return false;
      var c = rows[0];
      if(![c.f,c.m,c.b].every(function(v){return Number.isFinite(v)&&v>0&&v<=2000;})||c.b>c.m||c.m>c.f)return false;
      var AE = window.RyTlAutoEdits, d = window.tlDiagramData; if (!AE || !d) return false;
      var pids = AE.allPids(d), saved = {}, failed = false;
      if(!pids.length)return false;
      pids.forEach(function(pid){saved[pid]=AE.caliberOf(pid);});
      /* v141 批处理：整次应用合并为一次通知——原先每段 setCaliber 都跑一遍完整
         重算+重渲染链（N 段 = N×13 遍计算 + N×3 次整幅 SVG 重建），现在只跑一遍 */
      AE.beginBatch();
      try {
        pids.forEach(function (pid) {
          var k = kindOf(pid), od = k === 'front' ? c.f : (k === 'main' ? c.m : c.b);
          if(AE.caliberOf(pid)===od)return;
          if(!AE.setCaliber(pid, od, d, 'econ'))throw new Error('管段改径被拒绝：'+pid);
        });
      } catch(eApply) { failed=true; } finally { AE.endBatch(); }
      var refreshReady=true;
      if(!failed){try{
        if(typeof window.tlBuildPipeOverride==='function')window.tlBuildPipeOverride();
        if(window.tlPumpUpdateRun&&window.tlPumpUpdateRun()===false)refreshReady=false;
      }catch(ePump){failed=true;}}
      if(failed){
        var rolledBack=true;
        AE.beginBatch();
        try{pids.forEach(function(pid){
          if(AE.caliberOf(pid)===saved[pid])return;
          if(saved[pid]){if(!AE.setCaliber(pid,saved[pid],d,'econ-rollback'))rolledBack=false;}
          else if(AE.clearCaliber(pid,'econ-rollback')===false)rolledBack=false;
          if(AE.caliberOf(pid)!==saved[pid])rolledBack=false;
        });}catch(eRollback){rolledBack=false;}finally{AE.endBatch();}
        st.notice=rolledBack?'本次组合未能完整应用，原管径已保留':'本次组合应用失败且回滚未确认，请保留现场，勿继续应用';
        try{if(window.tlPumpUpdateRun)window.tlPumpUpdateRun();}catch(eRefresh){}
        return false;
      }
      st.notice=refreshReady?'':'管径已完整应用；当前水力路径不可用，请重新校核后查看结果';return true;
    }
    /* v127：展开 = 面板 + 宽度拖拽条显示、右侧折叠细条隐藏、顶部工具栏按钮组左移（padding-right=面板宽）；
       收起 = 面板与拖拽条隐藏、右侧折叠细条出现（同左侧工具栏的收起条）、工具栏让位取消。 */
    function openP() {
      st.open = true;
      var p = document.getElementById('tlEconPanel'); if (p) p.style.display = '';
      var g = document.getElementById('tlEconGrip'); if (g) g.style.display = 'block';
      var r = document.getElementById('tlEconRail'); if (r) r.style.display = 'none';
      render();
    }
    function closeP() {
      st.open = false;
      var p = document.getElementById('tlEconPanel'); if (p) p.style.display = 'none';
      var g = document.getElementById('tlEconGrip'); if (g) g.style.display = 'none';
      var r = document.getElementById('tlEconRail'); if (r) r.style.display = 'flex';
    }
    function toggleP() { st.open ? closeP() : openP(); }
    (function bind() {
      var btn = document.getElementById('tlEconBtn');
      if (btn) btn.addEventListener('click', toggleP);
      var panelEl = document.getElementById('tlEconPanel');
      if (!panelEl) return;
      panelEl.addEventListener('click', function (e) {
        var t = e.target;
        if (t.id === 'tlEconClose') { closeP(); return; }
        if (t.id === 'tlEconApply') { applySel(); return; }
        var tr = t.closest ? t.closest('tr[data-i]') : null;
        if (tr && st.cache) {
          var i = parseInt(tr.getAttribute('data-i'), 10);
          var a = assum();
          var rows2 = st.cache.combos.map(function (c) { return { c: c, annual: annualOf(c, a) }; });
          rows2.sort(function (x, y) { return x.annual - y.annual; });
          if (rows2[i]) { st.selF = rows2[i].c.f; st.selM = rows2[i].c.m; st.selB = rows2[i].c.b; st.sel = i; st.notice = ''; render(); }
        }
      });
      panelEl.addEventListener('change', function (e) {
        var t = e.target;
        /* v134：跳转反馈 —— 改写被 总≥主≥支 约束截断的值时显式提示（否则用户以为没跳）；flashSel 驱动居中滚动+闪黄 */
        if (t.id === 'teSelF') { var m0 = st.selM, b0 = st.selB; st.selF = parseInt(t.value, 10); if (st.selM > st.selF) st.selM = st.selF; if (st.selB > st.selM) st.selB = st.selM; st.notice = (m0 !== st.selM || b0 !== st.selB) ? '已按 总≥主≥支 约束调整：主管 Ø' + st.selM + (b0 !== st.selB ? '、支管 Ø' + st.selB : '') : ''; st.flashSel = true; render(); return; }
        if (t.id === 'teSelM') { var f0 = st.selF, b0 = st.selB; st.selM = parseInt(t.value, 10); if (st.selM > st.selF) st.selF = st.selM; if (st.selB > st.selM) st.selB = st.selM; st.notice = (f0 !== st.selF || b0 !== st.selB) ? '已按 总≥主≥支 约束调整：总管 Ø' + st.selF + (b0 !== st.selB ? '、支管 Ø' + st.selB : '') : ''; st.flashSel = true; render(); return; }
        if (t.id === 'teSelB') { var m0 = st.selM, f0 = st.selF; st.selB = parseInt(t.value, 10); if (st.selB > st.selM) st.selM = st.selB; if (st.selM > st.selF) st.selF = st.selM; st.notice = (m0 !== st.selM || f0 !== st.selF) ? '已按 总≥主≥支 约束调整：主管 Ø' + st.selM + (f0 !== st.selF ? '、总管 Ø' + st.selF : '') : ''; st.flashSel = true; render(); return; }
        if (t.id === 'teAssumPrice' || t.id === 'teAssumHours' || t.id === 'teAssumYears') {
          var a = assum();
          if (t.id === 'teAssumPrice') a.price = parseFloat(t.value) || a.price;
          if (t.id === 'teAssumHours') a.hours = parseFloat(t.value) || a.hours;
          if (t.id === 'teAssumYears') a.years = parseFloat(t.value) || a.years;
          window.RyEconomicSettingsStore.patchAssumptions(a);
          render(); return;
        }
        if (t.getAttribute && t.getAttribute('data-teprice')) {
          var od = t.getAttribute('data-teprice'), pr = prices(), v = parseFloat(t.value);
          if (isFinite(v) && v > 0) pr[od] = v; else delete pr[od];
          window.RyEconomicSettingsStore.writePriceOverrides(pr);
          render(); return;
        }
      });
    })();
    return { open: openP, close: closeP, toggle: toggleP, render: render, build: build, applySel: applySel };
  })();
  /* [v1030 2026-11-09 用户「让系统简洁高效」分批清理第 2 步] 工具轨「管段管径与损失」统计表整套删除：
     隐藏总开关、表体渲染函数、分区定位与滚动函数、折叠与表内改管径绑定、折叠态存档键，
     以及 index.html 的 DOM、专用样式、5 处跨模块调用、verify_ry_tool.js 契约、eslint globals。
     ★ 保留：下面 bindWsToolbarGrip()（用户仍在用的工具轨宽度拖拽）与 wsSegRows()
       （经济面板 tlEconPanel.build() 的数据源，与本表无关，误删会打断经济对比）。
     恢复方式：从 git 历史 v1029 之前的提交取回本块及上述文件。 */
  (function bindWsToolbarGrip() {
    var grip = document.getElementById('tlWsSegStatsGrip');
    var pane = grip ? grip.closest('.ry-pane-ws') : null;
    if (!grip || !pane) return;
    /* 工具轨宽度一变，画布列宽随之变 → 派发一次 resize，让 ws 图纸重新铺满容器；
       rAF 去抖：拖拽过程中每帧最多派发一次，避免逐像素触发全页 resize 监听。 */
    var wsStatsRefitPending = false;
    function wsStatsRefit() {
      if (wsStatsRefitPending) return;
      wsStatsRefitPending = true;
      var run = function () {
        wsStatsRefitPending = false;
        try { window.dispatchEvent(new Event('resize')); } catch (e) { }
      };
      if (window.requestAnimationFrame) window.requestAnimationFrame(run); else setTimeout(run, 16);
    }
    /* 工具轨宽度拖拽：拖拽条调节整条工具轨宽度；
       没有用户自定义宽度时使用 CSS 回退值 --tlWsToolbarW。
       grip 使用独立 id，避免与其他面板的历史命名冲突。 */
    var TOOLBAR_GAP = 8;   /* 与 .ry-pane-ws 的 column-gap 一致：拖拽条在轨左侧，量宽要扣掉这条缝 */
    if (grip && pane) {
      var wKEY = WS_STATS_WKEY;
      try {
        var w0 = parseInt(localStorage.getItem(wKEY), 10) || 0;
        if (w0 > 0) pane.style.setProperty('--tlWsToolbarW', w0 + 'px');
      } catch (e) {}
      var drag = null;
      grip.addEventListener('pointerdown', function (e) {
        var pr = pane.getBoundingClientRect();
        var maxW = Math.min(720, pr.width - 320);
        if (maxW < 160) return;
        drag = { pr: pr, maxW: maxW };
        grip.classList.add('on');
        document.body.style.userSelect = 'none';
        if (grip.setPointerCapture) { try { grip.setPointerCapture(e.pointerId); } catch (err) {} }
        e.preventDefault();
      });
      grip.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var w = Math.round(Math.max(150, Math.min(drag.maxW, drag.pr.right - e.clientX - TOOLBAR_GAP)));
        pane.style.setProperty('--tlWsToolbarW', w + 'px');
        drag.w = w;
        wsStatsRefit();          // 拖宽 = 画布收窄 → 图纸逐帧重新铺满（rAF 去抖）
      });
      function endDrag() { drag = null; grip.classList.remove('on'); document.body.style.userSelect = ''; wsStatsRefit(); }
      grip.addEventListener('pointerup', function () {
        var w = null;
        if (drag) w = drag.w;
        endDrag();
        if (w) { try { localStorage.setItem(wKEY, String(w)); } catch (e) {} }
      });
      grip.addEventListener('pointercancel', endDrag);
      grip.addEventListener('dblclick', function () {
        pane.style.removeProperty('--tlWsToolbarW');
        try { localStorage.removeItem(wKEY); } catch (e) {}
        wsStatsRefit();          // 恢复默认宽 → 图纸重新铺满
      });
    }
    /* [2026-10-27 用户指令取消] v98f 右侧「🧩 联合灌溉分组」面板折叠逻辑整块删除
       （#tlGroupPanel 已从 index.html 删除，守卫 getElementById→null→return 自动失效；
        localStorage 键 runye_tlGroupPanel_collapsed 成孤儿无碍，不再读写）。 */
  })();
  /* 图面改长 / 改径 / 整条平移（AE 编辑层）→ 左下角「管段长度与水头损失」同步刷新：
     最远分区路径长度走 AE.effPts（图面有效几何），几何一变数值就得跟着变。
     [v1030] 原「同步刷新右侧统计表」一行随该表整套删除，扬程与水力计算器推送保留。 */
  /* v170：总管平移签名（front 的 dx,dy）—— 只在它变化时重建三级简图（水源/接入阀/连接段
     随总管跟随，见 tlAutoGenerate 内 tlFrontMv）。主管/支管的 move 不触碰简图（简图本就不显示它们的
     平移），避免每帧无谓整图重建。 */
  var tlFrontMvSig = '';
  if (AE && AE.onChange) AE.onChange(function (d) {
    window.tlPumpUpdateRun();
    try { tlPushToHydraulicCalc(); } catch (e) { }
    if (d && d.action === 'move') {
      /* [v579] 总管整体平移已取消 ⇒ front 不再有 moves，_fm 恒为 null、_sig 恒为 ''，
         与初始 tlFrontMvSig 相等 ⇒ 本分支对总管不再触发（主管/支管的 move 广播不受影响）。 */
      var _fm = (AE.moveOf ? AE.moveOf('front') : null) || null;
      var _sig = _fm ? (_fm.dx.toFixed(3) + ',' + _fm.dy.toFixed(3)) : '';
      if (_sig !== tlFrontMvSig) {
        tlFrontMvSig = _sig;
        /* 订阅顺序：工作区订阅先执行、其底图克隆的是重建前的旧简图 —— 简图重建后再补一次
           rerenderKeepView，让克隆底图与覆盖层（有效几何）同帧对齐，否则水源/接入阀停在
           上一帧位置（拖动结束后就永久差一帧）。 */
        try { if (typeof window.tlAutoGenerate === 'function') window.tlAutoGenerate({ stay: true }); } catch (eGen) { }
        try { if (window.RyTlWs && window.RyTlWs.rerenderKeepView) window.RyTlWs.rerenderKeepView(); } catch (eWs) { }
      }
    }
  });
  try { pumpUpdateNote(); } catch (e) { }
})();
/* ═══ v164（2026-09-30 用户要求）：图层控制面板（三面板合并）══════════════════════════
   把原本分散的三块：① 画布右上角三枚图层勾选（标注显示/地块文字/最远水路）
   ② 管段信息浮动卡 ③ 多选管段浮动卡，合并为一个右侧浮层 #tlWsLayerPanel，集中管理：
   图层显隐开关 + 当前选中信息 + 批量操作。
   · 图层勾选：面板内勾选框写回原三枚 chip（保留 id 与既有联动）并派发 change；
     原三枚 chip 用 CSS 隐藏（逻辑不动，可回退）。
   · 当前选中：挂钩 RyTlWs.onPipeSelect / onMultiSelect 渲染（口径仍取 tlPipeCardInfo）。
   · 批量操作：作用于当前选择集（getSelSet，空则退回单选中管）—— 改径 / 清除改径 / 遮蔽 / 取消遮蔽 / 清空选择。
   · [v544] 旧两张浮动卡（管段信息卡 / 多选管段信息卡）已**整段删除**，不再是
     「合并开关 + 置 false 可恢复」那套门控让位。理由：面板早已承接全部信息与批量操作，
     两张卡自 v164 起只被挡在 false 分支里从未显示，却各留一套手写拖动 / 自动隐藏 /
     位置存档，是「同一件事四套实现」的最大来源；真要恢复，从 git 历史取 v543 的这段即可，
     恢复时必须改用 .ry-float-card + rypDraggable，不要再抄一套手写交互。
     （本段故意不写那两个卡 id 与开关名：verify_ry_tool 的反向断言只在剥 HTML 注释后的
      源码上匹配，JS 块注释里的同名串会被判成「复活」。）
   红线：纯展示/交互层；批量改径与遮蔽走既有 AE 写入通道，不新开数据路径。 */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var panel = null, bodyEl = null, lastSel = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function odSeries() { try { if (typeof PE_OD_SERIES !== 'undefined' && PE_OD_SERIES.length) return PE_OD_SERIES.slice(); } catch (e) { } return [63, 75, 90, 110, 140, 160, 200, 250, 315, 355, 400]; }
  function chipChecked(id) { var c = document.getElementById(id); return c ? !!c.checked : true; }
  /* [v547] 值行的几何移到 mod/ry-panel.css 的 .ry-float-value（卡内节奏唯一出处） */
  function row(k, v) { return '<div class="ry-float-value"><span>' + k + '</span><span>' + v + '</span></div>'; }

  function ensure() {
    if (panel) return panel;
    var st = document.createElement('style');
    st.textContent = '#tlWsLabelsChkWrap,#tlWsZoneChkWrap{display:none !important}';
    (document.head || document.documentElement).appendChild(st);
    panel = document.createElement('div');
    panel.id = 'tlWsLayerPanel';
    /* [v803 纯抽屉统一] 与「多地块编辑」同一套抽屉语义：面板由右缘抽屉标签
       （#tlWsLayerDrawerTab，inline-18 创建）唯一驱动——创建即 hidden（平时折叠），
       点击弹出（对齐画布右上、弹出即全展开）、再点收回。拖拽/定位/折叠/调宽
       属性整组移除（原 data-ry-panel/position-key/keep-default/drag-threshold/
       dblclick-reset/fold-key/resize-*、head 的 data-ry-drag/data-ry-toggle、
       grip 的 data-ry-resize 全删），rypCollapsible/rypDraggable/rypResizePanel
       不再调用，manualPos/位置存档机制整体退役——无多层覆盖/嵌套。
       视觉仍走 .ry-float-card（与多地块面板同族）。 */
    panel.className = 'ry-float-card';
    panel.style.cssText = 'position:absolute;top:8px;right:300px;z-index:9994;width:238px;max-height:70vh;overflow:auto';
    panel.hidden = true;
    var head = document.createElement('div');
    head.className = 'ry-float-head';
    head.innerHTML = '<b class="ry-float-title">图层控制</b>';
    bodyEl = document.createElement('div');
    bodyEl.className = 'ry-float-body';
    panel.appendChild(head); panel.appendChild(bodyEl);
    var ctn = document.getElementById('tlWsContent');
    var host = (ctn && ctn.parentNode) ? ctn.parentNode : document.body;
    host.appendChild(panel);
    bodyEl.addEventListener('change', onBodyChange);
    bodyEl.addEventListener('click', onBodyClick);
    function align() {
      try {
        /* In the shared drawing host the pipeline layer itself is camera-transformed.
           Anchor the floating controls to the stable viewport instead. */
        var pane = panel.parentNode;
        var c = pane && pane.id === 'ryDrawingHost'
          ? document.getElementById('ppCanvasWrap') : document.getElementById('tlWsContent');
        if (!c || !pane) return;
        var pr = pane.getBoundingClientRect(), cr = c.getBoundingClientRect();
        if (cr.width < 40) return;
        /* [v803] 右缘让出抽屉标签宽度（~24px）：面板弹出不遮住右缘标签，
           用户才能再点标签收回。 */
        var r = Math.max(26, (pr.right - cr.right) + 8), t = Math.max(8, (cr.top - pr.top) + 8);
        panel.style.right = r + 'px'; panel.style.top = t + 'px';
      } catch (e) { }
    }
    if (window.ResizeObserver) { try {
      var observer = new ResizeObserver(align);
      observer.observe(document.getElementById('tlWsContent'));
      var sharedViewport = document.getElementById('ppCanvasWrap');
      if (sharedViewport) observer.observe(sharedViewport);
    } catch (e) { } }
    window.addEventListener('resize', align);
    setTimeout(align, 400); align();
    render();
    /* [v803] 对齐函数挂到面板实例上，供抽屉标签（inline-18）弹开时主动触发。 */
    panel.__ryAlign = align;
    return panel;
  }

  function syncChip(id, checked) {
    var c = document.getElementById(id);
    if (c && !!c.checked !== !!checked) { c.checked = checked; try { c.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { } }
  }
  function onBodyChange(e) {
    var t = e.target; if (!t || !t.getAttribute) return;
    var k = t.getAttribute('data-lp'); if (!k) return;
    if (k === 'labels') syncChip('tlWsLabelsChk', t.checked);
    else if (k === 'zone') syncChip('tlWsZoneChk', t.checked);
    render();
  }
  function targets() {
    var R = window.RyTlWs, out = [];
    try { var s = (R && R.getSelSet) ? R.getSelSet() : []; if (s && s.length) return s.slice(); } catch (e) { }
    if (lastSel && lastSel.pid) out.push(lastSel.pid);
    return out;
  }
  function onBodyClick(e) {
    var b = (e.target && e.target.closest) ? e.target.closest('[data-lpact]') : null;
    if (!b) return;
    var act = b.getAttribute('data-lpact'), R = window.RyTlWs; if (!R) return;
    if (act === 'clearSel') { try { if (R.clearSelSet) R.clearSelSet(); } catch (e2) { } setTimeout(render, 0); return; }
    var pids = targets(); if (!pids.length) return;
    try {
      if (act === 'hide') { if (window.tlPipeHiddenChanged) window.tlPipeHiddenChanged({ pids: pids, toggleEach: true }); }
      else if (act === 'unhide') { if (window.tlPipeHiddenChanged) window.tlPipeHiddenChanged({ pids: pids, on: false }); }
      else if (act === 'od') { var od = parseFloat(b.getAttribute('data-od')); if (isFinite(od) && R.setAutoCaliberMulti) R.setAutoCaliberMulti(pids, od); }
      else if (act === 'odclear') { if (R.clearAutoCaliberMulti) R.clearAutoCaliberMulti(pids); }
    } catch (e3) { }
    setTimeout(render, 0);
  }
  function cbRow(k, label, checked) {
    /* [v547] 行几何（flex / gap / 行高 19.2 / 勾选框 12px）统一在 .ry-float-row */
    return '<label class="ry-float-row">'
      + '<input type="checkbox" data-lp="' + k + '"' + (checked ? ' checked' : '') + '>'
      + '<span>' + esc(label) + '</span></label>';
  }
  function selHtml() {
    if (lastSel && lastSel.multi) {
      var s = lastSel.multi;
      var tl = (s.type === 'front') ? '总管' : ((s.type === 'main') ? '主管' : ((s.type === 'branch') ? '支管' : '管段'));
      return '<div style="color:#334155">已选 ' + s.count + ' 段 · 合计 ' + (Number(s.totalLen) || 0).toFixed(1) + ' m · ' + esc(tl) + '</div>';
    }
    if (lastSel && lastSel.pid && typeof window.tlPipeCardInfo === 'function') {
      var ci = null; try { ci = window.tlPipeCardInfo(lastSel.pid); } catch (e) { }
      if (ci) {
        var odv = (ci.od != null) ? ('Ø' + ci.od) : ((ci.baseOd != null) ? ('Ø' + ci.baseOd) : '—');
        return row('管段', esc(ci.name || lastSel.pid)) + row('管径', odv)
          + row('长度', (ci.len != null ? Number(ci.len).toFixed(1) : '—') + ' m')
          + row('水头损失', (ci.hf != null ? Number(ci.hf).toFixed(2) : '—') + ' m');
      }
    }
    return '<div class="ry-float-note">未选中（点管道查看信息）</div>';
  }
  function batchHtml() {
    var pids = targets();
    /* [v547] 说明 / 子标题 / 按钮组全部换角色类；chip 的 20px·11px 由 .ry-float-chip 定
       （inline 写的 font-size:11px 不带 !important，一直被全局 typography 顶成 13px）。 */
    if (!pids.length) return '<div class="ry-float-note">先选中管段（多选可批量改径 / 遮蔽）</div>';
    var h = '<div class="ry-float-note is-strong">作用对象：' + pids.length + ' 段</div>';
    h += '<div class="ry-float-label">管径</div><div class="ry-float-chips">';
    odSeries().forEach(function (od) { h += '<button type="button" class="ry-float-chip" data-lpact="od" data-od="' + od + '">Ø' + od + '</button>'; });
    h += '<button type="button" class="ry-float-chip is-danger" data-lpact="odclear">清除</button></div>';
    h += '<div class="ry-float-label">遮蔽</div><div class="ry-float-chips">';
    h += '<button type="button" class="ry-float-chip" data-lpact="hide">遮蔽</button>'
      + '<button type="button" class="ry-float-chip" data-lpact="unhide">取消遮蔽</button>'
      + '<button type="button" class="ry-float-chip" data-lpact="clearSel">清空选择</button></div>';
    return h;
  }
  function render() {
    if (!panel || !bodyEl) return;
    var h = '';
    h += '<div class="ry-float-sec is-first">图层显隐</div>';
    h += cbRow('labels', '标注显示', chipChecked('tlWsLabelsChk'));
    h += cbRow('zone', '地块文字', chipChecked('tlWsZoneChk'));
    h += '<div class="ry-float-sec is-divided">当前选中</div>';
    h += selHtml();
    h += '<div class="ry-float-sec is-divided">批量操作</div>';
    h += batchHtml();
    bodyEl.innerHTML = h;
  }
  function hookSel() {
    var R = window.RyTlWs; if (!R || R._layerPanelHooked) return;
    var prevP = R.onPipeSelect;
    R.onPipeSelect = function (info) { if (typeof prevP === 'function') { try { prevP(info); } catch (e) { } } try { lastSel = (info && info.auto) ? { pid: info.id } : null; } catch (e) { } render(); };
    var prevM = R.onMultiSelect;
    R.onMultiSelect = function (setInfo) { if (typeof prevM === 'function') { try { prevM(setInfo); } catch (e) { } } try { lastSel = (setInfo && setInfo.count >= 1) ? { multi: setInfo } : null; } catch (e) { } render(); };
    R._layerPanelHooked = true;
  }
  function boot() { ensure(); hookSel(); }
  /* [v792c] boot 不再单押 DOMContentLoaded。用户实测（file:// 直开 + 慢 CDN）：
     head 里同步加载的 beacon.cdn.qq.com 脚本阻塞解析、尾部 jsdelivr 的 shoelace
     module（defer 语义）推迟 DOMContentLoaded —— CDN 一慢，DOMContentLoaded 几十秒
     都不触发，面板就从未创建（「图层控制面板不见了」；此前 v164~v780s 面板一直在，
     纯属当时 CDN 可达）。三路兜底：DOMContentLoaded / 1.2s 定时器 / 宿主挂载时的
     主动 ensure（window.tlWsLayerPanel.ensure，inline-18 homeLayerPanel 调用）。
     boot 幂等：ensure 有 panel guard、hookSel 有 _layerPanelHooked guard。
     readyState 仍为 loading 时 ensure() 里 getElementById('tlWsContent') 可能为
     null ⇒ 面板暂挂 body（observe(null) 被 try-catch 吞掉），后续宿主挂载的
     homeLayerPanel 会把它搬进宿主并触发对齐，无害。 */
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); setTimeout(boot, 1200); } else boot();
  /* [v803] align 也暴露出去：抽屉标签弹开面板后立即调用一次，确保不遮住右缘标签。 */
  window.tlWsLayerPanel = { refresh: render, el: function () { return panel; }, ensure: boot, align: function () { try { if (panel && panel.__ryAlign) panel.__ryAlign(); } catch (e) { } } };
})();
