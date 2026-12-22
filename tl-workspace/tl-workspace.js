/* =====================================================================
 * tl-workspace.js — 三级管线设计工作区模块（润野灌溉）
 * ---------------------------------------------------------------------
 * 职责：读取三级平面图最终几何数据（window.tlDiagramData，由 tlAutoGenerate
 *       末尾导出），在「三级制图」视图渲染可缩放/平移的设计底图，
 *       并提供手工插入管线层（主管/支管折线）。
 * 底图直接显示「三级简图」成图内容；简图未生成时回退本模块自绘底图。
 * 2026-09-15 阶段1（用户批准）：手工管线迁入共享图面数据层 RyTlEditPipes
 *       （tl-edit-pipes.js）供三级工作区管理；支持拾取选中、改长（末段拉伸）、删除、
 *       数量/长度自动汇总。
 * 2026-09-15 阶段2（用户批准）：接入自动管线图面编辑层 RyTlAutoEdits
 *       （tl-auto-edits.js）—— 二级传递的自动管线（简图底图内）可点选（高亮+信息）、
 *       就地改长（克隆底图隐藏原 path，覆盖层按简图原色重画有效几何）、
 *       在点击位置插三通/阀门。tlDiagramData 仍只读不写。
 * 红线：手工管线只存共享数据层自有状态，
 *       不写回 tlDiagramData、不参与水力计算、不进材料清单；
 *       平面几何签名变更（重新生成平面图）→ 共享层自动清空（同几何保留）。
 * 交互：滚轮缩放（光标为中心）· 非插入模式拖拽平移 · 双击/按钮适应窗口；
 *       插入模式点击逐点画折线（端点吸附），双击/Enter 结束，Esc 取消/退出；
 *       非插入模式点击手工管线 → 选中（页面工具栏可改长/删除）。
 * ===================================================================== */
