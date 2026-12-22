/* ===== 三级管线图·节点（v150，2026-09-28 用户需求）=====
 * 用户原话：「插入两个节点，节点能选择管道的配件：可以是三通、阀门、45°弯头、90°弯头，
 *           具体是什么我根据情况自己选择；选择好的配件将来在工程量统计的时候统计进去；
 *           具体样式在图中不用显示，只显示节点就行；节点内可以包含很多内容；
 *           我点击两个节点之后，可以将两个节点连起来。」
 *
 * 设计：
 * · 数据（本模块）：nodes=[{id,pid,atM,fittings:{tee,cross,valve,elbow45,elbow90,reducer},autoValve?,valveKey?}]；
 *   [v1143 需求②] fittings 增 reducer（变径）键：在线地图节点下拉可插入带该标记的节点，
 *   面板勾选/工程量 bom()/材料清单「变径（节点）」行随 FITS 遍历自动涵盖；
 *   [v1163] fittings 增 cross（四通）键：与三通同级，勾选/数量/工程量汇总随 FITS 自动涵盖；
 *   links=[{id,a,b,pid}]（a/b=节点 id，连线只在同一根管道上的两节点间）。
 *   localStorage runye_tlNodes_v1 独立键 —— 不动 AE 红线（不进水力计算）；
 *   几何签名同 AE 口径（frontPipe/mainPipes/branchPipes/valves/poly JSON），签名不符不恢复。
 * · 渲染：tl-workspace.js 覆盖层画圆点（含配件数角标）与连线（沿管子折线紫虚线+段长标注），
 *   本模块只存数据 + 弹面板。节点 atM 沿有效几何（改长后超出管长 → 显示贴末端，数据不洗）。
 * · 面板：点节点弹出 —— 四种配件勾选×数量（改动即存）、设为连接起点（点第二个节点自动连接，2026-09-28）、
 *   连线列表（可删）、删除节点、全部节点配件工程量汇总（bomText，供外部统计取用）。
 * · 工程量：RyTlNodes.bom() → {tee,cross,valve,elbow45,elbow90,reducer} 数量合计；linkStats() → 连线段
 *   [{id,pid,name,len}]（len=|atA-atB| 沿管弧长，改长后按有效几何）；bomText() 拼一句话汇总。
 * ===================================================================== */
