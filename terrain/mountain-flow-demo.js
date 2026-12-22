/* v1249 规划页轮灌演示：把在线地图的「分组 chips + 水流动画 + 水力浮卡」搬到多地块规划页。
 *
 * 分工（与在线地图 mod/map-flow-demo.js 的本质差异）：
 *   · 在线地图：数据是「发布快照 + 手绘总管（独立 trunk v2）」，两者靠 5m 几何吸附判定接通，
 *     所以那套引擎要重建拓扑、逐组找路、断组报错，且强绑 Leaflet + 经纬度。
 *   · 规划页：state.mountain.network 本身就是**显式拓扑图**（nodes/segments 带 fromNodeId/
 *     toNodeId/kind），RyMountainNetworkFlow.calculate() 已输出每个轮灌组的逐段流量
 *     groupResults[].segmentFlowsM3h。本模块只做「按组高亮 + 沿管段流动动画 + 浮卡」，
 *     不重复找路、不重复算水力、不碰持久化。
 *
 * 本模块不独立取数：宿主 terrain-ui.js 注入 ctx（getDraft/getResults/toSvg/tip/getFlowLegend）。
 * 纯函数 buildGroups 导出供 Node 单测锁口径。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyMountainFlowDemo = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var DOT_FILLS = ['#2563eb', '#0d9488', '#d97706', '#7c3aed', '#db2777', '#059669', '#b45309', '#1d4ed8'];
  var KIND_LABEL = { trunk: '总管', main: '主管', branch: '支管' };

  /* 纯函数：从网络流结果抽出「每组一条 chip」。groupId 直接取引擎口径（分组 id 或 single:<zoneId>），
     保证渲染分组与灌溉参数里的轮灌组一一对应，不另造编号。 */
  function buildGroups(flowResult, demandFlow) {
    if (!flowResult || !flowResult.ok || !Array.isArray(flowResult.groupResults)) return [];
    /* 组流量取灌溉需求侧的 groupFlows[].flowM3h（末端同时流量），不是逐段流量求和——
       逐段把主干+主管+支管相加会重复计流（同一股水走三段）。demand 缺席时退回组内最大段流量。 */
    var demandByGroup = Object.create(null);
    if (demandFlow && demandFlow.ok && Array.isArray(demandFlow.groupFlows))
      demandFlow.groupFlows.forEach(function (d) {
        if (d && d.groupId != null) demandByGroup[String(d.groupId)] = d.flowM3h;
      });
    return flowResult.groupResults.map(function (g, i) {
      var segs = [];
      if (g && g.segmentFlowsM3h) Object.keys(g.segmentFlowsM3h).forEach(function (sid) {
        var v = Number(g.segmentFlowsM3h[sid]);
        if (isFinite(v) && v > 0) segs.push({ id: sid, flow: v });
      });
      var gid = g && g.groupId ? String(g.groupId) : 'group:' + i;
      var maxSeg = segs.reduce(function (a, s) { return Math.max(a, s.flow); }, 0);
      var flow = demandByGroup[gid];
      return {
        index: i,
        groupId: gid,
        zoneIds: g && Array.isArray(g.zoneIds) ? g.zoneIds.slice() : [],
        segments: segs,
        flowM3h: isFinite(flow) ? flow : maxSeg
      };
    });
  }

  /* 纯函数：单组水力摘要（浮卡用）。以段的峰值流量按组流量缩放，不重算水力；扬程取该组任一分区
     最不利路径（供压试算 > 沿程+高差 > 沿程），缺数返回 null 而非编造 0。 */
  function groupHydraulics(group, results) {
    if (!group) return null;
    var peak = Object.create(null), sizing = Object.create(null);
    if (results && results.networkFlow && results.networkFlow.ok && Array.isArray(results.networkFlow.segmentFlows))
      results.networkFlow.segmentFlows.forEach(function (s) { peak[s.segmentId] = s.peakFlowM3h; });
    if (results && results.sizing && results.sizing.ok && Array.isArray(results.sizing.pipePicks))
      results.sizing.pipePicks.forEach(function (p) { sizing[p.segmentId] = p; });
    var segRows = group.segments.map(function (s) {
      var p = sizing[s.id];
      return { id: s.id, flowM3h: s.flow, peakM3h: peak[s.id] == null ? null : peak[s.id],
        outerDiameterMm: p && isFinite(p.outerDiameterMm) ? p.outerDiameterMm : null };
    });
    var head = null, headLabel = null;
    var paths = results && results.supply && results.supply.ok ? results.supply.paths
      : results && results.elevated && results.elevated.ok ? results.elevated.paths
      : results && results.loss && results.loss.ok ? results.loss.paths : [];
    group.zoneIds.forEach(function (zid) {
      (paths || []).forEach(function (p) {
        if (!p || p.zoneId !== zid) return;
        var v = results && results.supply && results.supply.ok ? p.requiredSourcePressureHeadM
          : results && results.elevated && results.elevated.ok ? p.frictionAndRiseM : p.frictionLossM;
        if (!isFinite(v) || v <= 0) return;
        var label = results && results.supply && results.supply.ok ? '需水源压头'
          : results && results.elevated && results.elevated.ok ? '沿程+高差' : '沿程损失';
        if (head == null || v > head) { head = v; headLabel = label; }
      });
    });
    return { segRows: segRows, headM: head, headLabel: headLabel };
  }

  /* 宿主注入的运行时上下文。rendering 防重入：renderLayer 由 drawCanvas 每次重绘后显式调用，
     不再用 MutationObserver 观察 svg（renderLayer 自身 appendChild 会再触发观察 → 死循环）。 */
  var ctx = null, active = null, playing = null, timer = null, groups = [], lastReason = '', rendering = false;

  function svgEl() { return ctx && typeof ctx.getSvg === 'function' ? ctx.getSvg() : null; }
  function draft() { return ctx && typeof ctx.getDraft === 'function' ? ctx.getDraft() : null; }
  function results() { return ctx && typeof ctx.getResults === 'function' ? ctx.getResults() : null; }
  function say(msg) { if (ctx && typeof ctx.tip === 'function') ctx.tip(msg); }

  function blockReason() {
    var d = draft(), r = results();
    if (!d || !d.network || !Array.isArray(d.network.segments) || !d.network.segments.length)
      return '还没有管路：先在工具轨「画管」画总管→主管→支管，再演示水流。';
    if (!r || !r.networkFlow || !r.networkFlow.ok) {
      var e = (r && r.networkFlow && r.networkFlow.error) || 'network-missing';
      var hint = {
        'source-required': '请先在总管起点「标记水源」，且只能有一个水源。',
        'inlets-incomplete': '还有分区没接支管：点「连接分区支管」补齐。',
        'network-disconnected': '管路有悬空段：所有管段都要连通到水源。',
        'network-cycle': '管网出现环路：请用「拖拽管段端点」改成树枝状汇聚。',
        'invalid-inlet': '分区支管入口无效：阀门必须落在支管末端。',
        'invalid-path-order': '水路顺序错误：需按 总管→主管→支管 汇接。'
      };
      return '水路未闭环，暂不能演示：' + (hint[e] || '请点「水力计算」查看具体缺项（' + e + '）。');
    }
    return '';
  }

  /* 在 SVG 里重建动画层。drawCanvas 每次 svg.innerHTML 覆盖后必须调用本函数补回。 */
  function renderLayer() {
    if (rendering) return;
    var svg = svgEl();
    if (!svg) return;
    rendering = true;
    try {
    var old = svg.querySelector('#mtnFlowLayer');
    if (old) old.parentNode.removeChild(old);
    if (active == null || !groups.length) return;
    var g = groups[active], d = draft();
    if (!g || !d || !d.network || !Array.isArray(d.network.segments)) return;
    var layer = document.createElementNS(SVG_NS, 'g');
    layer.setAttribute('id', 'mtnFlowLayer');
    layer.setAttribute('pointer-events', 'none');
    var byId = Object.create(null);
    d.network.segments.forEach(function (s) { if (s && s.id) byId[s.id] = s; });
    var toSvg = ctx && typeof ctx.toSvg === 'function' ? ctx.toSvg : function (p) { return p; };
    g.segments.forEach(function (seg) {
      var s = byId[seg.id];
      if (!s || !Array.isArray(s.vertices) || s.vertices.length < 2) return;
      var pts = s.vertices.map(function (p) {
        var q = toSvg(p); return Number(q[0]).toFixed(2) + ',' + Number(q[1]).toFixed(2);
      }).join(' ');
      var glow = document.createElementNS(SVG_NS, 'polyline');
      glow.setAttribute('class', 't-mtn-flow-glow');
      glow.setAttribute('points', pts);
      layer.appendChild(glow);
      var dash = document.createElementNS(SVG_NS, 'polyline');
      dash.setAttribute('class', 't-mtn-flow-dash t-mtn-flow-' + (s.kind || 'main'));
      dash.setAttribute('points', pts);
      layer.appendChild(dash);
      var title = document.createElementNS(SVG_NS, 'title');
      title.textContent = (KIND_LABEL[s.kind] || '管段') + ' · 本组流量 ' + seg.flow.toFixed(2) + ' m³/h';
      dash.appendChild(title);
    });
    /* 活动分区的阀门/水源端点画涟漪，一眼看出这一组从哪进水、往哪出水。
       [v1290] 分区阀门单独画「圆体 + 会转的手柄」，其余端点仍是涟漪圆点。 */
    var nodeById = Object.create(null);
    (d.network.nodes || []).forEach(function (n) { if (n && n.id) nodeById[n.id] = n; });
    /* 只画本活动组分区的阀门：分区入口 -> valve device -> nodeId */
    var deviceById = Object.create(null);
    (d.devices || []).forEach(function (v) { if (v && v.id) deviceById[v.id] = v; });
    var inletByZone = Object.create(null);
    ((d.network && d.network.zoneInlets) || (d.network && d.network.outletDemands) || []).forEach(function (x) {
      if (!x) return;
      var zid = x.zoneId != null ? x.zoneId : x.id;
      if (zid != null) inletByZone[zid] = x.valveDeviceId;
    });
    var valveNodeIds = Object.create(null);
    (g.zoneIds || []).forEach(function (zid) {
      var dev = deviceById[inletByZone[zid]];
      if (dev && dev.kind === 'valve' && dev.nodeId) valveNodeIds[dev.nodeId] = 1;
    });
    var seen = Object.create(null);
    g.segments.forEach(function (seg) {
      var s = byId[seg.id]; if (!s) return;
      [s.fromNodeId, s.toNodeId].forEach(function (nid) {
        if (!nid || seen[nid]) return;
        var node = nodeById[nid]; if (!node || !Array.isArray(node.point)) return;
        seen[nid] = 1;
        var q = toSvg(node.point), x = Number(q[0]).toFixed(2), y = Number(q[1]).toFixed(2);
        if (valveNodeIds[nid]) {
          var vg = document.createElementNS(SVG_NS, 'g');
          vg.setAttribute('class', 't-mtn-flow-valve');
          vg.setAttribute('transform', 'translate(' + x + ',' + y + ')');
          var ring = document.createElementNS(SVG_NS, 'circle');
          ring.setAttribute('class', 't-mtn-flow-valve-ring');
          ring.setAttribute('r', '5.5');
          vg.appendChild(ring);
          var handle = document.createElementNS(SVG_NS, 'g');
          handle.setAttribute('class', 't-mtn-flow-valve-handle');
          var stem = document.createElementNS(SVG_NS, 'path');
          stem.setAttribute('d', 'M0 -5.5V0');
          var bar = document.createElementNS(SVG_NS, 'path');
          bar.setAttribute('d', 'M-3.5 -5.5H3.5');
          handle.appendChild(stem); handle.appendChild(bar);
          vg.appendChild(handle);
          layer.appendChild(vg);
          return;
        }
        var c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('class', 't-mtn-flow-node');
        c.setAttribute('cx', x);
        c.setAttribute('cy', y);
        c.setAttribute('r', '4');
        layer.appendChild(c);
      });
    });
    svg.appendChild(layer);
    } finally { rendering = false; }
  }

  function rebuildChips() {
    var box = document.getElementById('mtnFlowChips');
    if (!box) return;
    var h = '';
    groups.forEach(function (g, i) {
      h += '<button type="button" class="mtn-flow-dot' + (i === active ? ' selected' : '') + '" data-mtnflow-g="' + i + '"'
        + ' style="background:' + DOT_FILLS[i % DOT_FILLS.length] + '"'
        + ' title="演示第 ' + (i + 1) + ' 轮灌组（' + g.zoneIds.length + ' 个分区）">' + (i + 1) + '</button>';
    });
    h += '<button type="button" id="mtnFlowPlay" class="mtn-flow-ctl" aria-label="轮播" title="自动轮流演示各组，再点暂停">' + (playing ? '⏸' : '▶') + '</button>';
    h += '<button type="button" id="mtnFlowExit" class="mtn-flow-ctl" aria-label="退出" title="退出演示，清除动画图层">■</button>';
    box.innerHTML = h;
  }

  function updateCard() {
    var card = document.getElementById('mtnFlowCard');
    if (!card) return;
    if (active == null || !groups[active]) { card.hidden = true; card.innerHTML = ''; return; }
    var g = groups[active], h = groupHydraulics(g, results());
    var d = draft(), zoneName = Object.create(null);
    ((d && d.zones) || []).forEach(function (z) { if (z && z.id) zoneName[z.id] = z.name || z.id; });
    var members = g.zoneIds.map(function (id) { return zoneName[id] || id; }).join('、') || '—';
    var html = '<div class="mfg-head"><span class="mfg-title">第 ' + (active + 1) + ' 轮灌组 · ' + members + '</span>'
      + '<span class="mfg-sub">' + g.zoneIds.length + ' 区</span></div>';
    html += '<div class="mfg-metrics"><div class="mfg-metric"><span>本组流量</span><b>' + (g.flowM3h > 0 ? g.flowM3h.toFixed(2) : '—') + ' m³/h</b></div>'
      + '<div class="mfg-metric"><span>最不利扬程</span><b class="' + (h && h.headM != null ? 'mfg-head-val' : '') + '">'
      + (h && h.headM != null ? h.headM.toFixed(1) + ' m' : '待填') + '</b></div></div>';
    if (h && h.headM != null && h.headLabel) html += '<div class="mfg-loss">' + h.headLabel + '（试算，局部损失为人工预留）</div>';
    var rows = h ? h.segRows : [];
    if (rows.length) {
      html += '<table class="mfg-seg"><thead><tr><th>管段</th><th>本组 m³/h</th><th>外径 mm</th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var s = (d && d.network && d.network.segments || []).filter(function (x) { return x && x.id === r.id; })[0];
        html += '<tr><td>' + (KIND_LABEL[s && s.kind] || '管段') + '</td><td>' + r.flowM3h.toFixed(2) + '</td><td class="od">'
          + (r.outerDiameterMm != null ? 'Ø' + r.outerDiameterMm : '—') + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '<div class="mfg-foot">水流沿蓝色高亮管段从水源流向本组分区；点圆点切换组，▶ 自动轮播。</div>';
    card.innerHTML = html;
    card.hidden = false;
  }

  function setGroup(i) {
    if (i < 0 || i >= groups.length) return;
    active = i;
    rebuildChips(); renderLayer(); updateCard();
    if (ctx && typeof ctx.onGroupChange === 'function') ctx.onGroupChange(active);
  }

  function stop(silent) {
    if (timer) { clearInterval(timer); timer = null; }
    playing = false; active = null; lastReason = '';
    var bar = document.getElementById('mtnFlowBar'); if (bar) bar.hidden = true;
    var card = document.getElementById('mtnFlowCard'); if (card) { card.hidden = true; card.innerHTML = ''; }
    renderLayer();
    rebuildChips();
    if (ctx && typeof ctx.onGroupChange === 'function') ctx.onGroupChange(null);
    if (!silent) say('已退出轮灌演示，动画图层已清除。');
  }

  function playToggle() {
    if (playing) {
      if (timer) { clearInterval(timer); timer = null; }
      playing = false; rebuildChips(); return;
    }
    if (!groups.length) { say('没有可演示的轮灌组。'); return; }
    playing = true;
    setGroup(active == null ? 0 : active);
    timer = setInterval(function () {
      if (!groups.length) { stop(true); return; }
      setGroup(((active == null ? -1 : active) + 1) % groups.length);
    }, 1400);
    rebuildChips();
  }

  function start() {
    var why = blockReason();
    if (why) { lastReason = why; say(why); return false; }
    groups = buildGroups(results() && results().networkFlow, results() && results().flow);
    if (!groups.length) { say('没有可演示的轮灌组：请先在灌溉参数里设置轮灌组。'); return false; }
    var bar = document.getElementById('mtnFlowBar'); if (bar) bar.hidden = false;
    active = 0;
    rebuildChips(); renderLayer(); updateCard();
    if (ctx && typeof ctx.onGroupChange === 'function') ctx.onGroupChange(active);
    say('轮灌演示已开始：高亮管段显示水流方向，点圆点切组，▶ 自动轮播，■ 退出。');
    return true;
  }

  function refresh() {
    if (active == null) { renderLayer(); return; }
    var why = blockReason();
    if (why) { stop(true); say('方案已变化，演示已停止：' + why); return; }
    var prev = active;
    groups = buildGroups(results() && results().networkFlow, results() && results().flow);
    if (!groups.length) { stop(true); return; }
    active = Math.min(prev, groups.length - 1);
    rebuildChips(); renderLayer(); updateCard();
  }

  function wireChips() {
    var box = document.getElementById('mtnFlowChips');
    if (!box || box.__mtnFlowWired) return;
    box.__mtnFlowWired = true;
    box.addEventListener('click', function (e) {
      var t = e.target; if (!t || !t.closest) return;
      var gb = t.closest('[data-mtnflow-g]');
      if (gb) {
        if (timer) { clearInterval(timer); timer = null; playing = false; }
        setGroup(Number(gb.getAttribute('data-mtnflow-g')));
        return;
      }
      if (t.closest('#mtnFlowPlay')) { playToggle(); return; }
      if (t.closest('#mtnFlowExit')) { stop(); return; }
    });
  }

  return {
    VERSION: 'v1249-flow-demo',
    init: function (c) {
      ctx = c || null;
      wireChips();
      renderLayer();
    },
    start: start,
    stop: stop,
    refresh: refresh,
    renderLayer: renderLayer,
    isActive: function () { return active != null; },
    isPlaying: function () { return !!playing; },
    currentGroup: function () { return active; },
    activeZones: function () { return active != null && groups[active] ? groups[active].zoneIds.slice() : null; },
    lastReason: function () { return lastReason; },
    /* 只读调试探针：CDP 验证用，不改状态 */
    debug: function () {
      var layer = svgEl() && svgEl().querySelector('#mtnFlowLayer');
      return { active: active, playing: !!playing, groups: groups.length,
        dots: document.querySelectorAll('#mtnFlowChips [data-mtnflow-g]').length,
        layer: !!layer, dash: layer ? layer.querySelectorAll('.t-mtn-flow-dash').length : 0,
        nodes: layer ? layer.querySelectorAll('.t-mtn-flow-node').length : 0,
        cardVisible: !!(document.getElementById('mtnFlowCard') && !document.getElementById('mtnFlowCard').hidden) };
    },
    buildGroups: buildGroups,
    groupHydraulics: groupHydraulics
  };
});