(function (global) {
  'use strict';

  /* ---------- 共享图面数据层（2026-09-15 阶段1）----------
   * 手工管线单一数据源：当前由三级工作区消费。缺失时退化为只读空层
   * （本模块仍可独立渲染/单测，插入操作不可用）。 */
  var EP = global.RyTlEditPipes || {
    list: function () { return []; },
    add: function () { return null; }, remove: function () { return false; },
    removeLast: function () { return false; }, update: function () { return null; },
    clear: function () { return false; },
    totals: function () { return { main: { n: 0, len: 0 }, branch: { n: 0, len: 0 }, all: { n: 0, len: 0 } }; },
    syncGeometry: function () { return 'kept'; },
    onChange: function () { return function () {}; },
    serialize: function () { return null; }, restore: function () { return false; }
  };
  /* 自动管线图面编辑层（2026-09-15 阶段2）：缺失（Node 旧测试/加载顺序异常）时退化为空层 */
  var AE = global.RyTlAutoEdits || {
    lensMap: function () { return {}; }, fitsList: function () { return []; },
    pipePts: function () { return null; }, pipeName: function (p) { return p; },
    allPids: function () { return []; }, effPts: function () { return null; },
    pointAt: function () { return null; }, locate: function () { return null; },
    polylineLen: polylineLen,
    setLen: function () { return false; }, addFitting: function () { return null; },
    removeFitting: function () { return false; }, moveFitting: function () { return false; },
    calibersMap: function () { return {}; }, caliberOf: function () { return null; },
    setCaliber: function () { return false; }, clearCaliber: function () { return false; },
    syncGeometry: function () { return 'kept'; }, onChange: function () { return function () {}; }
  };

  /* ---------- 常量（绘图表达参数，不参与水力计算） ---------- */
  var K = 2.5;            // viewBox 单位/米
  var PAD_M = 6;          // 图形四周留白（米）
  var ZMIN = 0.2, ZMAX = 8;
  var SNAP_PX = 12;       // 端点吸附半径（屏幕像素）
  var CLICK_PX = 5;       // 按下-抬起位移 ≤ 此值才算点击（与拖拽平移区分）
  var COLORS = {
    plotFill: '#f6faf7', plotLine: '#3f7a55',
    zone: '#8fae9b', zoneDash: '5,5',
    zoneFill: '#e6f2ea', zoneFillPartial: 'rgba(245,158,11,.18)',   /* 分区底色：标准=浅绿、非标=琥珀（2026-09-15 用户要求二色区分） */
    branch: '#16a34a', main: '#38bdf8', front: '#7c3aed',
    valve: '#ef4444', source: '#f59e0b',
    manualMain: '#38bdf8', manualBranch: '#16a34a',
    draft: '#7c3aed', snap: '#7c3aed',
    label: '#47555e',
    manTee: '#e11d48', manElbow: '#7c3aed',   /* 手工配件（2026-09-16）：三通玫红 / 弯头紫（玫红区别于蓝主管，易辨认） */
    manValve: '#0891b2'                       /* 手工阀门（2026-09-18 第七十轮）：靛青，与玫红三通、紫弯头三色区分 */
  };
  /* ---------- v162：管道遮蔽的统一外观 ----------
   * 遮蔽 = 该管在三级简图/工作区改「灰色虚线」（与二级页「遮蔽管线」同色
   * slate-500 @55%），且不计入材料清单。**管宽保持不变**：命中容差、几何、水力都不动，
   * 只换颜色与线型 —— 避免「遮一下就点不中/量不准」的连锁问题。 */
  var HID_STROKE = '#64748b';
  /* v165（总管分段遮蔽）：渲染侧统一走宿主读口 —— 'front-N' 会合并「整管遮蔽」语义
     （段遮蔽 = hidden['front-N'] || hidden['front']）。宿主未注入（Node 单测）→ 回退 AE 直读。 */
  function isPidHidden(pid) {
    if (typeof window !== 'undefined' && typeof window.tlIsPipeSegHidden === 'function') {
      try { return !!window.tlIsPipeSegHidden(pid); } catch (e) { }
    }
    return !!(AE.isHidden && AE.isHidden(pid));
  }
  function hidAttr(pid, col, w) {
    if (!isPidHidden(pid)) return ' stroke="' + col + '" stroke-width="' + w + '"';
    return ' stroke="' + HID_STROKE + '" stroke-width="' + w + '" stroke-dasharray="8,5" opacity="0.55"';
  }
  /* 联合灌溉分组底色（2026-09-16）：仅工作区按 N=combinedN 顺序分组（分组轮流 + 余数单独成组）。
     4 色循环调色板（2026-09-20）：每组一色、同组同色、组间一眼区分；超出 4 色循环并降透明度区分第 2 轮。
     非标区在主 render 中保留琥珀描边（仍归入其序号所在组）。 */
  var GROUP_FILLS = [   /* 2026-09-20：收窄为 4 色循环，避免多色花眼 */
    'rgba(239,68,68,.30)', 'rgba(245,158,11,.30)', 'rgba(34,197,94,.30)', 'rgba(59,130,246,.30)'
  ];
  function groupFill(g) {
    var base = GROUP_FILLS[g % GROUP_FILLS.length];
    if (g >= GROUP_FILLS.length) { return base.replace(/[\d.]+\)$/, '0.20)'); } /* 循环：略浅 */
    return base;
  }
  /* 分区标注组号前缀：G{组}·{区号}（2026-09-16）；v98 手动成组时改用语义前缀 */
  function tlZoneGrpTag(zi2, n) {
    var mgOf = (typeof window !== 'undefined' && window.tlZoneManualGroupOf) ? window.tlZoneManualGroupOf : null;
    if (mgOf) {
      var gm = mgOf(zi2);
      if (gm >= 0) return 'G' + (gm + 1) + '·' + (zi2 + 1);            // 在手动组里
      var tlMA = (typeof window !== 'undefined') ? window.tlManualGroups : null;
      if (tlMA && tlMA.length) return '单·' + (zi2 + 1);               // 手动模式但未分组=各自独立成组
    }
    var g = Math.floor(zi2 / n) + 1; return 'G' + g + '·' + (zi2 + 1);
  }
  /* 联合灌溉分组交互（2026-09-16 补全）：点选区→整组高亮 + 执行说明面板 */
  var selGroup = null;                                  // 当前高亮的联合灌溉组号（null=无）
  function groupFillHi(g) {                             // 高亮态：同色加深（透明度 0.30→0.55）
    var base = GROUP_FILLS[g % GROUP_FILLS.length];
    return base.replace(/[\d.]+\)$/, '0.55)');
  }
  function tlGroupMembers(g, tlN, tlTotal) {
    var a = [];
    for (var zi = g * tlN; zi < Math.min((g + 1) * tlN, tlTotal); zi++) a.push(zi + 1);
    return a;
  }
  /* [v226]（2026-10-04 用户要求）当前组水头损失行：读宿主 window.tlGroupLossOf(g)——
     宿主侧**每次现算** computeThreeLevel（唯一事实源）⇒ 切组 / 改管径 / 改分组后立即最新；
     桥缺失（单测桩环境）或无图面路径时返回 ''，面板静默降级。 */
  function groupLossLine(g) {
    if (typeof window === 'undefined' || typeof window.tlGroupLossOf !== 'function') return '';
    var L = window.tlGroupLossOf(g);
    if (!L || !isFinite(L.total)) return '';
    function f2(v) { return (isFinite(v) ? v : 0).toFixed(2); }
    /* [v227]（2026-10-05 用户要求）水头损失行红色加粗，图面上更醒目 */
    return '<br><b style="color:#dc2626;">本轮水头损失 ≈ ' + f2(L.total) + ' m</b>'
      + '<b style="color:#dc2626;">（总管 ' + f2(L.frontLoss) + ' + 主管 ' + f2(L.mainLoss) + ' + 支管 ' + f2(L.branchLoss) + '）</b>';
  }
  /* [v226] 流量行：优先用桥里**本组实际**流量（组内各分区流量和，m³/h）；
     桥缺失时退回数据包 combinedFlow（最大组口径）。★ 精确到小数点后两位（用户要求）；
     ★ 单位修正 L/h → m³/h：combinedFlow 实为 m³/h（与左栏「联合流量 153.1 m³/h」同源同值，
       第三十九轮修图例时已确认单位，本框当时漏改）。 */
  function groupFlowTxt(g, cfFallback) {
    var v = null;
    if (typeof window !== 'undefined' && typeof window.tlGroupLossOf === 'function') {
      var L = window.tlGroupLossOf(g);
      if (L && isFinite(L.flow) && L.flow > 0) v = L.flow;
    }
    if (v == null && cfFallback != null && cfFallback !== '' && isFinite(cfFallback)) v = Number(cfFallback);
    /* [v227]（2026-10-05 用户要求）流量行红色加粗，图面上更醒目 */
    return (v == null) ? '' : ('<b style="color:#dc2626;">本轮合灌流量 ≈ ' + v.toFixed(2) + ' m³/h</b>');
  }
  function buildGroupInfo(g) {
    if(global.RyMapFlowDemo&&typeof global.RyMapFlowDemo.getPublishedCard==='function')return global.RyMapFlowDemo.getPublishedCard(g,global.currentPlotId).html;
    var d = lastDataRef; if (!d || !d.zones) return '';
    /* [v215] 手动分组模式下成员表以 window.tlManualGroups 为准 —— 原实现无论什么模式都按
       N 均分算成员，手动合并（如 6 区并 1 组）时会显示错误成员（演示面板直读，必须正确）。 */
    var mg215 = (typeof window !== 'undefined') ? window.tlManualGroups : null;
    if (mg215 && mg215.length) {
      var mem215 = (mg215[g] || []).map(function (z) { return z + 1; });
      if (!mem215.length) return '';
      var cf215 = (d.meta && d.meta.flowModel) ? d.meta.flowModel.combinedFlow : null;
      var flow215 = groupFlowTxt(g, cf215);
      return '手动联合灌溉组 M' + (g + 1) + ' · 共 ' + mg215.length + ' 组之一<br>'
        + '含 区 ' + mem215.join('、') + '<br>'
        + mem215.length + ' 区同轮灌溉'
        + (flow215 ? ('<br>' + flow215) : '')
        + groupLossLine(g);
    }
    var tlN = (typeof d.combinedN === 'number' && d.combinedN >= 1) ? d.combinedN : 2;
    var z = d.zones, zcN = z.cols || (z.xPos.length - 1), zrN = z.rows || (z.yPos.length - 1);
    var tlTotal = zcN * zrN, M = Math.ceil(tlTotal / tlN);
    var members = tlGroupMembers(g, tlN, tlTotal);
    var cf = (d.meta && d.meta.flowModel) ? d.meta.flowModel.combinedFlow : null;
    var flowTxt = groupFlowTxt(g, cf);
    return '联合灌溉组 G' + (g + 1) + ' · 共 ' + M + ' 组之一<br>'
      + '含 区 ' + members.join('、') + '<br>'
      + members.length + ' 区同轮灌溉'
      + (flowTxt ? ('<br>' + flowTxt) : '')
      + groupLossLine(g);
  }
  function applyGroupHighlight() {
    if (typeof document === 'undefined') return;
    var cv = document.getElementById('tlWsCanvas'); if (!cv) return;
    var tlGM = (typeof window !== 'undefined') ? !!window.tlGroupMode : false;
    var tlSel = (typeof window !== 'undefined' && window.tlPendingSel) ? window.tlPendingSel : [];
    /* v98b：有待选区（图上点分区多选）即蓝高亮，不再要求先进入成组模式 */
    var tlHi = tlGM || !!(tlSel && tlSel.length);
    var rects = cv.querySelectorAll('[data-zi]');
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i], g = parseInt(r.getAttribute('data-g'), 10);
      var zi = parseInt(r.getAttribute('data-zi'), 10);
      /* [v215] 首次触碰时记下原始描边：底图走「克隆简图」路径时 rect 自带虚线描边，
         旧恢复逻辑直接 removeAttribute('stroke') 会把虚线边框一并删掉（演示退出后分区裸奔）。
         恢复一律还原 data-stroke，高亮才覆盖。 */
      if (!r.getAttribute('data-stroke')) r.setAttribute('data-stroke', r.getAttribute('stroke') || '');
      var inPending = tlSel.indexOf(zi) >= 0;
      if (tlHi) {
        if (inPending) {
          r.setAttribute('fill', 'rgba(59,130,246,0.55)');
          r.setAttribute('stroke', '#1d4ed8'); r.setAttribute('stroke-width', '2');
        } else {
          r.setAttribute('fill', r.getAttribute('data-fill'));
          var st0 = r.getAttribute('data-stroke');
          if (st0) r.setAttribute('stroke', st0); else r.removeAttribute('stroke');
          r.removeAttribute('stroke-width');
        }
      } else if (selGroup === null) {
        r.setAttribute('fill', r.getAttribute('data-fill'));
        var st1 = r.getAttribute('data-stroke');
        if (st1) r.setAttribute('stroke', st1); else r.removeAttribute('stroke');
        r.removeAttribute('stroke-width');
      } else if (g === selGroup) {
        r.setAttribute('fill', groupFillHi(g));
        r.setAttribute('stroke', '#1f2937'); r.setAttribute('stroke-width', '1.6');
      } else {
        r.setAttribute('fill', 'rgba(100,116,139,0.06)');
        r.removeAttribute('stroke'); r.removeAttribute('stroke-width');
      }
    }
    var bs = cv.querySelectorAll('line[data-gb]');
    for (var j = 0; j < bs.length; j++) {
      var gbv = parseInt(bs[j].getAttribute('data-gb'), 10);
      bs[j].setAttribute('opacity', (!tlHi && selGroup !== null && (gbv === selGroup || gbv === selGroup - 1)) ? '1' : '0.7');
    }
    var info = document.getElementById('tlWsGroupInfo');
    if (info) {
      /* [v1012] 空卡片原本也带边框+padding 蹲在左下角，会压住固定层新增的
         「主管/支管长度」块。没内容时整块隐藏，选中轮灌组时才浮出。 */
      var giHtml = (!tlHi && selGroup !== null) ? buildGroupInfo(selGroup) : '';
      info.innerHTML = giHtml;
      info.style.display = giHtml ? 'block' : 'none';
    }
    /* [v218 2026-10-04 用户请求] 水流动画 + 阀门开启：与分区变色共用**同一份演示态**，
       所以挂在 applyGroupHighlight 这一个出口上 —— 重涂高亮必然同步重涂水流，不必再记第二处状态。
       实现在 index.html 的 window.tlDemoRenderFlow（两个画布共用一份）；缺失时静默降级（单测桩环境无 SVG）。 */
    try {
      if (typeof global.tlDemoRenderFlow === 'function') {
        var sv = cv.querySelector('svg');
        global.tlDemoRenderFlow(sv, (!tlHi && selGroup !== null) ? selGroup : null);
      }
    } catch (eFlow) { }
  }
  /* [v1259] 演示浮卡交互升级：可拖动（指针拖 left/top，双击回默认位）、大小不随画布缩放。
     缩放问题的根因在共享绘图宿主（inline-18 syncCamera 对 #tlWsContent 整层加仿射矩阵
     对齐底图）——浮卡被宿主搬出该层（homeGroupCard 进 canvasStack 覆盖层），本模块只需
     把卡片改成可交互并挂拖拽；重建（render）后重挂一次。 */
  function groupInfoHtml() {
    return '<div id="tlWsGroupInfo" class="map-flow-group-info" style="display:none;position:absolute;left:10px;max-width:42%;background:rgba(255,255,255,.96);border:1px solid #1f2937;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.12);padding:6px 11px;font:11.5px/1.55 system-ui,sans-serif;color:#1f2937;pointer-events:auto;text-align:left;z-index:6;cursor:move;touch-action:none;user-select:none"></div>';
  }
  function wireGroupInfoDrag(card) {
    if (!card || card.__gInfoDrag) return;
    card.__gInfoDrag = true;
    var drag = null;
    card.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      var host = card.parentNode; if (!host) return;
      var cr = card.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - cr.left, dy: e.clientY - cr.top };
      try { card.setPointerCapture(e.pointerId); } catch (eC) { }
      e.preventDefault();
      e.stopPropagation();
    });
    card.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var host = card.parentNode; if (!host) { drag = null; return; }
      var hr = host.getBoundingClientRect();
      var x = Math.min(Math.max(e.clientX - drag.dx - hr.left, 4), Math.max(4, hr.width - card.offsetWidth - 4));
      var y = Math.min(Math.max(e.clientY - drag.dy - hr.top, 4), Math.max(4, hr.height - card.offsetHeight - 4));
      card.style.left = x + 'px'; card.style.top = y + 'px';
      card.style.right = 'auto'; card.style.bottom = 'auto';
      e.preventDefault();
      e.stopPropagation();
    });
    function endDrag(e) { if (drag && e.pointerId === drag.id) { drag = null; e.stopPropagation(); } }
    card.addEventListener('pointerup', endDrag);
    card.addEventListener('pointercancel', endDrag);
    /* 双击回默认位（左下角），与浮面板「双击标题栏回默认」同一习惯 */
    card.addEventListener('dblclick', function () {
      card.style.left = ''; card.style.top = ''; card.style.right = ''; card.style.bottom = '';
    });
  }
  var KIND_LABEL = { main: '主管', branch: '支管' };
  /* 图面/手工配件类型 → 中文名（2026-09-18 第七十轮）：阀门进入手工层后，原「非三通即弯头」的
     三元表达式会张冠李戴，统一走这张表。 */
  var MAN_FIT_LABEL = { tee: '三通', valve: '阀门', elbow: '弯头' };

  /* ---------- 模块状态 ---------- */
  /* 手工管线在共享数据层 EP（2026-09-15 阶段1）；本模块只保留视图态 */
  var selId = null;           // 选中手工管线 id（非插入模式点击拾取）
  var selAutoId = null;       // 选中自动管线 pid：'front'|'main-i'|'branch-i'（阶段2）
  var selAutoAt = 0;          // 选中自动管线时的点击位置（沿管弧长，米）——插配件用
  var selAutoSeg = null;      // v150：选中总管时的分段号（front-i 的 i；null=整管/不可分段/非总管）
  var selNodeId = null;       // v150：选中节点 id（RyTlNodes 节点=配件组合容器，只画圆点）
  var selFitId = null;        // 选中图面配件 id（A-F##，阶段2）
  var selManFitId = null;     // 选中手工配件 id（MP-F## 三通/弯头，2026-09-16）
  var selSet = [];            // 同类型多选：自动管线 pid 数组（第三十九轮）
  var multiMode = false;      // 多选开关（第五十八轮）：开启后普通点管身 = 逐段加选（不必按 Ctrl）
  var maskMode = false;       // v162 遮蔽模式：开启后点管身 = 切换该管「遮蔽/取消遮蔽」
  var suppressAutoPick = false;  // pointerdown 已处理过本次「点管身」（多选）→ 抑制随后的合成 click 重复处理
  /* v151（2026-09-28 用户要求）：节点沿管自由拖动 + 桩号实时显示（拖动可精确定位） */
  var nodeDrag = null;        // 节点沿管拖动态 {id, pid, pointerId, sx, sy, moved, atM}
  var nodeDragRaf = 0;        // 拖动提交 rAF 节流句柄
  var nodeDragTip = null;     // 桩号距离跟随标签
  function nodeDragTipShow(cx, cy, id, atM) {
    if (!nodeDragTip) {
      nodeDragTip = document.createElement('div');
      nodeDragTip.id = 'tlNodeDragTip';
      nodeDragTip.style.cssText = 'display:none;position:fixed;z-index:9991;background:#5b21b6;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:2px 8px;border-radius:4px;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      document.body.appendChild(nodeDragTip);
    }
    nodeDragTip.textContent = id + ' · 桩号 ' + Math.max(0, atM).toFixed(1) + ' m';
    nodeDragTip.style.left = (cx + 14) + 'px';
    nodeDragTip.style.top = (cy - 10) + 'px';
    nodeDragTip.style.display = 'block';
  }
  function nodeDragTipHide() { if (nodeDragTip) nodeDragTip.style.display = 'none'; }
  /* [v568] 总管三通（断点）沿主管拖动 —— 与简图 v564 同一口径：只能向下、吸附 1 m、落盘记住。
     ★ 为什么在这里还要做一遍：v564 只做在简图（tlInitDrag 挂在简图 svg 上），工作区没有入口，
       用户在工作区点总管走的是「自动管线整条拖动」（v170 正交锁定），三通根本选不上。
     ★ 位移直接取世界坐标差（米），比简图的「像素→SVG→米」换算更可靠，也不依赖 mps。 */
  var frontNodeDrag = null;   // {mk,sig,off,max,axis,startW,startOff,cur,moved,pointerId,sx,sy}
  var frontNodeTip = null;
  function frontNodeTipShow(cx, cy, off, max) {
    if (!frontNodeTip) {
      frontNodeTip = document.createElement('div');
      frontNodeTip.id = 'tlFrontNodeTip';
      frontNodeTip.style.cssText = 'display:none;position:fixed;z-index:9991;background:#0C447C;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:2px 8px;border-radius:4px;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      document.body.appendChild(frontNodeTip);
    }
    frontNodeTip.textContent = '三通下移 ' + Math.max(0, off).toFixed(0) + ' m（上限 ' + Math.max(0, max).toFixed(0) + ' m）';
    frontNodeTip.style.left = (cx + 14) + 'px';
    frontNodeTip.style.top = (cy - 10) + 'px';
    frontNodeTip.style.display = 'block';
  }
  function frontNodeTipHide() { if (frontNodeTip) frontNodeTip.style.display = 'none'; }
  /* 三通拾取：世界坐标（米）最近断点，超出容差不算命中（避免抢走总管整条拖动） */
  function pickFrontNode(p, tolM) {
    var list = (lastDataRef && lastDataRef.frontNodes) ? lastDataRef.frontNodes : null;
    if (!p || !list || !list.length) return null;
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      var d = Math.hypot(p.x - n.x, p.y - n.y);
      if (best === null || d < best.d) best = { d: d, n: n };
    }
    return (best && best.d <= tolM) ? best.n : null;
  }
  /* [v570] 水源点任意拖动（与简图同口径：绝对坐标、整米吸附、落盘记住）。
     ★ 工作区里水源是克隆底图上的圆点，但命中同样走世界坐标（不依赖 DOM 层级）。 */
  var srcPointDrag = null;
  var srcPointTip = null;
  function srcPointTipShow(cx, cy, txt) {
    if (!srcPointTip) {
      srcPointTip = document.createElement('div');
      srcPointTip.id = 'tlSrcPointTip';
      srcPointTip.style.cssText = 'display:none;position:fixed;z-index:9991;background:#92400e;color:#fff;font:11px/1.6 system-ui,sans-serif;padding:2px 8px;border-radius:4px;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      document.body.appendChild(srcPointTip);
    }
    srcPointTip.textContent = txt;
    srcPointTip.style.left = (cx + 14) + 'px';
    srcPointTip.style.top = (cy - 10) + 'px';
    srcPointTip.style.display = 'block';
  }
  function srcPointTipHide() { if (srcPointTip) srcPointTip.style.display = 'none'; }
  function pickSource(p, tolM) {
    var sp = (lastDataRef && lastDataRef.sourcePos) ? lastDataRef.sourcePos : null;
    if (!p || !sp) return null;
    return (Math.hypot(p.x - sp.x, p.y - sp.y) <= tolM) ? sp : null;
  }
  var fitDrag = null;         // 配件沿管拖动态 {id, pointerId, atM}（阶段2b）
  var fitDragRaf = 0;         // 拖动提交 rAF 节流句柄
  var pipeDrag = null;        // 整条拖动手工管线（2026-09-16）{id, pointerId, last, acc, moved}
  var pipeDragRaf = 0;        // 拖动提交 rAF 节流句柄
  var autoDrag = null;        // 整条拖动自动管线（2026-09-16）{pid, pointerId, last, acc, moved, sx, sy}
  var autoDragRaf = 0;        // 拖动提交 rAF 节流句柄
  var lastDataRef = null;
  var cutDrag = null;         // v98d 拖「组边界线」态 {axis,index,lane,step,pointerId}（模块级：渲染覆盖层要读）
  var cutStepFellBack = false; /* v98h：阶梯路径不可用时回退旧行为的标记（结算时补一次面板刷新） */
  var cutDragRaf = 0;         // 拖动提交 rAF 节流句柄
  var mode = null;            // null | 'main' | 'branch' —— 插入模式
  var fitMode = null;         // null | 'valve' | 'tee' | 'elbow' —— 配件插入模式（2026-09-18 第七十轮）
  /* 划线模式（新增）：进入后在工作区节点圆点(N-##)上按下→拖到另一节点松手→生成连接线（自动吸附节点）；
     不区分主管/支管/总管（连线 pid:null 平面直连 或 同管沿管）；松手后自动弹管径面板选 Ø；
     复用 RyTlNodes.setLinkStart/completeLink/openLinkPanel，数据/渲染/工程量全复用，不进水力。 */
  var lineMode = false;
  var lineDrag = null;        // { fromId, pointerId, moved, sx, sy, fromScreen:{x,y} }
  var lineRubber = null;      // 拖动中的橡皮筋线段（屏幕坐标 SVG <line>）
  var lineRubberSvg = null;
  var orthoLock = false;      // 横竖锁定（2026-09-16）：画线新点约束与上一点水平/垂直
  var draft = null;           // {kind, pts:[{x,y}(米)]} —— 进行中的折线
  var view = { z: 1, x: 0, y: 0 };
  var viewState = null;       // {k,ox,oy,w,h,model,snapPts} —— render 记录，供命中测试
  var api = {};               // 导出对象（回调必须挂这里，页面注入才生效）

  /* ---------- 基础几何 ---------- */
  function boundsOf(poly) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    (poly || []).forEach(function (p) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    });
    if (!isFinite(minX)) return null;
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, w: maxX - minX, h: maxY - minY };
  }
  function polylineLen(pts) {
    var L = 0;
    for (var i = 0; i + 1 < pts.length; i++) L += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    return L;
  }
  function closestOnSeg(p, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, c = dx * dx + dy * dy;
    if (c === 0) return { x: a.x, y: a.y };
    var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / c;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return { x: a.x + dx * t, y: a.y + dy * t };
  }

  /* ---------- 吸附点收集（数据坐标，米）----------
   * 候选 = 总管/主管/支管折线端点 + 阀门圆心 + 水源 + 地块顶点 + 手工管线端点 */
  function collectSnapPts(data) {
    var pts = [];
    function add(p) { if (p && isFinite(p.x) && isFinite(p.y)) pts.push({ x: p.x, y: p.y }); }
    function ends(line) { if (line && line.length >= 2) { add(line[0]); add(line[line.length - 1]); } }
    ends(data.frontPipe);
    (data.mainPipes || []).forEach(ends);
    (data.branchPipes || []).forEach(ends);
    (data.valves || []).forEach(function (v) { add(v); });
    add(data.sourcePos);
    (data.poly || []).forEach(add);
    EP.list().forEach(function (m) { ends(m.pts); });   // 共享数据层手工管线端点也吸附（2026-09-15）
    /* 自动管线改长后的有效端点也吸附（阶段2） */
    Object.keys(AE.lensMap()).forEach(function (pid) { var e = AE.effPts(pid, data); if (e) ends(e); });
    /* 图面配件（三通/阀门 A-F##，阶段2c）：沿有效几何定位，画新管线自动吸附 */
    (AE.fitsList() || []).forEach(function (f) { var p = AE.pointAt(f.pid, data, f.atM); if (p) add(p); });
    /* 手工配件锚点（MP-F## 三通/弯头，2026-09-16）：画线自动吸附到配件 */
    (EP.fitsList ? EP.fitsList() : []).forEach(function (f) { var p = EP.fitPos(f.id); if (p) add(p); });
    /* 三通锚点（2026-09-17 指令 C）：吸附到自动/手工三通，使手绘管端点精确落在三通上 →
       三通旋转时该管被认作连接管并跟随旋转。 */
    /* 去重（0.05m 内视为同一点） */
    var out = [];
    pts.forEach(function (p) {
      var dup = out.some(function (q) { return Math.hypot(q.x - p.x, q.y - p.y) < 0.05; });
      if (!dup) out.push(p);
    });
    return out;
  }

  /* pickSnap：在 tol（米）内找最近吸附点，命中返回吸附点，否则返回原点 */
  function pickSnap(p, snapPts, tol) {
    var best = null, bd = tol;
    for (var i = 0; i < snapPts.length; i++) {
      var d = Math.hypot(snapPts[i].x - p.x, snapPts[i].y - p.y);
      if (d <= tol && d < bd) { bd = d; best = snapPts[i]; }
    }
    return best || { x: p.x, y: p.y };
  }

  /* ---------- SVG 构建 ---------- */
  function fmt(v) { return Math.round(v * 100) / 100; }
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- 三级简图底图接管（2026-09-15 用户要求）----------
   * 工作区底图 = 「三级简图」成图内容（包括滴灌带）。
   * 克隆后将 #tlPlotGroup 拖动 translate 清零，并给 id 加前缀 tlWsPipe_，
   * 同步 url(# 引用，避免与管线视图同 id 冲突。
   * 坐标对齐：viewState 改用 window.tlPlanView（简图 s/ox/oy/minX/minY），
   * ts 公式 svg=(data−minX)*s+ox → T(p)=(p+OX)*s 的 OX 合并 = ox简图/s − minX
   * （2026-09-15 阶段2 修正单位折算；命中/吸附/手工层/预览数学全部随之对齐）。
   * 简图未生成或 Node 无 DOM → 返回 null，走原有自绘路径（单测兼容）。 */
  function pipeBaseSVG() {
    if (typeof document === 'undefined') return null;
    var pv = global.tlPlanView;
    var src = document.querySelector('#tlDiagramContent svg');
    if (!src || !pv || !isFinite(pv.s) || !isFinite(pv.minX)) return null;
    try {
      var clone = src.cloneNode(true);
      /* [M14] 工作区自己会按 RyTlNodes 实时渲染节点与连线；简图克隆里的同源图层必须剥离，
         否则同一 N-xx 会在底图和工作区覆盖层各画一次，出现双影。 */
      var clonedNodeLayers = clone.querySelectorAll('[data-tlnode-layer],[data-tlnodelink-layer]');
      for (var cni = 0; cni < clonedNodeLayers.length; cni++) {
        if (clonedNodeLayers[cni].parentNode) clonedNodeLayers[cni].parentNode.removeChild(clonedNodeLayers[cni]);
      }
      /* 滴灌带与主管须同图可见；稍加深示意线，便于在分区底色上辨识方向。 */
      var drips = clone.querySelectorAll('path[data-tltape="1"]');
      for (var i = 0; i < drips.length; i++) drips[i].setAttribute('stroke', '#0e7490');
      /* 最不利路径标注（第四十七轮）：简图那份标注只留在简图；工作区由 renderPipeBaseSVG 按**当前
         有效几何**（AE.effPts）重画 —— 先剥掉克隆来的旧标注，避免重复、也避免与改长后的几何不符。 */
      var wg = clone.querySelectorAll('[data-tlworst]');
      for (var wi = 0; wi < wg.length; wi++) wg[wi].parentNode.removeChild(wg[wi]);
      /* v98d：手动分组的组边界线改由工作区覆盖层 #tlWsZoneCuts 重画（要可拖动、拖动中实时跟随），
         克隆底图里那份剥掉，避免与覆盖层重影。 */
      var mgClone = clone.querySelectorAll('line[data-cutaxis]');
      for (var mgi = 0; mgi < mgClone.length; mgi++) mgClone[mgi].parentNode.removeChild(mgClone[mgi]);
      /* v100：联合分区「合并后即一个独立分区」——把同组内部的分区线/格边框/小分区标注抹掉，
         只留组底色 + 覆盖层重画的组边界 + 一条组级面积标注。无手动分组 ⇒ 本函数直接返回。 */
      try { tlMergeCloneZones(clone); } catch (e) { }
      /* 2026-09-16：页眉信息/底部参数/图例三组在工作区改由固定 HTML 覆盖层呈现（不随缩放平移），
         克隆底图剥离；标题/图框恢复于简图源头（2026-09-16），工作区同样剥离（做图区不显示）。
         2026-10-20：tlNorthGroup（指北针）同属图框装饰，做图区不显示，一并剥离。
         [v1012 2026-11-08] tlAxisHintGroup（橙色「布管方向」提示）：此前是裸 <text>、无 id，
         剥离时漏掉 ⇒ 工作区里它随图纸缩放/平移。现由固定覆盖层 #tlWsOvLengths 同源显示，
         这里必须一并剥离，否则固定块与 SVG 内那份会叠字。 */
      ['tlHeaderGroup', 'tlParamsGroup', 'tlLegendGroup', 'tlTitleGroup', 'tlFrameGroup', 'tlNorthGroup', 'tlAxisHintGroup'].forEach(function (gid) {
        var g = clone.querySelector('#' + gid);
        if (g && g.parentNode) g.parentNode.removeChild(g);
      });
      var pg = clone.querySelector('#tlPlotGroup');
      if (pg) {
        pg.removeAttribute('transform');
        /* The first two direct paths are the parcel fill and outline. Keep their
           geometry for export, but let the shared partition canvas own the base. */
        Array.prototype.filter.call(pg.children,function(n){return n.tagName.toLowerCase()==='path';}).slice(0,2)
          .forEach(function(n){n.setAttribute('data-ry-partition-base','1');});
      }
      /* 阶段2：已改长的自动管线在克隆底图中隐藏原 path —— 有效几何由 tlWsAuto 覆盖层重画 */
      var lensMap = AE.lensMap();
      Object.keys(lensMap).forEach(function (pid) {
        var p = clone.querySelector('[data-tlpipe="' + pid + '"]');
        if (p) p.setAttribute('visibility', 'hidden');
      });
      /* v164：被遮蔽的管线在克隆底图同样隐藏原 path，灰虚线由 tlWsAuto 覆盖层按有效几何重画 ——
         否则宿主简图样式未及时对齐时（如重新生成简图后），工作区会把被遮蔽管照原色实线画出 */
      var hidMapC = AE.hiddenMap ? AE.hiddenMap() : {};
      Object.keys(hidMapC).forEach(function (pid) {
        if (!hidMapC[pid]) return;
        var p2 = clone.querySelector('[data-tlpipe="' + pid + '"]');
        if (p2) p2.setAttribute('visibility', 'hidden');
      });
      /* v165：总管（分段 path 与整管引用 path）一律隐藏，改由覆盖层 tlWsAuto 按「主管接入点分段」
         重画 —— 否则半遮蔽时底图那条整管实线会透过灰虚线显示、看起来「没遮住」。
         ⚠ 只设 visibility，整管引用 path 仍留在 DOM：RyTlPathMeasure.frontPathEl() 与
         getTotalLength() 依赖它换算分段弧长，删掉会让总管分段选择整条失效。 */
      var fNodes = clone.querySelectorAll('[data-tlpipe="front"],[data-tlpipe-seg]');
      /* v173（2026-10-01 用户要求「箭头指向的蓝色方块外面的白框还有蓝色的支管，都应该在
         黑色的总管上面，现在图层的顺序不对」）：在**第一个总管节点之前**插一个注释标记
         <!--tlFrontSlot-->。简图里总管画在主管/支管之前（tlAutoGenerate 顺序：总管 →
         接入段 → 主管 → 支管 → 滴灌带），所以这个标记就是总管的**原 z 位置**；
         renderPipeBaseSVG 把重画的分段插回标记处，工作区叠序与简图逐层一致。
         ⚠ 注释必须保留（innerHTML 序列化保留注释）—— 改注释即丢图层契约。 */
      if (fNodes.length && fNodes[0].parentNode) {
        fNodes[0].parentNode.insertBefore(document.createComment('tlFrontSlot'), fNodes[0]);
      }
      for (var fk = 0; fk < fNodes.length; fk++) fNodes[fk].setAttribute('visibility', 'hidden');
      /* [M13 2026-11-13 主线任务「自动管线单一可见绘制层与节点维护位置」]
         二级平面画布 = 自动管线线体唯一可见绘制层。克隆底图里的主管/支管 path
         透明化（stroke=rgba(0,0,0,0)，保留 d 与 data-tlpipe 属性 —— 结构/导出不受影响；
         工作区拾取走 AE.effPts 几何命中，不依赖线体可见）。阀门圆 + 连接管由简图打
         data-tlvalve 包裹标记，此处整组 opacity=0 —— 阀门只由二级画布 ryValveCanvas
         显示一份。滴灌带（二级不画）与总管/段总管（手绘体系）保留可见。 */
      var m13Pipes = clone.querySelectorAll('path[data-tlpipe^="main-"],path[data-tlpipe^="branch-"]');
      for (var m13i = 0; m13i < m13Pipes.length; m13i++) m13Pipes[m13i].setAttribute('stroke', 'rgba(0,0,0,0)');
      var m13Valves = clone.querySelectorAll('[data-tlvalve="1"]');
      for (var m13v = 0; m13v < m13Valves.length; m13v++) m13Valves[m13v].setAttribute('opacity', '0');
      /* [v1130 2026-12-05 用户反馈「箭头指向的位置显示不对，应该是阀门，怎么是小方块呢…主管跟支管连接的位置是阀门才对」]
         三通/弯头方块（data-junction-tee / data-junction-elbow-mark）此前留在标记之外保持可见，
         但叠层在二级画布之上 —— 方块与画布阀门重叠时压住阀门（用户看到方块而非阀门）。
         阀门本身就是主管×支管连接的标识，工作区不再显示方块；三级简图（图纸输出）不受影响，
         那里顺序本就是方块先、阀门后（v1127 已锁）。 */
      var m13Tees = clone.querySelectorAll('[data-junction-tee],[data-junction-elbow-mark]');
      for (var m13t = 0; m13t < m13Tees.length; m13t++) m13Tees[m13t].setAttribute('opacity', '0');
      var ids = clone.querySelectorAll('[id]');
      for (var j = 0; j < ids.length; j++) ids[j].setAttribute('id', 'tlWsPipe_' + ids[j].getAttribute('id'));
      var html = clone.innerHTML
        .split('url(#').join('url(#tlWsPipe_')
        .split('href="#').join('href="#tlWsPipe_');
      var vb = (src.getAttribute('viewBox') || '0 0 1190 900').split(/[\s,]+/).map(Number);
      return { inner: html, w: vb[2] || 1190, h: vb[3] || 900, pv: pv };
    } catch (e) { return null; }
  }

  /* ===== v98h 阶梯分区：取某行/某列的实际割缝位置（2026-09-21）=====
     z.cutOffX / z.cutOffY 是稀疏覆盖表（'行,线号' → 米），缺省回退共享基础网格 xPos/yPos
     ⇒ 无覆盖时与旧行为逐位一致。⚠ 凡读「某行的竖线 / 某列的横线」都要走这里，
     直接读 xPos/yPos 会拿到本行已被拖开之前的位置，画出来的线会和拖过的位置不一致。 */
  function tlZx(z, ri, ci) {
    var o = z && z.cutOffX, v = o ? o[ri + ',' + ci] : null;
    return (v != null && isFinite(v)) ? v : z.xPos[ci];
  }
  function tlZy(z, ci, ri) {
    var o = z && z.cutOffY, v = o ? o[ci + ',' + ri] : null;
    return (v != null && isFinite(v)) ? v : z.yPos[ri];
  }
  /* 分区坐标存于网格局部平面；地块轮廓、管线和拾取点仍使用固定世界坐标。 */
  function tlGridToWorld(z, p) {
    var f=z&&z.frame;if(!f||!f.origin||!f.center)return{x:p.x,y:p.y};
    var a=(Number(f.angle)||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),cx=f.center.x,cy=f.center.y;
    var sx=Number(f.scaleX)||1,sy=Number(f.scaleY)||1,dx=p.x-cx,dy=p.y-cy;
    return{x:f.origin.x+(cx+dx*c-dy*s)/sx,y:f.origin.y+(cy+dx*s+dy*c)/sy};
  }
  function tlWorldToGrid(z, p) {
    var f=z&&z.frame;if(!f||!f.origin||!f.center)return{x:p.x,y:p.y};
    var a=(Number(f.angle)||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),cx=f.center.x,cy=f.center.y;
    var sx=Number(f.scaleX)||1,sy=Number(f.scaleY)||1,dx=(p.x-f.origin.x)*sx-cx,dy=(p.y-f.origin.y)*sy-cy;
    return{x:cx+dx*c+dy*s,y:cy-dx*s+dy*c};
  }
  function tlGridToScreen(T,z,p){return T(tlGridToWorld(z,p));}
  /* 行 r 上「列 cA 与列 cB 之间的公共 y 边带」——阶梯后相邻列的行边界可能错开，取交集才是那条公共边。
     无覆盖时 = [yPos[r], yPos[r+1]]（逐位相同）。 */
  function tlZyb(z, r, cA, cB) {
    var a = tlZy(z, cA, r), b2 = tlZy(z, cA, r + 1), c = tlZy(z, cB, r), d = tlZy(z, cB, r + 1);
    var lo = Math.max(a, c), hi = Math.min(b2, d);
    if (!(hi > lo)) { lo = a; hi = b2; }
    return [lo, hi];
  }
  /* 列 c 上「行 rA 与行 rB 之间的公共 x 边带」 */
  function tlZxb(z, c, rA, rB) {
    var a = tlZx(z, rA, c), b2 = tlZx(z, rA, c + 1), c1 = tlZx(z, rB, c), d = tlZx(z, rB, c + 1);
    var lo = Math.max(a, c1), hi = Math.min(b2, d);
    if (!(hi > lo)) { lo = a; hi = b2; }
    return [lo, hi];
  }
  /* ===== v100/v106 联合分区合并：管向判定 + 分界线拖动口径 =====
     v100（2026-09-21）：「联合分区手动合并之后变成新的分区，只能调整**垂直于管道**的联合灌溉区分界线」。
     v106（2026-09-22 口径更新）：平行于主管的分界线也要能拖，且是**整条线一起移动**（不是分段挪）；
       两轴的区别只剩「怎么拖」—— 垂直轴=阶梯分段（tlGbStepAxis），平行轴=整条平移（cutDragTo）。
     · 管向判定：把主管/支管**逐段**按「更长的那一个分量」投票（水平段计 dx、竖直段计 dy），
       全图总长比大小 ⇒ 主导管向 'h'（水平管）/ 'v'（竖向管）；无管道信息 ⇒ ''。
     · 垂直关系：竖分界线（axis='x'）⊥ 水平管；横分界线（axis='y'）⊥ 竖向管。
     · 渲染（manualGbLines.seg）与命中测试（tlHitGroupBoundary）**共用 tlGbDraggable**，
       否则会出现「画成灰色不可拖、实际还能拖」的两处不一致。
     · 无管道信息（未生成图面 / 单测桩数据）⇒ 不限制，全部可拖（向后兼容）。 */
  function tlPipeAxisBits(data) {
    var d = (data !== undefined && data !== null) ? data : lastDataRef;
    var out = { h: 0, v: 0 };
    if (!d) return out;
    var lines = [];
    if (d.mainPipes) lines = lines.concat(d.mainPipes);
    if (d.branchPipes) lines = lines.concat(d.branchPipes);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (!l || l.length < 2) continue;
      var a = l[0], b = l[l.length - 1];
      if (!a || !b || !isFinite(a.x) || !isFinite(b.x) || !isFinite(a.y) || !isFinite(b.y)) continue;
      var dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
      if (dx >= dy) out.h += dx; else out.v += dy;
    }
    return out;
  }
  function tlPipeAxis(data) {
    var t = tlPipeAxisBits(data);
    if (!(t.h > 0) && !(t.v > 0)) return '';
    return (t.h >= t.v) ? 'h' : 'v';
  }
  /* 该轴的分界线能不能拖 —— v106（2026-09-22 用户口径）：两轴都可拖。
     v100 的「平行于管道 ⇒ 锁定」作废：用户要求平行主管的分界线也能拖，且是整条线一起动。
     轴的区别只剩「怎么拖」：垂直轴走 v98h 阶梯（tlGbStepAxis），平行轴走整条（cutDragTo 共享网格）。 */
  function tlGbDraggable(axis, data) {
    return true;
  }
  /* v106：该轴走「阶梯分段拖」（v98h，拖哪段动哪段）还是「整条线拖」（写共享网格，整条平移）——
     垂直于管道的轴可分段；平行于主管的轴必须整条一起动（2026-09-22 用户口径）；
     无管道信息（未生成图面 / 单测桩数据）⇒ 沿用阶梯（向后兼容）。 */
  function tlGbStepAxis(axis, data) {
    var pa = tlPipeAxis(data);
    if (!pa) return true;
    return (axis === 'x') ? (pa === 'h') : (pa === 'v');
  }
  /* ===== v101 覆盖层裁剪：把「组边界线」罩在地块多边形里（2026-09-22 用户口径）=====
     用户原话：「超出地块的线能不显示吗？」—— 简图自带的 tlPlotClip 只罩住**它自己**那层分区线，
     而工作区把组边界线画在克隆底图**之外**（#tlWsZoneCuts），于是凹边/斜边地块上会有一条条黑线
     伸出地块轮廓（实测本场景伸出 70m）。这里按 data.poly 现算一条同源裁剪路径。
     ⚠ 多边形无效（<3 点，如单测桩数据）⇒ 返回 ''，调用方退回**不裁剪**：
       宁可看见出界的线，也不要因为空 clipPath 把整层边界线裁没。 */
  function tlPlotPathD(data, T) {
    var poly = (data && data.poly) || [];
    if (poly.length < 3 || typeof T !== 'function') return '';
    var d = '';
    for (var i = 0; i < poly.length; i++) {
      var q = T(poly[i]);
      if (!q || !isFinite(q.x) || !isFinite(q.y)) return '';
      d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y) + ' ';
    }
    return d + 'Z';
  }
  /* 覆盖层的裁剪属性（PAGE 侧只认这一个开关，注入体检改这里） */
  function tlPlotClipAttr(data) {
    var poly = (data && data.poly) || [];
    return (poly.length >= 3) ? ' clip-path="url(#tlWsClipPlot)"' : '';
  }
  /* v98d：手动分组的「组边界线」<line> 串 —— 相邻两区分属不同组（未分组 = -1）的那条分区线。
     带 data-cutaxis / data-cutindex，可像二级的分区线那样拖动；T = 世界坐标→画布坐标。 */
  function manualGbLines(T, data) {
    var d = data || lastDataRef;
    if (!d || !d.zones) return '';
    var mg = (typeof window !== 'undefined') ? window.tlManualGroups : null;
    if (!mg || !mg.length) return '';
    var z = d.zones, zcN = z.cols || (z.xPos.length - 1), zrN = z.rows || (z.yPos.length - 1);
    function gridT(p){return tlGridToScreen(T,z,p);}
    function grp(zi) { for (var g = 0; g < mg.length; g++) { if (mg[g] && mg[g].indexOf(zi) >= 0) return g; } return -1; }
    function seg(ax, ix, lane, x1, y1, x2, y2) {
      /* v106：两轴都可拖（v100 的「平行轴锁定」作废）。锁定态渲染分支保留但不再触发
         —— 以后若要按条件锁某轴，样式与 data-cutlock 选择器都还在，不必重写。 */
      var canDrag = tlGbDraggable(ax, d);
      /* v98h：命中高亮要同时看「哪条线」与「哪一段」（行/列），否则拖上段会把下段也点亮 */
      var hit = canDrag && cutDrag && cutDrag.axis === ax && cutDrag.index === ix && (cutDrag.lane == null || lane == null || cutDrag.lane === lane);
      return '<line x1="' + fmt(x1) + '" y1="' + fmt(y1) + '" x2="' + fmt(x2) + '" y2="' + fmt(y2) + '"'
        + ' stroke="' + (hit ? '#0ea5e9' : (canDrag ? '#1f2937' : '#94a3b8')) + '"'
        + ' stroke-width="' + (hit ? 4 : (canDrag ? 3 : 2)) + '"'
        + ' opacity="' + (canDrag ? '0.92' : '0.85') + '"' + (canDrag ? '' : ' stroke-dasharray="8,4"') + ' stroke-linecap="round"'
        + ' data-mgb="1" data-cutaxis="' + ax + '" data-cutindex="' + ix + '" data-cutlane="' + lane + '"'
        + (canDrag ? '' : ' data-cutlock="1"')
        + ' style="cursor:' + (canDrag ? (ax === 'x' ? 'ew-resize' : 'ns-resize') : 'not-allowed') + '"/>';
    }
    var out = '';
    for (var cx = 1; cx < zcN; cx++) {
      for (var ri = 0; ri < zrN; ri++) {
        if (grp(ri * zcN + cx - 1) === grp(ri * zcN + cx)) continue;
        var yb = tlZyb(z, ri, cx - 1, cx);
        var a = gridT({ x: tlZx(z, ri, cx), y: yb[0] }), b2 = gridT({ x: tlZx(z, ri, cx), y: yb[1] });
        out += seg('x', cx, ri, a.x, a.y, b2.x, b2.y);
      }
    }
    for (var cy = 1; cy < zrN; cy++) {
      for (var ci = 0; ci < zcN; ci++) {
        if (grp((cy - 1) * zcN + ci) === grp(cy * zcN + ci)) continue;
        var xb = tlZxb(z, ci, cy - 1, cy);
        var c = gridT({ x: xb[0], y: tlZy(z, ci, cy) }), e2 = gridT({ x: xb[1], y: tlZy(z, ci, cy) });
        out += seg('y', cy, ci, c.x, c.y, e2.x, e2.y);
      }
    }
    return out;
  }
  /* v98d：命中「组边界线」→ {axis,index}。仅手动分组时有效；tolWorld 为世界坐标容差。 */
  function tlHitGroupBoundary(worldPt, tolWorld) {
    if (!worldPt || !lastDataRef || !lastDataRef.zones) return null;
    var mg = (typeof window !== 'undefined') ? window.tlManualGroups : null;
    if (!mg || !mg.length) return null;
    var z = lastDataRef.zones;
    worldPt=tlWorldToGrid(z,worldPt);
    var zcN = z.cols || (z.xPos.length - 1), zrN = z.rows || (z.yPos.length - 1);
    function grp(zi) { for (var g = 0; g < mg.length; g++) { if (mg[g] && mg[g].indexOf(zi) >= 0) return g; } return -1; }
    var frameScale=z.frame?Math.max(Number(z.frame.scaleX)||1,Number(z.frame.scaleY)||1):1;
    var best = null, bd = tolWorld*frameScale;
    /* v106：两轴都参与命中 —— 判据仍走与 manualGbLines 的 seg() 同一个 tlGbDraggable（恒可拖），
       保持「画得出就拖得动」的一致性。 */
    var okAxisX = tlGbDraggable('x', lastDataRef);
    var okAxisY = tlGbDraggable('y', lastDataRef);
    /* v98h：命中判定必须与 manualGbLines 的**分段**几何逐段一致 —— 逐行比较本行的竖线位置，
       并回传 lane（axis='x' 时是行号），拖动时才知道该改哪一段。 */
    if (okAxisX) {
    for (var cx = 1; cx < zcN; cx++) {
      for (var ri = 0; ri < zrN; ri++) {
        if (grp(ri * zcN + cx - 1) === grp(ri * zcN + cx)) continue;
        var ybH = tlZyb(z, ri, cx - 1, cx);
        if (worldPt.y < ybH[0] - tolWorld || worldPt.y > ybH[1] + tolWorld) continue;
        var dx = Math.abs(worldPt.x - tlZx(z, ri, cx));
        if (dx < bd) { bd = dx; best = { axis: 'x', index: cx, lane: ri }; }
      }
    }
    }
    if (okAxisY) {
    for (var cy = 1; cy < zrN; cy++) {
      for (var ci = 0; ci < zcN; ci++) {
        if (grp((cy - 1) * zcN + ci) === grp(cy * zcN + ci)) continue;
        var xbH = tlZxb(z, ci, cy - 1, cy);
        if (worldPt.x < xbH[0] - tolWorld || worldPt.x > xbH[1] + tolWorld) continue;
        var dy = Math.abs(worldPt.y - tlZy(z, ci, cy));
        if (dy < bd) { bd = dy; best = { axis: 'y', index: cy, lane: ci }; }
      }
    }
    }
    return best;
  }
  /* ===== v106（2026-09-22 用户口径）：合并后未分组区之间的地块分割线要照常显示 =====
     用户原话：「未选择的区域都是浅蓝色——浅蓝色没问题，但地块之间的分割线还是要显示出来，更直观」。
     背景：v100 把克隆底图里简图那层细虚线分区线**整层**撤掉了（tlMergeCloneZones ①），组内确实
     不该有，但未分组（浅蓝）区之间的也被一并撤掉 ⇒ 一片蓝看不出格子。这里在覆盖层补画：
     只画「两侧都是未分组」的网格段（与 manualGbLines 同一套 tlZyb/tlZxb 带状几何）；
     组内不画；未分组 ↔ 组之间由 manualGbLines 的组边界线负责。
     带 data-ugb 标记；不带 data-cutaxis ⇒ 不混入组边界线的命中/计数选择器；不可拖。 */
  function ungroupedGbLines(T, data) {
    var d = data || lastDataRef;
    if (!d || !d.zones) return '';
    var mg = (typeof window !== 'undefined') ? window.tlManualGroups : null;
    if (!mg || !mg.length) return '';   /* 无手动分组时简图自带的分区线还在，不重复画 */
    var z = d.zones, zcN = z.cols || (z.xPos.length - 1), zrN = z.rows || (z.yPos.length - 1);
    function gridT(p){return tlGridToScreen(T,z,p);}
    function grp(zi) { for (var g = 0; g < mg.length; g++) { if (mg[g] && mg[g].indexOf(zi) >= 0) return g; } return -1; }
    var out = '';
    for (var cx = 1; cx < zcN; cx++) {
      for (var ri = 0; ri < zrN; ri++) {
        if (grp(ri * zcN + cx - 1) >= 0 || grp(ri * zcN + cx) >= 0) continue;
        var ybU = tlZyb(z, ri, cx - 1, cx);
        var aU = gridT({ x: tlZx(z, ri, cx), y: ybU[0] }), bU = gridT({ x: tlZx(z, ri, cx), y: ybU[1] });
        out += '<line x1="' + fmt(aU.x) + '" y1="' + fmt(aU.y) + '" x2="' + fmt(bU.x) + '" y2="' + fmt(bU.y) + '" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.85" data-ugb="1"/>';
      }
    }
    for (var cy = 1; cy < zrN; cy++) {
      for (var ci = 0; ci < zcN; ci++) {
        if (grp((cy - 1) * zcN + ci) >= 0 || grp(cy * zcN + ci) >= 0) continue;
        var xbU = tlZxb(z, ci, cy - 1, cy);
        var cU = gridT({ x: xbU[0], y: tlZy(z, ci, cy) }), eU = gridT({ x: xbU[1], y: tlZy(z, ci, cy) });
        out += '<line x1="' + fmt(cU.x) + '" y1="' + fmt(cU.y) + '" x2="' + fmt(eU.x) + '" y2="' + fmt(eU.y) + '" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="5,4" opacity="0.85" data-ugb="1"/>';
      }
    }
    return out;
  }
  /* ===== v100 联合分区合并显示 =====
     用户口径：「合并之后原来的小分区就不显示了，就显示新的联合灌溉分区」「直接显示联合分区的面积」。
     只在本模块这一层做「并区」呈现，**不动 index.html 的简图生成逻辑**（简图/打印/eq 基线不受影响）：
       · 克隆底图里简图那层「分区线」（细虚线整层）撤掉 —— 联合分区边界由覆盖层 #tlWsZoneCuts 重画；
       · 组内小分区的格边框（rect 的 stroke）去掉 ⇒ 同组连成一片，看不出内部分格；
       · 组内小分区的标注只保留一处位置，改写成「M2 · 区 3/4」+「32.4 亩」并移到该组面积重心；
       · 未分组的区保持原样（各自独立成区，标注照旧）。
     面积口径与右侧面板 / 水泵流量同源：ryZoneAreaGroups(cuts, poly, N).cells 按组分求和。
     ⚠ 只在 window.tlManualGroups 非空时生效 ⇒ 无手动分组时克隆底图一字节不动（旧行为逐字保留）。 */
  function tlManualGroupsRef() {
    if (typeof window === 'undefined' || !window.tlManualGroups) return null;
    var mg = window.tlManualGroups;
    return (mg.length) ? mg : null;
  }
  function tlManualGroupIndex(zi, mg) {
    for (var g = 0; g < mg.length; g++) { if (mg[g] && mg[g].indexOf(zi) >= 0) return g; }
    return -1;
  }
  /* v101：组内小分区标注的「附属小字」判据（标准区大格标注是三条独立 <text>：
       「3区」/「200×90m」/「27.0亩」；非标区是「3区」+「实际 1.8 亩」）。
     合并成一个联合分区后，这些属于原小分区的尺寸/亩数必须一并消失 —— 只撤「N区」那一条，
     地块上会孤零零留着尺寸与亩数（用户 2026-09-22 截图里的残留小字）。 */
  function tlIsUnionSubLabel(t) {
    var s = String(t || '').replace(/^\s+/, '').replace(/\s+$/, '');
    if (!s) return false;
    return /^\d+(?:\.\d+)?×\d+(?:\.\d+)?m$/.test(s) || /^实际[\s0-9.]*亩$/.test(s) || /^\d+(?:\.\d+)?亩$/.test(s);
  }
  /* 从简图分区标注文字里取回「区索引」（0 基）：'3区' / 'G1·4区' / '单·5区' / 'G1·4区 200×90m 27.0亩'
     都认；认不出返回 -1（图例、'水源/水泵'、'最远 8 区 · 527.8 m' 一律不认）。 */
  function tlZoneLabelZi(txt) {
    var m = /^(?:(\d+)|G\d+·(\d+)|单·(\d+))区/.exec(String(txt || '').replace(/^\s+/, ''));
    if (!m) return -1;
    var n = parseInt(m[1] || m[2] || m[3], 10);
    return (isFinite(n) && n >= 1) ? n - 1 : -1;
  }
  /* 逐格实际裁剪面积（m²）；无多边形/无网格/工具函数缺失 ⇒ null（此时标注里不显示亩数） */
  function tlGroupAreaM2(data) {
    var d = (data !== undefined && data !== null) ? data : lastDataRef;
    if (!d || !d.zones) return null;
    var z = d.zones, poly = d.poly;
    if (!poly || poly.length < 3) return null;
    if (typeof global.ryZoneAreaGroups !== 'function') return null;
    try {
      var areaPoly=z.frame?poly.map(function(p){return tlWorldToGrid(z,p);}):poly;
      var r = global.ryZoneAreaGroups(z, areaPoly, (z.cols || 1) * (z.rows || 1));
      return (r && r.ok && r.cells && r.cells.length) ? r.cells : null;
    } catch (e) { return null; }
  }
  function tlGroupMu(cells, mg, g) {
    if (!cells || !mg || !mg[g]) return '';
    var s = 0;
    for (var i = 0; i < mg[g].length; i++) s += (cells[mg[g][i]] || 0);
    return (s / 666.67).toFixed(1);
  }
  /* 组级标注两行文字（命名与右侧「联合灌溉分组」面板一致：M{组号} · 区 a/b） */
  function tlUnionLabelLines(mg, g, cells) {
    var zs = (mg[g] || []).map(function (z) { return z + 1; });
    return { name: 'M' + (g + 1) + ' · 区 ' + zs.join('/'), mu: tlGroupMu(cells, mg, g) };
  }
  /* 组标注落点（画布坐标，克隆底图路径）：按实际裁剪面积加权的重心 ⇒ L 形/不连续组也不跑出区外；
     面积算不出时退回「各格 bbox 中心」。cellRect = { zi: <rect 元素> }（克隆底图里的分区格）。 */
  function tlUnionLabelPoint(zones, cellRect, cells) {
    var sx = 0, sy = 0, sw = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, n = 0;
    for (var i = 0; i < (zones || []).length; i++) {
      var r = cellRect[zones[i]];
      if (!r || typeof r.getAttribute !== 'function') continue;
      var x,y,w,h;
      if(r.hasAttribute('points')){
        var ps=(r.getAttribute('points')||'').trim().split(/\s+/).map(function(pair){return pair.split(',').map(Number);}).filter(function(p){return p.length===2&&isFinite(p[0])&&isFinite(p[1]);});
        if(ps.length<3)continue;
        var xs=ps.map(function(p){return p[0];}),ys=ps.map(function(p){return p[1];});
        x=Math.min.apply(null,xs);y=Math.min.apply(null,ys);w=Math.max.apply(null,xs)-x;h=Math.max.apply(null,ys)-y;
      }else{
        x=parseFloat(r.getAttribute('x'));y=parseFloat(r.getAttribute('y'));
        w=parseFloat(r.getAttribute('width'));h=parseFloat(r.getAttribute('height'));
      }
      if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) continue;
      var a = (cells && isFinite(cells[zones[i]]) && cells[zones[i]] > 0) ? cells[zones[i]] : (w * h);
      sx += (x + w / 2) * a; sy += (y + h / 2) * a; sw += a;
      if (x < minX) minX = x; if (y < minY) minY = y;
      if (x + w > maxX) maxX = x + w; if (y + h > maxY) maxY = y + h;
      n++;
    }
    if (!n) return null;
    if (sw > 0) return { x: sx / sw, y: sy / sw };
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  /* 组标注落点（世界坐标，回退自绘路径）：同口径，直接用 z.xPos / z.yPos 的格矩形 */
  function tlUnionLabelWorld(zones, z, zcN, zrN, cells) {
    var sx = 0, sy = 0, sw = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, n = 0;
    for (var i = 0; i < (zones || []).length; i++) {
      var zi = zones[i], ri = Math.floor(zi / zcN), ci = zi % zcN;
      if (!(ri >= 0 && ri < zrN && ci >= 0 && ci < zcN)) continue;
      var x0 = z.xPos[ci], x1 = z.xPos[ci + 1], y0 = z.yPos[ri], y1 = z.yPos[ri + 1];
      if (!isFinite(x0) || !isFinite(x1) || !isFinite(y0) || !isFinite(y1)) continue;
      var w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), pts=[[tlZx(z,ri,ci),tlZy(z,ci,ri)],[tlZx(z,ri,ci+1),tlZy(z,ci+1,ri)],[tlZx(z,ri+1,ci+1),tlZy(z,ci+1,ri+1)],[tlZx(z,ri+1,ci),tlZy(z,ci,ri+1)]].map(function(p){return tlGridToWorld(z,{x:p[0],y:p[1]});});
      var xs=pts.map(function(p){return p.x;}),ys=pts.map(function(p){return p.y;}),cx=pts.reduce(function(a,p){return a+p.x;},0)/pts.length,cy=pts.reduce(function(a,p){return a+p.y;},0)/pts.length;
      var a = (cells && isFinite(cells[zi]) && cells[zi] > 0) ? cells[zi] : (w * h);
      sx += cx * a; sy += cy * a; sw += a;
      if (Math.min.apply(null,xs) < minX) minX = Math.min(minX,Math.min.apply(null,xs));
      if (Math.min.apply(null,ys) < minY) minY = Math.min(minY,Math.min.apply(null,ys));
      if (Math.max.apply(null,xs) > maxX) maxX = Math.max(maxX,Math.max.apply(null,xs));
      if (Math.max.apply(null,ys) > maxY) maxY = Math.max(maxY,Math.max.apply(null,ys));
      n++;
    }
    if (!n) return null;
    if (sw > 0) return { x: sx / sw, y: sy / sw };
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  /* 手动分组时：某条 x/y 分区线整条都落在「同一个组」内部 ⇒ 不画（合并后即一个独立分区）。
     注意判据是「两侧都属于同一组且都不是未分组」—— 未分组区之间的分区线要保留。 */
  function tlCutInsideGroup(mg, axis, idx, zcN, zrN) {
    if (!mg || !mg.length) return false;
    if (axis === 'x') {
      for (var ri = 0; ri < zrN; ri++) {
        var a = tlManualGroupIndex(ri * zcN + idx - 1, mg), b = tlManualGroupIndex(ri * zcN + idx, mg);
        if (!(a >= 0 && a === b)) return false;
      }
    } else {
      for (var ci = 0; ci < zcN; ci++) {
        var c = tlManualGroupIndex((idx - 1) * zcN + ci, mg), e = tlManualGroupIndex(idx * zcN + ci, mg);
        if (!(c >= 0 && c === e)) return false;
      }
    }
    return true;
  }
  /* 克隆底图后处理：把「同一手动组的若干小分区」并成一个联合分区来呈现 */
  function tlMergeCloneZones(clone) {
    if (!clone || typeof clone.querySelectorAll !== 'function') return;
    var mg = tlManualGroupsRef();
    if (!mg || !mg.length) return;
    var i, gEl, rEl, tEl;
    /* ① 撤掉简图那层细虚线分区线（整层）——联合分区边界由 #tlWsZoneCuts 覆盖层按组重画 */
    var gs = clone.querySelectorAll('g');
    for (i = 0; i < gs.length; i++) {
      gEl = gs[i];
      if (gEl.getAttribute('stroke') === '#334155' && gEl.getAttribute('stroke-dasharray') === '7,5' && gEl.parentNode) {
        gEl.parentNode.removeChild(gEl);
      }
    }
    /* ② 组内小分区的格边框去掉 ⇒ 同组连成一片 */
    var rects = clone.querySelectorAll('[data-zi]');
    var cellRect = {};
    for (i = 0; i < rects.length; i++) {
      rEl = rects[i];
      var ziR = parseInt(rEl.getAttribute('data-zi'), 10);
      if (!isFinite(ziR)) continue;
      cellRect[ziR] = rEl;
      if (tlManualGroupIndex(ziR, mg) < 0) continue;
      rEl.removeAttribute('stroke');
      rEl.removeAttribute('stroke-dasharray');
    }
    /* ③ 组内小分区标注撤掉（含非标区紧随其后的「实际 xx 亩」小字），只记下每组的插入位 */
    var texts = clone.querySelectorAll('text');
    var slots = {};      /* g -> { host, next }  next=null 表示插到末尾 */
    var extraAct = [];   /* 已判定要删的「实际 xx 亩」小字 */
    for (i = 0; i < texts.length; i++) {
      tEl = texts[i];
      var txt = (tEl.textContent || '').replace(/^\s+/, '');
      var mZi = tlZoneLabelZi(txt);
      if (mZi >= 0) {
        var gi = tlManualGroupIndex(mZi, mg);
        if (gi < 0) continue;
        var anchor = tEl, host = tEl.parentNode;
        /* 旋转过的标注外面还包一层 <g transform>（只有一个孩子）——连壳一起撤 */
        if (host && host.tagName && host.tagName.toLowerCase() === 'g' && host.getAttribute('transform') && host.children && host.children.length === 1) {
          anchor = host; host = host.parentNode;
        }
        if (!host) continue;
        var next = anchor.nextSibling;
        /* v101：紧随其后的附属小字（尺寸 / 亩数 / 实际亩数）一并撤掉 —— 见 tlIsUnionSubLabel 注释。
           空白文本节点跳过但不当成「已撤」，插入点只在真正撤掉小字之后才前移。 */
        var cur = next, lastGone = null, guard = 0;
        while (cur && guard++ < 8) {
          if (cur.nodeType === 3) { if (!/^\s*$/.test(cur.textContent || '')) break; cur = cur.nextSibling; continue; }
          if (!(cur.tagName && cur.tagName.toLowerCase() === 'text' && tlIsUnionSubLabel(cur.textContent))) break;
          lastGone = cur; extraAct.push(cur); cur = cur.nextSibling;
        }
        if (lastGone) next = lastGone.nextSibling;
        if (!slots[gi]) slots[gi] = { host: host, next: next };
        host.removeChild(anchor);
      } else if (/^实际[\s0-9.]*亩$/.test(txt)) {
        extraAct.push(tEl);
      }
    }
    for (i = 0; i < extraAct.length; i++) {
      if (extraAct[i].parentNode) extraAct[i].parentNode.removeChild(extraAct[i]);
    }
    /* ④ 每组一条组级标注：名称 + 实际面积（亩），落在该组面积重心 */
    var cells = tlGroupAreaM2();
    var doc = clone.ownerDocument;
    var NS = 'http://www.w3.org/2000/svg';
    for (var g = 0; g < mg.length; g++) {
      var slot = slots[g];
      if (!slot || !slot.host) continue;
      var pt = tlUnionLabelPoint(mg[g], cellRect, cells);
      if (!pt) continue;
      var lines = tlUnionLabelLines(mg, g, cells);
      var gNew = doc.createElementNS(NS, 'g');
      var t1 = doc.createElementNS(NS, 'text');
      t1.setAttribute('x', fmt(pt.x)); t1.setAttribute('y', fmt(pt.y + 4));
      t1.setAttribute('text-anchor', 'middle'); t1.setAttribute('font-size', '13');
      t1.setAttribute('font-weight', '700'); t1.setAttribute('fill', '#0f172a');
      t1.setAttribute('font-family', 'system-ui'); t1.setAttribute('data-tlunion', String(g));
      t1.textContent = lines.name;
      var t2 = doc.createElementNS(NS, 'text');
      t2.setAttribute('x', fmt(pt.x)); t2.setAttribute('y', fmt(pt.y + 19));
      t2.setAttribute('text-anchor', 'middle'); t2.setAttribute('font-size', '11');
      t2.setAttribute('font-weight', '700'); t2.setAttribute('fill', '#0f172a');
      t2.setAttribute('font-family', 'system-ui'); t2.setAttribute('data-tlunion', String(g));
      t2.textContent = (lines.mu === '' ? '面积待算' : lines.mu + ' 亩');
      gNew.appendChild(t1); gNew.appendChild(t2);
      var ref = slot.next;
      if (ref && ref.parentNode === slot.host) slot.host.insertBefore(gNew, ref);
      else slot.host.appendChild(gNew);
    }
  }

  function renderPipeBaseSVG(data, base) {
    var pv = base.pv;
    /* 简图 ts 公式：svg = (data − minX)*s + ox（offset 在缩放之后、单位为 viewBox 单位）。
       合并成 T(p)=(p+OX)*k 时 OX 必须先除回 s 折算成米（2026-09-15 阶段2 修正：
       旧式 OX=pv.ox−minX*s 单位错位，克隆路径下手工层/拾取相对底图整体偏移）。 */
    var OX = pv.ox / pv.s - pv.minX, OY = pv.oy / pv.s - pv.minY;
    function T(p) { return { x: (p.x + OX) * pv.s, y: (p.y + OY) * pv.s }; }
    var s = [];
    s.push('<svg viewBox="0 0 ' + fmt(base.w) + ' ' + fmt(base.h) + '" preserveAspectRatio="xMidYMid meet" class="tl-ws-svg" xmlns="http://www.w3.org/2000/svg">');
    s.push('<rect x="0" y="0" width="' + fmt(base.w) + '" height="' + fmt(base.h) + '" fill="#fff"/>');
    /* v173（2026-10-01）：总管几何**插回它在简图里的原 z 位置**（base.inner 里
       <!--tlFrontSlot--> 标记处，见 pipeBaseSVG）—— 即落在主管 / 支管 / 交接三通白框
       **之下**。此前总管由覆盖层 #tlWsAuto 重画，而该整层压在克隆底图之上 ⇒
       黑总管把蓝主管、绿支管、三通白框全盖住了（用户截图即此）。
       坐标安全：标记落在 #tlPlotGroup 内，而 pipeBaseSVG 已 removeAttribute('transform')，
       其坐标系 = 根 viewBox，与原先 #tlWsAuto 完全一致。
       兜底：标记缺失或分段几何取不到 → 退回旧行为（画在 #tlWsAuto），总管不丢。 */
    var FRONT_SLOT = '<!--tlFrontSlot-->';
    var _fSlot = base.inner.indexOf(FRONT_SLOT);
    var _fInner = (_fSlot >= 0) ? drawFrontSegsEx(T, data, AE.lensMap(), 'geom') : '';
    var _fSank = (_fSlot >= 0 && _fInner !== '');
    if (_fSank) {
      s.push(base.inner.slice(0, _fSlot) + '<g id="tlWsFrontBase">' + _fInner + '</g>'
        + base.inner.slice(_fSlot + FRONT_SLOT.length));
    } else {
      s.push(base.inner);
    }
    /* v98d：手动分组「组边界线」覆盖层（与简图同款外观；拖动中被拖那条高亮为蓝色） */
    /* v101：覆盖层裁剪到地块多边形（与简图同源的点序）；poly 无效时不裁剪、不放 defs。 */
    var _clipD = tlPlotPathD(data, T);
    if (_clipD) s.push('<defs><clipPath id="tlWsClipPlot"><path d="' + _clipD + '"/></clipPath></defs>');
    s.push('<g id="tlWsZoneCuts"' + (_clipD ? tlPlotClipAttr(data) : '') + '>' + ungroupedGbLines(T, data) + manualGbLines(T, data) + '</g>');
    /* 自动管线图面编辑覆盖层（阶段2）：改长有效几何 + 配件标记 + 选中高亮 */
    s.push('<g id="tlWsAuto">' + autoSVG(T, _fSank) + '</g>');
    /* 手工管线层 + 预览层：T 与简图 ts 同一坐标系（偏移合并进 viewState） */
    s.push('<g id="tlWsManual">' + manualSVG(T) + '</g>');
    s.push('<g id="tlWsPreview"></g>');
    /* 最不利路径标注（第四十七轮）：水源 → 最远分区（总管段 + 该区主管，支管不标），与水泵扬程同源 */
    /* ⚠ 签名适配：本文件 T 是「点对象」签名 T(p)；而 tlWorstPathMarkSVG 用的是简图 ts 的
       「两参数」签名 ts(x,y)。直接传 T 会让 p 收到数字 → p.x 为 undefined → 坐标全 NaN
       （浏览器逐条报 <path> attribute d: Expected number）。故包一层适配器。 */
    try {
      if (global.tlWorstPathMarkSVG) s.push(global.tlWorstPathMarkSVG(function (x, y) { return T({ x: x, y: y }); }));
    } catch (e) { }
    s.push('</svg>');
    viewState = { k: pv.s, ox: OX, oy: OY, w: base.w, h: base.h, snapPts: collectSnapPts(data), poly: data.poly || [], base: true };
    return s.join('');
  }

  /* 接出的支管跟随三通/阀门移动：渲染前把支管起点对齐到配件锚点、整体平移（不动通知/不进数据层）。
     覆盖：宿主管/自动管被拖动 -> fitPos/pointAt 实时重算锚点而支管是独立管段；以及三通沿管移动/换向。 */
  function syncBranchPipes() {
    if (!lastDataRef) return;
    (EP.fitsList() || []).forEach(function (f) {
      if (f.kind !== 'tee' || !f.branchId) return;
      var p = EP.pipeById(f.branchId);
      if (!p || !p.pts || p.pts.length < 1) return;
      var a = EP.fitPos(f.id);
      if (!a) return;
      var s0 = p.pts[0], dx = a.x - s0.x, dy = a.y - s0.y;
      if (dx === 0 && dy === 0) return;
      p.pts = p.pts.map(function (q) { return { x: q.x + dx, y: q.y + dy }; });
      p.len = Math.round(AE.polylineLen(p.pts) * 100) / 100;
    });
    (AE.fitsList() || []).forEach(function (f) {
      if (!f.branchId) return;
      var p = EP.pipeById(f.branchId);
      if (!p || !p.pts || p.pts.length < 1) return;
      var a = AE.pointAt(f.pid, lastDataRef, f.atM);
      if (!a) return;
      var s0 = p.pts[0], dx = a.x - s0.x, dy = a.y - s0.y;
      if (dx === 0 && dy === 0) return;
      p.pts = p.pts.map(function (q) { return { x: q.x + dx, y: q.y + dy }; });
      p.len = Math.round(AE.polylineLen(p.pts) * 100) / 100;
    });
  }
  function renderSVG(data) {
    syncBranchPipes();              // 支管跟随三通/阀门（宿主管/自动管/三通移动后对齐锚点）
    var _pipeBase = pipeBaseSVG();
    if (_pipeBase) return renderPipeBaseSVG(data, _pipeBase);
    var poly = data.poly || [];
    var b = boundsOf(poly);
    if (!b) return '<div class="tl-ws-empty">平面数据缺少地块轮廓，请重新「生成管线图」</div>';
    /* 2026-09-13：总管画在地块外沿（min 15m），边界必须把总管/水源一并包进来，
       否则 viewBox 只按地块轮廓算会把它裁在可视范围外（用户反馈“总管显示不出来”） */
    (data.frontPipe || []).forEach(function (p) {
      if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
      if (p.x < b.minX) b.minX = p.x; if (p.x > b.maxX) b.maxX = p.x;
      if (p.y < b.minY) b.minY = p.y; if (p.y > b.maxY) b.maxY = p.y;
    });
    if (data.sourcePos && isFinite(data.sourcePos.x) && isFinite(data.sourcePos.y)) {
      if (data.sourcePos.x < b.minX) b.minX = data.sourcePos.x;
      if (data.sourcePos.x > b.maxX) b.maxX = data.sourcePos.x;
      if (data.sourcePos.y < b.minY) b.minY = data.sourcePos.y;
      if (data.sourcePos.y > b.maxY) b.maxY = data.sourcePos.y;
    }
    b.w = b.maxX - b.minX; b.h = b.maxY - b.minY;
    var ox = -(b.minX - PAD_M), oy = -(b.minY - PAD_M);   // 米 → viewBox 平移
    var W = (b.w + 2 * PAD_M) * K, H = (b.h + 2 * PAD_M) * K;
    function T(p) { return { x: (p.x + ox) * K, y: (p.y + oy) * K }; }
    function pl(pts) {
      var d = '';
      pts.forEach(function (p, i) { var q = T(p); d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y); });
      return d;
    }
    var s = [];
    s.push('<svg viewBox="0 0 ' + fmt(W) + ' ' + fmt(H) + '" preserveAspectRatio="xMidYMid meet" class="tl-ws-svg" xmlns="http://www.w3.org/2000/svg">');
    /* 1) 地块轮廓 + 分区网格 */
    s.push('<g id="tlWsBase">');
    var polyD = pl(poly) + ' Z';
    s.push('<defs><clipPath id="tlWsPlotClip"><path d="' + polyD + '"/></clipPath></defs>');
    s.push('<path d="' + polyD + '" fill="' + COLORS.plotFill + '"/>');
    var z = data.zones;
    if (z && z.xPos && z.yPos) {
      /* 2026-09-16 联合灌溉分组：仅工作区按 N=combinedN 顺序分组（分组轮流 + 余数单独成组）。
         组号 g = floor(zi / N)；同组同色（groupFill），组间一眼区分；非标区保留琥珀描边。 */
      var flags = data.partialFlags || [];
      var zcN = z.cols || (z.xPos.length - 1);
      var zrN = z.rows || (z.yPos.length - 1);
      function gridT(x,y){return tlGridToScreen(T,z,{x:x,y:y});}
      function cellPts(ci,ri){return[[tlZx(z,ri,ci),tlZy(z,ci,ri)],[tlZx(z,ri,ci+1),tlZy(z,ci+1,ri)],[tlZx(z,ri+1,ci+1),tlZy(z,ci+1,ri+1)],[tlZx(z,ri+1,ci),tlZy(z,ci,ri+1)]].map(function(p){var q=gridT(p[0],p[1]);return fmt(q.x)+','+fmt(q.y);}).join(' ');}
      var tlN = (typeof data.combinedN === 'number' && data.combinedN >= 1) ? data.combinedN : 2;
      var tlTotal = zcN * zrN;
      var tlManualActive = !!(typeof window !== 'undefined' && window.tlManualGroups && window.tlManualGroups.length);
      function tlGrpOf(zi) {   /* v98 手动成组：区→组号（不在任何手动组返回 -1） */
        var mg = (typeof window !== 'undefined') ? window.tlManualGroups : null;
        if (!mg || !mg.length) return -1;
        for (var gg = 0; gg < mg.length; gg++) { if (mg[gg] && mg[gg].indexOf(zi) >= 0) return gg; }
        return -1;
      }
      var zf = [], zp = [];
      for (var ri = 0; ri + 1 < z.yPos.length; ri++) {
        for (var ci = 0; ci + 1 < z.xPos.length; ci++) {
          var zi = ri * zcN + ci;
          var g = tlManualActive ? tlGrpOf(zi) : Math.floor(zi / tlN);
          var cellFill = (tlManualActive && g < 0) ? 'rgba(148,163,184,0.14)' : groupFill(g);
          var cp=cellPts(ci,ri);
          zf.push('<polygon points="' + cp + '" fill="' + cellFill + '" data-zi="' + zi + '" data-g="' + g + '" data-fill="' + cellFill + '"/>');
          /* 非标区：组色底 + 琥珀描边（2026-09-15 二色区分的延续，仍归入其序号所在组） */
          if (flags[zi]) {
            zp.push('<polygon points="' + cp + '" fill="none" stroke="#d97706" stroke-width="2" stroke-dasharray="6,3"/>');
          }
        }
      }
      /* 分区线（绿虚线，仍示与实体管线区别）
         v100：手动合并成联合分区后，**同组内部**的分区线不再画（合并后即一个独立分区）；
         未分组区之间的分区线照旧（无手动分组时两条分支都不触发 ⇒ 输出逐字不变）。 */
      var zg = [];
      var tlMgL = tlManualGroupsRef();
      (z.xPos || []).forEach(function (x, xi) {
        if (tlMgL && xi > 0 && xi < zcN && tlCutInsideGroup(tlMgL, 'x', xi, zcN, zrN)) return;
        var ca=gridT(tlZx(z,0,xi),z.yPos[0]),cb=gridT(tlZx(z,zrN-1,xi),z.yPos[zrN]);
        zg.push('<line x1="' + fmt(ca.x) + '" y1="' + fmt(ca.y) + '" x2="' + fmt(cb.x) + '" y2="' + fmt(cb.y) + '" stroke="' + COLORS.zone + '" stroke-width="2" stroke-dasharray="' + COLORS.zoneDash + '"/>');
      });
      (z.yPos || []).forEach(function (y, yi) {
        if (tlMgL && yi > 0 && yi < zrN && tlCutInsideGroup(tlMgL, 'y', yi, zcN, zrN)) return;
        var da=gridT(z.xPos[0],tlZy(z,0,yi)),db=gridT(z.xPos[zcN],tlZy(z,zcN-1,yi));
        zg.push('<line x1="' + fmt(da.x) + '" y1="' + fmt(da.y) + '" x2="' + fmt(db.x) + '" y2="' + fmt(db.y) + '" stroke="' + COLORS.zone + '" stroke-width="2" stroke-dasharray="' + COLORS.zoneDash + '"/>');
      });
      /* 联合灌溉组边界（粗深色实线，强调「哪些区是一组」）：
         竖向：每行内 (ri*zcN + ci + 1) % N == 0 处；横向：行首序号 (ri+1)*zcN % N == 0 处（仅内部线，不画地块外框）。 */
      var gb = [];
      if (!tlManualActive) {
        for (var bri = 0; bri < zrN; bri++) {
          for (var bci = 0; bci + 1 < zcN; bci++) {
            if ((bri * zcN + bci + 1) % tlN === 0) {
              var ga=gridT(tlZx(z,bri,bci+1),tlZy(z,bci,bri)),gbp=gridT(tlZx(z,bri+1,bci+1),tlZy(z,bci+1,bri+1));
              gb.push('<line x1="' + fmt(ga.x) + '" y1="' + fmt(ga.y) + '" x2="' + fmt(gbp.x) + '" y2="' + fmt(gbp.y) + '" stroke="#1f2937" stroke-width="3.4" opacity="0.78" data-gb="' + Math.floor((bri * zcN + bci) / tlN) + '"/>');
            }
          }
          if ((bri + 1) < zrN && (bri + 1) * zcN % tlN === 0) {
            var ha=gridT(tlZx(z,bri+1,0),tlZy(z,0,bri+1)),hb=gridT(tlZx(z,bri+1,zcN),tlZy(z,zcN-1,bri+1));
            gb.push('<line x1="' + fmt(ha.x) + '" y1="' + fmt(ha.y) + '" x2="' + fmt(hb.x) + '" y2="' + fmt(hb.y) + '" stroke="#1f2937" stroke-width="3.4" opacity="0.78" data-gb="' + Math.floor(((bri + 1) * zcN - 1) / tlN) + '"/>');
          }
        }
      } else {
        /* v98d：手动分组 → 组边界线（含拖动属性），与克隆路径同一套几何 */
        gb.push(manualGbLines(T, data));
      }
      s.push('<g clip-path="url(#tlWsPlotClip)"><g>' + zf.join('') + '</g><g>' + zp.join('') + '</g><g>' + zg.join('') + '</g><g>' + gb.join('') + '</g></g>');
      /* 分区标注层（2026-09-15 用户要求）：画在裁剪之外，避免被地块边界切掉。
         标准区=编号+设计尺寸+亩数；非标区=编号+实际亩数（与三级施工简图口径一致）。 */
      var actMus = data.zoneActMu || [];
      function muTxt(v) { if (!isFinite(v)) return '—'; var r = Math.round(v); return Math.abs(v - r) < 0.05 ? String(r) : v.toFixed(1); }
      var lp = [];
      for (var ri2 = 0; ri2 + 1 < z.yPos.length; ri2++) {
        for (var ci2 = 0; ci2 + 1 < z.xPos.length; ci2++) {
          var zi2 = ri2 * zcN + ci2;
          /* v100：已在联合组里的区不再单独显示（改由下面的组级标注呈现） */
          if (tlMgL && tlManualGroupIndex(zi2, tlMgL) >= 0) continue;
          var stdMu2 = (z.xPlan && z.yPlan) ? z.xPlan[ci2] * z.yPlan[ri2] / 666.67 : 0;
          var actMu2 = isFinite(actMus[zi2]) ? actMus[zi2] : stdMu2;
          if (!(actMu2 > 0.05)) continue;
          var l0=gridT(tlZx(z,ri2,ci2),tlZy(z,ci2,ri2)),l1=gridT(tlZx(z,ri2,ci2+1),tlZy(z,ci2+1,ri2)),l2=gridT(tlZx(z,ri2+1,ci2+1),tlZy(z,ci2+1,ri2+1)),l3=gridT(tlZx(z,ri2+1,ci2),tlZy(z,ci2,ri2+1));
          var rx=Math.min(l0.x,l1.x,l2.x,l3.x),ry=Math.min(l0.y,l1.y,l2.y,l3.y),rw=Math.max(l0.x,l1.x,l2.x,l3.x)-rx,rh=Math.max(l0.y,l1.y,l2.y,l3.y)-ry;
          var aw = Math.abs(rw), ah = Math.abs(rh);
          /* [v857 用户反馈] 标注锚从「轴对齐包围盒右上」改为**分块实际右上顶点 l1 沿边内缩**
             —— 地块拖成平行四边形后包围盒角 ≠ 格子角（用户：怎么还有不在右上角的）。
             文字全部纯黑、不加粗（用户：清爽）。l0=左上 l1=右上 l2=右下 l3=左下。 */
          var lx = l1.x - 5, ly = l1.y + 13;
          var FF = ' font-family="system-ui"';
          if (flags[zi2]) {
            /* 非标准分区：琥珀色，编号 + 实际亩数 */
            if (aw > 78 && ah > 44) {
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly) + '" text-anchor="end" font-size="12" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区</text>');
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly + 13) + '" text-anchor="end" font-size="9" fill="#000" data-tlzone="1" ' + FF + '>实际 ' + muTxt(actMu2) + ' 亩</text>');
            } else if (aw > 34 && ah > 22) {
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly) + '" text-anchor="end" font-size="8" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区 实际' + muTxt(actMu2) + '亩</text>');
            }
          } else {
            /* 标准分区：深灰，编号 + 设计尺寸 + 亩数 */
            var dw = (z.xPlan && z.yPlan) ? Math.max(z.xPlan[ci2], z.yPlan[ri2]) : Math.max(z.xPos[ci2 + 1] - z.xPos[ci2], z.yPos[ri2 + 1] - z.yPos[ri2]);
            var dh2 = (z.xPlan && z.yPlan) ? Math.min(z.xPlan[ci2], z.yPlan[ri2]) : Math.min(z.xPos[ci2 + 1] - z.xPos[ci2], z.yPos[ri2 + 1] - z.yPos[ri2]);
            var sizeTxt = muTxt(dw) + '×' + muTxt(dh2) + 'm';
            var areaTxt = muTxt(stdMu2) + '亩';
            if (aw > 120 && ah > 68) {
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly) + '" text-anchor="end" font-size="13" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区</text>');
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly + 14) + '" text-anchor="end" font-size="9.5" fill="#000" data-tlzone="1" ' + FF + '>' + sizeTxt + '</text>');
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly + 26) + '" text-anchor="end" font-size="9" fill="#000" data-tlzone="1" ' + FF + '>' + areaTxt + '</text>');
            } else if (ah > 90) {
              /* [v857] 窄高格竖排：从居中改到**右上角**——rotate(-90) 后局部 +x=屏幕上、
                 +y=屏幕右；anchor=end ⇒ 文字从锚点向屏幕下方延伸，y=3 ⇒ 墨迹贴右边内侧。 */
              lp.push('<g transform="translate(' + fmt(l1.x - 4) + ' ' + fmt(l1.y + 2) + ') rotate(-90)">');
              lp.push('<text x="0" y="3" text-anchor="end" font-size="9" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区 ' + sizeTxt + ' ' + areaTxt + '</text></g>');
            } else if (aw > 46 && ah > 34) {
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly) + '" text-anchor="end" font-size="11" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区</text>');
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly + 12) + '" text-anchor="end" font-size="8.5" fill="#000" data-tlzone="1" ' + FF + '>' + sizeTxt + ' ' + areaTxt + '</text>');
            } else if (aw > 30 && ah > 22) {
              lp.push('<text x="' + fmt(lx) + '" y="' + fmt(ly) + '" text-anchor="end" font-size="7.5" fill="#000" data-tlzone="1" ' + FF + '>' + tlZoneGrpTag(zi2, tlN) + '区 ' + areaTxt + '</text>');
            }
          }
        }
      }
      /* v100：每组一条组级标注（名称 + 实际面积亩），落在该组面积重心 */
      if (tlMgL) {
        var lpCells = tlGroupAreaM2(data);
        for (var lg = 0; lg < tlMgL.length; lg++) {
          var lpPt = tlUnionLabelWorld(tlMgL[lg], z, zcN, zrN, lpCells);
          if (!lpPt) continue;
          var lpQ = T(lpPt), lpLines = tlUnionLabelLines(tlMgL, lg, lpCells);
          /* [v857] 组级标注跟分区标注同批改纯黑、不加粗；锚定保持 v100 组重心设计不动。 */
          lp.push('<text x="' + fmt(lpQ.x) + '" y="' + fmt(lpQ.y + 4) + '" text-anchor="middle" font-size="13" fill="#000" font-family="system-ui" data-tlzone="1" data-tlunion="' + lg + '">' + lpLines.name + '</text>');
          lp.push('<text x="' + fmt(lpQ.x) + '" y="' + fmt(lpQ.y + 19) + '" text-anchor="middle" font-size="11" fill="#000" font-family="system-ui" data-tlzone="1" data-tlunion="' + lg + '">' + (lpLines.mu === '' ? '面积待算' : lpLines.mu + ' 亩') + '</text>');
        }
      }
      if (lp.length) s.push('<g>' + lp.join('') + '</g>');
    }
    /* 2) 支管 → 主管 → 总管（下位先画） */
    /* v162：底图兜底路径（克隆不到简图时自绘）—— 遮蔽管按同一口径画灰虚线 */
    /* [M13] 兜底自绘路径同样透明化主管/支管线体：二级平面画布是唯一可见线体层，
       本叠加层只保留命中结构与标注。滴灌带（二级不画）与总管（手绘体系）保留。 */
    (data.branchPipes || []).forEach(function (l, bi) { if (l && l.length >= 2) s.push('<path d="' + pl(l) + '" fill="none" stroke="rgba(0,0,0,0)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'); });
    (data.mainPipes || []).forEach(function (l, mi) { if (l && l.length >= 2) s.push('<path d="' + pl(l) + '" fill="none" stroke="rgba(0,0,0,0)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'); });
    /* 滴灌带与主管共用画布变换，并压在支管上方，与简图层序一致。 */
    (data.dripTapes || []).forEach(function (l) { if (l && l.length >= 2) s.push('<path data-tltape="1" d="' + pl(l) + '" fill="none" stroke="#0e7490" stroke-width="1.4" stroke-dasharray="3,3" stroke-linecap="round"/>'); });
    (data.frontPipe && data.frontPipe.length >= 2) ? s.push('<path d="' + pl(data.frontPipe) + '" fill="none"' + hidAttr('front', COLORS.front, 4) + ' stroke-linecap="round" stroke-linejoin="round"/>') : 0;
    /* 4) 水源 + 阀门 */
    if (data.sourcePos) {
      var sp = T(data.sourcePos);
      s.push('<circle cx="' + fmt(sp.x) + '" cy="' + fmt(sp.y) + '" r="5" fill="' + COLORS.source + '" stroke="#fff" stroke-width="1.6"/>');
    }
    /* [M13] 阀门圆透明化：阀门由二级画布 ryValveCanvas 显示一份（保留结构占位）。 */
    (data.valves || []).forEach(function (v) {
      var q = T(v);
      s.push('<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="3.6" fill="rgba(0,0,0,0)" stroke="rgba(0,0,0,0)" stroke-width="1.2"/>');
    });
    /* 地块轮廓描边压顶（分区底色/裁剪不遮边线） */
    s.push('<path d="' + polyD + '" fill="none" stroke="' + COLORS.plotLine + '" stroke-width="2"/>');
    /* 2026-09-16 联合灌溉分组读数（仅工作区显示，不进简图） */
    var tlM = Math.ceil(tlTotal / tlN);
    s.push('<text x="8" y="' + fmt(H - 8) + '" font-size="11" font-weight="700" fill="#1f2937" font-family="system-ui">联合灌溉 ' + tlN + '区 · 分 ' + tlM + ' 组</text>');
    s.push('</g>');
    /* 5) 手工管线层（本模块自有状态，不写回 tlDiagramData） */
    s.push('<g id="tlWsManual">' + manualSVG(T) + '</g>');
    /* 6) 进行中折线预览 */
    s.push('<g id="tlWsPreview"></g>');
    /* 最不利路径标注（第四十七轮）：水源 → 最远分区（总管段 + 该区主管，支管不标），与水泵扬程同源 */
    /* ⚠ 签名适配：本文件 T 是「点对象」签名 T(p)；而 tlWorstPathMarkSVG 用的是简图 ts 的
       「两参数」签名 ts(x,y)。直接传 T 会让 p 收到数字 → p.x 为 undefined → 坐标全 NaN
       （浏览器逐条报 <path> attribute d: Expected number）。故包一层适配器。 */
    try {
      if (global.tlWorstPathMarkSVG) s.push(global.tlWorstPathMarkSVG(function (x, y) { return T({ x: x, y: y }); }));
    } catch (e) { }
    s.push('</svg>');
    viewState = { k: K, ox: ox, oy: oy, w: W, h: H, snapPts: collectSnapPts(data), poly: poly, base: false };
    return s.join('');
  }

  /* ---------- 自动管线图面编辑覆盖层（2026-09-15 阶段2）----------
   * 仅在「三级简图底图克隆」路径叠加（自绘底图不画自动管线，拾取亦不启用）：
   * ① 改长管线按简图原色重画有效几何 + 琥珀长度标注；
   * ② 配件标记（三通/阀门，按沿管弧长定位在有效几何上，改长随动/clamp）；
   * ③ 选中高亮（琥珀虚线加粗）。 */
  var AUTO_STYLE = { front: { c: '#7c3aed', w: 6 }, main: { c: '#38bdf8', w: 5 }, branch: { c: '#16a34a', w: 3 } };
  /* v163：front-N 段沿用整管 front 样式 */
  function autoStyle(pid) { return AUTO_STYLE[(pid === 'front' || /^front-\d+$/.test(String(pid))) ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch')]; }
  /* 沿折线取弧长 [a,b]（米）的子折线（v165：总管分段绘制用；单段/越界都安全） */
  function sliceAlong(pts, a, b) {
    if (!pts || pts.length < 2 || !isFinite(a) || !isFinite(b) || !(b - a > 1e-9)) return null;
    var out = [], total = 0;
    for (var i = 0; i + 1 < pts.length && total < b; i++) {
      var ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y;
      var sg = Math.hypot(bx - ax, by - ay);
      if (total + sg <= a) { total += sg; continue; }
      var t0 = Math.max(0, sg > 0 ? (a - total) / sg : 0);
      var t1 = Math.min(1, sg > 0 ? (b - total) / sg : 1);
      if (!out.length) out.push({ x: ax + (bx - ax) * t0, y: ay + (by - ay) * t0 });
      if (t1 >= 1) out.push({ x: bx, y: by });
      else out.push({ x: ax + (bx - ax) * t1, y: ay + (by - ay) * t1 });
      total += sg;
      if (t1 < 1) break;
    }
    return out.length >= 2 ? out : null;
  }
  /* 总管分段绘制（v165，2026-09-30 用户要求「遮蔽遇到总管要能分段遮蔽」）：
     按「主管接入点」把总管有效几何切成 N 段，每段独立上色（遮蔽 = 灰虚线、其余 = 原色实线）。
     段边界取自宿主 RyTlPathMeasure.frontRatios()（与简图/分段选择同源，段号绝不两处错位）；
     取不到 → cuts=[0,1]，单段 = 整管（等价旧行为）。
     为什么总管总在本层画：底图克隆里总管已被隐藏（见 pipeBaseSVG），本层是它唯一渲染源。 */
  /* 签名冻结（verify_v165_frontseghide.cjs 的 S10 钉住这个字面串）：对外入口保持三参形式，
     模式走 drawFrontSegsEx —— 别把 mode 加到这里，闸门会立刻假红。 */
  function drawFrontSegs(T, data, lm) { return drawFrontSegsEx(T, data, lm, ''); }
  /* mode：'' = 几何 + 长度标注（旧行为）；'geom' = 只出几何；'label' = 只出长度标注。
     v173：几何下沉到克隆底图（#tlWsFrontBase，主管/支管之下），而**标注留在覆盖层** ——
     标注是「读」不是「图」，跟着下沉会被 5px 主管压住（它原先一直在最上层）。
     [v1148 显示退役（用户拍板「先退役显示层」）] 统一工作区不再渲染 front（自动寻路
     总管路线）：主管/总管均已手绘化，这条自动路线在图面上没有存在意义（用户「已经
     隐藏的自动总管是不是没意义了」）。恒返回空串 ⇒ ①克隆底图插回 #tlWsFrontBase
     拿不到几何 → _fSank=false → 克隆里的 front 原生 path 保持 visibility:hidden（见
     pipeBaseSVG 的 fNodes 隐藏）；②覆盖层不再补长度标注。**只退显示**：
     front 的水力数据（AE 路线/遮蔽态/分段比例）、图纸简图（三级简图/系统图/施工图
     输出走简图自己的渲染，不经本函数）与存档兼容全部不动。 */
  function drawFrontSegsEx(T, data, lm, mode) {
    return '';   /* [v1148 显示退役] front 不再画线/标注；恢复显示=删除本行。 */
    var wantGeom = (mode !== 'label'), wantLabel = (mode !== 'geom');
    var epts = AE.effPts('front', data);
    if (!epts) return '';
    var RM = (typeof window !== 'undefined') ? window.RyTlPathMeasure : null;
    var cuts = (RM && typeof RM.frontRatios === 'function') ? RM.frontRatios() : null;
    if (!cuts || cuts.length < 2) cuts = [0, 1];
    var Lm = AE.polylineLen(epts), st = autoStyle('front');
    var hidP = [], visP = [], anyVis = false, i;
    for (i = 0; i + 1 < cuts.length; i++) {
      var sub = sliceAlong(epts, cuts[i] * Lm, cuts[i + 1] * Lm);
      if (!sub) continue;
      var d = '';
      sub.forEach(function (q, qi) { var w = T(q); d += (qi ? 'L' : 'M') + fmt(w.x) + ' ' + fmt(w.y); });
      var hid = isPidHidden('front-' + i);
      var el = '<path data-tlfrontseg="' + i + '" d="' + d + '" fill="none"'
        + (hid ? hidAttr('front-' + i, st.c, st.w) : ' stroke="' + st.c + '" stroke-width="' + st.w + '"')
        + ' stroke-linecap="round" stroke-linejoin="round"/>';
      if (hid) hidP.push(el); else { visP.push(el); anyVis = true; }
    }
    var out = wantGeom ? hidP.concat(visP) : [];   /* 遮蔽段先画：灰色圆头不压在实线端点上 */
    /* 长度标注：与原口径一致 —— 只在「总管确实改过长」且仍有未遮蔽段时标（整管中点） */
    if (wantLabel && anyVis && lm && lm['front']) {
      var mid = epts[Math.floor(epts.length / 2)], mq = T(mid);
      out.push('<text x="' + fmt(mq.x + 6) + '" y="' + fmt(mq.y - 4) + '" font-size="9" font-family="system-ui" fill="#b45309">' + esc(Lm.toFixed(1) + 'm') + '</text>');
    }
    return out.join('');
  }
  /* v173：skipFront=true 时本层不画总管 —— 总管已下沉到克隆底图的 #tlWsFrontBase（原 z 位置）。
     该参数只在「标记缺失 / 分段几何落空」时才为 false，用于退回旧行为、避免总管整条消失。 */
  function autoSVG(T, skipFront) {
    var data = lastDataRef;
    if (!data) return '';
    var s = [];
    /* 1) 改长后的管线（有效几何） */
    var lm = AE.lensMap();
    /* v164：被遮蔽管（含未改长的）也由覆盖层按有效几何重画灰虚线 —— 底图克隆里该 path 已
       visibility:hidden，这里补画才能呈现「灰色虚线」的遮蔽态（原来只重画改长管） */
    var hmDraw = AE.hiddenMap ? AE.hiddenMap() : {};
    var drawPids = {};
    /* v165：总管改由 drawFrontSegs() 按分段重画（可只遮其中一段），这里排除它 ——
       否则整管会再画一遍压在分段之上，「半遮蔽」就看不出来了。 */
    Object.keys(lm).forEach(function (k) { if (k !== 'front') drawPids[k] = 1; });
    Object.keys(hmDraw).forEach(function (k) { if (hmDraw[k] && k !== 'front' && !/^front-\d+$/.test(k)) drawPids[k] = 1; });
    Object.keys(drawPids).forEach(function (pid) {
      var epts = dispPts(pid, data);   /* [v1059] 显示口径（含偏移副本平移） */
      if (!epts) return;
      var st = autoStyle(pid);
      var d = '';
      epts.forEach(function (p, i) { var q = T(p); d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y); });
      var hid = isPidHidden(pid);   /* v162：遮蔽管→灰虚线；长度标注一并省掉（遮蔽即不在图上参与表达） */
      /* [M13] 改长管线体透明化：二级平面画布按同一 AE.effPts 有效几何显示线体
         （渲染口径消费），本覆盖层只保留长度标注 —— 不再画可见实线。
         被遮蔽管不再在此重画灰虚线：遮蔽态由二级画布消费同一 hiddenMap 画灰虚线，
         保持「单一可见线体层」。 */
      if (!hid) {
        s.push('<path d="' + d + '" fill="none" stroke="rgba(0,0,0,0)" stroke-width="' + st.w + '" stroke-linecap="round" stroke-linejoin="round"/>');
        var mid = epts[Math.floor(epts.length / 2)], mq = T(mid);
        s.push('<text x="' + fmt(mq.x + 6) + '" y="' + fmt(mq.y - 4) + '" font-size="9" font-family="system-ui" fill="#b45309">' + esc(AE.polylineLen(epts).toFixed(1) + 'm') + '</text>');
      }
    });
    /* 1a) 总管（v165）：按主管接入点分段重画 —— 每段独立遮蔽态 */
    /* v173：几何已下沉到克隆底图 ⇒ 本层只补长度标注（位置与 v173 之前逐位一致）；
       兜底路径（skipFront=false）仍走老三参入口，几何+标注一起出。 */
    s.push(skipFront ? drawFrontSegsEx(T, data, lm, 'label') : drawFrontSegs(T, data, lm));
    /* 1b) 改径标注（2026-09-16 阶段2e）：琥珀虚线套壳 + Ø 数值（对齐施工编辑器口径） */
    var cm = AE.calibersMap ? AE.calibersMap() : {};
    Object.keys(cm).forEach(function (pid) {
      if (isPidHidden(pid)) return;   /* v162：遮蔽管不画改径套壳/Ø/hf 标注 */
      var epts = dispPts(pid, data);   /* [v1059] 显示口径：套壳跟随偏移后的可见主管线 */
      if (!epts) return;
      var st = autoStyle(pid);
      var d = '';
      epts.forEach(function (p, i) { var q = T(p); d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y); });
      s.push('<path data-tlcal="' + esc(pid) + '" d="' + d + '" fill="none" stroke="#f59e0b" stroke-width="' + (st.w + 2.6) + '" stroke-dasharray="10,5" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" pointer-events="none"/>');
      var mid = epts[Math.floor(epts.length / 2)], mq = T(mid);
      s.push('<text data-tlcaltxt="' + esc(pid) + '" x="' + fmt(mq.x + 6) + '" y="' + fmt(mq.y + 12) + '" font-size="9.5" font-family="system-ui" font-weight="700" fill="#b45309" paint-order="stroke" stroke="#fff" stroke-width="2.5" pointer-events="none">Ø' + cm[pid] + '</text>');
      if (typeof window !== 'undefined' && window.tlPipeHfMark) {
        var hm = window.tlPipeHfMark(pid);
        if (hm) s.push('<text data-tlhf="' + esc(pid) + '" x="' + fmt(mq.x + 6) + '" y="' + fmt(mq.y + 24) + '" font-size="9" font-family="system-ui" font-weight="600" fill="' + hm.color + '" paint-order="stroke" stroke="#fff" stroke-width="2.5" pointer-events="none">' + esc(hm.text) + '</text>');
      }
    });
    /* 2) 配件标记（三通/阀门） */
    (AE.fitsList() || []).forEach(function (f) {
      var pos = dispPointAt(f.pid, data, f.atM);   /* [v1059] 配件标记跟随显示口径 */
      if (!pos) return;
      var q = T(pos);
      var fSel = f.id === selFitId;
      var col = '#202020';   /* 配件符号近黑：与彩色管线区分。 */
      var sym;
      if (f.kind === 'valve') {
        sym = '<path d="M' + fmt(q.x - 4.5) + ' ' + fmt(q.y - 3.6) + ' L' + fmt(q.x + 4.5) + ' ' + fmt(q.y + 3.6) + ' L' + fmt(q.x + 4.5) + ' ' + fmt(q.y - 3.6) + ' L' + fmt(q.x - 4.5) + ' ' + fmt(q.y + 3.6) + ' Z" fill="' + col + '" stroke="#fff" stroke-width="1.3"/>';
      } else if (f.kind === 'elbow') {
        /* 图面弯头（第七十轮）：旋转方块——与手工层弯头同款符号，吸附在管线折点/端头 */
        sym = '<rect x="' + fmt(q.x - 4.6) + '" y="' + fmt(q.y - 4.6) + '" width="9.2" height="9.2" fill="' + col + '" stroke="#fff" stroke-width="1.3" transform="rotate(45 ' + fmt(q.x) + ' ' + fmt(q.y) + ')"/>';
      } else {
        sym = '<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="4.6" fill="' + col + '" stroke="#fff" stroke-width="1.3"/>'
          + '<path d="M' + fmt(q.x - 6) + ' ' + fmt(q.y) + ' H' + fmt(q.x + 6) + ' M' + fmt(q.x) + ' ' + fmt(q.y) + ' V' + fmt(q.y + 6) + '" stroke="#fff" stroke-width="1.2" fill="none"/>';
      }
      var distLabels = '';
      if (fSel) {   /* 选中/拖动：距起点·距终点两段距离（和=当前有效管长，阶段2b） */
        var fepts = dispPts(f.pid, data);   /* [v1059] 距离标注锚点跟随显示口径 */
        if (fepts) {
          var fLen = AE.polylineLen(fepts);
          var fD1 = Math.max(0, Math.min(f.atM, fLen)), fD2 = fLen - fD1;
          var fLab = function (at, tag, val) {
            var p2 = dispPointAt(f.pid, data, at);   /* [v1059] 距离标注锚点跟随显示口径 */
            if (!p2) return '';
            var q2 = T(p2);
            return '<text data-tlfitdist="' + tag + '" x="' + fmt(q2.x + 5) + '" y="' + fmt(q2.y - 5) + '" font-size="9.5" font-family="system-ui" font-weight="700" fill="#b45309" paint-order="stroke" stroke="#fff" stroke-width="2.5" pointer-events="none">' + esc(val.toFixed(1) + 'm') + '</text>';
          };
          distLabels = fLab(fD1 / 2, 'start', fD1) + fLab(fD1 + fD2 / 2, 'end', fD2);   /* 2026-09-24 修复：标注文字=该段距离 fD1/fD2（与面板距起点/距终点同值），at 仅决定标注位置 */
        }
      }
      s.push('<g class="tl-ws-tlfit" data-tlfit="' + esc(f.id) + '">'
        + (fSel ? '<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="9" fill="none" stroke="#7c3aed" stroke-width="1.6" stroke-dasharray="4,3"/>' : '')
        + sym + distLabels + '</g>');
    });
    /* 2b) 节点与节点连线（v150：节点=配件组合容器只画圆点，含配件数角标；
           连线=同管两节点间沿管子折线（改长/平移后仍贴合），紫虚线+段长标注） */
    if (window.RyTlNodes && typeof window.RyTlNodes.list === 'function') {
      var ndSlice = function (pts, a, b) {   /* 沿折线取弧长 [a,b]（米）子折线 */
        if (!pts || pts.length < 2 || !(b - a > 1e-9)) return null;
        var out = [], tot = 0;
        for (var i = 0; i + 1 < pts.length && tot < b; i++) {
          var ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y;
          var sg = Math.hypot(bx - ax, by - ay);
          if (tot + sg <= a) { tot += sg; continue; }
          var t0 = Math.max(0, sg > 0 ? (a - tot) / sg : 0), t1 = Math.min(1, sg > 0 ? (b - tot) / sg : 1);
          if (!out.length) out.push({ x: ax + (bx - ax) * t0, y: ay + (by - ay) * t0 });
          if (t1 >= 1) out.push({ x: bx, y: by }); else out.push({ x: ax + (bx - ax) * t1, y: ay + (by - ay) * t1 });
          tot += sg;
          if (t1 < 1) break;
        }
        return out.length >= 2 ? out : null;
      };
      var ndL = AE.polylineLen;
      window.RyTlNodes.links().forEach(function (lk) {
        var na = window.RyTlNodes.nodeById(lk.a), nb = window.RyTlNodes.nodeById(lk.b);
        if (!na || !nb) return;
        if (na.pid === nb.pid) {
        var ep2 = dispPts(na.pid, data); if (!ep2) return;   /* [v1059] 连线沿显示几何贴合 */
        var L2 = ndL(ep2);
        var a1 = Math.max(0, Math.min(na.atM, L2)), b1 = Math.max(0, Math.min(nb.atM, L2));
        if (!(Math.abs(b1 - a1) > 1e-6)) return;
        var sub = ndSlice(ep2, Math.min(a1, b1), Math.max(a1, b1)); if (!sub) return;
        var d3 = '';
        sub.forEach(function (p, i) { var q3 = T(p); d3 += (i ? 'L' : 'M') + fmt(q3.x) + ' ' + fmt(q3.y); });
        var mp = sub[Math.floor(sub.length / 2)], mq3 = T(mp);
        s.push('<path data-tlnodelink="' + esc(lk.id) + '" d="' + d3 + '" fill="none" stroke="#7c3aed" stroke-width="4" stroke-dasharray="2,4" stroke-linecap="round" opacity="0.9" pointer-events="none"/>');
        s.push('<text x="' + fmt(mq3.x + 6) + '" y="' + fmt(mq3.y - 6) + '" font-size="9.5" font-family="system-ui" font-weight="700" fill="#6d28d9" paint-order="stroke" stroke="#fff" stroke-width="2.5" pointer-events="none">' + esc(lk.id + ' ' + Math.abs(b1 - a1).toFixed(1) + 'm' + (lk.od != null ? ' Ø' + lk.od : '')) + '</text>');
        /* v156：命中带改成与可见虚线同形状的 <path d="d3"> —— 原先是 sub[0]→sub[last] 的**直弦 <line>**，
           折管上会与可见虚线分离 ⇒ 看着点在连线上、其实没命中（同一类「点不到」缺陷）。d3 就是可见虚线的 d。 */
        s.push('<path data-tllinkhit="' + esc(lk.id) + '" d="' + d3 + '" fill="none" stroke="rgba(0,0,0,0)" stroke-width="12" pointer-events="stroke" cursor="pointer"/>');
        } else {
        /* 2026-09-28 用户要求：跨管连线=两节点平面直连（总管/主管同埋深、同标高，水平连接即可） */
        var paC = nodePos(na), pbC = nodePos(nb); if (!paC || !pbC) return;
        var qaC = T(paC), qbC = T(pbC);
        var dC = Math.hypot(pbC.x - paC.x, pbC.y - paC.y); if (!(dC > 1e-6)) return;
        s.push('<path data-tlnodelink="' + esc(lk.id) + '" d="M' + fmt(qaC.x) + ' ' + fmt(qaC.y) + 'L' + fmt(qbC.x) + ' ' + fmt(qbC.y) + '" fill="none" stroke="#7c3aed" stroke-width="4" stroke-dasharray="2,4" stroke-linecap="round" opacity="0.9" pointer-events="none"/>');
        s.push('<text x="' + fmt((qaC.x + qbC.x) / 2 + 6) + '" y="' + fmt((qaC.y + qbC.y) / 2 - 6) + '" font-size="9.5" font-family="system-ui" font-weight="700" fill="#6d28d9" paint-order="stroke" stroke="#fff" stroke-width="2.5" pointer-events="none">' + esc(lk.id + ' ' + dC.toFixed(1) + 'm 跨接' + (lk.od != null ? ' Ø' + lk.od : '')) + '</text>');
        s.push('<line data-tllinkhit="' + esc(lk.id) + '" x1="' + fmt(qaC.x) + '" y1="' + fmt(qaC.y) + '" x2="' + fmt(qbC.x) + '" y2="' + fmt(qbC.y) + '" stroke="rgba(0,0,0,0)" stroke-width="12" pointer-events="stroke" cursor="pointer"/>');
        }
      });
      window.RyTlNodes.list().forEach(function (nd) {
        if (nd && nd.autoValve) return;   /* [v1131] 阀门自动节点：工作区不画红点（阀门符号已在该处），节点随发布传地图画特殊标记 */
        var pos = nodePos(nd); if (!pos) return;
        var q4 = T(pos);
        var nSel = nd.id === selNodeId;
        var cnt = window.RyTlNodes.fitTotal ? window.RyTlNodes.fitTotal(nd) : 0;
        /* 2026-09-30 节点角标升级（请求④）：连接度角标 + 中间节点语义
           deg = 该节点连线数；deg>=2 = 中间节点（琥珀环 #f59e0b 高亮）；deg===1 = 端点；deg===0 = 未连接 */
        var deg = (window.RyTlNodes.degreeOf ? window.RyTlNodes.degreeOf(nd.id) : 0);
        var isMid = deg >= 2;
        s.push('<g class="tl-ws-node" data-tlnode="' + esc(nd.id) + '">'
          + (nSel ? '<circle cx="' + fmt(q4.x) + '" cy="' + fmt(q4.y) + '" r="10" fill="none" stroke="#7c3aed" stroke-width="1.6" stroke-dasharray="4,3"/>' : '')
          + (isMid ? '<circle cx="' + fmt(q4.x) + '" cy="' + fmt(q4.y) + '" r="8.5" fill="none" stroke="#f59e0b" stroke-width="1.8"/>' : '')
          + '<circle cx="' + fmt(q4.x) + '" cy="' + fmt(q4.y) + '" r="5.5" fill="#7c3aed" stroke="#fff" stroke-width="1.4"/>'
          + (cnt > 0 ? '<circle cx="' + fmt(q4.x + 6.5) + '" cy="' + fmt(q4.y - 6.5) + '" r="4.5" fill="#fff" stroke="#7c3aed" stroke-width="1.1"/>'
            + '<text x="' + fmt(q4.x + 6.5) + '" y="' + fmt(q4.y - 4.2) + '" font-size="6.5" font-family="system-ui" font-weight="700" fill="#6d28d9" text-anchor="middle" pointer-events="none">' + cnt + '</text>' : '')
          + (deg > 0 ? '<circle cx="' + fmt(q4.x + 6.5) + '" cy="' + fmt(q4.y + 6.5) + '" r="4.5" fill="#fff" stroke="#f59e0b" stroke-width="1.1"/>'
            + '<text x="' + fmt(q4.x + 6.5) + '" y="' + fmt(q4.y + 8.8) + '" font-size="6.5" font-family="system-ui" font-weight="700" fill="#b45309" text-anchor="middle" pointer-events="none">↔' + deg + '</text>' : '')
          + '</g>');
      });
    }
    /* 3) 选中自动管线 / 同类型多选集合 高亮（第三十九轮扩展 selSet） */
    var hlSet = {};
    if (selAutoId) hlSet[selAutoId] = 1;
    selSet.forEach(function (p) { hlSet[p] = 1; });
    Object.keys(hlSet).forEach(function (pid) {
      var epts2 = dispPts(pid, data);   /* [v1059] 选中高亮跟随偏移后的可见管线 */
      /* v163：多选里的总管段 'front-N' → 该段子折线（与单选 selAutoSeg 同源） */
      var mSegPid = /^front-(\d+)$/.exec(pid);
      if (mSegPid && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.frontSegPts === 'function') {
        var sptsN = window.RyTlPathMeasure.frontSegPts(Number(mSegPid[1]));
        if (sptsN && sptsN.length >= 2) epts2 = sptsN;
      }
      if (!epts2) return;
      /* v150：总管分段选中 → 只高亮所在段（子折线，米坐标），非整根 */
      if (pid === 'front' && selAutoSeg != null && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.frontSegPts === 'function') {
        var spts = window.RyTlPathMeasure.frontSegPts(selAutoSeg);
        if (spts && spts.length >= 2) epts2 = spts;
      }
      var st2 = autoStyle(pid);
      var d2 = '';
      epts2.forEach(function (p, i) { var q2 = T(p); d2 += (i ? 'L' : 'M') + fmt(q2.x) + ' ' + fmt(q2.y); });
      s.push('<path d="' + d2 + '" fill="none" stroke="#f59e0b" stroke-width="' + (st2.w + 1.4) + '" stroke-dasharray="8,4" stroke-linecap="round" stroke-linejoin="round" opacity="0.85" pointer-events="none"/>');
    });
    return s.join('');
  }

  function manualSVG(T) {
    var s = [];
    EP.list().forEach(function (m) {
      if (!m.pts || m.pts.length < 2) return;
      var col = m.kind === 'main' ? COLORS.manualMain : COLORS.manualBranch;
      var sel = m.id === selId;
      var d = '';
      m.pts.forEach(function (p, i) { var q = T(p); d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y); });
      s.push('<g class="tl-ws-man" data-man="' + esc(m.id) + '">');
      s.push('<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (sel ? 4 : (m.kind === 'main' ? 2.6 : 1.6)) + '" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"' + (sel ? ' stroke-dasharray="8,4"' : '') + '/>');
      /* 顶点小方块（区别自动管的“设计痕迹”） */
      m.pts.forEach(function (p) { var q = T(p); s.push('<rect x="' + fmt(q.x - 1.8) + '" y="' + fmt(q.y - 1.8) + '" width="3.6" height="3.6" fill="#fff" stroke="' + col + '" stroke-width="1"/>'); });
      /* 长度标注（米）；选中时加「已选」提示 */
      var mid = m.pts[Math.floor(m.pts.length / 2)], mq = T(mid);
      s.push('<text x="' + fmt(mq.x + 6) + '" y="' + fmt(mq.y - 4) + '" font-size="9" fill="' + (sel ? '#7c3aed' : COLORS.label) + '" font-family="system-ui"' + (sel ? ' font-weight="700"' : '') + '>' + esc(m.id + ' ' + m.len.toFixed(1) + 'm' + (sel ? ' · 已选' : '')) + '</text>');
      s.push('</g>');
    });
    /* 手工配件（三通/弯头 MP-F##，2026-09-16）：右键配件 = 接管道/换向/删除菜单 */
    (EP.fitsList ? EP.fitsList() : []).forEach(function (f) {
      var a = EP.fitPos(f.id);
      if (!a) return;
      var q = T(a), fSel = f.id === selManFitId;
      var col = f.kind === 'tee' ? COLORS.manTee : (f.kind === 'valve' ? COLORS.manValve : COLORS.manElbow);
      var sym;
      if (f.kind === 'valve') {
        /* 手工阀门（第七十轮）：与图面层同款蝶形符号，靛青配色 */
        sym = '<path d="M' + fmt(q.x - 4.5) + ' ' + fmt(q.y - 3.6) + ' L' + fmt(q.x + 4.5) + ' ' + fmt(q.y + 3.6) + ' L' + fmt(q.x + 4.5) + ' ' + fmt(q.y - 3.6) + ' L' + fmt(q.x - 4.5) + ' ' + fmt(q.y + 3.6) + ' Z" fill="' + col + '" stroke="#fff" stroke-width="1.3"/>';
      } else if (f.kind === 'tee') {
        sym = '<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="4.6" fill="' + col + '" stroke="#fff" stroke-width="1.3"/>'
            + '<path d="M' + fmt(q.x - 6) + ' ' + fmt(q.y) + ' H' + fmt(q.x + 6) + ' M' + fmt(q.x) + ' ' + fmt(q.y) + ' V' + fmt(q.y + 6) + '" stroke="#fff" stroke-width="1.2" fill="none"/>';
      } else {
        sym = '<rect x="' + fmt(q.x - 4.6) + '" y="' + fmt(q.y - 4.6) + '" width="9.2" height="9.2" fill="' + col + '" stroke="#fff" stroke-width="1.3" transform="rotate(45 ' + fmt(q.x) + ' ' + fmt(q.y) + ')"/>';
      }
      s.push('<g class="tl-ws-manfit" data-manfit="' + esc(f.id) + '">'
        + (fSel ? '<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="9" fill="none" stroke="#e11d48" stroke-width="1.6" stroke-dasharray="4,3"/>' : '')
        + sym
        + (fSel ? '<text x="' + fmt(q.x + 7) + '" y="' + fmt(q.y - 6) + '" font-size="9" font-weight="700" fill="#e11d48" font-family="system-ui" paint-order="stroke" stroke="#fff" stroke-width="2.5">已选 · 右键接管道</text>' : '')
        + '</g>');
    });
    return s.join('');
  }

  /* ---------- DOM / 视口 ---------- */
  function currentCTN() {
    if (typeof document === 'undefined') return null;   // Node 单测无 DOM
    return document.getElementById('tlWsContent');
  }
  function currentEL(ctn) { return ctn ? ctn.querySelector('svg') : null; }
  /* 2026-09-17（第五十三轮，用户要求取消该显示）：百分之元素 tlWsZoomPct 已移除，
     原 zoomPctEl 取值函数与 applyView 内的百分比写入行一并删除。 */

  function applyView(ctn, el) {
    el.style.transformOrigin = '0 0';
    el.style.transform = 'translate(' + fmt(view.x) + 'px,' + fmt(view.y) + 'px) scale(' + fmt(view.z) + ')';
    try { if (window.RyDrawingWorkspace) window.RyDrawingWorkspace.syncCamera(); } catch (e) { }
  }
  function baseFit(ctn, el) {
    var w = (ctn.clientWidth || 900) - 8;
    if (!(w > 120)) w = 900;
    var r = ctn.getBoundingClientRect();
    var h = (r.height || 480) - 8;
    if (!(h > 120)) h = 480;
    /* 2026-09-13 晚：铺满容器即可 —— svg 带 preserveAspectRatio="xMidYMid meet"，
       viewBox 与容器比例不同时图形自动等比居中（letterbox 留白在 SVG 内部），
       el 左上角仍位于容器原点 → zoomAt / 拖拽平移 / getScreenCTM 命中的坐标数学全部不变。
       （旧做法把 el 缩成适配尺寸，容器高出的部分空白，竖向工具轨加高画布后很难看。） */
    el.style.width = w + 'px';
    el.style.height = h + 'px';
  }
  function zoomAt(ctn, el, cx, cy, factor) {
    var nz = Math.max(ZMIN, Math.min(ZMAX, view.z * factor));
    if (nz === view.z) return;
    view.x = cx - (cx - view.x) * (nz / view.z);
    view.y = cy - (cy - view.y) * (nz / view.z);
    view.z = nz;
    applyView(ctn, el);
  }
  function requireSVG() {
    var ctn = currentCTN(), el = currentEL(ctn);
    if (!el) return null;
    return { ctn: ctn, el: el };
  }
  function zoomIn() { var t = requireSVG(); if (!t) return; var r = t.ctn.getBoundingClientRect(); zoomAt(t.ctn, t.el, r.width / 2, r.height / 2, 1.25); }
  function zoomOut() { var t = requireSVG(); if (!t) return; var r = t.ctn.getBoundingClientRect(); zoomAt(t.ctn, t.el, r.width / 2, r.height / 2, 0.8); }
  function zoomFit() {
    var t = requireSVG(); if (!t) return;
    view.z = 1; view.x = 0; view.y = 0;
    baseFit(t.ctn, t.el); applyView(t.ctn, t.el);
  }

  /* ---------- 手工层操作 ---------- */
  function rerenderKeepView() {
    var ctn = currentCTN(), el = currentEL(ctn);
    if (!ctn || !el || !lastDataRef) return;
    /* 只重建图形内容，保持视口变换不变 */
    var tmp = document.createElement('div');
    tmp.innerHTML = wsStripLabels(renderSVG(lastDataRef));
    var fresh = tmp.querySelector('svg');
    if (!fresh) return;
    /* ★ 2026-09-17（第四十二轮修正）：新 svg 必须继承旧 svg 的「铺满容器」尺寸。
       renderSVG 产出的 svg 只有 viewBox / preserveAspectRatio、没有 width/height 属性，
       铺满容器靠 baseFit() 写内联样式；重建时不补这一笔，新 svg 会落回 CSS 默认尺寸
       （宽 = 容器宽、高 = 按 viewBox 等比），画布内 letterbox 随之变化 → 整幅图在屏幕上跳位，
       而拾取 / 拖拽用的屏幕坐标与 getScreenCTM 基准随之错位（实测：点选管线后拖动失效，
       拖拽退化成画布平移；_autodrag 的 A4、_fitdrag 的 D4 报红）。
       窗口尺寸变化另有 resize 监听 baseFit+applyView 兜底，故此处继承旧值安全。 */
    if (el.style.width && el.style.height) {
      fresh.style.width = el.style.width; fresh.style.height = el.style.height;
    } else {
      baseFit(ctn, fresh);
    }
    el.parentNode.replaceChild(fresh, el);
    applyView(ctn, fresh);
    wireInteractions(ctn);
    updateCalChip('tlWsCalChip');
    if (selGroup !== null) applyGroupHighlight();     // 分组高亮在局部重渲染后保持
  }
  function commitDraft() {
    if (!draft || draft.pts.length < 2) { draft = null; updatePreview(); return false; }
    var m = EP.add(draft.kind, draft.pts, 'ws');   // 共享层 add → onChange 广播 → 本视图订阅重渲染
    draft = null;
    updatePreview();
    return !!m;
  }
  function cancelDraft() { draft = null; updatePreview(); }
  function undo() {
    return EP.removeLast('ws');
  }
  function clearManual() {
    return EP.clear('ws');
  }
  function setMode(m) {
    if (m !== 'main' && m !== 'branch') m = null;
    if (mode === m) m = null;                    // 再点同款 = 退出插入模式
    if (lineMode && m) setLineMode(null);        // 划线模式与管插入模式互斥（抢占「点管身」）
    mode = m;
    if (mode) clearFitMode();                    // 与配件插入模式互斥（第七十轮）
    if (!mode) cancelDraft();
    if (mode && multiMode) setMultiMode(false);   // 进插入模式自动退出多选（第五十八轮），否则点管身没反应
    if (mode && maskMode) setMaskMode(false);     // v162：同理退出遮蔽模式（否则点管身会被遮蔽吃掉）
    updatePreview();
    return mode;
  }
  /* 配件插入模式（2026-09-18 第七十轮，用户要求「右侧工具栏增加阀门/三通/弯头插入按钮」）：
     工具轨点按钮进入 → 点管线即在点击处插入 → 弯头吸附到该管线最近的折点/端头 → 再点同按钮或 Esc 退出。
     与画线模式 mode 互斥（点管线不会被拖管/加选抢走）；插入后保持模式，可连续布点。
     ★ 所有写入都落在共享 AE/EP 层（不走 tlDiagramData），不进水力计算与材料清单（红线不变）。 */
  function clearFitMode() {
    if (!fitMode) return fitMode;
    fitMode = null;
    if (typeof api.onFitModeChange === 'function') api.onFitModeChange(null);
    return fitMode;
  }
  function setFitMode(m) {
    if (m !== 'valve' && m !== 'tee' && m !== 'elbow' && m !== 'node') m = null;   /* v150：+node（节点=配件组合容器） */
    if (fitMode === m) m = null;                 // 再点同款 = 退出配件插入模式
    if (lineMode && m) setLineMode(null);        // 划线模式与配件插入模式互斥
    fitMode = m;
    if (fitMode) {
      if (mode) { mode = null; cancelDraft(); updatePreview(); if (typeof api.onModeChange === 'function') api.onModeChange(null); }
      if (multiMode) setMultiMode(false);        // 多选开关会把「点管身」吃掉
      if (maskMode) setMaskMode(false);          // v162：遮蔽模式同样会把「点管身」吃掉
    }
    if (typeof api.onFitModeChange === 'function') api.onFitModeChange(fitMode);
    return fitMode;
  }
  /* 划线模式（新增）：与配件插入/管插入/多选/遮蔽互斥；进入后节点吸附拖动画线。
     吸附只用节点圆点 N-##（不吸管道）；端点必须落在已有节点（空白处不画线）；线型=两点平面直线。 */
  function nodeScreenCenterOf(id) {
    var c = currentCTN();
    if (!c) return null;
    var all = c.querySelectorAll('[data-tlnode]');
    for (var i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-tlnode') === id) {
        var r = all[i].getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    }
    return null;
  }
  function ensureLineRubber() {
    if (lineRubber) return lineRubber;
    if (typeof document === 'undefined') return null;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('style', 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:9980;overflow:visible');
    var ln = document.createElementNS(ns, 'line');
    ln.setAttribute('stroke', '#7c3aed');
    ln.setAttribute('stroke-width', '2.5');
    ln.setAttribute('stroke-dasharray', '6 4');
    ln.setAttribute('stroke-linecap', 'round');
    svg.appendChild(ln);
    document.body.appendChild(svg);
    lineRubber = ln; lineRubberSvg = svg;
    return ln;
  }
  function hideLineRubber() { if (lineRubberSvg) lineRubberSvg.style.display = 'none'; }
  function setLineMode(v) {
    v = !!v;
    if (v) {
      /* 进入前退出其它会抢「点管身」的模式（它们内部不再回头清 lineMode：lineMode 在最后才置 true，避免递归） */
      if (mode) { mode = null; cancelDraft(); updatePreview(); if (typeof api.onModeChange === 'function') api.onModeChange(null); }
      if (fitMode) setFitMode(null);
      if (multiMode) setMultiMode(false);
      if (maskMode) setMaskMode(false);
      lineMode = true;
    } else {
      lineMode = false;
      hideLineRubber();
    }
    var btn = (typeof document !== 'undefined') ? document.getElementById('tlLineBtn') : null;
    if (btn) { btn.setAttribute('aria-pressed', lineMode ? 'true' : 'false'); btn.classList.toggle('active', lineMode); }
    var hint = (typeof document !== 'undefined') ? document.getElementById('tlWsHint') : null;
    if (hint) hint.textContent = lineMode
      ? '划线：节点上按住拖到另一节点松手=连线（自动吸附）；拖到空白处松手=把该节点移过去'
      : '点「阀门/三通/弯头/节点」后再点管线即插入配件';
    if (typeof api.onLineModeChange === 'function') api.onLineModeChange(lineMode);
    return lineMode;
  }
  function toggleLineMode() { return setLineMode(!lineMode); }
  function notifyChange() {
    if (typeof api.onManualChange === 'function') api.onManualChange(EP.count());
  }

  /* ---------- 拾取 / 选中 / 改长 / 删除（2026-09-15 阶段1）---------- */
  function selectedEntry() {
    var list = EP.list();
    for (var i = 0; i < list.length; i++) if (list[i].id === selId) return list[i];
    return null;
  }
  function selInfo() {
    var m = selectedEntry();
    if (m) return { id: m.id, kind: m.kind, kindLabel: m.kind === 'main' ? '主管' : '支管', len: m.len, pts: m.pts.length };
    /* 手工配件选中信息（MP-F##，2026-09-16） */
    if (selManFitId) {
      var mf = EP.fitById ? EP.fitById(selManFitId) : null;
      if (mf) {
        var fp = EP.fitPos(mf.id);
        return { manFit: true, id: mf.id, kind: mf.kind, kindLabel: MAN_FIT_LABEL[mf.kind] || '配件', pid: mf.pid, pipeName: mf.pid, atM: (mf.atM != null ? mf.atM : null), pipeLen: fp ? fp.hostLen : null };
      }
      return null;
    }
    /* 自动管线 / 图面配件选中信息（阶段2） */
    if (selFitId) {
      var f = null;
      (AE.fitsList() || []).forEach(function (x) { if (x.id === selFitId) f = x; });
      if (f) {
        var fpos = AE.pointAt(f.pid, lastDataRef, f.atM);
        return { fit: true, id: f.id, kind: f.kind, kindLabel: MAN_FIT_LABEL[f.kind] || '配件', pid: f.pid, pipeName: AE.pipeName(f.pid), atM: f.atM, pipeLen: fpos ? fpos.len : null };
      }
      return null;
    }
    if (selAutoId && lastDataRef) {
      var epts = AE.effPts(selAutoId, lastDataRef), bpts = AE.pipePts(selAutoId, lastDataRef);
      if (epts) {
        var info = { auto: true, pid: selAutoId, id: selAutoId, kindLabel: AE.pipeName(selAutoId), len: AE.polylineLen(epts), baseLen: bpts ? AE.polylineLen(bpts) : 0, pickAt: selAutoAt, od: AE.caliberOf ? AE.caliberOf(selAutoId) : null };
        /* v150：总管按主管接入点分段后，普通模式选中 = 所在段（信息卡显示「总管·第N段 + 段长」）。
           分段模型不可用（总管非直线/几何未就绪）→ 回退整管口径，行为与旧版一致。 */
        if (selAutoId === 'front' && selAutoSeg != null && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.segInfo === 'function') {
          var sg = window.RyTlPathMeasure.segInfo('front-' + selAutoSeg);
          if (sg && sg.len != null) {
            info.kindLabel = '总管·第' + (selAutoSeg + 1) + '段';
            info.len = sg.len;
            info.segIndex = selAutoSeg;
            info.pid = 'front-' + selAutoSeg;   /* v165：段 pid —— 宿主面板/右键/遮蔽写入都用它 */
            if (sg.od != null) info.od = sg.od;
          }
        }
        return info;
      }
    }
    return null;
  }
  /* 点 → 最近手工管线（tolM 米容差内），未命中返回 null */
  function pickPipe(p, tolM) {
    var best = null, bd = tolM;
    EP.list().forEach(function (m) {
      for (var i = 0; m.pts && i + 1 < m.pts.length; i++) {
        var c = closestOnSeg(p, m.pts[i], m.pts[i + 1]);
        var d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < bd) { bd = d; best = m; }
      }
    });
    return best;
  }
  /* 点 → 最近手工配件（tolM 米容差），未命中 null（2026-09-16） */
  function pickManFit(p, tolM) {
    if (!EP.fitsList) return null;
    var best = null, bd = tolM;
    EP.fitsList().forEach(function (f) {
      var a = EP.fitPos(f.id);
      if (!a) return;
      var d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d < bd) { bd = d; best = f; }
    });
    return best;
  }
  function selectManFit(id) {
    selId = null; selAutoId = null; selFitId = null;
    selManFitId = id || null;
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    return selManFitId;
  }
  /* ---------- 手工配件右键菜单（2026-09-16）：接管道（默认 1m，选中即改长）/换向/删除 ---------- */
  var ctxMenuEl = null;
  function closeCtxMenu() { if (ctxMenuEl) ctxMenuEl.style.display = 'none'; }
  function openCtxMenu(x, y, items, headerHtml) {
    if (typeof document === 'undefined') return;
    if (!ctxMenuEl) {
      ctxMenuEl = document.createElement('div');
      ctxMenuEl.id = 'tlWsManFitMenu';
      ctxMenuEl.style.cssText = 'display:none;position:fixed;z-index:9999;background:#fff;border:1px solid #cbd5e1;border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:4px;min-width:150px;font:12px/1.7 system-ui,sans-serif;color:#1f2937';
      document.body.appendChild(ctxMenuEl);
      document.addEventListener('click', closeCtxMenu, true);
      window.addEventListener('blur', closeCtxMenu);
    }
    var h = '';
    if (headerHtml) h += '<div style="padding:4px 10px 6px;border-bottom:1px solid #e2e8f0;margin-bottom:3px;color:#334155;line-height:1.6">' + headerHtml + '</div>';
    items.forEach(function (it, i) {
      h += '<button type="button" data-mfi="' + i + '"' + (it.disabled ? ' disabled' : '') + ' style="display:block;width:100%;text-align:left;border:0;background:none;padding:4px 10px;cursor:pointer;border-radius:4px;font:inherit;color:inherit' + (it.disabled ? ';opacity:.45;cursor:default' : '') + '">' + esc(it.label) + '</button>';
    });
    ctxMenuEl.innerHTML = h;
    ctxMenuEl.onclick = function (e) {
      var b = e.target.closest ? e.target.closest('button[data-mfi]') : null;
      if (!b) return;
      var it = items[Number(b.getAttribute('data-mfi'))];
      closeCtxMenu();
      if (it && !it.disabled && typeof it.fn === 'function') it.fn();
    };
    ctxMenuEl.style.display = 'block';
    ctxMenuEl.style.left = Math.max(4, Math.min(x, window.innerWidth - 170)) + 'px';
    ctxMenuEl.style.top = Math.max(4, y) + 'px';
    var r = ctxMenuEl.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) ctxMenuEl.style.top = Math.max(4, window.innerHeight - r.height - 12) + 'px';
  }
  /* [2026-10-27 用户指令取消] v98b 分区右键合并菜单 openZoneMergeMenu 整函数删除：
     「⊕ 合并为一组」项走 window.tlMergeIndices（inline-09 侧已同步删除），
     手动合并入口取消后本函数无调用方。恢复方式：git 历史恢复本函数 + 上方右键接线块。 */
  /* 接管道：从配件锚点引出新管段（宿主管 kind，默认 5m，创建即选中 → 工具栏改长可直接输入）。
     挂 branchId 链到配件：配件（沿管弧长/换向）或宿主管移动时，syncBranchPipes 把支管起点对齐锚点整体平移。 */
  var BRANCH_SPAWN_LEN = 5;   /* 接管道引出长度（米）：菜单文案与几何共用同一处，防再次漂移 */
  function attachBranchPipe(fitId) {
    var a = EP.fitPos(fitId);
    if (!a || !a.dir) return null;
    var m = EP.add(a.kind, [{ x: a.x, y: a.y }, { x: a.x + a.dir.x * BRANCH_SPAWN_LEN, y: a.y + a.dir.y * BRANCH_SPAWN_LEN }], 'ws');
    if (m) {
      var f0 = EP.fitById(fitId); if (f0) f0.branchId = m.id;   // 链：三通 <-> 支管（深拷贝序列化自动持久化）
      select(m.id);
    }
    return m;
  }
  /* 自动配件（A-F## 三通/阀门）接管道：从配件锚点沿管线切线垂直方向（屏幕朝上侧）引出 5m 手动支管
     （默认 5m，创建即选中 → 工具栏改长可直接输入，与手工配件 attachBranchPipe 同口径）；
     走手工管层（EP），不写回 tlDiagramData，不影响三级简图/材料清单数据；可继续右键延长/改长（链式）。 */
  function attachAutoBranchPipe(fitId) {
    var f = null;
    (AE.fitsList() || []).forEach(function (x) { if (x.id === fitId) f = x; });
    if (!f || !lastDataRef) return null;
    var a = AE.pointAt(f.pid, lastDataRef, f.atM);
    if (!a) return null;
    var pts = AE.effPts(f.pid, lastDataRef);
    var L = AE.polylineLen(pts);
    var p1 = AE.pointAt(f.pid, lastDataRef, Math.max(0, f.atM - 0.05));
    var p2 = AE.pointAt(f.pid, lastDataRef, Math.min(L, f.atM + 0.05));
    var tx = p2.x - p1.x, ty = p2.y - p1.y;
    var tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    /* 垂直方向两组，取「屏幕朝上侧」（y 为负）的一支；平局取 x 负（左） */
    var c0 = { x: -ty, y: tx }, c1 = { x: ty, y: -tx };
    var bd = c0;
    if (c0.y > 0 && c1.y < 0) bd = c1;
    else if (c0.y >= 0 && c0.y === c1.y && c0.x > 0) bd = c1;
    var m = EP.add('branch', [{ x: a.x, y: a.y }, { x: a.x + bd.x * BRANCH_SPAWN_LEN, y: a.y + bd.y * BRANCH_SPAWN_LEN }], 'ws');
    if (m) { f.branchId = m.id; select(m.id); }   // 链：自动三通/阀门 <-> 支管
    return m;
  }
  /* 点在管线上的沿管弧长（米） */
  function alongOnPts(pts, p) {
    var total = 0, best = Infinity, along = 0;
    for (var i = 0; i + 1 < pts.length; i++) {
      var c = closestOnSeg(p, pts[i], pts[i + 1]);
      var d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < best) { best = d; along = total + Math.hypot(c.x - pts[i].x, c.y - pts[i].y); }
      total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    }
    return along;
  }
  function openManFitMenu(fitId, x, y) {
    var f = EP.fitById(fitId);
    if (!f) return;
    var items = [];
    /* 内部拐点弯头（f.vi）没有「延伸出去的端头」，接管道会画在自身管身上 → 不给这一项（第七十轮） */
    if (f.kind === 'tee' || (f.kind === 'elbow' && !Number.isInteger(f.vi))) items.push({ label: ('🔗 接管道（默认 ' + BRANCH_SPAWN_LEN + 'm）'), fn: function () { attachBranchPipe(fitId); } });
    if (f.kind === 'tee') items.push({ label: '⇄ 分支换向', fn: function () { EP.flipFit(fitId, 'ws'); } });
    items.push({ label: '🗑 删除' + (MAN_FIT_LABEL[f.kind] || '配件'), fn: function () {
      if (f.branchId) EP.remove(f.branchId, 'ws');   // 删三通连带删接出的支管
      EP.removeFit(fitId, 'ws');
      if (selManFitId === fitId) { selManFitId = null; if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null); }
    } });
    openCtxMenu(x, y, items);
  }
  /* 自动配件（三通/阀门）右键菜单：接管道（默认 1m）/ 删除（2026-09-16 补：原只有手工配件才接管道） */
  function openAutoFitMenu(fitId, x, y) {
    var f = null;
    (AE.fitsList() || []).forEach(function (z) { if (z.id === fitId) f = z; });
    if (!f) return;
    var items = [];
    if (f.kind === 'tee' && AE.setFitSpin) {   /* 图面三通第三口旋转。 */
      items.push({ label: '↻ 第三口 +15°（绕管道轴）', fn: function () { AE.setFitSpin(fitId, (AE.fitSpinOf(fitId) || 0) + 15, 'ws-menu'); } });
      items.push({ label: '↺ 第三口 -15°（绕管道轴）', fn: function () { AE.setFitSpin(fitId, (AE.fitSpinOf(fitId) || 0) - 15, 'ws-menu'); } });
      items.push({ label: '⌂ 复位第三口（垂直管道）', fn: function () { AE.setFitSpin(fitId, 0, 'ws-menu'); } });
    }
    items.push({ label: ('🔗 接管道（默认 ' + BRANCH_SPAWN_LEN + 'm）'), fn: function () { attachAutoBranchPipe(fitId); } });
    items.push({ label: '🗑 删除' + (MAN_FIT_LABEL[f.kind] || '配件'), fn: function () {
      if (f.branchId) EP.remove(f.branchId, 'ws');   // 删三通/阀门连带删接出的支管
      var ok = AE.removeFitting(fitId, 'ws');
      if (ok) { if (selFitId === fitId) selFitId = null; rerenderKeepView(); if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null); }
    } });
    openCtxMenu(x, y, items);
  }
  function openManPipeMenu(m, raw, x, y) {
    var d0 = Math.hypot(raw.x - m.pts[0].x, raw.y - m.pts[0].y);
    var dn = Math.hypot(raw.x - m.pts[m.pts.length - 1].x, raw.y - m.pts[m.pts.length - 1].y);
    var endIdx = d0 <= dn ? 0 : 1;
    var items = [
      { label: '＋ 在此处加三通', fn: function () { EP.addFit('tee', m.id, { atM: alongOnPts(m.pts, raw) }, 'ws'); } },
      { label: '⌐ ' + (endIdx ? '终点' : '起点') + '加弯头', fn: function () { EP.addFit('elbow', m.id, { end: endIdx }, 'ws'); } },
      { label: '✎ 改长度…', fn: function () {
          var info = selInfo();
          var v = prompt('新总长度（米）——前段保持不动，末段沿原方向拉伸/收缩', info && info.len != null ? info.len.toFixed(1) : '1');
          if (v === null) return;
          if (!setSelLength(parseFloat(v))) alert('改长失败：请输入大于前段总长的正数');
        } },
      { label: '🗑 删除管线', fn: function () { EP.remove(m.id, 'ws'); } }
    ];
    openCtxMenu(x, y, items);
  }
  function select(id) {
    selId = id || null;
    if (selId) { selAutoId = null; selFitId = null; }   // 手工选中与自动/配件互斥（阶段2）
    rerenderKeepView();          // 重画高亮（虚线加粗）
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    return selId;
  }
  /* 选中自动管线（pid + 点击位置沿管弧长）（阶段2）；v150：front → 按分段模型定位所在段 */
  function selectAuto(pid, along) {
    selId = null; selFitId = null;
    selAutoId = pid || null; selAutoAt = along || 0;
    selAutoSeg = null;
    if (selAutoId === 'front' && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.segIndexAt === 'function') {
      var si = window.RyTlPathMeasure.segIndexAt(selAutoAt);
      if (si != null) selAutoSeg = si;
    }
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    return selAutoId;
  }
  /* 选中图面配件（A-F##）（阶段2） */
  function selectFit(id) {
    selId = null; selAutoId = null;
    selFitId = id || null;
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    return selFitId;
  }
  /* 清空全部选中（点空处；保持旧「点击即重渲染+通知」口径） */
  function clearSel() {
    selId = null; selAutoId = null; selFitId = null; selManFitId = null; selNodeId = null; selAutoSeg = null;
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    exitMulti();   // 清空选中同时退出多选（第三十九轮）
  }
  /* 同类型管道多选（2026-09-17 第三十九轮）：selSet 存自动管线 pid；整体改径 + 长度求和 */
  /* v163：总管段 pid 'front-N'（多选分段选择）归入 front 类型 */
  function pipeType(pid) { return (pid === 'front' || /^front-\d+$/.test(String(pid))) ? 'front' : (String(pid).indexOf('main-') === 0 ? 'main' : 'branch'); }
  /* v163：总管段 pid 归一化 —— AE 只认整管 'front'，段 pid 的改径/清改径统一落到整管（去重） */
  function normSegPids(pids) {
    var out = [], seen = {};
    (pids || []).forEach(function (pid) {
      var p = /^front-\d+$/.test(String(pid)) ? 'front' : pid;
      if (!seen[p]) { seen[p] = 1; out.push(p); }
    });
    return out;
  }
  function exitMulti() {
    if (selSet.length) {
      selSet = [];
      if (typeof api.onMultiSelect === 'function') api.onMultiSelect(null);
    }
  }
  /* v163：总管段 'front-N' 长度 = 分段模型段长（AE.effPts 不认段 pid，整管口径会算错） */
  function segLenOf(pid) {
    var m = /^front-(\d+)$/.exec(String(pid));
    if (!m || !window.RyTlPathMeasure || typeof window.RyTlPathMeasure.segInfo !== 'function') return null;
    var sg = window.RyTlPathMeasure.segInfo(pid);
    return (sg && sg.len != null) ? sg.len : null;
  }
  function selSetInfo() {
    if (!selSet.length || !lastDataRef) return null;
    var total = 0;
    selSet.forEach(function (pid) {
      var epts = AE.effPts(pid, lastDataRef);
      if (epts) total += AE.polylineLen(epts);
      else { var sl = segLenOf(pid); if (sl != null) total += sl; }
    });
    return { count: selSet.length, type: pipeType(selSet[0]), totalLen: total, pids: selSet.slice() };
  }
  function toggleSelSet(pid) {
    if (!lastDataRef || !pid) return;
    var t = pipeType(pid);
    selId = null; selAutoId = null; selFitId = null; selManFitId = null;   // 多选态只以 selSet 高亮
    if (selSet.length && pipeType(selSet[0]) !== t) selSet = [pid];        // 不同类型 → 重置为新类型起点
    else {
      var i = selSet.indexOf(pid);
      if (i >= 0) selSet.splice(i, 1); else selSet.push(pid);
    }
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null);
    if (typeof api.onMultiSelect === 'function') api.onMultiSelect(selSetInfo());
  }
  function deleteSelected() {
    if (selManFitId) { var okf = EP.removeFit(selManFitId, 'ws'); selManFitId = null; return okf; }   // 手工配件（2026-09-16）
    if (!selId) return false;
    var ok = EP.remove(selId, 'ws');
    selId = null;
    return ok;
  }
  /* 就地改长：前段保持不动，末段沿原方向拉伸/收缩到目标总长（米） */
  function setSelLength(v) {
    var L = Number(v);
    if (!isFinite(L) || L <= 0) return false;
    if (selAutoId) return AE.setLen(selAutoId, L, lastDataRef, 'ws');   // 自动管线：共享编辑层覆盖式改长（阶段2）
    var m = selectedEntry();
    if (!m || !EP.update) return false;
    var pts = m.pts;
    if (!pts || pts.length < 2) return false;
    var fixed = 0;
    for (var i = 0; i + 2 < pts.length; i++) fixed += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (L <= fixed + 0.05) return false;   // 目标总长 ≤ 已有前段和，无法只动末段
    var ok = EP.update(m.id, function (e) {
      var p = e.pts;
      var dx = p[p.length - 1].x - p[p.length - 2].x, dy = p[p.length - 1].y - p[p.length - 2].y;
      var dl = Math.hypot(dx, dy) || 1;
      var seg = L - fixed;
      p[p.length - 1] = { x: p[p.length - 2].x + dx / dl * seg, y: p[p.length - 2].y + dy / dl * seg };
      e.len = Math.round(L * 100) / 100;
    }, 'ws');
    return !!ok;
  }

  /* ---------- 自动管线拾取（共享编辑层，2026-09-15 阶段2）---------- */
  function rawDataPoint(el, e) {
    var u = svgUserPoint(el, e.clientX, e.clientY);
    if (!u || !viewState) return null;
    return userToData(u);
  }
  /* ---------- [v242] 双击「地块轮廓外面」= 退出块编辑（回「成组管路」页） ----------
     用户原话：「…类似CAD那种，双击进入块编辑，或者是在布局的窗口内双击进入图纸编辑，
               在视口外面 双击就退出了。」
     ★ [v242 更正] 用户随后更正了落点：「我这里双击进入的是二级页面，不是三级页面，更正一下。」
       ⇒ **本页这一下不再是「双击手势的对称另一半」**：从成组页双击地块进的是**二级页**
         （grEnterPlotL2 → pipePlanSection，分区线在那边才拖得动），本页只是「▶ 进入三级页」
         按钮那条路的目标。两半的对称关系因此落在：成组页双击 ↔ 二级页双击轮廓外
         （index.html 的 ppCanExitByDbl / ppExitToGroupPage）。
       这一下保留的理由：从「▶ 进入三级页」按块进来时（window.__runyeTlBlock != null），
       用户同样会顺手双击轮廓外想回去 —— 保留一致的 CAD 手感。
       单独进三级页时没有「上一页」可退，双击仍保持原义 = 适应窗口（zoomFit）。
     ★ 判据用渲染时记录的 viewState.poly（与命中测试同源，不另写一份几何）；
       拿不到轮廓 / 拿不到点 / 轮廓不合法的情形一律【当作在图上】，绝不误退出。
     ★ 为什么不是「双击整个画布就退出」：地块轮廓外本来还有说明框、材料表等图面内容，
       一刀切会把这些区域也变成退出键，用户想双击放大会被弹出页面。 */
  function wsPointInPlot(el, e) {
    var poly = (viewState && viewState.poly) || [];
    if (poly.length < 3) return true;
    var p = rawDataPoint(el, e);
    if (!p) return true;
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if (!a || !b) return true;
      if (((a.y > p.y) !== (b.y > p.y)) &&
        (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) inside = !inside;
    }
    return inside;
  }
  function wsExitBlockEdit(el, e) {
    if (typeof window === 'undefined' || !el) return false;
    if (window.__runyeTlBlock == null) return false;
    if (typeof window.grBackFromTl !== 'function') return false;
    if (wsPointInPlot(el, e)) return false;
    window.grBackFromTl();
    return true;
  }
  /* ---------- [v1059] 显示偏移辅助层 ----------
   * 主管/支管线体的唯一可见绘制层在二级平面画布，且按 ppGetPipeDisplayGeometry
   * 画成偏移副本（±gap/2，用户拍板「假象显示」）；三级工作区线体已透明化（M13）。
   * 本层所有叠加元素（节点/连线/配件标记/改径套壳/长度标注/选中高亮）若仍按
   * 设计几何（effPts）定位，就会整体悬空 10m——用户实测「节点捕捉不到主管、
   * 不能在主管上移动」。此处统一换算：dispShiftOf(pid) 取该管的刚体平移向量，
   * dispPts/dispPointAt 输出显示位；拾取与拖拽投影按同口径反算，保证点得到、
   * 拖得动、松手落在可见主管线上。front（手绘总管）不走配对偏移，恒零向量。 */
  var _dispShiftCache = null;
  function dispShiftMap() {
    if (_dispShiftCache) return _dispShiftCache;
    var out = {};
    try {
      var RG = (typeof window !== 'undefined') ? window.RyMainBranchGap : null;
      var gap = (RG && typeof RG.m === 'function') ? RG.m() : 20;
      var G = (typeof window !== 'undefined') ? window.ppGetPipeDisplayGeometry : null;
      if (G && lastDataRef && Array.isArray(lastDataRef.mainPipes)) {
        var disp = G(lastDataRef.mainPipes, lastDataRef.branchPipes, lastDataRef.valves, gap);
        (disp.main || []).forEach(function (l, i) {
          var src = lastDataRef.mainPipes[i];
          if (l && l[0] && src && src[0]) out['main-' + i] = { x: l[0].x - src[0].x, y: l[0].y - src[0].y };
        });
        (disp.branch || []).forEach(function (l, i) {
          var src = lastDataRef.branchPipes[i];
          if (l && l[0] && src && src[0]) out['branch-' + i] = { x: l[0].x - src[0].x, y: l[0].y - src[0].y };
        });
      }
    } catch (eDisp) { out = {}; }
    _dispShiftCache = out;
    return out;
  }
  function dispShiftOf(pid) { var m = dispShiftMap(); return (pid && m[pid]) || { x: 0, y: 0 }; }
  function dispShiftApply(pid, p) { if (!p) return p; var d = dispShiftOf(pid); return (d.x || d.y) ? { x: p.x + d.x, y: p.y + d.y } : p; }
  /* 显示口径的管有效几何：effPts + 刚体平移（弧长不变，桩号口径不受影响） */
  function dispPts(pid, data) {
    var ep = AE.effPts(pid, data);
    if (!ep) return null;
    var d = dispShiftOf(pid);
    return (d.x || d.y) ? ep.map(function (p) { return { x: p.x + d.x, y: p.y + d.y }; }) : ep;
  }
  function dispPointAt(pid, data, atM) { return dispShiftApply(pid, AE.pointAt(pid, data, atM)); }
  /* 拾取/拖拽反算：鼠标显示位 → 设计几何位（投影求桩号前先减掉偏移） */
  function dispShiftUndo(pid, p) { if (!p) return p; var d = dispShiftOf(pid); return (d.x || d.y) ? { x: p.x - d.x, y: p.y - d.y } : p; }

  /* 点 → 最近自动管线（显示几何，tolM 米）：{pid, along}；仅底图克隆路径启用 */
  function pickAutoPipe(p, tolM) {
    var data = lastDataRef;
    if (!data || !viewState || !viewState.base) return null;
    var best = null, bd = tolM;
    AE.allPids(data).forEach(function (pid) {
      var epts = dispPts(pid, data);
      if (!epts) return;
      for (var i = 0; i + 1 < epts.length; i++) {
        var c = closestOnSeg(p, epts[i], epts[i + 1]);
        var d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < bd) {
          bd = d;
          var loc = AE.locate(pid, data, dispShiftUndo(pid, c));   /* [v1059] 显示位反算设计几何求桩号 */
          best = { pid: pid, along: loc ? loc.along : 0 };
        }
      }
    });
    return best;
  }
  /* 点 → 最近图面配件（tolM 米）：配件标记在管线上方，先于管线命中 */
  function pickAutoFit(p, tolM) {
    var data = lastDataRef;
    if (!data || !viewState || !viewState.base) return null;
    var best = null, bd = Math.max(tolM, 0.8);
    (AE.fitsList() || []).forEach(function (f) {
      var pos = dispPointAt(f.pid, data, f.atM);
      if (!pos) return;
      var d = Math.hypot(pos.x - p.x, pos.y - p.y);
      if (d < bd) { bd = d; best = f; }
    });
    return best;
  }

  /* ---------- 节点（v150，RyTlNodes：节点=配件组合容器，图面只画圆点）---------- */
  /* 节点图面位置：pid + atM（改长后超出管长 → 贴末端显示），**显示米坐标**（含偏移副本平移，
     v1059——用户实测「节点捕捉不到主管」：线体显示层已偏移，节点必须落在同一显示口径上）；
     不可用返回 null。桩号（atM）口径不变——偏移是刚体平移，弧长恒等。 */
  function nodePos(nd) {
    if (!nd || !lastDataRef) return null;
    var ep = AE.effPts(nd.pid, lastDataRef);
    if (!ep) return null;
    var L = AE.polylineLen(ep);
    return dispPointAt(nd.pid, lastDataRef, Math.max(0, Math.min(nd.atM, L)));
  }
  /* 点 → 最近节点（tolM 米容差）：{id, node, pos}；未命中 null */
  function pickNode(p, tolM) {
    if (!window.RyTlNodes || !lastDataRef || typeof window.RyTlNodes.list !== 'function') return null;
    var best = null, bd = Math.max(tolM, 0.8);
    window.RyTlNodes.list().forEach(function (nd) {
      if (nd && nd.autoValve) return;   /* [v1131] 阀门自动节点：设计侧不可点选（不画红点也不可命中，面板只服务手动节点） */
      var pos = nodePos(nd);
      if (!pos) return;
      var d = Math.hypot(pos.x - p.x, pos.y - p.y);
      if (d < bd) { bd = d; best = { id: nd.id, node: nd, pos: pos }; }
    });
    return best;
  }
  /* 选中节点：清其它选中态 → 重渲染（节点高亮环）→ 通知页面清信息卡 → 弹节点配件面板 */
  function selectNode(id, cx, cy) {
    selId = null; selAutoId = null; selFitId = null; selManFitId = null; selAutoSeg = null;
    selNodeId = id || null;
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null);
    if (selNodeId && window.RyTlNodes && typeof window.RyTlNodes.openPanel === 'function') {
      window.RyTlNodes.openPanel(selNodeId, cx, cy);
    }
    return selNodeId;
  }

  /* ---------- 配件插入模式的命中小工具（2026-09-18 第七十轮）---------- */
  /* 点 → 最近管线（自动层 AE + 手工层 EP 一起比，取真正最近的）：
     {layer:'auto', pid, along} | {layer:'manual', id, atM, pts}；未命中返回 null。 */
  function pickAnyPipe(p, tolM) {
    var best = null, bd = tolM;
    function consider(d, rec) { if (d < bd) { bd = d; best = rec; } }
    EP.list().forEach(function (m) {
      if (!m.pts || m.pts.length < 2) return;
      var pre = 0;
      for (var i = 0; i + 1 < m.pts.length; i++) {
        var c = closestOnSeg(p, m.pts[i], m.pts[i + 1]);
        consider(Math.hypot(c.x - p.x, c.y - p.y), { layer: 'manual', id: m.id, pts: m.pts,
          atM: pre + Math.hypot(c.x - m.pts[i].x, c.y - m.pts[i].y) });
        pre += Math.hypot(m.pts[i + 1].x - m.pts[i].x, m.pts[i + 1].y - m.pts[i].y);
      }
    });
    if (lastDataRef && viewState && viewState.base) {
      AE.allPids(lastDataRef).forEach(function (pid) {
        var epts = dispPts(pid, lastDataRef);   /* [v1059] 命中显示几何 */
        if (!epts) return;
        for (var i = 0; i + 1 < epts.length; i++) {
          var c = closestOnSeg(p, epts[i], epts[i + 1]);
          var loc = AE.locate(pid, lastDataRef, dispShiftUndo(pid, c));   /* [v1059] 反算回设计几何求桩号 */
          consider(Math.hypot(c.x - p.x, c.y - p.y), { layer: 'auto', pid: pid, pts: epts, along: loc ? loc.along : 0 });
        }
      });
    }
    return best;
  }
  /* 折线上距 p 最近的顶点（端头或内部拐点）→ {vi, atM, end}：弯头落点吸附用 */
  function nearestVertex(pts, p) {
    if (!pts || !pts.length) return null;
    var best = -1, bd = Infinity;
    for (var i = 0; i < pts.length; i++) {
      var d = Math.hypot(pts[i].x - p.x, pts[i].y - p.y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0) return null;
    var pre = 0;
    for (var j = 0; j < best; j++) pre += Math.hypot(pts[j + 1].x - pts[j].x, pts[j + 1].y - pts[j].y);
    return { vi: best, atM: pre, end: (best === 0 ? 0 : (best === pts.length - 1 ? 1 : null)) };
  }
  /* 插入配件：命中记录 → 新配件 id（写共享层并广播，两视图自动重渲染），失败返回 null。
     自动管线写 AE（tee/valve/elbow 全支持）；手工管线写 EP（弯头用 end/vi，其余用弧长 atM）。 */
  function insertFitAt(hit, p) {
    if (!hit || !fitMode) return null;
    var kind = fitMode, id = null;
    if (kind === 'node') {                       /* v150：节点=配件组合容器，只画圆点；仅自动管线支持 */
      if (hit.layer !== 'auto' || !window.RyTlNodes || typeof window.RyTlNodes.addAt !== 'function') return null;
      var nn = window.RyTlNodes.addAt(hit.pid, hit.along);
      if (nn) selectNode(nn.id);                 // 建完即选中并弹配件面板
      return nn ? nn.id : null;
    }
    if (hit.layer === 'auto' && lastDataRef) {
      var at = hit.along;
      if (kind === 'elbow') {                    // 弯头：吸附到该管线最近的折点/端头
        var nv = nearestVertex(AE.effPts(hit.pid, lastDataRef) || [], p || { x: 0, y: 0 });
        if (nv) at = nv.atM;
      }
      var nf = AE.addFitting(kind, hit.pid, at, lastDataRef, 'ws');
      if (nf) { selManFitId = null; id = nf.id; selectFit(id); }
    } else if (hit.layer === 'manual') {
      var mf = null;
      if (kind === 'elbow') {
        var m = EP.pipeById ? EP.pipeById(hit.id) : null;
        var nv2 = nearestVertex((m && m.pts) || [], p || { x: 0, y: 0 });
        if (nv2 && nv2.end !== null) mf = EP.addFit('elbow', hit.id, { end: nv2.end }, 'ws');
        else if (nv2) mf = EP.addFit('elbow', hit.id, { vi: nv2.vi }, 'ws');   // 内部拐点
      } else {
        mf = EP.addFit(kind, hit.id, { atM: hit.atM }, 'ws');
      }
      if (mf) { id = mf.id; selectManFit(id); }
    }
    return id;
  }

  /* ---------- 指针坐标 → 数据坐标（米） ---------- */
  function svgUserPoint(el, clientX, clientY) {
    try {
      var pt = el.createSVGPoint(); pt.x = clientX; pt.y = clientY;
      var m = el.getScreenCTM(); if (!m) return null;
      var p = pt.matrixTransform(m.inverse());
      return { x: p.x, y: p.y };
    } catch (e) { return null; }
  }
  function userToData(u) {
    if (!u || !viewState) return null;
    return { x: u.x / viewState.k - viewState.ox, y: u.y / viewState.k - viewState.oy };
  }
  function snapTolUnits(el) {
    /* 12 屏幕像素对应的 viewBox 单位数（getScreenCTM.a = 每像素单位数，含 CSS 缩放） */
    try { var m = el.getScreenCTM(); if (m && m.a) return SNAP_PX * m.a; } catch (e) {}
    return SNAP_PX;
  }
  function dataPointFromEvent(el, e) {
    var u = svgUserPoint(el, e.clientX, e.clientY);
    if (!u || !viewState) return null;
    var d = userToData(u);
    var tolM = snapTolUnits(el) / viewState.k;   // 吸附半径换算到米
    return pickSnap(d, viewState.snapPts, tolM);
  }

  /* ---------- 横竖锁定（2026-09-16）：新点约束为与上一点水平/垂直 ----------
   * 取 |dx|、|dy| 中较大者的轴（偏差小的方向让位）；吸附点恰可直连（已横/竖）原样保留。
   * force：undefined = 按 orthoLock 开关；布尔 = 按住 Shift 临时取反。 */
  function applyOrtho(p, force) {
    if (!p) return p;
    var on = (force === undefined) ? orthoLock : force;
    if (!on || !draft || !draft.pts.length) return p;
    var last = draft.pts[draft.pts.length - 1];
    if (p.x === last.x || p.y === last.y) return p;
    return Math.abs(p.x - last.x) >= Math.abs(p.y - last.y)
      ? { x: p.x, y: last.y }
      : { x: last.x, y: p.y };
  }
  /* ---------- 预览（进行中折线 + 吸附提示） ---------- */
  function updatePreview(cursorData, noSnap) {
    var ctn = currentCTN(); if (!ctn) return;
    var g = ctn.querySelector('#tlWsPreview'); if (!g) return;
    if (!draft || !viewState) { g.innerHTML = ''; return; }
    var pts = draft.pts.slice();
    var snapHit = null;
    if (cursorData) {
      var el = currentEL(ctn);
      var tolM = snapTolUnits(el) / viewState.k;
      var hit = noSnap ? cursorData : pickSnap(cursorData, viewState.snapPts, tolM);
      if (hit !== cursorData) snapHit = hit;
      pts.push(hit);
    }
    function T(p) { return { x: (p.x + viewState.ox) * viewState.k, y: (p.y + viewState.oy) * viewState.k }; }
    var s = '';
    if (pts.length) {
      var d = '';
      pts.forEach(function (p, i) { var q = T(p); d += (i ? 'L' : 'M') + fmt(q.x) + ' ' + fmt(q.y); });
      s += '<path d="' + d + '" fill="none" stroke="' + COLORS.draft + '" stroke-width="2" stroke-dasharray="6,4" opacity="0.9"/>';
      pts.forEach(function (p) { var q = T(p); s += '<circle cx="' + fmt(q.x) + '" cy="' + fmt(q.y) + '" r="2.6" fill="' + COLORS.draft + '"/>'; });
    }
    if (snapHit) { var q2 = T(snapHit); s += '<circle cx="' + fmt(q2.x) + '" cy="' + fmt(q2.y) + '" r="5" fill="none" stroke="' + COLORS.snap + '" stroke-width="1.6" stroke-dasharray="2,2"/>'; }
    g.innerHTML = s;
  }

  /* ---------- 交互接线 ---------- */
  function wireInteractions(ctn) {
    if (ctn._tlwsWired) return;
    ctn._tlwsWired = true;
    ctn.style.touchAction = 'none';
    ctn.tabIndex = -1;
    ctn.addEventListener('wheel', function (e) {
      var el = currentEL(ctn); if (!el) return;
      e.preventDefault();
      var r = ctn.getBoundingClientRect();
      zoomAt(ctn, el, e.clientX - r.left, e.clientY - r.top, e.deltaY > 0 ? 0.9 : 1.1);
    }, { passive: false });

    var drag = null, downPos = null;
    ctn.addEventListener('pointerdown', function (e) {
      var el = currentEL(ctn); if (!el) return;
      try { ctn.focus({ preventScroll: true }); } catch (err) { ctn.focus(); }
      downPos = { x: e.clientX, y: e.clientY };
      suppressAutoPick = false;                  // 每次按下重新开始（第五十八轮）
      /* 配件插入模式（2026-09-18 第七十轮）：工具轨已选好类型 → 点管线即在点击处插入。
         必须排在配件拖动/管身拖动/平移之前，否则点管身会被它们截走；
         点空白不退出模式（便于连续布点），退出靠再点按钮或 Esc。 */
      /* 划线模式（新增）：在节点圆点上按下→进入画线拖动（吸附起点）；未按在节点上则放行（可平移/点连线） */
      if (e.button === 0 && lineMode && viewState && viewState.base && lastDataRef) {
        var rawLL = rawDataPoint(el, e);
        var nhLL = rawLL ? pickNode(rawLL, snapTolUnits(el) / viewState.k) : null;
        if (nhLL) {
          var scLL = nodeScreenCenterOf(nhLL.id) || { x: e.clientX, y: e.clientY };
          /* [v827] 划线模式下也要能拖节点（用户：「平时是可以拖动的，划线之后就不能拖动了」）。
             手势判别沿用划线本意：**拖到另一个节点松手 = 连线**（与旧行为完全一致）；
             **拖到空白处松手 = 把节点移过去**（新增能力）。
             ⇒ 起点节点在拖动过程中**不跟随**（跟了就会贴在指针下，永远吸附到自己、
             连不成线），只在松手那一刻落位；拖动中给桩号提示，让用户知道"松手会移到这"。
             startAtM 记下来是为了「连线成功时把节点还原」——用户只是想连根线，不是想挪节点。 */
          var ndLL = (window.RyTlNodes && typeof window.RyTlNodes.nodeById === 'function') ? window.RyTlNodes.nodeById(nhLL.id) : null;
          lineDrag = { fromId: nhLL.id, pid: ndLL ? ndLL.pid : null, startAtM: ndLL ? ndLL.atM : null,
            pointerId: e.pointerId, moved: false, sx: e.clientX, sy: e.clientY, fromScreen: scLL };
          suppressAutoPick = true;
          var rbLL = ensureLineRubber();
          if (rbLL) {
            lineRubberSvg.style.display = 'block';
            rbLL.setAttribute('x1', scLL.x); rbLL.setAttribute('y1', scLL.y);
            rbLL.setAttribute('x2', scLL.x); rbLL.setAttribute('y2', scLL.y);
          }
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errLL) {} }
          e.preventDefault();
          return;
        }
        /* 未按在节点上：不拦截（允许平移 / 点连线弹面板） */
      }
      if (e.button === 0 && fitMode && !mode && viewState && viewState.base && lastDataRef) {
        /* v156（2026-09-29 用户报「之前连接线可以选择管径的，怎么没有了」）：
           点连线命中带 → 弹连线面板（选管径），必须排在配件插入之前。
           原来这个判断只写在**普通模式分支**里，于是在 ◉ 节点 / 阀门 / 三通 / 弯头 模式下
           点连线会被 pickAnyPipe → insertFitAt 截走：实测点连线中段不但没弹面板，
           还**多插了一个节点**（节点数 2→3）。
           用 e.target.closest 精确判定：命中带是 12px 透明功能层且在最上层，只有鼠标真的
           落在它上面才生效 ⇒ 对「点管子插配件」零影响。
           （技能 §2.143：任何「更具体的目标」都必须排在「更宽泛的目标」之前。） */
        var tLkFit = e.target && e.target.closest ? e.target.closest('[data-tllinkhit]') : null;
        if (tLkFit && window.RyTlNodes && typeof window.RyTlNodes.openLinkPanel === 'function') {
          suppressAutoPick = true;
          window.RyTlNodes.openLinkPanel(tLkFit.getAttribute('data-tllinkhit'), e.clientX, e.clientY);
          e.preventDefault();
          return;
        }
        var rawFitPt = rawDataPoint(el, e);
        if (rawFitPt) {
          /* v150：节点模式下点已有节点 → 不重复插入。
             v155（2026-09-29 用户第二次报「节点在管道上还是不能拖动」）：
             原来这一行是 selectNode(nh.id, …) + return，把「节点模式下的拖动」整个截走 ——
             CDP 真实鼠标事件实测：pointerdown 命中节点即弹面板并 return，pointermove 全部落到
             管线上，moveNode 调用 0 次、桩号 43.5 纹丝不动；同一个节点切到普通模式拖得动（8 次）。
             改为与普通模式（v151）同款「起拖」：拖动 → 沿管实时移动改桩号；不拖直接抬起 →
             由既有 pointerup 的 !wasMovedNd → selectNode 兜住，点击弹面板行为零变化；
             点空管仍走 pickAnyPipe → insertFitAt，连续布点也零变化。
             （技能 §2.143：改动拖动分支必须逐条核对——本分支命中节点后立即 return，
              后面的配件拖动 / 手工配件 / 管身拖动 / 画布平移全部不参与，不会二次截走。） */
          if (fitMode === 'node') {
            var nh = pickNode(rawFitPt, snapTolUnits(el) / viewState.k);
            if (nh) {
              nodeDrag = { id: nh.id, pid: nh.node ? nh.node.pid : null, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, atM: null };
              suppressAutoPick = true;
              if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errNdF) {} }
              e.preventDefault();
              return;
            }
          }
          var hitFit = pickAnyPipe(rawFitPt, snapTolUnits(el) / viewState.k * 1.5);
          if (hitFit) insertFitAt(hitFit, rawFitPt);
        }
        e.preventDefault();
        return;
      }
      /* v150→v151（2026-09-28 用户要求）：按在节点上 → 进入沿管拖动（自由移动 + 桩号实时显示）；
         未移动抬起 = 点击 → 弹节点面板。suppressAutoPick 抑制合成 click 走管线拾取。 */
      if (e.button === 0 && !mode && !fitMode && viewState && viewState.base && lastDataRef) {
        var rawNd = rawDataPoint(el, e);
        var ndh2 = rawNd ? pickNode(rawNd, snapTolUnits(el) / viewState.k) : null;
        if (ndh2) {
          nodeDrag = { id: ndh2.id, pid: ndh2.node ? ndh2.node.pid : null, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, atM: null };
          suppressAutoPick = true;
          /* 2026-09-28 补 capture（与其他拖动分支同款）：拖动中指针滑出画布/被节点面板等浮层遮挡时，
             pointerup 仍会送达 ctn —— 否则 nodeDrag 残留、tooltip 不隐藏（探针 D2 tipHidden:false 抓出） */
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errNd) {} }
          e.preventDefault();
          return;
        }
        /* v151（2026-09-28 用户要求）：按在节点连线上 → 弹连线面板（选管径/删除）；
           suppressAutoPick 抑制随后的合成 click 走管线拾取（否则点连线会选中底下管线） */
        var tLk = e.target && e.target.closest ? e.target.closest('[data-tllinkhit]') : null;
        if (tLk && window.RyTlNodes && typeof window.RyTlNodes.openLinkPanel === 'function') {
          suppressAutoPick = true;
          window.RyTlNodes.openLinkPanel(tLk.getAttribute('data-tllinkhit'), e.clientX, e.clientY);
          e.preventDefault();
          return;
        }
      }
      /* 配件沿管拖动（阶段2b）：左键按在图面配件上 → 进入拖动（平移让位）；capture 挂容器（重渲染不丢） */
      if (e.button === 0 && !mode && viewState && viewState.base && lastDataRef) {
        var rawD = rawDataPoint(el, e);
        var grabTol = snapTolUnits(el) / viewState.k;
        var gf = rawD ? pickAutoFit(rawD, grabTol) : null;
        if (gf) {
          fitDrag = { id: gf.id, pointerId: e.pointerId, atM: gf.atM };
          selectFit(gf.id);                       // 拖动即选中（卡/输入框随之显示）
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (err2) {} }
          e.preventDefault();
          return;
        }
      }
      /* 手工配件按下（2026-09-16）：选中即止（不进入管身拖动；接管道走右键菜单） */
      if (e.button === 0 && !mode && viewState && viewState.base && lastDataRef) {
        var rawF = rawDataPoint(el, e);
        var mfp = rawF ? pickManFit(rawF, snapTolUnits(el) / viewState.k * 0.6) : null;
        if (mfp) { selectManFit(mfp.id); e.preventDefault(); return; }
      }
      /* 整条拖动手工管线（2026-09-16）：按在管线上 → 拖动平移（平移让位）；只点不拖 = 选中 */
      if (e.button === 0 && !mode && viewState && viewState.base && lastDataRef) {
        var rawPipe = rawDataPoint(el, e);
        var mp = rawPipe ? pickPipe(rawPipe, snapTolUnits(el) / viewState.k * 1.2) : null;
        if (mp) {
          if (selId !== mp.id) select(mp.id);     // 拖哪条选哪条（信息卡/改长/删除随之）
          pipeDrag = { id: mp.id, pointerId: e.pointerId, last: rawPipe, acc: { x: 0, y: 0 }, moved: false,
                       sx: e.clientX, sy: e.clientY };
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (err3) {} }
          e.preventDefault();
          return;
        }
      }
      /* v162：遮蔽模式 —— 左键点管身 = 切换该管「遮蔽/取消遮蔽」（不进入拖动、不改选中）。
         必须排在「整条拖动自动管线」之前，否则点管身会被拖动分支截走。
         suppressAutoPick 抑制随后的合成 click 走管线拾取（否则会把刚遮蔽的管选中/清空上下文）。 */
      if (e.button === 0 && !mode && !fitMode && viewState && viewState.base && lastDataRef && maskMode) {
        var rawMk = rawDataPoint(el, e);
        var mkHit = rawMk ? pickAutoPipe(rawMk, snapTolUnits(el) / viewState.k * 1.2) : null;
        if (mkHit) {
          suppressAutoPick = true;
          /* v164（2026-09-30 用户报「总管点击隐藏管道，图中没有隐藏」）：
             原来直调 AE.toggleHidden 只写共享层状态 —— 简图样式不刷、工作区底图（简图克隆）
             不重克隆、材料清单不重算 ⇒ 状态已写入但图面完全看不到遮蔽（右键菜单路径走
             tlPipeHiddenChanged 所以一直是好的，唯独这条点击路径漏接）。
             改走宿主统一收口 tlPipeHiddenChanged（先刷简图样式 → 写状态广播 → 全量对齐 →
             工作区重克隆 → 材料重算 → 轴测重绘）；宿主未注入（Node 单测）回退 AE.toggleHidden。 */
          /* v165（2026-09-30 用户要求「遮蔽功能遇到总管，不能分段遮蔽，要改下，可以分段遮蔽」）：
             总管按「主管接入点」分段 —— 点哪一段就只遮蔽那一段（旧行为是整条总管一起遮）。
             段号取自与「分段选择」同一套模型（segIndexAt），故点选位置 = 显示段号，不会错位。 */
          var mkPid = mkHit.pid;
          if (mkPid === 'front' && typeof window !== 'undefined' && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.segIndexAt === 'function') {
            var mkSeg = window.RyTlPathMeasure.segIndexAt(mkHit.along);
            if (mkSeg != null) mkPid = 'front-' + mkSeg;
          }
          if (typeof window !== 'undefined' && window.tlPipeHiddenChanged) {
            window.tlPipeHiddenChanged({ pid: mkPid, toggleEach: true });
          } else {
            AE.toggleHidden(mkPid, lastDataRef, 'ws');
          }
          e.preventDefault();
          return;
        }
      }
      /* [v570] 水源点拖动（任意位置）：排在三通之前 —— 橙色圆点画在最上层，
         水源拖到总管端点时会与近端三通重叠，此时先抓水源（点哪个圆点拖哪个）。 */
      if (e.button === 0 && !mode && !fitMode && !maskMode && viewState && viewState.base && lastDataRef) {
        var rawSp = rawDataPoint(el, e);
        var spHit = rawSp ? pickSource(rawSp, snapTolUnits(el) / viewState.k * 1.5) : null;
        if (spHit) {
          srcPointDrag = { x0: rawSp.x, y0: rawSp.y, sx: spHit.x, sy: spHit.y,
            cur: { x: spHit.x, y: spHit.y }, moved: false,
            pointerId: e.pointerId, cx: e.clientX, cy: e.clientY };
          suppressAutoPick = true;
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errSp) {} }
          e.preventDefault();
          return;
        }
      }
      /* [v568] 总管三通（断点）沿主管拖动 —— 比「整条拖动总管」更具体的目标 ⇒ 必须排在它之前
         （技能 §2.143：越具体的目标越靠前）。排在各模式分支之后：配件/节点/划线模式与遮蔽开关
         打开时的既有行为一条不动。命中靠世界坐标（米），容差 = 12px 换算的米数 ×1.4。 */
      if (e.button === 0 && !mode && !fitMode && !maskMode && viewState && viewState.base && lastDataRef) {
        var rawFn = rawDataPoint(el, e);
        var fnHit = rawFn ? pickFrontNode(rawFn, snapTolUnits(el) / viewState.k * 1.4) : null;
        if (fnHit && (fnHit.max || 0) > 0) {
          frontNodeDrag = { mk: fnHit.mk, sig: fnHit.sig, off: fnHit.off || 0, max: fnHit.max || 0,
            axis: fnHit.axis || 'V', axisV: (isFinite(fnHit.axisX)&&isFinite(fnHit.axisY)) ? {x:fnHit.axisX,y:fnHit.axisY} : null,
            startW: rawFn, startOff: fnHit.off || 0, cur: fnHit.off || 0,
            moved: false, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY };
          suppressAutoPick = true;
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errFn) {} }
          e.preventDefault();
          return;
        }
      }
      /* 整条拖动自动管线（2026-09-16）：图面平移覆盖（AE.moves，不改 tlDiagramData/管长，红线安全） */
      if (e.button === 0 && !mode && viewState && viewState.base && lastDataRef) {
        var rawAuto = rawDataPoint(el, e);
        var apd = rawAuto ? pickAutoPipe(rawAuto, snapTolUnits(el) / viewState.k * 1.2) : null;
        if (apd) {
          /* ★ 多选（2026-09-17 第五十八轮开关；第三十九轮 Ctrl/⌘ 捷径）必须放在这里：
             自动管线命中后本分支会 setPointerCapture + preventDefault，真实鼠标路径下随后的
             click 事件到不了容器（实测 3 次 pointerdown / 0 次 click）—— 判定写在 click 里
             等于「按钮点了没反应」，第三十九轮的 Ctrl+点 同因失效（只对测试的手工派发生效）。 */
          if (multiMode || e.ctrlKey || e.metaKey) {
            /* v163：总管在多选模式同样按主管接入点分段（v150 只接了普通模式，多选漏接
               —— 2026-09-30 用户报「总管又不能分段选择」，复现 selSet=['front'] 整管）。 */
            var mPid = apd.pid;
            if (mPid === 'front' && window.RyTlPathMeasure && typeof window.RyTlPathMeasure.segIndexAt === 'function') {
              var mSeg = window.RyTlPathMeasure.segIndexAt(apd.along);
              if (mSeg != null) mPid = 'front-' + mSeg;
            }
            toggleSelSet(mPid);                // 同类型加选 / 再点取消该段
            suppressAutoPick = true;           // 三段派发（测试路径）时 click 也会到，避免二次切换
            e.preventDefault();
            return;
          }
          selectAuto(apd.pid, apd.along);         // 拖哪条选哪条（信息卡/改长/右键菜单随之）
          /* [v579] 原 v170 的 startW/curW/lockAxis/committed 四个字段专为「总管正交锁定」服务，
             总管整体平移已取消 ⇒ 一并删除（selectAuto 选中行为保持不变）。 */
          autoDrag = { pid: apd.pid, pointerId: e.pointerId, last: rawAuto, acc: { x: 0, y: 0 }, moved: false,
                       sx: e.clientX, sy: e.clientY };
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (err4) {} }
          e.preventDefault();
          return;
        }
      }
      /* v98d：拖动「组边界线」（手动分组后）—— 命中该分区线则起拖，写回共享 cut（二级/三级同步）；优先于平移 */
      if (e.button === 0 && !mode && !multiMode && viewState && viewState.base && lastDataRef) {
        var rawB = rawDataPoint(el, e);
        var bHit = rawB ? tlHitGroupBoundary(rawB, snapTolUnits(el) / viewState.k) : null;
        if (bHit) {
          /* v106：垂直于管道的轴走 v98h 阶梯（拖哪段动哪段）；平行于主管的轴整条一起动
             （2026-09-22 用户口径，回落到 v98d 的整条路径 cutDragTo，写共享网格、二级/三级同步）。
             整条拖时 lane 置空 ⇒ manualGbLines 的命中高亮整条点亮。桥不支持阶梯时回退整条（防御）。 */
          var bStep = !!(window.RunyeBridge && typeof window.RunyeBridge.cutStepDragTo === 'function' && bHit.lane != null && tlGbStepAxis(bHit.axis, lastDataRef));
          cutDrag = { axis: bHit.axis, index: bHit.index, lane: bStep ? bHit.lane : null, step: bStep, pointerId: e.pointerId };
          suppressAutoPick = true;      // 抑制松手后的合成 click（否则会清掉待选区）
          if (typeof window !== 'undefined' && window.RunyeBridge && typeof window.RunyeBridge.cutDragBegin === 'function') window.RunyeBridge.cutDragBegin();
          if (ctn.setPointerCapture) { try { ctn.setPointerCapture(e.pointerId); } catch (errB) { } }
          e.preventDefault();
          return;
        }
      }
      if (e.button === 1 || (e.button === 0 && !mode)) {          // 非插入模式左键 / 任意中键 = 平移
        drag = { x: e.clientX - view.x, y: e.clientY - view.y, lastX:e.clientX,lastY:e.clientY,id: e.pointerId };
        el.classList.add('tl-ws-dragging');
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
        e.preventDefault();
      }
    });
    ctn.addEventListener('pointermove', function (e) {
      if (lineDrag && e.pointerId === lineDrag.pointerId) {       // 划线拖动：橡皮筋跟随，终点吸附到最近节点
        /* [v827] 3px 启动阈值（与 nodeDrag / autoDrag / pipeDrag 同款）。
           注意：这里不能再更新 lineDrag.sx/sy —— 那是「按下点」，更新了阈值就永远不触发。 */
        if (!lineDrag.moved && Math.hypot(e.clientX - lineDrag.sx, e.clientY - lineDrag.sy) < 3) return;
        lineDrag.moved = true;
        var elLM = currentEL(ctn);
        var rawLM = elLM ? rawDataPoint(elLM, e) : null;
        var tLM = rawLM ? pickNode(rawLM, snapTolUnits(elLM) / viewState.k) : null;
        var rbLM = ensureLineRubber();
        if (rbLM) {
          var fromC = lineDrag.fromScreen || { x: e.clientX, y: e.clientY };
          var toC = tLM ? (nodeScreenCenterOf(tLM.id) || { x: e.clientX, y: e.clientY }) : { x: e.clientX, y: e.clientY };
          rbLM.setAttribute('x1', fromC.x); rbLM.setAttribute('y1', fromC.y);
          rbLM.setAttribute('x2', toC.x); rbLM.setAttribute('y2', toC.y);
        }
        /* [v827] 拖动中的意图提示：指着别的节点 = 松手连线；指着空白 = 松手把本节点移到这里。
           起点节点在拖动中原地不动（理由见 pointerdown 注释），所以这里算出的桩号就是落点桩号。 */
        var tOtherLM = (tLM && tLM.id !== lineDrag.fromId) ? tLM : null;
        if (tOtherLM) {
          nodeDragTipHide();
        } else {
          var locLM = (rawLM && lineDrag.pid) ? AE.locate(lineDrag.pid, lastDataRef, rawLM) : null;
          if (locLM) nodeDragTipShow(e.clientX, e.clientY, lineDrag.fromId, locLM.along);
          else nodeDragTipHide();
        }
        return;
      }
      if (cutDrag && e.pointerId === cutDrag.pointerId) {         // v98d：拖组边界线 → 写回共享分区线 + 三级实时重绘
        var elCd = currentEL(ctn);
        if (elCd && typeof window !== 'undefined' && window.RunyeBridge && typeof window.RunyeBridge.cutDragTo === 'function') {
          var wcd = rawDataPoint(elCd, e);
          if (wcd) {
            wcd=tlWorldToGrid(lastDataRef.zones,wcd);
            var axCd = cutDrag.axis, ixCd = cutDrag.index, lnCd = cutDrag.lane, stCd = cutDrag.step, vCd = wcd[axCd];
            if (!cutDragRaf) cutDragRaf = requestAnimationFrame(function () {
              cutDragRaf = 0;
              if (!cutDrag) return;
              if (stCd) {
                /* v98h 阶梯：只改本段（lane 指定的那一行/列），其它行段纹丝不动 */
                var rs = window.RunyeBridge.cutStepDragTo(axCd, ixCd, lnCd, vCd);
                if (rs && rs.x && rs.y && lastDataRef && lastDataRef.zones) {
                  lastDataRef.zones.cutOffX = rs.x; lastDataRef.zones.cutOffY = rs.y;
                }
                rerenderKeepView();
              } else {
                window.RunyeBridge.cutDragTo(axCd, ixCd, vCd, false);
                var nc = (typeof window.RunyeBridge.getCuts === 'function') ? window.RunyeBridge.getCuts() : null;
                if (nc && lastDataRef && lastDataRef.zones) {
                  lastDataRef.zones.cols = nc.cols; lastDataRef.zones.rows = nc.rows;
                  lastDataRef.zones.xPos = nc.xPos.slice(); lastDataRef.zones.yPos = nc.yPos.slice();
                  rerenderKeepView();
                }
              }
            });
          }
        }
        return;
      }
      if (nodeDrag && e.pointerId === nodeDrag.pointerId) {       // v151 节点沿管拖动：沿管弧长实时跟随（rAF 节流）+ 桩号提示
        var elNd = currentEL(ctn);
        if (!nodeDrag.moved && Math.hypot(e.clientX - nodeDrag.sx, e.clientY - nodeDrag.sy) < 3) return;  // 3px 启动阈值（与 autoDrag/pipeDrag 同款）
        nodeDrag.moved = true;
        if (elNd && lastDataRef && nodeDrag.pid) {
          var rawNdM = rawDataPoint(elNd, e);
          /* [v1059] 鼠标显示位先反算回设计几何再投影求桩号（显示层带 ±gap/2 平移） */
          var rawNdMDesign = rawNdM ? dispShiftUndo(nodeDrag.pid, rawNdM) : null;
          var locNd = rawNdMDesign ? AE.locate(nodeDrag.pid, lastDataRef, rawNdMDesign) : null;
          if (locNd) {
            nodeDrag.atM = locNd.along;
            nodeDragTipShow(e.clientX, e.clientY, nodeDrag.id, locNd.along);
            /* 2026-09-28 面板桩号实时同步：拖动中 tooltip 与已打开节点面板的桩号框保持一致（用户报两数分叉） */
            if (window.RyTlNodes && typeof window.RyTlNodes.syncStake === 'function') {
              window.RyTlNodes.syncStake(nodeDrag.id, locNd.along);
            }
            if (!nodeDragRaf) nodeDragRaf = requestAnimationFrame(function () {
              nodeDragRaf = 0;
              if (nodeDrag && window.RyTlNodes && typeof window.RyTlNodes.moveNode === 'function') {
                window.RyTlNodes.moveNode(nodeDrag.id, nodeDrag.atM);
              }
            });
          }
        }
        return;
      }
      if (fitDrag && e.pointerId === fitDrag.pointerId) {         // 配件沿管拖动：沿管弧长实时跟随（rAF 节流提交）
        var elM = currentEL(ctn);
        var fM = null;
        (AE.fitsList() || []).forEach(function (x) { if (x.id === fitDrag.id) fM = x; });
        if (elM && fM && lastDataRef) {
          var rawM = rawDataPoint(elM, e);
          /* [v1059] 配件拖拽同口径反算（显示位 → 设计几何投影） */
          var rawMDesign = rawM ? dispShiftUndo(fM.pid, rawM) : null;
          var locM = rawMDesign ? AE.locate(fM.pid, lastDataRef, rawMDesign) : null;
          if (locM) {
            fitDrag.atM = locM.along;
            if (!fitDragRaf) fitDragRaf = requestAnimationFrame(function () {
              fitDragRaf = 0;
              if (fitDrag) AE.moveFitting(fitDrag.id, fitDrag.atM, lastDataRef, 'ws');
            });
          }
        }
        return;
      }
      if (srcPointDrag && (e.pointerId === undefined || e.pointerId === srcPointDrag.pointerId)) {   // [v570] 水源拖动
        if (!srcPointDrag.moved && Math.hypot(e.clientX - srcPointDrag.cx, e.clientY - srcPointDrag.cy) < 3) return;
        srcPointDrag.moved = true;
        var elSp = currentEL(ctn);
        var rawSpM = elSp ? rawDataPoint(elSp, e) : null;
        if (rawSpM) {
          var nxSp = Math.round(srcPointDrag.sx + (rawSpM.x - srcPointDrag.x0));   /* 吸附整米 */
          var nySp = Math.round(srcPointDrag.sy + (rawSpM.y - srcPointDrag.y0));
          srcPointDrag.cur = { x: nxSp, y: nySp };
          srcPointTipShow(e.clientX, e.clientY, '水源 (' + nxSp + ', ' + nySp + ') m');
        }
        e.preventDefault();
        return;
      }
      if (frontNodeDrag && (e.pointerId === undefined || e.pointerId === frontNodeDrag.pointerId)) {   // [v568] 三通断点拖动
        if (!frontNodeDrag.moved && Math.hypot(e.clientX - frontNodeDrag.sx, e.clientY - frontNodeDrag.sy) < 3) return;  // 3px 启动阈值
        frontNodeDrag.moved = true;
        var elFn = currentEL(ctn);
        var rawFnM = elFn ? rawDataPoint(elFn, e) : null;
        if (rawFnM) {
          var vFn = frontNodeDrag.axisV || (frontNodeDrag.axis === 'V' ? {x:0,y:1} : {x:1,y:0});
          var vFn2 = vFn.x*vFn.x+vFn.y*vFn.y || 1;
          var dFn = ((rawFnM.x-frontNodeDrag.startW.x)*vFn.x + (rawFnM.y-frontNodeDrag.startW.y)*vFn.y)/vFn2;
          var offFn = Math.round(frontNodeDrag.startOff + dFn);   /* 吸附 1 m（与简图同口径） */
          offFn = Math.max(0, Math.min(frontNodeDrag.max, offFn)); /* 只能向下 + 上限 */
          frontNodeDrag.cur = offFn;
          frontNodeTipShow(e.clientX, e.clientY, offFn, frontNodeDrag.max);
        }
        e.preventDefault();
        return;
      }
      if (autoDrag && e.pointerId === autoDrag.pointerId) {       // 整条拖动自动管线：图面平移（AE.moves 累加）
        var elA2 = currentEL(ctn); if (!elA2) return;
        var pdA = rawDataPoint(elA2, e);
        if (!pdA) return;
        if (!autoDrag.moved && Math.hypot(e.clientX - autoDrag.sx, e.clientY - autoDrag.sy) < 3) return;  // 3px 启动阈值
        autoDrag.acc.x += pdA.x - autoDrag.last.x; autoDrag.acc.y += pdA.y - autoDrag.last.y;
        autoDrag.last = pdA; autoDrag.moved = true;
        if (!autoDragRaf) autoDragRaf = requestAnimationFrame(function () {
          autoDragRaf = 0;
          if (!autoDrag) return;
          var ax = autoDrag.acc.x, ay = autoDrag.acc.y;
          autoDrag.acc = { x: 0, y: 0 };
          /* [v579] 总管不再整体平移：拖总管只选中、不写 moves（三通拖动才是改总管的正道，
             v564/v568）。主管/支管的整条让位拖动行为不变。 */
          if ((ax || ay) && lastDataRef && autoDrag.pid !== 'front') AE.movePipe(autoDrag.pid, ax, ay, lastDataRef, 'ws');  // 广播 → ws/iso 重渲染
        });
        return;
      }
      if (pipeDrag && e.pointerId === pipeDrag.pointerId) {       // 整条拖动手工管线：平移所有点（长度/形状不变）
        var elP = currentEL(ctn); if (!elP) return;
        var pd = rawDataPoint(elP, e);
        if (!pd) return;
        if (!pipeDrag.moved && Math.hypot(e.clientX - pipeDrag.sx, e.clientY - pipeDrag.sy) < 3) return;  // 3px 启动阈值（防误触）
        pipeDrag.acc.x += pd.x - pipeDrag.last.x; pipeDrag.acc.y += pd.y - pipeDrag.last.y;
        pipeDrag.last = pd; pipeDrag.moved = true;
        if (!pipeDragRaf) pipeDragRaf = requestAnimationFrame(function () {
          pipeDragRaf = 0;
          if (!pipeDrag) return;
          var ax = pipeDrag.acc.x, ay = pipeDrag.acc.y;
          pipeDrag.acc = { x: 0, y: 0 };
          if (ax || ay) EP.update(pipeDrag.id, function (m) {
            m.pts = m.pts.map(function (q) { return { x: q.x + ax, y: q.y + ay }; });   // len 不变（平移不改长度）
          }, 'ws');                                                     // 广播 → ws/iso 同步重渲染
        });
        return;
      }
      if (drag && e.pointerId === drag.id) {
        var el = currentEL(ctn); if (!el) return;
        if(window.RyDrawingWorkspace&&typeof window.RyDrawingWorkspace.panBy==='function'&&window.RyDrawingWorkspace.panBy(e.clientX-drag.lastX,e.clientY-drag.lastY)){
          drag.lastX=e.clientX;drag.lastY=e.clientY;return;
        }
        view.x = e.clientX - drag.x; view.y = e.clientY - drag.y;
        applyView(ctn, el);
        return;
      }
      if (mode && draft) {                                        // 插入模式：预览跟随（横竖锁定：Shift 临时反向）
        var el2 = currentEL(ctn); if (!el2) return;
        var p0 = dataPointFromEvent(el2, e);
        var p1 = applyOrtho(p0, e.shiftKey ? !orthoLock : undefined);
        updatePreview(p1, p1 !== p0);
      }
    });
    function up(e) {
      if (lineDrag && (e.pointerId === undefined || e.pointerId === lineDrag.pointerId)) {  // 划线：松手=终点吸附→建连→弹管径面板
        var ld = lineDrag; lineDrag = null;
        hideLineRubber();
        nodeDragTipHide();
        var elLU = currentEL(ctn);
        var rawLU = elLU ? rawDataPoint(elLU, e) : null;
        var tLU = rawLU ? pickNode(rawLU, snapTolUnits(elLU) / viewState.k) : null;
        /* [v827] 两种意图二选一：
           · 松手落在**另一个节点**上 ⇒ 连线意图（不管成不成，节点都留在原处）；
           · 松手落在**空白处**且确实拖动过 ⇒ 移动意图，把起点节点沿管移到这里。
           旧行为（松手在空白 = 什么也不做）在划线模式下让节点完全拖不动，用户明确要求改。 */
        var intentLink = !!(tLU && tLU.id !== ld.fromId);
        if (intentLink && window.RyTlNodes && typeof window.RyTlNodes.completeLink === 'function') {
          window.RyTlNodes.setLinkStart(ld.fromId);
          var lk = window.RyTlNodes.completeLink(tLU.id);
          if (lk && typeof window.RyTlNodes.openLinkPanel === 'function') {
            window.RyTlNodes.openLinkPanel(lk.id, e.clientX, e.clientY);   // 画完选直径
          } else if (typeof window.RyTlNodes.setLinkStart === 'function') {
            window.RyTlNodes.setLinkStart(null);                          // 重复连线等：清起点
          }
        } else if (!intentLink && ld.moved && ld.pid && rawLU &&
                   window.RyTlNodes && typeof window.RyTlNodes.moveNode === 'function') {
          var locLU = AE.locate(ld.pid, lastDataRef, rawLU);
          if (locLU) window.RyTlNodes.moveNode(ld.fromId, locLU.along);
        }
        e.preventDefault();
        return;
      }
      if (cutDrag && (e.pointerId === undefined || e.pointerId === cutDrag.pointerId)) {   // v98d：组边界线拖动结算
        if (cutDragRaf) { cancelAnimationFrame(cutDragRaf); cutDragRaf = 0; }
        var wasStep = !!cutDrag.step;
        cutDrag = null;
        if (wasStep && window.RunyeBridge && typeof window.RunyeBridge.cutStepDragEnd === 'function') {
          /* v98h 阶梯结算：先把覆盖表落盘，再**整幅重生成**三级简图（原始底图 × 面积/标注/流量
             都按阶梯重算），最后把画布视口还原 —— 不还原的话整幅图会在松手瞬间跳回「适应窗口」。 */
          var vs = (api.getView && api.getView()) || null;
          try { window.RunyeBridge.cutStepDragEnd(); } catch (err) { }
          if (typeof window.tlAutoGenerate === 'function') { try { window.tlAutoGenerate(); } catch (err2) { } }
          else { rerenderKeepView(); }
          /* 2026-09-22 修复：阶梯拖动路线不经过 ppRefreshTLAfterCuts，绿栏重算必须在此独立补一次（同 index.html）。 */
          if (typeof window.tlUpdatePlanBar === 'function') { try { window.tlUpdatePlanBar(); } catch (e) { } }
          if (vs && api.setView) { try { api.setView(vs); } catch (err3) { } }
        } else {
          if (typeof window !== 'undefined' && window.RunyeBridge && typeof window.RunyeBridge.cutDragEnd === 'function') window.RunyeBridge.cutDragEnd(false);
          rerenderKeepView();
        }
        /* v100：组面积会随阶梯拖动变化 ⇒ 展示组面积的地方都要刷。
           [2026-10-27] tlRefreshGroupPanel 调用已删（面板取消），tlRefreshGroupStatus 保留
           （触发轮灌演示 chips 重建 —— 组面积变了 chips 上的亩数也要跟着变）。 */
        if (typeof window.tlRefreshGroupStatus === 'function') window.tlRefreshGroupStatus();
      }
      if (cutStepFellBack) {
        cutStepFellBack = false;
        if (typeof window.tlRefreshGroupStatus === 'function') window.tlRefreshGroupStatus();
      }
      if (pipeDrag && (e.pointerId === undefined || e.pointerId === pipeDrag.pointerId)) {
        if (pipeDragRaf) { cancelAnimationFrame(pipeDragRaf); pipeDragRaf = 0; }
        pipeDrag = null;
      }
      if (srcPointDrag && (e.pointerId === undefined || e.pointerId === srcPointDrag.pointerId)) {   // [v570] 水源拖动结算
        var spD = srcPointDrag; srcPointDrag = null;
        srcPointTipHide();
        if (spD.moved && (Math.abs(spD.cur.x - spD.sx) >= 0.5 || Math.abs(spD.cur.y - spD.sy) >= 0.5)) {
          if (typeof window !== 'undefined' && typeof window.tlSourceMoveSet === 'function') window.tlSourceMoveSet(window.tlSrcSig, spD.cur.x, spD.cur.y);
          var vsSp = (api.getView && api.getView()) || null;
          if (typeof window !== 'undefined' && typeof window.tlAutoGenerate === 'function') { try { window.tlAutoGenerate(); } catch (errSp2) { } }
          else { rerenderKeepView(); }
          /* [v582] 同三通：简图重建后补一次重渲染，否则工作区底图仍是旧简图的克隆（水源/接入阀差一帧） */
          try { rerenderKeepView(); } catch (errSp2b) { }
          if (typeof window !== 'undefined' && typeof window.tlUpdatePlanBar === 'function') { try { window.tlUpdatePlanBar(); } catch (errSp3) { } }
          if (vsSp && api.setView) { try { api.setView(vsSp); } catch (errSp4) { } }
          try { if (selGroup !== null) applyGroupHighlight(); } catch (errSp5) { }
        }
      }
      if (frontNodeDrag && (e.pointerId === undefined || e.pointerId === frontNodeDrag.pointerId)) {   // [v568] 三通断点结算
        var fnD = frontNodeDrag; frontNodeDrag = null;
        frontNodeTipHide();
        /* 几何真变了（总管折线 + 主管截断）⇒ 必须整幅重生成，材料/水力才会重算（与简图同口径）。
           与 v98h 阶梯拖动同款：先记视口 → 重生成 → 还原视口（否则松手瞬间跳回适应窗口）。 */
        if (fnD.moved && Math.abs(fnD.cur - fnD.off) >= 0.5) {
          if (typeof window !== 'undefined' && typeof window.tlFrontNodeDropSet === 'function') window.tlFrontNodeDropSet(fnD.mk, fnD.sig, fnD.cur);
          var vsFn = (api.getView && api.getView()) || null;
          if (typeof window !== 'undefined' && typeof window.tlAutoGenerate === 'function') { try { window.tlAutoGenerate(); } catch (errFn2) { } }
          else { rerenderKeepView(); }
          /* [v582] ★ 简图重建后**必须**再补一次 rerenderKeepView —— 工作区底图克隆的是「重建前」的
             旧简图（inline-27 的订阅注释里已记载：不补就会水源/接入阀/水流停在上一帧、拖动结束后永久差一帧）。
             实测：拖三通后工作区里 path[data-tlpipe="front"][data-tlpipe-ref] 的 d 纹丝不动（旧总管），
             水流动画因此一直按旧路由演示。补这一行后底图重克隆，动画随之按新折线走。 */
          try { rerenderKeepView(); } catch (errFn2b) { }
          if (typeof window !== 'undefined' && typeof window.tlUpdatePlanBar === 'function') { try { window.tlUpdatePlanBar(); } catch (errFn3) { } }
          if (vsFn && api.setView) { try { api.setView(vsFn); } catch (errFn4) { } }
          /* 底图重克隆后演示层已被清空 ⇒ 按当前演示组重涂水流（否则拖完动画直接消失） */
          try { if (selGroup !== null) applyGroupHighlight(); } catch (errFn5) { }
        }
      }
      if (autoDrag && (e.pointerId === undefined || e.pointerId === autoDrag.pointerId)) {
        if (autoDragRaf) { cancelAnimationFrame(autoDragRaf); autoDragRaf = 0; }
        autoDrag = null;
      }
      if (fitDrag && (e.pointerId === undefined || e.pointerId === fitDrag.pointerId)) fitDrag = null;
      if (nodeDrag && (e.pointerId === undefined || e.pointerId === nodeDrag.pointerId)) {
        var wasMovedNd = nodeDrag.moved, dragNdId = nodeDrag.id, upX = e.clientX, upY = e.clientY;
        if (nodeDragRaf) { cancelAnimationFrame(nodeDragRaf); nodeDragRaf = 0; }
        if (wasMovedNd && window.RyTlNodes && typeof window.RyTlNodes.moveNode === 'function') {
          window.RyTlNodes.moveNode(dragNdId, nodeDrag.atM);
        }
        nodeDrag = null;
        nodeDragTipHide();
        if (!wasMovedNd) selectNode(dragNdId, upX, upY);   /* 未移动抬起 = 点击 → 弹节点面板（v150 行为保持） */
        /* moveNode emits the same subscribed change as precise stake entry below; that
           shared path commits the final runtime snapshot once and avoids a duplicate write. */
      }
      if (drag && (e.pointerId === undefined || e.pointerId === drag.id)) {
        drag = null;
        var el = currentEL(ctn); if (el) el.classList.remove('tl-ws-dragging');
      }
    }
    ctn.addEventListener('pointerup', up);
    ctn.addEventListener('pointercancel', up);

    ctn.addEventListener('click', function (e) {
      if (!downPos || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > CLICK_PX) return;
      var el = currentEL(ctn); if (!el || !lastDataRef) return;
      if (!mode) {
        if (suppressAutoPick) { suppressAutoPick = false; return; }   // 本次按下已由 pointerdown 处理（第五十八轮多选）
        /* 非插入模式：点击拾取（阶段1 手工管线 → 阶段2 配件/自动管线）——点空处取消选中 */
        var ps = dataPointFromEvent(el, e); if (!ps) return;
        var mfit = pickManFit(ps, snapTolUnits(el) / viewState.k * 0.6);
        if (mfit) { exitMulti(); selectManFit(mfit.id); return; }  // 配件标记优先于管身（2026-09-16）
        var hit = pickPipe(ps, snapTolUnits(el) / viewState.k * 1.2);
        if (hit) { exitMulti(); select(hit.id); return; }          // 手工管线层在最上，优先命中
        if (viewState.base && lastDataRef) {
          var raw = rawDataPoint(el, e);
          var tolM2 = snapTolUnits(el) / viewState.k;
          if (raw) {
            /* v150：节点标记画在覆盖层最上 → 命中优先于图面配件/管线；点节点弹配件面板 */
            var ndh = pickNode(raw, tolM2);
            if (ndh) { exitMulti(); selectNode(ndh.id, e.clientX, e.clientY); return; }
            var ff = pickAutoFit(raw, tolM2);
            if (ff) { exitMulti(); selectFit(ff.id); return; }     // 配件标记优先于所在管线
            var ap = pickAutoPipe(raw, tolM2 * 1.2);
            if (ap) {
              if (e.ctrlKey || e.metaKey) { toggleSelSet(ap.pid); return; }   // 同类型多选（第三十九轮）
              exitMulti(); selectAuto(ap.pid, ap.along); return;
            }
          }
        }
        /* [2026-10-27 用户指令取消] v98b 分区点击加入待选区 + 点空白清选区整块删除
           （待选区唯一用途是右键「合并为一组」，合并入口已随 #tlGroupPanel 取消；
            保留会变成「点了变蓝但什么都不发生」的僵尸交互）。 */
        if (selGroup !== null) { selGroup = null; applyGroupHighlight(); }
        clearSel();
        return;
      }
      var p = applyOrtho(dataPointFromEvent(el, e), e.shiftKey ? !orthoLock : undefined); if (!p) return;
      if (!draft) draft = { kind: mode, pts: [] };
      /* 连续点击同一点（双击的第二击）不重复入列 */
      var last = draft.pts[draft.pts.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 0.05) return;
      draft.pts.push(p);
      updatePreview(p);
    });
    ctn.addEventListener('dblclick', function (e) {
      e.preventDefault();
      if (mode && draft && draft.pts.length >= 2) {
        /* 双击的第二次 click 已入列一个重复点，剔除后再提交 */
        var n = draft.pts.length;
        if (n >= 2 && Math.hypot(draft.pts[n - 1].x - draft.pts[n - 2].x, draft.pts[n - 1].y - draft.pts[n - 2].y) < 0.05) draft.pts.pop();
        commitDraft();
      } else if (!mode) {
        /* 非插入模式双击 = 适应窗口
           [v242] 但「从成组页按块进来」时，双击在地块轮廓【外面】= 退回成组页（CAD 式）。 */
        if (!wsExitBlockEdit(currentEL(ctn), e)) zoomFit();
      }
    });
    /* 键盘：Enter 结束 / Esc 取消草稿（无草稿时退出插入模式）。挂容器（tabIndex=-1 可聚焦） */
    ctn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && draft) { commitDraft(); e.preventDefault(); }
      else if (e.key === 'Escape') {
        if (draft) cancelDraft();
        else if (mode) { mode = null; updatePreview(); if (typeof api.onModeChange === 'function') api.onModeChange(null); }
        else if (fitMode) setFitMode(null);      // Esc 退出配件插入模式（第七十轮）
        else if (lineMode) setLineMode(null);    // Esc 退出划线模式（新增）
        else if (maskMode) setMaskMode(false);   // Esc 退出遮蔽模式（v162）
        e.preventDefault();
      }
    });
    /* 右键自动管线（2026-09-16 阶段2e）：命中才拦截默认菜单，选中该管并交页面弹管径菜单 */
    ctn.addEventListener('contextmenu', function (e) {
      if (mode) return;
      var el = currentEL(ctn); if (!el || !lastDataRef || !viewState || !viewState.base) return;
      var raw = rawDataPoint(el, e);
      if (!raw) return;
      var tolM = snapTolUnits(el) / viewState.k;
      var mf = pickManFit(raw, tolM * 0.6);
      if (mf) {                                     // 手工配件右键（2026-09-16）
        e.preventDefault();
        selectManFit(mf.id);
        openManFitMenu(mf.id, e.clientX, e.clientY);
        return;
      }
      var af = pickAutoFit(raw, tolM * 0.7);
      if (af) {                                     // 自动配件（三通/阀门）右键：接管道/删除（2026-09-16 补原缺口）
        e.preventDefault();
        selectFit(af.id);
        openAutoFitMenu(af.id, e.clientX, e.clientY);
        return;
      }
      var mh = pickPipe(raw, tolM * 1.2);
      if (mh) {                                     // 手工管线右键：加三通/端头弯头/改长/删除
        e.preventDefault();
        select(mh.id);
        openManPipeMenu(mh, raw, e.clientX, e.clientY);
        return;
      }
      var hit = pickAutoPipe(raw, tolM * 1.2);
      if (hit) {
        e.preventDefault();
        selectAuto(hit.pid, hit.along);
        if (typeof api.onAutoPipeContextMenu === 'function') api.onAutoPipeContextMenu(hit.pid, e.clientX, e.clientY);
        return;
      }
      /* [2026-10-27 用户指令取消] v98b 分区右键合并菜单（openZoneMergeMenu → tlMergeIndices）
         整块删除 —— 联合灌溉分组手动合并入口取消，分区右键交回浏览器默认菜单。 */
    });
    /* 容器尺寸变化（左栏拖宽/窗口缩放）→ 未缩放时保持整幅适配 */
    if (!ctn._tlwsResize) {
      ctn._tlwsResize = true;
      var refitBaseView = function () {
        var section = document.getElementById('tlPipePlanSection');
        if (document.body && document.body.classList.contains('ry-tool') && section && !section.classList.contains('ry-active')) return;
        var el = currentEL(ctn);
        if (!el || view.z !== 1 || view.x !== 0 || view.y !== 0) return;
        baseFit(ctn, el); applyView(ctn, el);
      };
      window.addEventListener('resize', refitBaseView);
      /* 共享绘图宿主可改变容器父级，且侧栏/工具轨重排不一定派发 window.resize；
         观察三级工作区本身，确保初始适配视图随可用画布尺寸更新。 */
      if (typeof ResizeObserver === 'function') {
        ctn._tlwsResizeObserver = new ResizeObserver(refitBaseView);
        ctn._tlwsResizeObserver.observe(ctn);
      }
    }
  }

  /* 图面改径汇总条（阶段2f）：画布右上角，内容来自 index.html 的 tlCalSummaryText（松耦合，
     未注入/无改径时空占位隐藏）；render 建占位，rerenderKeepView 就地刷新内容。
     2026-09-17 第四十九轮（用户：「这里互相遮挡了，水力计算这个框调整一下位置可以任意移动吧」）：
       ① 整块可拖动（指针捕获），双击复位回右上角；位置存 localStorage —— **没拖过不写任何变量**，
          默认仍是 top:10 / right:10（视觉逐像素不变），同一约定见工具轨宽度拖拽（第四十四轮）；
       ② z-index 5 → 6：汇总条浮在 #tlWsOverlays（图面页眉/参数覆盖层，z-index:5、DOM 靠后）**之上**，
          否则长页眉（如「… | 非标准 19 区」）会把汇总条第一行盖掉一半（用户截图即此）；
       ③ pointer-events 由 none 改 auto：要能拖就必须收指针事件；按下/点击/右键一律 stopPropagation，
          避免落到画布上被当成平移或拾取管线。 */
  /* [v1282d 用户指令] 字号 11px/1.6 → 11.5px/1.55：与轮灌演示浮卡（#tlWsGroupInfo，
     font:11.5px/1.55）描述文字完全一致；chip 由共享宿主 homeCalChip 搬出仿射层后
     字号固定不再随地块缩放，两卡观感统一。 */
  var CHIP_CSS = 'display:block;position:absolute;top:10px;right:10px;max-width:46%;background:rgba(255,255,255,.96);border:1px solid #f59e0b;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.12);padding:5px 12px;font:11.5px/1.55 system-ui,sans-serif;color:#92400e;pointer-events:auto;cursor:move;text-align:left;z-index:6';
  var CHIP_POS_KEY = 'runye_tlWsCalChip_pos';
  var chipPos = null;                     /* {x,y} 相对 .tl-ws-canvas 左上角；null = 默认（右上角） */
  function loadChipPos() {
    if (typeof localStorage === 'undefined') return;
    try {
      var s = localStorage.getItem(CHIP_POS_KEY);
      if (!s) return;
      var a = String(s).split(',');
      var x = parseFloat(a[0]), y = parseFloat(a[1]);
      if (isFinite(x) && isFinite(y)) chipPos = { x: x, y: y };
    } catch (e) { }
  }
  function saveChipPos() {
    if (typeof localStorage === 'undefined') return;
    try {
      if (chipPos) localStorage.setItem(CHIP_POS_KEY, chipPos.x + ',' + chipPos.y);
      else localStorage.removeItem(CHIP_POS_KEY);
    } catch (e) { }
  }
  loadChipPos();
  function chipCss() {
    return CHIP_CSS + (chipPos ? ';left:' + chipPos.x + 'px;top:' + chipPos.y + 'px;right:auto' : '');
  }
  /* 画布变小（窗口缩/工具轨拖宽）后旧位置可能落到可见区外 —— 夹回可见范围，
     否则就「拖也拖不着、双击也点不到」了 */
  function clampChipToHost(chip) {
    if (!chip || !chipPos) return;
    var host = chip.parentNode;
    if (!host || !host.getBoundingClientRect) return;
    var hr = host.getBoundingClientRect(), cr = chip.getBoundingClientRect();
    if (!hr.width || !hr.height || !cr.width) return;
    var x = Math.max(0, Math.min(Math.max(0, hr.width - cr.width), chipPos.x));
    var y = Math.max(0, Math.min(Math.max(0, hr.height - cr.height), chipPos.y));
    if (x !== chipPos.x || y !== chipPos.y) {
      chipPos = { x: x, y: y };
      chip.style.left = x + 'px'; chip.style.top = y + 'px'; chip.style.right = 'auto';
      saveChipPos();
    }
  }
  /* 整块拖动（第四十九轮）：指针捕获 + 夹在画布内；双击复位；位置持久化 */
  function wireCalChipDrag(chip) {
    if (!chip || chip.__chipDragWired) return;
    chip.__chipDragWired = true;
    if (!chip.title) chip.title = '拖动可移动到任意位置（双击复位到右上角）';
    var drag = null;
    chip.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      var host = chip.parentNode; if (!host) return;
      var hr = host.getBoundingClientRect(), cr = chip.getBoundingClientRect();
      drag = { hr: hr, dx: e.clientX - cr.left, dy: e.clientY - cr.top, w: cr.width, h: cr.height };
      try { if (chip.setPointerCapture) chip.setPointerCapture(e.pointerId); } catch (err) { }
      if (typeof document !== 'undefined' && document.body) document.body.style.userSelect = 'none';
      e.preventDefault(); e.stopPropagation();
    });
    chip.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var x = Math.round(Math.max(0, Math.min(Math.max(0, drag.hr.width - drag.w), e.clientX - drag.hr.left - drag.dx)));
      var y = Math.round(Math.max(0, Math.min(Math.max(0, drag.hr.height - drag.h), e.clientY - drag.hr.top - drag.dy)));
      chipPos = { x: x, y: y };
      chip.style.left = x + 'px'; chip.style.top = y + 'px'; chip.style.right = 'auto';
      e.preventDefault(); e.stopPropagation();
    });
    function endChipDrag(e) {
      if (!drag) return;
      drag = null;
      if (typeof document !== 'undefined' && document.body) document.body.style.userSelect = '';
      saveChipPos();
      if (e) e.stopPropagation();
    }
    chip.addEventListener('pointerup', endChipDrag);
    chip.addEventListener('pointercancel', endChipDrag);
    chip.addEventListener('dblclick', function (e) {
      chipPos = null; saveChipPos();
      /* ★ 必须整块重写 cssText：逐条 chip.style.top='' 会把 cssText 里的 top:10px 一起删掉，
         元素失去 top 后落回静态位置（SVG 之后）→ 跑到容器底部（2026-09-17 C6 实测抓到）。 */
      chip.style.cssText = chipCss();
      e.preventDefault(); e.stopPropagation();
    });
    /* 汇总条上的点击 / 右键不落到画布（否则会被当成平移或拾取管线） */
    chip.addEventListener('click', function (e) { e.stopPropagation(); });
    chip.addEventListener('contextmenu', function (e) { e.stopPropagation(); e.preventDefault(); });
    clampChipToHost(chip);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', function () {
      if (typeof document === 'undefined') return;
      var ctn = currentCTN();
      var chip = ctn ? ctn.querySelector('#tlWsCalChip') : null;
      if (chip) clampChipToHost(chip);
    });
  }
  function calChipHtml(id) {
    var t = (typeof window !== 'undefined' && window.tlCalSummaryText) ? window.tlCalSummaryText() : '';
    if (!t) return ''; /* 无改径 → 零 DOM 增量（eq 基线不受占位元素影响） */
    return '<div id="' + id + '" style="' + chipCss() + '">' + t + '</div>';
  }
  function updateCalChip(id) {
    if (typeof document === 'undefined') return;
    var ctn = currentCTN(); if (!ctn) return;
    var t = (typeof window !== 'undefined' && window.tlCalSummaryText) ? window.tlCalSummaryText() : '';
    var chip = ctn.querySelector('#' + id);
    if (!t) { if (chip && chip.parentNode) chip.parentNode.removeChild(chip);
      /* [v1282d] 无改径时层外常驻那份也要摘掉，否则残留旧文案 */
      var outer = document.getElementById(id);
      if (outer && outer.parentNode && outer !== chip) outer.parentNode.removeChild(outer);
      return; }
    if (!chip) {
      /* [v1282d] chip 常驻覆盖层（宿主 canvasStack）——层内找不到时优先就地更新
         层外那份；绝不在层内新建（新建会被 syncCamera 仿射矩阵跟着地块缩放，
         v1282d 用户指令「固定大小」的根因）。找不到才走旧路径新建（纯 tl 页无宿主时）。 */
      chip = document.getElementById(id);
      if (chip && chip.parentNode && ctn.contains(chip)) chip = null;
    }
    if (!chip) {
      var host = ctn.querySelector('.tl-ws-canvas') || ctn;
      chip = document.createElement('div'); chip.id = id;
      host.appendChild(chip);
    }
    chip.innerHTML = t;
    chip.style.cssText = chipCss();
    wireCalChipDrag(chip);
    /* [v1282d] 内容就绪后立刻请宿主把 chip 搬出仿射层（层内新建路径；层外常驻
       路径调用为无操作）。纯 tl 页无宿主时跳过（无 syncCamera 不缩放，行为同旧）。 */
    try { if (global.RyDrawingWorkspace && typeof global.RyDrawingWorkspace.homeCalChip === 'function') global.RyDrawingWorkspace.homeCalChip(); } catch (eHC) { }
  }
  /* ---------- 渲染入口 ---------- */
  /* 2026-09-28 标注显隐开关状态（true=隐藏图面标注：文字+标注线；api.setLabelsOff/toggleLabels 切换） */
  var labelsOff = false;
  var zoneLabelsOff = false;
  /* 唯一剥离出口：render() 与 rerenderKeepView() 两条渲染路径都必须经过它
   * （rerenderKeepView 直接 renderSVG+replaceChild 不走 render() —— 漏挂 = 开关后残留，实测踩过）。
   * 2026-09-28 晚（用户要求「标注线也要可隐藏/显示」）：标注线一并剥离 ——
   *   ① data-tlcal 改径套壳线（琥珀虚线，Ø 文字的配线）
   *   ② data-tlnodelink 节点连线（紫虚线）——不剥离！属功能层，随管线常显，隐藏态依然可选中变换管径（2026-09-28 晚用户明确）
   *   ③ data-tllinkhit 连线命中带（12px 透明功能层；不剥离！隐藏态保留才能点击连线弹面板，2026-09-28 晚修正：曾误剥致隐藏态连线点不了）
   *   ④ data-tlworst 最不利路径标注整组（与其独立开关叠加：任一关=隐藏）
   * 隐藏=纯管网（管线+节点+配件+底图）；data-tlworst 组内无嵌套 <g> → 非贪婪到首个 </g> 即整组剥净。 */
  function wsStripLabels(svg) {
    if ((!labelsOff && !zoneLabelsOff) || svg == null) return svg;
    var s = String(svg);
    if (labelsOff) {
      s = s
      .replace(/<g\b[^>]*\bdata-tlworst\b[^>]*>[\s\S]*?<\/g>/g, '')
      .replace(/<(?:path|line)\b[^>]*\bdata-tlcal\b[^>]*>/g, '')
      .replace(/<text\b(?![^>]*\bdata-tlzone\b)[\s\S]*?<\/text>/g, '')
      /* 2026-09-28 晚（用户：尺寸标注线干扰选管，要求一并隐藏）：地块尺寸线（建筑制图风格，宿主图克隆底图带入）
         —— ① 先剥 text：data-dim 组内 rotate 数字包装随之变空组；
         ② 剥空组：data-dim 组内不再有嵌套 g；
         ③ data-dim 整组非贪婪剥（尺寸横线/竖线+tick 斜短线+组内 dimext 界线全走）；
         ④ 孤立 data-dimext 界线（gdExt 外层组）单独剥；
         ⑤ 再清一次空组壳（gdExt 外层 pointer-events=none 组变空后移除）。 */
      .replace(/<g\b[^>]*><\/g>/g, '')
      .replace(/<g\b[^>]*\bdata-dim=\"[^\"]*\"[^>]*>[\s\S]*?<\/g>/g, '')
      .replace(/<line\b[^>]*\bdata-dimext\b[^>]*>/g, '')
      .replace(/<g\b[^>]*><\/g>/g, '');
    }
    if (zoneLabelsOff) {
      s = s.replace(/<text\b[^>]*\bdata-tlzone\b[^>]*>[\s\S]*?<\/text>/g, '');
    }
    return s;
  }
  function render(ctn, data) {
    /* [v215] 轮灌演示进行中（window.__tlDemoGroup）不清高亮：任何全量重渲染都会重建 rect，
       若在这里清成 null，演示色立刻被打回原形、要等下一个轮播 tick 才回来。
       有演示态则保留组号，并在本函数末尾重涂。 */
    selGroup = (typeof window !== 'undefined' && window.__tlDemoGroup != null) ? window.__tlDemoGroup : null;
    if (!ctn) return false;
    if (!data || data.version !== 1) {
      ctn.innerHTML = '<div class="tl-ws-empty">请先在「大田规划」页点击「生成施工图」</div>';
      viewState = null; lastDataRef = null;
      return false;
    }
    /* 几何签名绑定（2026-09-15 阶段1）：几何变化 → 共享层自动清空（同几何保留） */
    EP.syncGeometry(data);
    /* 自动管线图面编辑层几何绑定（阶段2）：几何变化 → 改长/配件自动清空 */
    AE.syncGeometry(data);
    lastDataRef = data;
    _dispShiftCache = null;   /* [v1059] 数据换代即失效偏移缓存 */
    closeCtxMenu();
    /* 2026-09-28 标注显隐：render() 是本工作区 SVG 的唯一出口 —— 开关打开时剥掉全部标注
       （文字 + 标注线：改径套壳/节点连线/命中带/最不利路径；底图克隆与自绘两条路径一次性覆盖），
       图面只剩管线/节点/配件/底图，点周边图形更顺手。 */
    var __wsSvgAll = wsStripLabels(renderSVG(data));
    /* [v1259] 桩兼容：纯逻辑单测无 document，探浮卡需守卫（先例：wireCalChipDrag） */
    var existingInfo = (typeof document !== 'undefined') ? document.getElementById('tlWsGroupInfo') : null;
    var keepFloating = existingInfo && ctn.contains && !ctn.contains(existingInfo);
    /* [v1282d] 汇总条同款 keepFloating：chip 被共享宿主 homeCalChip 搬出变换层
       （canvasStack 覆盖层）后常驻层外，render 不得再往层内拼副本（否则两个 chip，
       层内那份随地块缩放）；层外那份由 updateCalChip/rerenderKeepView 就地刷新内容。 */
    var existingChip = (typeof document !== 'undefined') ? document.getElementById('tlWsCalChip') : null;
    var keepChipFloating = existingChip && ctn.contains && !ctn.contains(existingChip);
    ctn.innerHTML = '<div class="tl-ws-canvas" id="tlWsCanvas">' + __wsSvgAll + (keepChipFloating ? '' : calChipHtml('tlWsCalChip')) + (keepFloating ? '' : groupInfoHtml()) + '</div>';
    /* [v1259] 重建后重挂浮卡拖拽（共享宿主随后会把卡片搬出变换层，节点不换、监听仍在） */
    wireGroupInfoDrag(ctn.querySelector ? ctn.querySelector('#tlWsGroupInfo') : null);
    /* 第四十九轮：汇总条重建后重挂拖拽。
       ⚠ 必须守卫 querySelector：纯逻辑单测（tests/tl_workspace.test.cjs）传的是最小桩容器
       `{ innerHTML: '' }`，直接调用会 TypeError（2026-09-17 实测踩到，单测 20/22 报红）。
       [v1282d] keepChipFloating 时层内没有 chip，querySelector 落空 → 挂层外那份
       （getElementById 守卫；wireCalChipDrag 自带 __chipDragWired 去重）。 */
    if (ctn.querySelector) {
      var __chipForDrag = ctn.querySelector('#tlWsCalChip')
        || ((typeof document !== 'undefined') ? document.getElementById('tlWsCalChip') : null);
      wireCalChipDrag(__chipForDrag);
    }
    /* [v1282d] 渲染完成后立刻请共享宿主把 chip 搬出仿射层（固定大小不随地块缩放）。
       纯 tl 页无宿主时 api 不存在 → 跳过，chip 留在层内（无 syncCamera 不缩放，行为同旧）。 */
    try { if (global.RyDrawingWorkspace && typeof global.RyDrawingWorkspace.homeCalChip === 'function') global.RyDrawingWorkspace.homeCalChip(); } catch (eHC) { }
    /* [v1282e 用户实测回归修复] keepChipFloating 跳过「重建」≠ 跳过「内容刷新」：
       旧版每次 render 都经 calChipHtml 重建求值 tlCalSummaryText，数据换代完成后
       文案必然刷新；v1282d 跳过重建后 render 路径不再求值，数据就绪前（如工程
       刚恢复、水力路径尚未算完）写入的「图面路径未就绪」会一直 stale 在卡片上。
       此处对层外常驻份强制按当前数据重求值，与旧版 render 行为等价。 */
    if (keepChipFloating && typeof document !== 'undefined') {
      try { updateCalChip('tlWsCalChip'); } catch (eUC) { }
    }
    view.z = 1; view.x = 0; view.y = 0;
    var c2 = currentCTN(), el = currentEL(c2);
    if (c2) {
      if (el) { baseFit(c2, el); applyView(c2, el); }
      wireInteractions(c2);
    }
    /* [v215] 演示态跨重渲染：重建后立刻按演示组重涂（手动点组选中的场景仍走旧路径清空） */
    if (selGroup !== null) { try { applyGroupHighlight(); } catch (e) { } }
    return true;
  }

  /* ---------- 共享层订阅（双向同步核心，2026-09-15 阶段1）----------
   * 编辑状态/主方案存档发起的变更 → 本视图保持视口重渲染；
   * 本视图发起的变更（source='ws'）在 add/remove 等入口已触发同一订阅，
   * 统一走这里重渲染，避免双份。 */
  EP.onChange(function (d) {
    if (typeof document === 'undefined') return;
    /* 选中条目被别处删除 → 清除选中态并同步页面工具栏 */
    if (selId && !selectedEntry()) { selId = null; if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null); }
    if (selManFitId && !(EP.fitById && EP.fitById(selManFitId))) { selManFitId = null; if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null); }
    rerenderKeepView();
    notifyChange();
  });
  /* 自动管线编辑层订阅：状态/存档发起的改长/配件变更 → 保持视口重渲染 */
  AE.onChange(function () {
    if (typeof document === 'undefined') return;
    var stillFit = selFitId && (AE.fitsList() || []).some(function (x) { return x.id === selFitId; });
    var stillAuto = selAutoId && lastDataRef && AE.effPts(selAutoId, lastDataRef);
    if ((selAutoId || selFitId) && !stillFit && !stillAuto) {
      selAutoId = null; selFitId = null;
      selManFitId = null;
      if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null);
    }
    rerenderKeepView();
    if (stillFit && typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    if (stillAuto && typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());   // 拖动/恢复位置后刷新信息卡与「恢复位置」按钮（2026-09-16）
  });

  /* ---------- 导出 ---------- */
  api.render = render;
  /* v162：遮蔽换样式后需要「就地重渲染」把工作区底图（克隆自简图）刷成新样式。
     工作区底图不是自绘而是 cloneNode(#tlDiagramContent svg)，所以简图换完样式必须再走一次
     rerenderKeepView 才能同步 —— 只 render 会重建整幅图、丢掉视口与选中态。 */
  api.rerenderKeepView = rerenderKeepView;
  api.groupFillCss = function (g) { return groupFill(g); };   /* 供三级简图分区上色带（单一调色板） */
  /* [v215] 轮灌演示入口：左栏「轮灌演示」chips → 高亮某组（groupFillHi）、淡化其余；g=null 退出恢复。
     渲染逻辑全部复用 applyGroupHighlight()（selGroup 分支早已完整，v98 删入口后一直无人调用）。 */
  api.setSelGroup = function (g) { selGroup = (g == null ? null : g); applyGroupHighlight(); };
  api.getSelGroup = function () { return selGroup; };
  api.groupFillHiCss = function (g) { return groupFillHi(g); };   /* 供三级简图同款高亮色（单一调色板） */
  /* 三级简图「联合灌溉分组」图例（2026-09-16 补全）：纯 HTML 覆盖层，不进简图 SVG（不破坏下载/打印成图）。
     仅展示色带+每组含哪些区+本轮合灌流量；不重涂简图分区（保持简图既有配色）。 */
  api.buildGroupLegend = function (data) {
    var d = data || lastDataRef; if (!d || !d.zones) return '';
    var tlN = (typeof d.combinedN === 'number' && d.combinedN >= 1) ? d.combinedN : 2;
    var z = d.zones, zcN = z.cols || (z.xPos.length - 1), zrN = z.rows || (z.yPos.length - 1);
    var tlTotal = zcN * zrN, M = Math.ceil(tlTotal / tlN);
    var cf = (d.meta && d.meta.flowModel) ? d.meta.flowModel.combinedFlow : null;
    /* 取整 + 修正单位（原误标 L/h，combinedFlow 实为 m³/h；第三十九轮补：图例可拖动/改宽/默认图框内） */
    var cfTxt = (cf != null && isFinite(cf)) ? ('本轮合灌流量 ≈ ' + Math.round(cf) + ' m³/h') : '';
    var html = '<div id="tlGroupLegend" style="position:absolute;left:12px;top:12px;min-width:150px;background:rgba(255,255,255,.94);border:1px solid #1f2937;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.12);font:11px/1.5 system-ui,sans-serif;color:#1f2937;pointer-events:auto;z-index:6;user-select:none">';
    html += '<div class="tl-legend-drag" style="cursor:move;font-weight:700;padding:6px 24px 4px 10px;border-bottom:1px solid rgba(31,41,55,.15);position:relative">联合灌溉分组（N=' + tlN + '，共 ' + M + ' 组）<span style="position:absolute;right:7px;top:5px;color:#94a3b8;font-size:11px;line-height:1">⋮⋮</span></div>';
    html += '<div style="padding:4px 10px 6px">';
    for (var g = 0; g < M; g++) {
      var mem = tlGroupMembers(g, tlN, tlTotal);
      html += '<div style="display:flex;align-items:center;gap:6px;margin:1px 0"><i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:' + GROUP_FILLS[g % GROUP_FILLS.length] + ';border:1px solid rgba(31,41,55,.35)"></i><span>G' + (g + 1) + '：区 ' + mem.join('、') + '</span></div>';
    }
    if (cfTxt) html += '<div style="margin-top:3px;color:#92400e">' + cfTxt + '</div>';
    html += '</div>';
    html += '<div class="tl-legend-resize" style="position:absolute;right:0;top:0;height:100%;width:7px;cursor:ew-resize"></div>';
    html += '</div>';
    return html;
  };
  api.zoomIn = zoomIn; api.zoomOut = zoomOut; api.zoomFit = zoomFit;
  api.setMode = setMode;
  api.setLineMode = setLineMode;
  api.toggleLineMode = toggleLineMode;
  api.isLineMode = function () { return lineMode; };
  api.mode = function () { return mode; };
  api.setFitMode = setFitMode;                            // 配件插入模式（第七十轮）：'valve'|'tee'|'elbow'|null
  api.fitMode = function () { return fitMode; };
  api.onFitModeChange = null;                             // 模式变化 → 页面重画工具轨按钮高亮（页面注入）
  api.onFitChange = null;                                 // 插入成功 → 页面提示（页面注入，可选）
  api.setOrtho = function (v) { orthoLock = !!v; return orthoLock; };   // 横竖锁定开关（2026-09-16）
  api.ortho = function () { return orthoLock; };
  api.undo = undo;
  api.clearManual = clearManual;
  api.pipes = function () { return EP.list(); };
  api.totals = function () { return EP.totals(); };        // {main:{n,len}, branch:{n,len}, all:{n,len}}
  api.select = select;                                      // 选中/取消（null）
  api.getSelected = function () { return selInfo(); };
  api.deleteSelected = deleteSelected;                      // 删除选中手工管线
  api.setSelLength = setSelLength;                          // 选中管线就地改长（米；阶段2起兼容自动管线）
  /* 自动管线图面编辑（阶段2）：在点击位置插三通/阀门 / 删除选中配件 */
  api.insertAutoFit = function (kind) {
    if (!selAutoId || !lastDataRef) return null;
    return AE.addFitting(kind, selAutoId, selAutoAt, lastDataRef, 'ws');
  };
  api.deleteSelFit = function () {
    if (!selFitId) return false;
    var ok = AE.removeFitting(selFitId, 'ws');
    if (ok) { selFitId = null; rerenderKeepView(); if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null); }
    return ok;
  };
  /* 选中配件精确定位（输入框，阶段2b）：atM = 距起点弧长（米）；距终点输入由页面换算 pipeLen−v */
  api.moveSelFit = function (atM) {
    if (!selFitId || !lastDataRef) return false;
    var ok = AE.moveFitting(selFitId, Number(atM), lastDataRef, 'ws');
    if (ok && typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    return ok;
  };
  /* 图面改径（2026-09-16 阶段2e）：右键菜单选 pid 一步设置/恢复；AE 广播 → 两视图重渲染 */
  api.setAutoCaliber = function (pid, od) {
    if (!lastDataRef) return false;
    var ok = AE.setCaliber(pid, Number(od), lastDataRef, 'ws');
    if (ok) {
      selId = null; selFitId = null; selAutoId = pid; selAutoAt = 0; selAutoSeg = null;   /* v150：改径=整管口径，回退整管显示 */
      rerenderKeepView();
      if (typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    }
    return ok;
  };
  api.clearAutoCaliber = function (pid) {
    if (!lastDataRef) return false;
    var ok = AE.clearCaliber(pid, 'ws');
    if (ok) {
      rerenderKeepView();
      if (selAutoId === pid && typeof api.onPipeSelect === 'function') api.onPipeSelect(selInfo());
    }
    return ok;
  };
  api.onAutoPipeContextMenu = null;   /* 右键自动管线 → 页面弹管径菜单（阶段2e），页面注入 */
  api.onMultiSelect = null;           /* 同类型多选变化 → 页面渲染多选面板（第三十九轮），页面注入 */
  api.onMultiMode = null;             /* 多选开关状态变化 → 页面重画工具轨按钮（第五十八轮），页面注入 */
  /* 多选开关（2026-09-17 第五十八轮，用户要求「工具轨加一个控制按钮，点了就能多选管道」）：
     开启 = 清掉单选态、清空多选集合，之后 pointerdown 命中自动管线即 toggleSelSet（同类型逐段累加）；
     关闭 = 清空多选集合并回到单选。第三十九轮的「Ctrl/⌘ + 点」捷径同时修好（现在真实鼠标也走通）。 */
  function setMultiMode(on) {
    on = !!on;
    if (lineMode && on) setLineMode(null);       // 划线模式与多选互斥
    if (multiMode === on) return multiMode;
    multiMode = on;
    if (on) {
      if (mode) { mode = null; cancelDraft(); updatePreview(); if (typeof api.onModeChange === 'function') api.onModeChange(null); }
      if (maskMode) setMaskMode(false);   // v162：遮蔽模式会把「点管身」吃掉
      selId = null; selAutoId = null; selFitId = null; selManFitId = null; selNodeId = null; selAutoSeg = null;
      selSet = [];
      rerenderKeepView();
      if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null);
      if (typeof api.onMultiSelect === 'function') api.onMultiSelect(null);
    } else if (selSet.length) { exitMulti(); }
    if (typeof api.onMultiMode === 'function') api.onMultiMode(multiMode);
    return multiMode;
  }
  api.setMultiMode = setMultiMode;
  api.isMultiMode = function () { return multiMode; };
  api.getSelSet = function () { return selSet.slice(); };
  api.clearSelSet = function () {
    if (!selSet.length) return;
    selSet = [];
    rerenderKeepView();
    if (typeof api.onPipeSelect === 'function') api.onPipeSelect(null);
    if (typeof api.onMultiSelect === 'function') api.onMultiSelect(null);
  };
  /* ---------- v162：管道遮蔽模式（2026-09-29 用户要求）----------
   * 开启后点管身 = 切换该管「遮蔽/取消遮蔽」（不进入拖动、不改选中）。
   * 状态本体在共享编辑层 AE.hidden（pid → true）：本模块只提供「点击 → 切换」这一入口，
   * 显示（灰虚线）与材料清单跳过由各消费方读 AE.isHidden 自行处理。
   * 与画线 / 配件插入 / 多选三个模式互斥（都要抢「点管身」这一下）。 */
  function setMaskMode(on) {
    on = !!on;
    if (lineMode && on) setLineMode(null);       // 划线模式与遮蔽互斥
    if (maskMode === on) return maskMode;
    maskMode = on;
    if (on) {
      if (mode) { mode = null; cancelDraft(); updatePreview(); if (typeof api.onModeChange === 'function') api.onModeChange(null); }
      if (fitMode) clearFitMode();
      if (multiMode) setMultiMode(false);
    }
    if (typeof api.onMaskMode === 'function') api.onMaskMode(maskMode);
    return maskMode;
  }
  api.setMaskMode = setMaskMode;
  api.isMaskMode = function () { return maskMode; };
  api.onMaskMode = null;   /* 遮蔽模式变化 → 页面重画工具轨按钮（页面注入） */
  /* 宿主（工具轨/右键菜单）直接切换某条管的遮蔽；AE 广播后工作区重渲染。 */
  api.setAutoHidden = function (pid, on) {
    if (!lastDataRef || !pid) return false;
    return AE.setHidden(pid, on, lastDataRef, 'ws');
  };
  api.toggleAutoHidden = function (pid) {
    if (!lastDataRef || !pid) return false;
    return AE.toggleHidden(pid, lastDataRef, 'ws');
  };
  api.isAutoHidden = function (pid) { return isPidHidden(pid); };   /* v165：段 pid 也走统一读口 */
  api.setAutoCaliberMulti = function (pids, od) {
    if (!lastDataRef || !pids || !pids.length) return false;
    var ok = true;
    pids = normSegPids(pids);   /* v163：总管段 pid → 整管 'front'（AE 只认整管） */
    pids.forEach(function (pid) {
      var r = AE.setCaliber(pid, Number(od), lastDataRef, 'ws');
      if (!r) ok = false;
    });
    rerenderKeepView();
    if (typeof api.onMultiSelect === 'function') api.onMultiSelect(selSetInfo());
    return ok;
  };
  api.clearAutoCaliberMulti = function (pids) {
    if (!lastDataRef || !pids || !pids.length) return false;
    pids = normSegPids(pids);   /* v163：总管段 pid → 整管 'front' */
    pids.forEach(function (pid) { if (AE.clearCaliber) AE.clearCaliber(pid, 'ws'); });
    rerenderKeepView();
    if (typeof api.onMultiSelect === 'function') api.onMultiSelect(selSetInfo());
    return true;
  };
  api.pipeType = pipeType;
  api.autoSelInfo = function () { return (selAutoId || selFitId) ? selInfo() : null; };
  api.commitDraft = commitDraft;      // 测试/外部结束当前折线
  api.cancelDraft = cancelDraft;
  api.getViewState = function () { return viewState; };   // 只读钩子：E2E 数据坐标→屏幕换算
  api.getWorldTransform = function () {
    return viewState && isFinite(viewState.k) && isFinite(viewState.ox) && isFinite(viewState.oy)
      ? { k:viewState.k, ox:viewState.ox, oy:viewState.oy } : null;
  };
  /* v98h：视口读写钩子。三级拖「组边界线」松手后要整幅重生成（阶梯要重算面积/标注/流量），
     而重生成会走 render() 把画布重置为「适应窗口」⇒ 松手瞬间整幅图跳位。
     这两个钩子让上层「先存后还原」，用户的缩放/平移到拖完为止一直保持。 */
  api.getView = function () { return { z: view.z, x: view.x, y: view.y }; };
  api.setView = function (s) {
    if (!s || !isFinite(s.z) || !isFinite(s.x) || !isFinite(s.y)) return false;
    var t = requireSVG(); if (!t) return false;
    view.z = s.z; view.x = s.x; view.y = s.y;
    applyView(t.ctn, t.el);
    return true;
  };
  api._geo = { boundsOf: boundsOf, polylineLen: polylineLen, collectSnapPts: collectSnapPts, pickSnap: pickSnap, closestOnSeg: closestOnSeg };
  /* v100：联合分区合并的运行期判据（给诊断脚本读，不参与画面） */
  api._v100 = {
    pipeAxis: tlPipeAxis, gbDraggable: tlGbDraggable, stepAxis: tlGbStepAxis, zoneLabelZi: tlZoneLabelZi,
    groupIndex: tlManualGroupIndex, cutInsideGroup: tlCutInsideGroup,
    groupAreaM2: tlGroupAreaM2, manualGroupsRef: tlManualGroupsRef
  };

  /* ===== v98 手动成组（联合灌溉分区）=====
     状态挂在 window（与三级页面 computeThreeLevel / 存载共用）：
       tlManualGroups : [[zi,...],...] 手动联合灌溉组（区索引数组）；空=退自动均分
       tlGroupMode    : 成组模式（图上点多区+「成组」按钮）
       tlPendingSel   : 成组模式下本次选中的区索引（≥2 可成组）
     未分组区各自独立成组（最不利面积比较时按单区面积计）。 */
  function tlEnterGroupMode() {
    if (typeof window === 'undefined') return;
    window.tlGroupMode = true;
    window.tlPendingSel = [];
    selGroup = null;
    applyGroupHighlight();
    if (typeof window.tlManualBtnSync === 'function') window.tlManualBtnSync();
  }
  function tlExitGroupMode() {
    if (typeof window === 'undefined') return;
    window.tlGroupMode = false;
    window.tlPendingSel = [];
    selGroup = null;
    applyGroupHighlight();
    if (typeof window.tlManualBtnSync === 'function') window.tlManualBtnSync();
    if (typeof window.tlRefreshGroupStatus === 'function') window.tlRefreshGroupStatus();
  }
  function tlCommitGroup() {
    if (typeof window === 'undefined') return;
    if (!window.tlGroupMode) return;
    var sel = (window.tlPendingSel && window.tlPendingSel.slice) ? window.tlPendingSel.slice() : [];
    if (sel.length < 2) return;   // 成组按钮在 sel<2 时已 disabled，此处仅兜底
    var mg = (window.tlManualGroups && window.tlManualGroups.length) ? window.tlManualGroups : [];
    mg.push(sel);
    window.tlManualGroups = mg;
    window.tlPendingSel = [];
    if (typeof rerenderKeepView === 'function') rerenderKeepView();
    applyGroupHighlight();
    if (typeof window.tlManualBtnSync === 'function') window.tlManualBtnSync();
    if (typeof window.tlRefreshGroupStatus === 'function') window.tlRefreshGroupStatus();
    if (typeof window.tlPersistManualGroups === 'function') window.tlPersistManualGroups();
  }
  function tlAutoResetGroups() {
    if (typeof window === 'undefined') return;
    if (window.RunyeBridge && typeof window.RunyeBridge.cutStepReset === 'function') {
      try { if (window.RunyeBridge.cutStepReset() === false) return; } catch (eReset) { return; }
    } else {
      /* [v897 审计标记] 降级直写：RunyeBridge.cutStepReset 不可用时绕过 ppCommitGroupMemberStep
         事务直改 tlDiagramData.zones.cutOffX/Y——剩余写路径审计（2026-11-02）确认的仅存
         绕事务路径之一。主路径（上方 if）已走事务；此分支仅在桥未挂载时触达。 */
      try { console.warn('[tl-workspace] cutStepReset 桥不可用，阶梯覆盖表走降级直写（未经 canonical 事务）'); } catch(e){}
      try { if (typeof window.tlZoneStepClear === 'function') window.tlZoneStepClear(); } catch(e){}
      try { if (window.tlDiagramData && window.tlDiagramData.zones) { window.tlDiagramData.zones.cutOffX = null; window.tlDiagramData.zones.cutOffY = null; } } catch(e){}
    }
    window.tlManualGroups = [];
    window.tlPendingSel = [];
    selGroup = null;
    /* v115（2026-09-22 用户要求）：回自动时同样清空手动拖过的分界线（阶梯覆盖表），
       与左栏 2/3/4/5 区按钮行为一致（见 index.html N 区按钮处理器）。 */
    if (typeof rerenderKeepView === 'function') rerenderKeepView();
    applyGroupHighlight();
    if (typeof window.tlManualBtnSync === 'function') window.tlManualBtnSync();
    if (typeof window.tlRefreshGroupStatus === 'function') window.tlRefreshGroupStatus();
    if (typeof window.tlPersistManualGroups === 'function') window.tlPersistManualGroups();
  }
  function tlPersistManualGroups() {
    if (typeof window === 'undefined') return;
    /* v114（2026-09-22 用户要求）：静默保存（runyeSaveProject(true)），不再弹「方案已保存到本机」——
       点击联合灌溉分区 N 区按钮 / 成组 / 清空等每次持久化都会走到这里，弹窗打断操作；
       silent=true 时保存照常写 localStorage，只是不弹提示（与 index.html v105 静默约定一致）。 */
    if (typeof window.runyeSaveProject === 'function') window.runyeSaveProject(true);
  }
  function tlManualBtnSync() {
    if (typeof document === 'undefined') return;
    var gb = document.getElementById('tlWsGroupBtn');
    var gc = document.getElementById('tlWsGroupCommit');
    var ga = document.getElementById('tlWsGroupAuto');
    var hint = document.getElementById('tlWsGroupHint');
    var on = (typeof window !== 'undefined') ? !!window.tlGroupMode : false;
    var sel = (typeof window !== 'undefined' && window.tlPendingSel) ? window.tlPendingSel : [];
    if (gb) gb.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (gc) { gc.style.display = on ? '' : 'none'; gc.disabled = sel.length < 2; }
    if (ga) ga.style.display = on ? '' : 'none';
    if (hint) {
      hint.style.display = on ? '' : 'none';
      if (on) hint.textContent = '已选 ' + sel.length + ' 个分区' + (sel.length >= 2 ? '：点「成组」合并' : '（≥2 才可成组）');
    }
  }
  api.tlEnterGroupMode = tlEnterGroupMode;
  api.tlExitGroupMode = tlExitGroupMode;
  api.tlCommitGroup = tlCommitGroup;
  api.tlAutoResetGroups = tlAutoResetGroups;
  api.tlPersistManualGroups = tlPersistManualGroups;
  api.tlManualBtnSync = tlManualBtnSync;
  if (typeof window !== 'undefined') {
    window.tlEnterGroupMode = tlEnterGroupMode;
    window.tlExitGroupMode = tlExitGroupMode;
    window.tlCommitGroup = tlCommitGroup;
    window.tlAutoResetGroups = tlAutoResetGroups;
    window.tlPersistManualGroups = tlPersistManualGroups;
    window.tlManualBtnSync = tlManualBtnSync;
  }

  /* ===== v150 节点层联动：节点增删/改配件 → 重渲染（角标/连线随数据更新）；删除的是选中节点 → 清选中态 ===== */
  var drawingDesignLevel3CommitTimer = 0;
  function queueDrawingDesignLevel3Commit() {
    if (drawingDesignLevel3CommitTimer) clearTimeout(drawingDesignLevel3CommitTimer);
    drawingDesignLevel3CommitTimer = setTimeout(function () {
      drawingDesignLevel3CommitTimer = 0;
      if (typeof window.ryCommitSingleLevel3CanonicalFromRuntime === 'function') {
        var committed=window.ryCommitSingleLevel3CanonicalFromRuntime();
        if(committed!==true&&!(window.__runyeGroupEdit&&window.__runyeGroupEdit.active)&&
            typeof window.ryRestoreSingleLevel3CanonicalRuntime==='function'){
          window.ryRestoreSingleLevel3CanonicalRuntime();
        }
      }
    }, 120);
  }
  if (typeof window !== 'undefined' && window.RyTlNodes && typeof window.RyTlNodes.subscribe === 'function') {
    window.RyTlNodes.subscribe(function (det) {
      if (det && det.action === 'removeNode' && selNodeId === det.id) selNodeId = null;
      rerenderKeepView();
      if (det && ['addNode','removeNode','moveNode','fittings','addLink','removeLink','linkOd'].indexOf(det.action) !== -1 &&
          typeof window.ryCommitSingleLevel3CanonicalFromRuntime === 'function') {
        queueDrawingDesignLevel3Commit();
      }
    });
  }
  if (typeof window !== 'undefined' && EP && typeof EP.onChange === 'function') {
    EP.onChange(function (det) {
      if (!det || det.source !== 'ws' || det.action === 'restore') return;
      queueDrawingDesignLevel3Commit();
    });
  }
  if (typeof window !== 'undefined' && AE && typeof AE.onChange === 'function') {
    AE.onChange(function (det) {
      if (!det || det.action === 'restore' || det.action === 'caliber') return;
      if (det.action === 'batch' && !(det.actions || []).some(function (action) { return action !== 'caliber'; })) return;
      queueDrawingDesignLevel3Commit();
    });
  }
  api._v150 = { selNodeId: function () { return selNodeId; }, selAutoSeg: function () { return selAutoSeg; } };   // 诊断/E2E 钩子
  /* ---------- 标注显隐开关 API（2026-09-28 用户要求）----------
   * setLabelsOff(v)/toggleLabels()：切换后 rerenderKeepView() 保持视口重渲染；labelsOff() 供按钮回读。
   * 剥离（文字+标注线）在 render() 出口统一做（见渲染入口处注释）；text 层 pointer-events 由 CSS 常驻禁用。 */
  api.labelsOff = function () { return labelsOff; };
  api.setLabelsOff = function (v) {
    labelsOff = !!v;
    if (typeof rerenderKeepView === 'function') { try { rerenderKeepView(); } catch (e) { } }
    return labelsOff;
  };
  api.toggleLabels = function () { return api.setLabelsOff(!labelsOff); };
  /* 地块文字独立开关：只控区号/尺寸/亩数 text，与标识标注线互不影响 */
  api.zoneLabelsOff = function () { return zoneLabelsOff; };
  api.setZoneLabelsOff = function (v) {
    zoneLabelsOff = !!v;
    if (typeof rerenderKeepView === 'function') { try { rerenderKeepView(); } catch (e) { } }
    return zoneLabelsOff;
  };
  api.toggleZoneLabels = function () { return api.setZoneLabelsOff(!zoneLabelsOff); };
  api._stripLabels = wsStripLabels;   /* 诊断/E2E 钩子：探针直测剥离函数（合成 SVG 含四类标注线） */

  global.RyTlWs = api;
})(typeof window !== 'undefined' ? window : globalThis);