(function (global) {
  'use strict';

  var VERSION = 1;
  var LS_KEY = 'runye_tlNodes_v1';
  var PID_RE = /^(front|main-\d+|branch-\d+)$/;
  var FITS = [
    { k: 'tee', label: '三通' },
    /* [v1163] 用户要求「节点点击右键除了三通阀门这些配件以外，还要增加四通」。
       四通只做工程量标记（与水力无关，同三通/弯头），不参与演示连通判定。 */
    { k: 'cross', label: '四通' },
    { k: 'valve', label: '阀门' },
    { k: 'elbow45', label: '45°弯头' },
    { k: 'elbow90', label: '90°弯头' },
    /* [v1143 需求② 用户确认「理解对，就这样做」] 变径进下拉菜单：插入带变径标记的节点，
       材料清单「变径（节点）」行改为显式计数优先（派生口径保留作兜底，见 inline-09）。 */
    { k: 'reducer', label: '变径' }
  ];

  var nodes = [];            // [{id:'N-01', pid, atM, fittings:{}}]
  var links = [];            // [{id:'L-01', a, b, pid}]
  var seq = { n: 0, l: 0 };
  var linkFrom = null;       // 连接起点节点 id（会话态，不落盘）
  var panelAutoMsg = null;   // 面板一次性提示（'dup|<id>'）：openPanel 时设置、renderPanel 消费
  var LINK_OD_SERIES = (typeof PE_OD_SERIES !== 'undefined' && PE_OD_SERIES.length) ? PE_OD_SERIES.slice()
    : [63, 75, 90, 110, 140, 160, 200, 250, 315, 355, 400];   /* 连线可选管径档（同三级面板 PE 外径） */
  var subs = [];
  var savedRaw = null;       // localStorage 兜底档；几何换代时由 resyncGeometry 按 pid+atM 迁移
  var restored = false;

  /* ---------- 基础 ---------- */
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function pipeNameOf(pid) {
    if (pid === 'front') return '总管';
    var m = /^(main|branch)-(\d+)$/.exec(String(pid || ''));
    if (!m) return String(pid || '');
    return (m[1] === 'main' ? '主管#' : '支管#') + (Number(m[2]) + 1);
  }
  function geometryKey(data) {
    if (!data) return '';
    return JSON.stringify([data.frontPipe, data.mainPipes, data.branchPipes, data.valves, data.poly]);
  }
  function currentGeoSig() { return geometryKey(typeof window !== 'undefined' ? window.tlDiagramData : null); }
  function persist() {
    if (typeof localStorage === 'undefined') return true;
    try {
      var snapshot = { version: VERSION, geoSig: currentGeoSig(), nodes: copy(nodes), links: copy(links) };
      localStorage.setItem(LS_KEY, JSON.stringify(snapshot));
      savedRaw = snapshot;
      return true;
    } catch (e) {return false;}
    return true;
  }
  function notify(detail) {
    for (var i = 0; i < subs.length; i++) { try { subs[i](detail); } catch (e) {} }
    persist();
  }
  function ensureRestored() {
    if (restored || !savedRaw) return;
    if (!savedRaw || savedRaw.version !== VERSION) { restored = true; return; }
    if (!currentGeoSig() || savedRaw.geoSig !== currentGeoSig()) { restored = true; return; }   /* 几何不符/图未生成 → 不恢复 */
    nodes = Array.isArray(savedRaw.nodes) ? savedRaw.nodes : [];
    links = Array.isArray(savedRaw.links) ? savedRaw.links : [];
    var mn = 0, ml = 0;
    nodes.forEach(function (nd) { var m = /^N-(\d+)$/.exec(nd && nd.id); if (m) mn = Math.max(mn, Number(m[1])); });
    links.forEach(function (lk) { var m = /^L-(\d+)$/.exec(lk && lk.id); if (m) ml = Math.max(ml, Number(m[1])); });
    seq.n = mn; seq.l = ml;
    restored = true;
  }
  if (typeof localStorage !== 'undefined') {
    try { savedRaw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { savedRaw = null; }
  }

  // 事件处理器与程序化调用共用事务入口；自动生成/恢复仍由其外层操作协调。
  function nodeCommand(label, action) {
    var history = typeof window !== 'undefined' && window.RyUndo;
    return history && typeof history.transact === 'function' ? history.transact('node.' + label, action) : action();
  }
  /* ---------- 节点 ---------- */
  function list() { ensureRestored(); return copy(nodes); }
  function nodeById(id) {
    ensureRestored();
    for (var i = 0; i < nodes.length; i++) if (nodes[i].id === id) return copy(nodes[i]);
    return null;
  }
  /* [v1143 需求②] 第三参 initFits：插入时预置配件计数（如 {tee:1}），经 sanitizeFittings
     白名单清洗（非法键丢弃/负数截 0）；两参调用行为逐字节不变。 */
  function addAt(pid, atM, initFits) {
    return nodeCommand('addAt', function () {
      ensureRestored();
      if (!PID_RE.test(String(pid || '')) || !isFinite(atM)) return null;
      var nd = { id: 'N-' + pad2(++seq.n), pid: pid, atM: Math.round(atM * 10) / 10, fittings: initFits ? sanitizeFittings(initFits) : {} };
      nodes.push(nd);
      if(!persist()){nodes.pop();seq.n--;return null;}
      notify({ action: 'addNode', id: nd.id });
      return copy(nd);
    });
  }
  function removeNode(id) {
    return nodeCommand('removeNode', function () {
      ensureRestored();
      var before = nodes.length,previousNodes=nodes,previousLinks=links,previousFrom=linkFrom,removed=nodeById(id);
      nodes = nodes.filter(function (nd) { return nd.id !== id; });
      if (nodes.length === before) return false;
      links = links.filter(function (lk) { return lk.a !== id && lk.b !== id; });   /* 级联删连线 */
      if (linkFrom === id) linkFrom = null;
      if(!persist()){nodes=previousNodes;links=previousLinks;linkFrom=previousFrom;return false;}
      var trunkHost=global.RyPlanningTrunkNodes;
      try{
        if(trunkHost&&trunkHost.remove&&trunkHost.remove(removed)===false)throw new Error('总管接入关系未能解除');
      }catch(eBoundRemove){nodes=previousNodes;links=previousLinks;linkFrom=previousFrom;persist();return false;}
      notify({ action: 'removeNode', id: id });
      return true;
    });
  }
  function sanitizeFittings(obj) {
    var out = {};
    FITS.forEach(function (f) {
      var v = obj && isFinite(obj[f.k]) ? Math.max(0, Math.floor(Number(obj[f.k]))) : 0;
      out[f.k] = v;
    });
    return out;
  }
  function setFittings(id, obj) {
    return nodeCommand('setFittings', function () {
      ensureRestored();
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].id === id) {
          nodes[i].fittings = sanitizeFittings(obj);
          notify({ action: 'fittings', id: id });
          return copy(nodes[i]);
        }
      }
      return null;
    });
  }
  function fitTotal(nd) {
    if (!nd || !nd.fittings) return 0;
    var s = 0;
    FITS.forEach(function (f) { s += nd.fittings[f.k] || 0; });
    return s;
  }
  /* 2026-09-30 节点角标升级（请求④，范围=节点角标升级）：连接度 + 端点/中间语义 */
  function degreeOf(id) {
    ensureRestored();
    var d = 0;
    for (var i = 0; i < links.length; i++) { if (links[i].a === id || links[i].b === id) d++; }
    return d;
  }
  function roleOf(id) {
    var d = degreeOf(id);
    return d === 0 ? 'isolated' : (d >= 2 ? 'middle' : 'endpoint');
  }

  /* ---------- 节点沿管移动（2026-09-28 用户要求：拖动自由移动 + 桩号精确定位） ---------- */
  function moveNode(id, atM, options) {
    return nodeCommand('moveNode', function () {
      ensureRestored();
      var A = (typeof window !== 'undefined') ? window.RyTlAutoEdits : null;
      var d = (typeof window !== 'undefined') ? window.tlDiagramData : null;
      var v = parseFloat(atM);
      if (!isFinite(v)) return null;
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].id === id) {
          if (A && d) {
            var ep = A.effPts(nodes[i].pid, d);
            if (ep) v = Math.max(0, Math.min(v, A.polylineLen(ep)));   /* 钳制在管长内（拖出管外=吸到端点） */
          }
          if (v < 0) v = 0;
          if (Math.abs((nodes[i].atM || 0) - v) < 1e-9) return copy(nodes[i]);
          var previous=copy(nodes[i]);nodes[i].atM = v;
          if(!persist()){nodes[i].atM=previous.atM;return null;}
          var trunkHost=global.RyPlanningTrunkNodes;
          try{
            if(!(options&&options.preserveTrunkPoint)&&trunkHost&&trunkHost.move&&trunkHost.move(previous,v)===false)throw new Error('总管接入点未能保存');
          }catch(eBoundMove){nodes[i].atM=previous.atM;persist();return null;}
          persist(); notify({ action: 'moveNode', id: id, atM: v });
          return copy(nodes[i]);
        }
      }
      return null;
    });
  }
  /* [v1131 一期·阀门自动挂节点] 分区级阀门在其主管锚点处自动持有 N-xx 节点（幂等 upsert）。
     items=[{valveKey:'valve-main-3', pid:'main-3', atM:12.3}]：
     · 按 valveKey 匹配既有 autoValve 节点 → 更新 pid/atM（复用同一节点 id，发布历史连续）；
     · 缺失则按现有 N-xx 序号新增（autoValve:true + valveKey 标记）；
     · valveKey 已消失的 autoValve 节点自动移除（分区数变化/阀门减少）；
     · fittings 恒空对象 ⇒ 材料/工程量统计零贡献，不与材料表「分区阀门」行重复计；
     · 无变化时不 notify 不 persist（管线重算风暴下零扰动）；用户手动节点/连线不受影响。 */
  function upsertAutoValveNodes(items) {
    ensureRestored();
    var wanted = {};
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || !it.valveKey) return;
      if (!PID_RE.test(String(it.pid || '')) || !isFinite(Number(it.atM))) return;
      wanted[String(it.valveKey)] = { pid: String(it.pid), atM: Math.round(Number(it.atM) * 10) / 10 };
    });
    var changed = false;
    for (var i = nodes.length - 1; i >= 0; i--) {
      var nd = nodes[i];
      if (nd && nd.autoValve && nd.valveKey && !wanted[nd.valveKey]) { nodes.splice(i, 1); changed = true; }
    }
    Object.keys(wanted).forEach(function (vk) {
      var w = wanted[vk], hit = null;
      for (var j = 0; j < nodes.length; j++) {
        if (nodes[j] && nodes[j].autoValve && nodes[j].valveKey === vk) { hit = nodes[j]; break; }
      }
      if (hit) {
        if (hit.pid !== w.pid || Math.abs((Number(hit.atM) || 0) - w.atM) > 1e-9) {
          hit.pid = w.pid; hit.atM = w.atM; changed = true;
        }
      } else {
        nodes.push({ id: 'N-' + pad2(++seq.n), pid: w.pid, atM: w.atM, fittings: {}, autoValve: true, valveKey: vk });
        changed = true;
      }
    });
    if (changed) { persist(); notify({ action: 'upsertAutoValve', count: Object.keys(wanted).length }); }
    return copy(nodes.filter(function (nd) { return nd && nd.autoValve; }));
  }

  /* ---------- 连线（两节点 → 一段管段） ---------- */
  function setLinkStart(id) {
    ensureRestored();
    linkFrom = id || null;
    return linkFrom;
  }
  function linkFromId() { return linkFrom; }
  function linksList() { ensureRestored(); return copy(links); }
  function completeLink(bId) {
    return nodeCommand('completeLink', function () {
      ensureRestored();
      if (!linkFrom || !bId || linkFrom === bId) return null;
      var na = null, nb = null, i;
      for (i = 0; i < nodes.length; i++) {
        if (nodes[i].id === linkFrom) na = nodes[i];
        if (nodes[i].id === bId) nb = nodes[i];
      }
      /* 2026-09-28 用户要求：跨管也可连（总管/主管同标高、水平平面直连）；pid=null 表示跨管 */
      if (!na || !nb) return null;
      for (i = 0; i < links.length; i++) {                 /* 同对节点不重复连线 */
        if ((links[i].a === na.id && links[i].b === nb.id) || (links[i].a === nb.id && links[i].b === na.id)) return null;
      }
      var lk = { id: 'L-' + pad2(++seq.l), a: na.id, b: nb.id, pid: na.pid === nb.pid ? na.pid : null };
      links.push(lk);
      linkFrom = null;
      notify({ action: 'addLink', id: lk.id });
      return copy(lk);
    });
  }
  function removeLink(id) {
    return nodeCommand('removeLink', function () {
      ensureRestored();
      var before = links.length;
      links = links.filter(function (lk) { return lk.id !== id; });
      if (links.length === before) return false;
      notify({ action: 'removeLink', id: id });
      return true;
    });
  }

  /* ---------- 工程量统计 ---------- */
  function bom() {
    ensureRestored();
    var out = {};
    FITS.forEach(function (f) { out[f.k] = 0; });
    nodes.forEach(function (nd) { FITS.forEach(function (f) { out[f.k] += (nd.fittings && nd.fittings[f.k]) || 0; }); });
    return out;
  }
  function linkStats() {
    ensureRestored();
    var A = (typeof window !== 'undefined') ? window.RyTlAutoEdits : null;
    var d = (typeof window !== 'undefined') ? window.tlDiagramData : null;
    var out = [];
    if (!A || !d) return out;
    links.forEach(function (lk) {
      var na = null, nb = null;
      nodes.forEach(function (nd) { if (nd.id === lk.a) na = nd; if (nd.id === lk.b) nb = nd; });
      if (!na || !nb) return;
      if (na.pid !== nb.pid) {
        /* 2026-09-28 跨管连线：总管/主管同标高（同一埋深），长度=两节点平面距离 */
        var paC = A.pointAt(na.pid, d, na.atM), pbC = A.pointAt(nb.pid, d, nb.atM);
        if (!paC || !pbC) return;
        var nmC = (A.pipeName ? A.pipeName(na.pid) : pipeNameOf(na.pid)) + ' → ' + (A.pipeName ? A.pipeName(nb.pid) : pipeNameOf(nb.pid));
        out.push({ id: lk.id, pid: null, pidA:na.pid,pidB:nb.pid,atA:na.atM,atB:nb.atM,name: nmC, cross: true, len: Math.hypot(pbC.x - paC.x, pbC.y - paC.y), od: lk.od });
        return;
      }
      var ep = A.effPts(na.pid, d); if (!ep) return;
      var L = A.polylineLen(ep);
      var a1 = Math.max(0, Math.min(na.atM, L)), b1 = Math.max(0, Math.min(nb.atM, L));
      out.push({ id: lk.id, pid: lk.pid,pidA:na.pid,pidB:nb.pid,atA:na.atM,atB:nb.atM,name: A.pipeName ? A.pipeName(lk.pid) : pipeNameOf(lk.pid), len: Math.abs(b1 - a1), od: lk.od });
    });
    return out;
  }
  function bomText() {
    var b = bom(), parts = [];
    FITS.forEach(function (f) { if (b[f.k] > 0) parts.push(f.label + ' ×' + b[f.k]); });
    var ls = linkStats(), sumL = 0;
    ls.forEach(function (x) { sumL += x.len; });
    var t = parts.length ? parts.join(' · ') : '配件合计：尚无';
    t += '　|　节点连线 ' + ls.length + ' 段';
    if (ls.length) t += ' · 合计 ' + sumL.toFixed(1) + ' m';
    return t;
  }

  /* ---------- 面板（点节点弹出）---------- */
  var panelEl = null, panelX = 0, panelY = 0, panelNodeId = null;
  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.createElement('div');
    panelEl.id = 'tlNodePanel';
    panelEl.style.cssText = 'display:none;position:fixed;z-index:9990;background:#fff;border:1px solid #c4b5fd;border-radius:8px;box-shadow:0 10px 30px rgba(76,29,149,.22);padding:10px 12px;min-width:238px;max-width:290px;font:12px/1.8 system-ui,sans-serif;color:#1f2937';
    document.body.appendChild(panelEl);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closePanel(); closeLinkPanel(); linkFrom = null; }
    });
    /* 先保留输入焦点，避免 blur/change 重建面板吃掉紧随其后的翻转点击。 */
    panelEl.addEventListener('mousedown', function (e) {
      if (e.target.closest && e.target.closest('button[data-np="flip"]')) e.preventDefault();
    });
    panelEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-np]') : null;
      if (!b) return;
      var act = b.getAttribute('data-np');
      if (act === 'close') { closePanel(); }
      else if (act === 'flip' && panelNodeId) {
        var nd = nodeById(panelNodeId);
        if (!nd || !/^main-\d+$/.test(nd.pid) || typeof window.ppFlipPipeDir !== 'function') return;
        var id = nd.id;
        var inp = panelEl.querySelector('input[data-npat]');
        if (inp && document.activeElement === inp) {
          var at = parseFloat(inp.value);
          if (!isFinite(at) || at < 0) {
            if (typeof window.atShowToast === 'function') window.atShowToast('请输入有效桩号后再翻转');
            return;
          }
          if (Math.abs(at - nd.atM) > 1e-6) moveNode(id, at);
          /* 在翻转前结束本次编辑；否则替换输入框时延迟的 change 会把旧桩号写回。 */
          inp.blur();
        }
        var r = window.ppFlipPipeDir(nd.pid);
        panelNodeId = id;
        renderPanel();
        if (typeof window.atShowToast === 'function') {
          window.atShowToast(r && r.ok ? '已翻转主管方向，节点和配件位置保持不动，桩号从另一端起算' : '翻转失败：' + (r && r.error || '未知原因'));
        }
      }
      else if (act === 'delnode' && panelNodeId) { removeNode(panelNodeId); closePanel(); }
      else if (act === 'linkstart' && panelNodeId) { setLinkStart(panelNodeId); renderPanel(); }
      else if (act === 'linkcancel') { setLinkStart(null); renderPanel(); }
      else if (act === 'linkdone' && panelNodeId) { completeLink(panelNodeId); renderPanel(); }
      else if (act.indexOf('dellink:') === 0) { removeLink(act.slice(8)); renderPanel(); }
    });
    panelEl.addEventListener('change', function (e) {
      if (!panelNodeId) return;
      var t = e.target;
      if (t.getAttribute && t.getAttribute('data-npat') != null) {   /* 桩号输入：精确定位（2026-09-28 用户要求；无值属性 getAttribute 返回 '' 为 falsy，必须判 != null） */
        moveNode(panelNodeId, parseFloat(t.value));
        renderPanel();
        return;
      }
      var k = t.getAttribute ? (t.getAttribute('data-npchk') || t.getAttribute('data-npnum')) : null;
      if (!k) return;
      var cur = nodeById(panelNodeId) || { fittings: {} };
      var f = {};
      FITS.forEach(function (x) { f[x.k] = (cur.fittings && cur.fittings[x.k]) || 0; });
      if (t.getAttribute('data-npchk')) {            /* 勾选：0↔1 */
        f[k] = t.checked ? Math.max(1, f[k]) : 0;
      } else {                                        /* 数量：勾选态下可改 */
        f[k] = Math.max(0, Math.floor(Number(t.value) || 0));
      }
      setFittings(panelNodeId, f);
      renderPanel();
    });
    return panelEl;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function renderPanel() {
    if (!panelEl || panelEl.style.display === 'none' || !panelNodeId) return;
    var nd = nodeById(panelNodeId);
    if (!nd) { closePanel(); return; }
    var A = (typeof window !== 'undefined') ? window.RyTlAutoEdits : null;
    var d = (typeof window !== 'undefined') ? window.tlDiagramData : null;
    var stake = '', stakeVal = null;
    if (A && d) {
      var ep = A.effPts(nd.pid, d);
      if (ep) {
        var L = A.polylineLen(ep);
        stakeVal = Math.max(0, Math.min(nd.atM, L));
        stake = ' · 桩号 ' + stakeVal.toFixed(1) + 'm';
      }
    }
    var h = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">'
      + '<b style="color:#5b21b6">◉ ' + esc(nd.id) + '</b>'
      + '<span style="color:#64748b">' + esc(pipeNameOf(nd.pid) + stake) + '</span>'
      + '<button type="button" data-np="close" title="关闭" style="border:0;background:none;cursor:pointer;font:inherit;color:#94a3b8">✕</button></div>';
    var degR = degreeOf(nd.id), roleR = roleOf(nd.id);
    var roleTxt = roleR === 'middle' ? '中间节点（' + degR + ' 连）' : (roleR === 'endpoint' ? '端点（' + degR + ' 连）' : '未连接');
    h += '<div style="color:#7c3aed;font-size:11px;margin:2px 0">🔗 ' + esc(roleTxt) + '</div>';
    if(degR===0)h+='<div style="color:#64748b;font-size:11px">尚未配置节点间连线；总管是否接通，以轮灌水路校验为准。</div>';
    if (linkFrom === nd.id) {
      /* 本节点即起点：提示点第二个节点自动连接 */
      h += '<div style="background:#f5f3ff;border:1px dashed #a78bfa;border-radius:6px;padding:3px 8px;margin:4px 0;color:#5b21b6">已设为连接起点：点选<b>同管</b>上另一节点即自动连接（Esc 取消）'
        + '　<button type="button" data-np="linkcancel" style="border:1px solid #cbd5e1;background:#fff;color:#475569;border-radius:4px;padding:1px 8px;cursor:pointer;font:inherit">取消</button></div>';
    } else {
      var dupNote = (panelAutoMsg && panelAutoMsg.indexOf('dup|') === 0)
        ? '<div style="background:#f5f3ff;border:1px dashed #a78bfa;border-radius:6px;padding:3px 8px;margin:4px 0;color:#5b21b6">ℹ ' + esc(panelAutoMsg.slice(4)) + ' ↔ 本节点 已有连线，无需重复</div>' : '';
      h += dupNote + '<div style="margin:2px 0 6px"><button type="button" data-np="linkstart" title="点选同管上另一节点即自动连接" style="border:1px solid #7c3aed;background:#fff;color:#6d28d9;border-radius:4px;padding:1px 10px;cursor:pointer;font:inherit">🔗 设为连接起点</button>'
        + '<span style="color:#94a3b8;font-size:11px">（点另一节点即自动连线；跨管自动平面直连）</span></div>';
    }
    if (stakeVal != null) {
      h += '<div style="display:flex;align-items:center;gap:6px;margin:4px 0;color:#334155"><span style="white-space:nowrap">桩号（距管起点）</span>'
        + '<input type="number" data-npat min="0" step="0.1" value="' + stakeVal.toFixed(1) + '" style="width:60px;min-width:0;padding:1px 4px;font:inherit;border:1px solid #cbd5e1;border-radius:4px"><span>m</span>';
      if (/^main-\d+$/.test(nd.pid) && typeof window.ppFlipPipeDir === 'function') {
        h += '<button type="button" data-np="flip" title="翻转本主管起终点，节点和配件位置保持不动，桩号从另一端起算" style="flex-shrink:0;border:1px solid #7c3aed;background:#fff;color:#6d28d9;border-radius:4px;padding:1px 8px;cursor:pointer;font:inherit">翻转</button>';
      }
      h += '</div>';
    }
    h += '<div style="border-top:1px dashed #e2e8f0;padding-top:5px;color:#334155">管内配件（工程量按数量统计）</div>';
    FITS.forEach(function (f) {
      var v = (nd.fittings && nd.fittings[f.k]) || 0;
      h += '<div style="display:flex;align-items:center;gap:6px;margin:2px 0">'
        + '<label style="flex:1;display:flex;align-items:center;gap:6px;cursor:pointer">'
        + '<input type="checkbox" data-npchk="' + f.k + '"' + (v > 0 ? ' checked' : '') + '> ' + esc(f.label) + '</label>'
        + '<span>×</span><input type="number" data-npnum="' + f.k + '" min="0" step="1" value="' + v + '"' + (v > 0 ? '' : ' disabled')
        + ' style="width:52px;padding:1px 4px;font:inherit;border:1px solid #cbd5e1;border-radius:4px' + (v > 0 ? '' : ';opacity:.45') + '"></div>';
    });
    var mine = [];
    links.forEach(function (lk) {
      if (lk.a !== nd.id && lk.b !== nd.id) return;
      var other = lk.a === nd.id ? lk.b : lk.a;
      mine.push('<div style="display:flex;justify-content:space-between;align-items:center;margin:1px 0"><span>🔗 ' + esc(lk.id) + ' ↔ ' + esc(other) + '</span>'
        + '<button type="button" data-np="dellink:' + esc(lk.id) + '" title="删除连线" style="border:0;background:none;color:#b91c1c;cursor:pointer;font:inherit">✕</button></div>');
    });
    if (mine.length) h += '<div style="border-top:1px dashed #e2e8f0;margin-top:5px;padding-top:4px;color:#334155">本节点连线</div>' + mine.join('');
    h += '<div style="border-top:1px dashed #e2e8f0;margin-top:6px;padding-top:4px;display:flex;justify-content:space-between;align-items:center">'
      + '<button type="button" data-np="delnode" style="border:1px solid #fca5a5;background:#fff;color:#b91c1c;border-radius:4px;padding:1px 10px;cursor:pointer;font:inherit">🗑 删除节点</button></div>';
    h += '<div style="margin-top:6px;background:#f5f3ff;border-radius:6px;padding:4px 8px;color:#4c1d95;font-size:11px"><b>工程量汇总（全部节点）</b><br>' + esc(bomText()) + '</div>';
    panelEl.innerHTML = h;
  }
  function openPanel(id, cx, cy) {
    ensurePanel();
    panelNodeId = id || null;
    if (!panelNodeId) { closePanel(); return; }
    /* 2026-09-28 用户要求：设为连接起点后，点选第二个节点即自动连接（不再需要点「完成连接」）。
       同管 → 立即成线（notify 触发重绘）；重复连线 → 清起点并提示已有连线；
       异管 → 无法连接，保持起点、面板红字提示（用户可改点同管节点或取消）。 */
    panelAutoMsg = null;
    if (linkFrom && panelNodeId && linkFrom !== panelNodeId) {
      var naL = nodeById(linkFrom), nbL = nodeById(panelNodeId);
      if (naL && nbL) {   /* 2026-09-28：跨管也自动连接（同管沿管、跨管平面直连） */
        var dupL = false, iL;
        for (iL = 0; iL < links.length; iL++) {
          if ((links[iL].a === naL.id && links[iL].b === nbL.id) || (links[iL].a === nbL.id && links[iL].b === naL.id)) { dupL = true; break; }
        }
        if (dupL) { panelAutoMsg = 'dup|' + naL.id; linkFrom = null; }
        else completeLink(panelNodeId);   /* 成线：completeLink 内清 linkFrom 并 notify 重绘 */
      }
    }
    if (isFinite(cx) && isFinite(cy)) { panelX = cx; panelY = cy; }
    panelEl.style.display = 'block';
    renderPanel();
    /* 视口内夹取（面板尺寸以渲染后实测为准） */
    var r = panelEl.getBoundingClientRect();
    var left = Math.max(6, Math.min(panelX + 12, window.innerWidth - r.width - 8));
    var top = Math.max(6, Math.min(panelY + 12, window.innerHeight - r.height - 8));
    panelEl.style.left = left + 'px';
    panelEl.style.top = top + 'px';
  }
  function closePanel() {
    if (panelEl) panelEl.style.display = 'none';
    panelNodeId = null;
    panelAutoMsg = null;
  }
  /* 拖动中面板桩号实时同步（2026-09-28 用户报「tooltip 132.5 vs 面板 216.8 不一致」）：
     节点沿管拖动时 tooltip 实时显示投影桩号，但已打开的节点面板桩号框停留在打开时刻的旧值。
     syncStake(id, atM)：面板开着且是同一节点时，把桩号输入框 value 直接刷成拖动中的最新值；
     不触发 change、不重渲染整个面板（拖动中每帧重渲染会闪烁）；用户正在手动输入时让行不打扰。 */
  function syncStake(id, atM) {
    if (!panelEl || panelEl.style.display === 'none' || panelNodeId !== id) return;
    var inp = panelEl.querySelector('input[data-npat]');
    if (!inp) return;
    var v = parseFloat(atM);
    if (!isFinite(v)) return;
    if (document.activeElement === inp) return;
    inp.value = v.toFixed(1);
  }

  /* ---------- 连线浮层（点连线弹出：选管径/删除；2026-09-28 用户要求） ---------- */
  var linkPanelEl = null, linkPanelId = null, linkPanelX = 0, linkPanelY = 0;
  function linkById(id) { for (var i = 0; i < links.length; i++) if (links[i].id === id) return copy(links[i]); return null; }
  function setLinkOd(id, od) {
    return nodeCommand('setLinkOd', function () {
      ensureRestored();
      var v = (od == null || od === '') ? null : (parseFloat(od) || null);
      for (var i = 0; i < links.length; i++) {
        if (links[i].id === id) { links[i].od = v; persist(); notify({ action: 'linkOd', id: id, od: v }); return copy(links[i]); }
      }
      return null;
    });
  }
  function ensureLinkPanel() {
    if (linkPanelEl) return linkPanelEl;
    linkPanelEl = document.createElement('div');
    linkPanelEl.id = 'tlLinkPanel';
    linkPanelEl.style.cssText = 'display:none;position:fixed;z-index:9990;background:#fff;border:1px solid #c4b5fd;border-radius:8px;box-shadow:0 10px 30px rgba(76,29,149,.22);padding:10px 12px;min-width:238px;max-width:290px;font:12px/1.8 system-ui,sans-serif;color:#1f2937';
    document.body.appendChild(linkPanelEl);
    linkPanelEl.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-lk]') : null;
      if (!b) return;
      var act = b.getAttribute('data-lk');
      if (act === 'close') { closeLinkPanel(); }
      else if (act === 'dellink' && linkPanelId) { removeLink(linkPanelId); closeLinkPanel(); }
      else if (act === 'od' && linkPanelId) { setLinkOd(linkPanelId, b.getAttribute('data-od')); renderLinkPanel(); }
    });
    return linkPanelEl;
  }
  function renderLinkPanel() {
    if (!linkPanelEl || linkPanelEl.style.display === 'none' || !linkPanelId) return;
    var lk = linkById(linkPanelId); if (!lk) { closeLinkPanel(); return; }
    var st = null, ls = linkStats();
    for (var i = 0; i < ls.length; i++) if (ls[i].id === lk.id) st = ls[i];
    var nameTxt = st ? st.name : '', lenTxt = st ? st.len.toFixed(1) + 'm' : '—';
    var crossTxt = (lk.pid == null) ? ' · 跨接' : '';
    function odBtn(label, val, on) {
      return '<button type="button" data-lk="od" data-od="' + val + '" style="border:1px solid ' + (on ? '#7c3aed' : '#cbd5e1')
        + ';background:' + (on ? '#ede9fe' : '#fff') + ';color:' + (on ? '#5b21b6' : '#475569')
        + ';border-radius:4px;padding:1px 8px;cursor:pointer;font:inherit">' + label + '</button>';
    }
    var h = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">'
      + '<b style="color:#5b21b6">🔗 ' + esc(lk.id) + '</b>'
      + '<span style="color:#64748b">' + esc(nameTxt + ' · ' + lenTxt + crossTxt) + '</span>'
      + '<button type="button" data-lk="close" title="关闭" style="border:0;background:none;cursor:pointer;font:inherit;color:#94a3b8">✕</button></div>';
    h += '<div style="border-top:1px dashed #e2e8f0;padding-top:5px;color:#334155">连线管径（手动选择）</div>';
    h += '<div style="display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px">' + odBtn('未定', '', lk.od == null);
    LINK_OD_SERIES.forEach(function (v) { h += odBtn('Ø' + v, v, lk.od != null && Math.abs(lk.od - v) < 1e-6); });
    h += '</div>';
    h += '<div style="border-top:1px dashed #e2e8f0;margin-top:4px;padding-top:5px">'
      + '<button type="button" data-lk="dellink" style="border:1px solid #fca5a5;background:#fff;color:#b91c1c;border-radius:4px;padding:1px 10px;cursor:pointer;font:inherit">🗑 删除连线</button></div>';
    linkPanelEl.innerHTML = h;
  }
  function openLinkPanel(id, cx, cy) {
    ensureLinkPanel();
    closePanel();   /* 与节点面板互斥 */
    linkPanelId = id || null;
    if (!linkPanelId || !linkById(linkPanelId)) { closeLinkPanel(); return; }
    if (isFinite(cx) && isFinite(cy)) { linkPanelX = cx; linkPanelY = cy; }
    linkPanelEl.style.display = 'block';
    renderLinkPanel();
    var r = linkPanelEl.getBoundingClientRect();
    var left = Math.max(6, Math.min(linkPanelX + 12, window.innerWidth - r.width - 8));
    var top = Math.max(6, Math.min(linkPanelY + 12, window.innerHeight - r.height - 8));
    linkPanelEl.style.left = left + 'px';
    linkPanelEl.style.top = top + 'px';
  }
  function closeLinkPanel() {
    if (linkPanelEl) linkPanelEl.style.display = 'none';
    linkPanelId = null;
  }

  /* ---------- 测试/重置 ---------- */
  function reset() {
    nodes = []; links = []; seq = { n: 0, l: 0 }; linkFrom = null; restored = true;
    persist();
    notify({ action: 'reset' });
  }

  /* [v619 2026-10-20] 从外部快照恢复（给「方案恢复 / Ctrl+Z 撤销」用）。
     本模块原来只有「启动时读一次 localStorage」的单向路径（ensureRestored 一次性），
     所以在撤销时即使把 runye_tlNodes_v1 写回去，内存里的 nodes 也不会变 ⇒ 节点位置退不回去。
     这里补一个显式入口：校验几何签名一致 → 整体替换 nodes/links（并重算序号）→ 落盘 + 通知重绘。 */
  function restoreRaw(raw) {
    if (!raw || raw.version !== VERSION) return false;
    var sig = currentGeoSig();
    if (raw.geoSig && sig && raw.geoSig !== sig) return false;   /* 几何不符不套旧节点 */
    var previous={nodes:nodes,links:links,seq:seq,linkFrom:linkFrom,restored:restored};
    nodes = Array.isArray(raw.nodes) ? copy(raw.nodes) : [];
    links = Array.isArray(raw.links) ? copy(raw.links) : [];
    var maxN = 0, maxL = 0;
    nodes.forEach(function (nd) { var m = /^N-(\d+)$/.exec(String(nd && nd.id)); if (m) maxN = Math.max(maxN, +m[1]); });
    links.forEach(function (lk) { var m = /^L-(\d+)$/.exec(String(lk && lk.id)); if (m) maxL = Math.max(maxL, +m[1]); });
    seq = { n: maxN, l: maxL };
    linkFrom = null; restored = true;
    if(!persist()){nodes=previous.nodes;links=previous.links;seq=previous.seq;linkFrom=previous.linkFrom;restored=previous.restored;return false;}
    notify({ action: 'restore' });
    return true;
  }

  /* [v1069 2026-11-14 用户报障「节点不能回传在线地图」] 几何换代参数迁移（M13 拍板口径：
     「接驳节点按主管身份+沿线桩号绑定，重算后重新投影」——几何再生后节点不丢）。
     此前几何签名变化时 inline-09/capture 直接 reset() 清空全部节点 → 用户放的节点在
     每次重新生成/发布后消失 → publishedNodes 永远为空 → 地图上永远看不到节点。
     本函数以 pid+atM 参数穿越几何换代：atM 夹到所在管线新长度内；pid 已不存在的节点
     （管线数量变化）才剔除；随后 persist() 以**新几何签名**落盘 —— canonical 三级适配器
     的 level3-node-signature-mismatch 校验（core/drawing-design-level3-adapter.js:39）
     与 live-sync 发布都因此通过，而不是靠清空绕开校验。 */
  function resyncGeometry() {
    var dd = typeof window !== 'undefined' ? window.tlDiagramData : null;
    if (!dd) return false;
    var currentSig=currentGeoSig();
    /* ensureRestored 会因旧几何签名拒绝加载节点；迁移入口必须从原始快照按 pid+atM 读取，
       否则 list() 先执行过时 nodes 已空，再迁移就会把有效节点永久覆盖为空表。 */
    if(savedRaw&&savedRaw.version===VERSION&&savedRaw.geoSig&&savedRaw.geoSig!==currentSig){
      nodes=Array.isArray(savedRaw.nodes)?copy(savedRaw.nodes):[];
      links=Array.isArray(savedRaw.links)?copy(savedRaw.links):[];
      var maxN=0,maxL=0;
      nodes.forEach(function(nd){var m=/^N-(\d+)$/.exec(String(nd&&nd.id));if(m)maxN=Math.max(maxN,+m[1]);});
      links.forEach(function(lk){var m=/^L-(\d+)$/.exec(String(lk&&lk.id));if(m)maxL=Math.max(maxL,+m[1]);});
      seq={n:maxN,l:maxL};restored=true;
    }else ensureRestored();
    function lineLen(line) {
      var s = 0;
      for (var i = 0; i + 1 < (line || []).length; i++)
        s += Math.hypot(Number(line[i + 1].x) - Number(line[i].x), Number(line[i + 1].y) - Number(line[i].y));
      return s;
    }
    function boundLineLen(pid, line) {
      var A = typeof window !== 'undefined' ? window.RyTlAutoEdits : null;
      if (A && typeof A.effPts === 'function') {
        try {
          var effective = A.effPts(pid, dd);
          if (Array.isArray(effective) && effective.length >= 2) return lineLen(effective);
        } catch (eEffectiveLength) { }
      }
      return lineLen(line);
    }
    var before = nodes.length, nextNodes = [];
    nodes.forEach(function (nd) {
      if (!nd) return;
      if (nd.pid === 'front') {
        /* [v1069] 总管节点：按 frontPipe 新长度夹桩号（与 addAt 的 PID_RE 口径一致） */
        var Lf = lineLen(dd.frontPipe);
        if (!(Lf > 0)) return;
        var cf = copy(nd);
        cf.atM = Math.round(Math.max(0, Math.min(Number(nd.atM) || 0, Lf)) * 10) / 10;
        nextNodes.push(cf);
        return;
      }
      var m = /^(main|branch)-(\d+)$/.exec(String(nd.pid || ''));
      if (!m) return;
      var lines = m[1] === 'main' ? dd.mainPipes : dd.branchPipes;
      var idx = Number(m[2]);
      if (!Array.isArray(lines) || idx >= lines.length) return;
      /* 节点 atM 与 place/move/publish 一样绑定有效管线；改长后的末端节点不能按原始线长截回。 */
      var L = boundLineLen(nd.pid, lines[idx]);
      if (!(L > 0)) return;
      var c = copy(nd);
      c.atM = Math.round(Math.max(0, Math.min(Number(nd.atM) || 0, L)) * 10) / 10;
      nextNodes.push(c);
    });
    var ids = {};
    nextNodes.forEach(function (n) { ids[n.id] = 1; });
    links = links.filter(function (lk) { return lk && ids[lk.a] && ids[lk.b]; });
    nodes = nextNodes;
    linkFrom = null; restored = true;
    persist();   /* 以 currentGeoSig()（=新几何）落盘 */
    notify({ action: 'resync', kept: nextNodes.length, removed: before - nextNodes.length });
    return true;
  }

  global.RyTlNodes = {
    list: list, links: linksList, nodeById: nodeById,
    addAt: addAt, removeNode: removeNode, setFittings: setFittings, fitTotal: fitTotal,
    upsertAutoValveNodes: upsertAutoValveNodes,
    degreeOf: degreeOf, roleOf: roleOf,
    setLinkStart: setLinkStart, linkFromId: linkFromId, completeLink: completeLink, removeLink: removeLink,
    bom: bom, linkStats: linkStats, bomText: bomText,
    openPanel: openPanel, closePanel: closePanel, openLinkPanel: openLinkPanel, closeLinkPanel: closeLinkPanel, setLinkOd: setLinkOd, moveNode: moveNode, syncStake: syncStake,
    subscribe: function (fn) { if (typeof fn === 'function') subs.push(fn); },
    FITS: FITS, pipeName: pipeNameOf,
    reset: reset,
    restore: restoreRaw,
    resyncGeometry: resyncGeometry,
    _internals: { serialize: function () { ensureRestored(); return { version: VERSION, geoSig: currentGeoSig(), nodes: copy(nodes), links: copy(links) }; } }
  };
})(typeof window !== 'undefined' ? window : globalThis);
