/* [v1252] 规划页总管参数面板宿主 + 管径/扬程反推绑定（用户指令：从在线地图整体迁入）。
 *
 * 迁移口径（改之前先读）：
 *   ① 「总管参数」面板（mod/trunk-panel.js）挂到规划页左栏 #ppTrunkPanelHost，**常驻显示**
 *      当前地块 plot.trunk 主干（不再需要地图页「选中干线才弹」——规划页的总管是常驻概念，
 *      v1251 手绘总管落地后它就是二级工作流的一环）。写库走规划页口径：RyTrunkSchema.validate
 *      自查 + RyPlotLibraryStore.update（revision 冲突检查内置）+ revision = 库内当前+1
 *      （对齐 online-map commitTrunks），**不经地图页 commitTrunks**（那需要地图选中态）。
 *   ② 「分区扬程上限」「管径→反推扬程」的 DOM（id 全部不变）从 #mapDemoBar 迁入
 *      #ryCadGrpTrunk 组；绑定由本模块在规划页口径实现——引擎（tlHeadCapAdvice /
 *      tlEconBalanceAdvice / tlApplyEconCombo 同款逻辑）本来就是设计侧数据
 *      （computeThreeLevel + RyTlAutoEdits 图面管径），与地图页零耦合。
 *      groups = tlManualGroups（手动面积成组）|| 自动分组（tlResolveGroups）。
 *   ③ 与地图页绑定的互斥：本模块绑定后占用 __probeBound / __econBound / __headCapBound
 *      守卫标记，map-flow-demo 的 setupEcon/setupHeadCap 见到标记自动空跑（同一套守卫协议）。
 *   ④ 总管口径写入给 inline-09 的 tlApplyHeadCapAdvice / tlApplyEconCombo 用：
 *      window.RyPpTrunkOdWrite.setTrunkOd(od | dnById, rollback)——与 online-map setTrunkOd
 *      同语义（统一改全部干线 params.dn），写库带 validate + revision 校验，返回 {ok,trunk}。
 *   ⑤ 只读探针 window.RyPpTrunkPanel.debug()（CDP 验证用）。
 *   ⑥ [v1258] 显示面板与文案按旧版（在线地图左栏入口 + 右缘抽屉显示）口径整体复刻：
 *      入口组默认展开（旧版入口常驻可见）；逐组明细卡完整移植（标题/汇总/说明/组合表
 *      蓝·橙文字行/脚注/空态跳转）；结果区补回超速提示与明细指引两行；应用回执与
 *      前置拦截文案对齐旧版。
 *   ⑦ [v1259] 明细显示面板升格为右缘抽屉「管径反推」（竖排标签排在图层控制正下方，
 *      与图层控制同一套开合语义；反推成功自动弹开一次）——旧版「左栏入口 + 右缘显示」
 *      的分工在规划页完整落地；宿主未挂载时回退组内明细框，行为不回退。
 */
(function (root) {
  'use strict';

  var st = { panel: null, poll: null, lastSig: '', advice: null, chosen: null, busy: false };

  function $(id) { return document.getElementById(id); }
  function tip(msg) {
    try { if (typeof window.atShowToast === 'function') { window.atShowToast(msg); return; } } catch (e) { }
    try { if (typeof alert === 'function') alert(msg); } catch (e2) { }
  }

  /* ---- 地块库访问（v1251 同款口径） ---- */
  function currentPlot() {
    var store = root.RyPlotLibraryStore;
    if (!store || typeof store.read !== 'function' || !root.currentPlotId) return null;
    var lib = store.read();
    if (!lib || !lib.ok || !Array.isArray(lib.plots)) return null;
    for (var i = 0; i < lib.plots.length; i++) {
      var p = lib.plots[i];
      if (p && String(p.id) === String(root.currentPlotId)) return p;
    }
    return null;
  }
  function trunkDoc() {
    var S = root.RyTrunkSchema, plot = currentPlot();
    if (!S || !plot || plot.merged || plot.grouped) return null;
    return S.normalize(plot.trunk);
  }
  function mainEntry() {
    var S = root.RyTrunkSchema, doc = trunkDoc();
    return doc ? S.pickMainTrunk(doc) : null;
  }

  /* ---- 写库（validate + revision 库内+1；patch 语义同 online-map patchTrunkParams） ---- */
  function writeTrunk(mutator, tipText, expectedTrunk) {
    var S = root.RyTrunkSchema, store = root.RyPlotLibraryStore;
    if (!S || !store || typeof store.replace !== 'function') return { ok: false, error: 'no_store' };
    var snapshot = store.read(), pid = String(root.currentPlotId || '');
    if (!snapshot || !snapshot.ok) return { ok: false, error: 'plot-library-read-failed' };
    var matches = snapshot.plots.filter(function (p) { return p && String(p.id) === pid; });
    var plot = matches.length === 1 ? matches[0] : null;
    if (!plot) return { ok: false, error: 'no_plot' };
    if (expectedTrunk !== undefined && JSON.stringify(plot.trunk) !== JSON.stringify(expectedTrunk))
      return { ok: false, error: 'trunk-changed-before-rollback' };
    var doc = S.normalize(plot.trunk) ||
      { schema: S.VERSION, source: 'pp', coordinateSystem: 'GCJ-02', revision: 0, trunks: [] };
    doc = JSON.parse(JSON.stringify(doc));
    var r;
    try { r = mutator(doc, plot); } catch (e) { return { ok: false, error: e.message || 'trunk-mutation-failed' }; }
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '编辑未生效' };
    var out = Object.prototype.hasOwnProperty.call(r, 'trunk') ? r.trunk : doc;
    var empty = !out || !Array.isArray(out.trunks) || !out.trunks.length;
    if (!empty) {
      if (!out.trunks.some(function (t) { return t && t.main === true; })) out.trunks[0].main = true;
      var chk = S.validate(out);
      if (!chk.ok) return { ok: false, error: '总管数据校验未通过：' + chk.errors.join('；') };
      out.revision = (Number(plot.trunk && plot.trunk.revision) || 0) + 1;
    }
    var nextPlots = snapshot.plots.map(function (p) {
        if (!p || String(p.id) !== pid) return p;
        var copy = JSON.parse(JSON.stringify(p));
        copy.trunk = empty ? null : out;
        return copy;
    });
    var wr = store.replace(nextPlots, snapshot.revision);
    if (!wr || !wr.ok) return { ok: false, error: (wr && wr.error) || '地块库写入失败' };
    /* 同步导入态（三级页总管输入判断 + ppRender 常驻显示）。 */
    try {
      var S2 = root.RyTrunkSchema;
      var main = (!empty && S2) ? S2.pickMainTrunk(out) : null;
      root.__runyeImportedTrunk = (!empty && main && Array.isArray(main.points) && main.points.length >= 2 && plot.geo)
        ? { plotId: pid, revision: out.revision, trunkId: main.id,
            points: main.points.map(function (q) {
              var m = root.RyTrunkGeo.ll2m([q.lat, q.lng], plot.geo, 1);
              return m ? { x: m.x, y: -m.y } : null;   /* 图面口径 y 向南（真实回传地块 poly 口径） */
            }).filter(Boolean) }
        : null;
      try { if (typeof root.ppRender === 'function') root.ppRender(); } catch (eR) { }
    } catch (eImp) { }
    if (tipText && typeof tip === 'function') tip(tipText);
    return { ok: true, trunk: out };
  }

  /* ---- 面板宿主 ---- */
  function panelSig() {
    var plot = currentPlot(), doc = trunkDoc();
    return [root.currentPlotId, doc ? doc.revision : 'x', doc ? doc.trunks.length : 'x'].join('|');
  }
  function syncPanel() {
    var host = $('ppTrunkPanelHost');
    if (!host) return;
    var P = root.RyTrunkPanel;
    if (!P || typeof P.mount !== 'function') return;
    if (!st.panel) {
      st.panel = P.mount({
        container: host,
        getEntry: function () { return mainEntry(); },
        getLayout: function () { return null; },
        getActiveHydraulics: function () {
          var demo=root.RyMapFlowDemo;
          return demo && demo.getPublishedCard ? demo.getPublishedCard(root.__tlDemoGroup==null?0:root.__tlDemoGroup,root.currentPlotId).hydraulics : null;
        },
        getOdAdvice: function () {
          try { return typeof root.tlTrunkOdAdvice === 'function' ? root.tlTrunkOdAdvice() : null; }
          catch (e) { return null; }
        },
        onPatch: function (id, patch) {
          return writeTrunk(function (doc) {
            var target = null;
            for (var i = 0; i < doc.trunks.length; i++) {
              if (String(doc.trunks[i].id) === String(id)) { target = doc.trunks[i]; break; }
            }
            if (!target) return { ok: false, error: '找不到干线 ' + id };
            var S = root.RyTrunkSchema;
            var p = S.normalizeParams(target.params);
            Object.keys(patch).forEach(function (k) { p[k] = patch[k]; });
            p = S.normalizeParams(p);
            if (p.nodeTypes) {
              var nt = S.normalizeNodeTypes(p.nodeTypes, (target.points || []).length);
              if (nt) p.nodeTypes = nt; else delete p.nodeTypes;
            }
            target.params = p;
            return { ok: true, trunk: doc };
          }, null);
        },
        onClose: function () { }
      });
    }
    if (!st.panel) return;
    var sig = panelSig();
    if (sig !== st.lastSig) {
      st.lastSig = sig;
      var entry = mainEntry();
      if (entry) {
        /* 画完总管后空态提示必须撤掉（否则一直悬在面板上方） */
        var oldHint = host.querySelector('.tp-empty-hint');
        if (oldHint) oldHint.parentNode.removeChild(oldHint);
        st.panel.show(entry);
      } else {
        st.panel.hide();
        if (!host.querySelector('.tp-empty-hint')) {
          var hint = document.createElement('div');
          hint.className = 'tp-empty-hint';
          /* [v1268] 左右 padding 归零：与右侧「管径 → 反推扬程」标题左缘对齐
             （容器 #ppTrunkPanelBody 已有 8px 内边距，再加 10px 会多缩进一截）。 */
          hint.style.cssText = 'padding:8px 0;font-size:11px;color:#475569;line-height:1.7';
          hint.textContent = '当前地块还没有总管：先用上方工具栏「手绘总管」画一条，或到在线地图绘制；保存后这里显示编号/管材/管径/设计流量与水力派生量。';
          host.insertBefore(hint, host.firstChild);
        }
      }
    }
  }
  /* ---- 轮灌组（规划页口径）---- */
  function groupsNow() {
    if (typeof root.tlResolveGroups === 'function') {
      try {
        var r = typeof root.computeThreeLevel === 'function' ? root.computeThreeLevel() : null;
        var areas = r && Array.isArray(r.zoneAreas) ? r.zoneAreas : null;
        if (areas && areas.length) return root.tlResolveGroups(areas, r);
      } catch (e) { }
    }
    var manual = Array.isArray(root.tlManualGroups) ? root.tlManualGroups : null;
    return manual && manual.length ? manual.map(function (g) { return (g || []).slice(); }).filter(function (g) { return g.length; }) : null;
  }

  /* ---- 管径 → 反推扬程（规划页版）---- */
  function parseTiers(text) {
    var raw = String(text == null ? '' : text).replace(/[，、\s]+/g, ',').split(',');
    var out = [];
    raw.forEach(function (s) {
      var n = Number(String(s).replace(/[^\d.]/g, ''));
      if (isFinite(n) && n > 0 && out.indexOf(n) < 0) out.push(n);
    });
    return out.length ? out.sort(function (a, b) { return a - b; }) : null;
  }
  function fmt(v, d) { return isFinite(v) ? Number(v).toFixed(d) : '—'; }
  /* ---- [v1259] 右缘「管径反推」显示面板（抽屉语义）----
     旧版分工：在线地图左栏卡 = 启动入口，右缘抽屉 = 显示面板；迁规划页后两半都要在。
     与「图层控制」抽屉同一套做法：右缘竖排标签 + ry-float-card 面板（默认收起，
     点击展开 / 再点收起），标签排在图层控制正下方（样式见 style-01.css v1259 段）。
     反推成功后自动弹开一次（用户实测「没见到右侧面板」，自动开一次解决可见性）。
     宿主尚未挂载（标签容器不存在）时退回组内明细框，行为不回退。 */
  function ensureEconDrawer() {
    var tab = document.getElementById('ppEconDrawerTab');
    if (tab) return tab.__ppEconDrawer;
    var layerTab = document.getElementById('tlWsLayerDrawerTab');
    var host = layerTab && layerTab.parentNode ? layerTab.parentNode : null;
    if (!host) return null;
    tab = document.createElement('button');
    tab.type = 'button';
    tab.id = 'ppEconDrawerTab';
    tab.title = '管径反推明细：点击展开 / 收起（逐组口径 / 扬程 / 总损 / 流速）';
    tab.textContent = '管径反推';
    tab.setAttribute('aria-controls', 'ppEconPanel');
    tab.setAttribute('aria-expanded', 'false');
    host.appendChild(tab);
    var panel = document.createElement('div');
    panel.id = 'ppEconPanel';
    /* [v1299 用户指令] 明细面板标题字太大：补挂 .ry-float-card 外壳（v1259 注释写的就是走它，代码漏加类），
       字体继承外壳 12px/1.6，与「图层控制」面板的 .ry-float-title 同档；同时获得同款底色/边框/内距。 */
    panel.className = 'ry-float-card';
    panel.hidden = true;
    panel.style.cssText = 'position:absolute;top:8px;right:300px;z-index:9994;width:330px;max-height:70vh;overflow:auto';
    panel.innerHTML = '<div class="ry-float-head"><b class="ry-float-title">管径反推明细</b></div>' +
      '<div class="ry-float-body" id="ppEconPanelBody"></div>';
    host.appendChild(panel);
    function sync() {
      var open = !panel.hidden;
      tab.setAttribute('aria-expanded', String(open));
      tab.classList.toggle('open', open);
    }
    function align() {
      try {
        var wrap = document.getElementById('ppCanvasWrap');
        if (!wrap) return;
        var pr = host.getBoundingClientRect(), cr = wrap.getBoundingClientRect();
        if (cr.width < 40) return;
        panel.style.right = Math.max(26, (pr.right - cr.right) + 8) + 'px';
        panel.style.top = Math.max(8, (cr.top - pr.top) + 8) + 'px';
      } catch (e) { }
    }
    tab.addEventListener('click', function () {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        if (!panel.__hasData) renderDetail(null);
        align();
      }
      sync();
    });
    window.addEventListener('resize', align);
    /* 明细表行「用」+ 空态跳转：事件委托挂面板体（表每次整块重建）。 */
    wireDetailBox(panel.querySelector('#ppEconPanelBody'));
    sync();
    tab.__ppEconDrawer = { tab: tab, panel: panel, align: align, sync: sync };
    return tab.__ppEconDrawer;
  }
  /* 明细容器的共用事件委托：行内「用」写回口径；空态里的跳转按钮把视线带回反推主按钮。 */
  function wireDetailBox(box) {
    if (!box || box.__ppBound) return;
    box.__ppBound = true;
    box.addEventListener('click', function (ev) {
      var jump = ev.target && ev.target.closest ? ev.target.closest('#mapEconJump') : null;
      if (jump) {
        var runBtn = $('mapOdProbeRun');
        if (!runBtn) return;
        try { runBtn.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (eS) { }
        runBtn.classList.add('is-flash');
        setTimeout(function () { runBtn.classList.remove('is-flash'); }, 1600);
        return;
      }
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-od-apply]') : null;
      if (!btn) return;
      var parts = String(btn.getAttribute('data-od-apply') || '').split('/').map(Number);
      if (parts.length !== 3 || !isFinite(parts[0]) || !isFinite(parts[1]) || !isFinite(parts[2])) return;
      applyCombo({ front: parts[0], main: parts[1], branch: parts[2] }, $('mapOdProbeResult'));
    });
  }
  /* [v1258] 逐组明细卡：旧版右缘抽屉第三张卡的完整复刻——标题带组数、汇总行、
     口径说明、组合表（当前口径行蓝字 / 超速行橙字，文字色不用底色块）、完整脚注、
     空态提示与跳转按钮。[v1259] 落点改右缘抽屉面板体；宿主未挂载时回退组内明细框。 */
  function renderDetail(result) {
    var dr = ensureEconDrawer();
    var box = (dr && dr.panel) ? dr.panel.querySelector('#ppEconPanelBody') : $('mapOdDetailBox');
    if (!box) return;
    if (box === $('mapOdDetailBox')) wireDetailBox(box);
    var byHead = !!(result && result.ok && result.orderBy === 'head');
    if (!byHead) {
      box.innerHTML = '<div style="padding:6px 0;color:#475569;line-height:1.6;font-size:11px">还没有明细。先点「反推扬程」，算完把逐组的口径 / 扬程 / 总损 / 流速列在这里。</div>' +
        '<div style="margin-top:6px"><button type="button" id="mapEconJump" style="height:24px;padding:0 10px;border:1px solid #c9d8d0;background:#fff;color:#33604f;font-family:inherit;font-size:11px;font-weight:500;line-height:1;cursor:pointer">去点「反推扬程」</button></div>';
      return;
    }
    var list = Array.isArray(result.rows) ? result.rows : [];
    var bestRow = result.best || list[0] || {};
    var design = result.design || {};
    var lim = 60;
    var shown = list.slice(0, lim);
    var overN = list.filter(function (r) { return Number(r.maxFrontMainV) > (result.velocityCap || 2) + 1e-3; }).length;
    var td = 'padding:2px 0;border-top:1px solid #e2e8f0;white-space:nowrap;';
    /* [v1276] 用户要求明细表文字缩小：给表/单元格/「用」按钮挂专用类，
       用类级规则压过 runye-typography 的 th/td/button 裸元素 13px 默认字号。 */
    var h = '<div style="font-size:11px;font-weight:700;color:#24443a;margin-top:6px">管径反推 · ' + list.length + ' 组</div>' +
      '<div style="font-size:11px;color:#085041;font-weight:600;overflow-wrap:anywhere">扬程最低 Ø' + bestRow.front + '/' + bestRow.main + '/' + bestRow.branch +
      ' · ' + fmt(bestRow.head, 2) + ' m' + (bestRow.lossM == null ? '' : '（管损 ' + fmt(bestRow.lossM, 1) + ' m）') +
      ' · ' + fmt(bestRow.kw, 2) + ' kW</div>' +
      '<div style="margin-top:3px;font-size:11px;color:#475569;overflow-wrap:anywhere">按你填的三档口径逐组算（与轮灌演示同一套逐区路径），扬程升序；组合强制 支 ≤ 主 ≤ 总。点「用」把这组写回图面。</div>' +
      '<table class="pp-econ-table" style="width:100%;border-collapse:collapse;margin-top:6px;font-size:11px"><thead><tr>' +
      ['口径', '扬程', '总损', '总/主流速', 'kW', ''].map(function (t, i) {
        return '<th style="text-align:' + (i ? 'right' : 'left') + ';padding:2px 0;color:#475569;font-weight:400;white-space:nowrap">' + t + '</th>';
      }).join('') + '</tr></thead><tbody>';
    shown.forEach(function (r) {
      var isDesign = design && r.front === design.front && r.main === design.main && r.branch === design.branch;
      var fast = Number(r.maxFrontMainV) > (result.velocityCap || 2) + 1e-3;
      var color = isDesign ? 'color:#1d4ed8' : (fast ? 'color:#b45309' : 'color:#1e293b');
      h += '<tr>' +
        '<td style="' + td + 'text-align:left;' + color + '">Ø' + r.front + '/' + r.main + '/' + r.branch + '</td>' +
        '<td style="' + td + 'text-align:right;' + color + '">' + fmt(r.head, 2) + '</td>' +
        '<td style="' + td + 'text-align:right;' + color + '">' + fmt(r.lossM, 2) + '</td>' +
        '<td style="' + td + 'text-align:right;' + color + '">' + fmt(r.maxFrontMainV, 2) + '</td>' +
        '<td style="' + td + 'text-align:right;' + color + '">' + fmt(r.kw, 2) + '</td>' +
        '<td style="' + td + 'text-align:right;padding-left:4px"><button type="button" class="pp-econ-use" data-od-apply="' + r.front + '/' + r.main + '/' + r.branch +
        '" style="height:17px;padding:0 4px;border:1px solid #c9d8d0;background:#fff;color:#33604f;font-family:inherit;font-size:11px;font-weight:500;line-height:1;cursor:pointer" title="把这组口径写回图面（应用后水泵扬程按新口径重算）">用</button></td></tr>';
    });
    h += '</tbody></table><div style="font-size:11px;color:#475569;margin-top:3px;overflow-wrap:anywhere">共 ' + list.length + ' 组';
    if (list.length > lim) h += '（表内列前 ' + lim + ' 组，其余按同一规则算好未列出）';
    if (overN) h += ' · ' + overN + ' 组总/主流速超 ' + (result.velocityCap || 2) + ' m/s（橙色，施工需复核）';
    if (design && design.front) {
      var inList = list.some(function (r) {
        return r.front === design.front && r.main === design.main && r.branch === design.branch;
      });
      h += inList
        ? ' · 蓝色行＝当前图面 Ø' + design.front + '/' + design.main + '/' + design.branch
        : ' · 当前图面 Ø' + design.front + '/' + design.main + '/' + design.branch + ' 不在本次档位内';
    }
    h += '</div>';
    box.innerHTML = h;
    /* 反推成功 → 面板自动弹开一次（可见性兜底；之后开关由用户掌控）。 */
    if (dr && dr.panel) {
      dr.panel.__hasData = true;
      if (dr.panel.hidden) {
        dr.panel.hidden = false;
        try { dr.align(); } catch (eA) { }
        dr.sync();
      }
    }
  }

  /* ---- 总管口径写入（给 inline-09 的应用回滚用；同 online-map setTrunkOd 语义） ---- */
  function setTrunkOd(od, rollback, expectedTrunk) {
    if (typeof od !== 'object' && (!Number.isFinite(Number(od)) || Number(od) <= 0)) return { ok: false, error: 'invalid_od' };
    return writeTrunk(function (doc) {
      if (!doc.trunks || !doc.trunks.length) return { ok: false, error: '没有已保存的总管' };
      var S = root.RyTrunkSchema;
      doc.trunks.forEach(function (entry) {
        entry.params = S.normalizeParams(entry.params);
        if (typeof od === 'object') {
          if (!Object.prototype.hasOwnProperty.call(od, String(entry.id))) throw new Error('总管段已变化，不能恢复旧管径');
          entry.params.dn = od[String(entry.id)];
        } else entry.params.dn = Number(od);
      });
      return { ok: true, trunk: doc };
    }, rollback ? null : '手绘总管已更新为 Ø' + Number(od) + ' mm', expectedTrunk);
  }
  root.RyPpTrunkOdWrite = { setTrunkOd: setTrunkOd };
  /* [v1252] 宿主标记：online-map ensureTrunkPanel 见到它就早退——
     总管参数面板由本模块（规划页）独家持有，地图页不再挂第二份。 */
  root.__ppTrunkPanelOwnsPanel = true;

  /* ---- 应用口径后重建发布快照（v1275） ----
     轮灌演示卡读的是 flowPresentation.results（冻结结果），不是实时现算；口径写在
     RyTlAutoEdits / tlPipeOdOverride 里，若不重建快照，卡还是上一版口径的扬程/流速，
     用户就会看到「点了用但卡片不动」。这里按当前口径重算并发布，且 stay:true 保持用户
     留在规划页明细面板（tlAutoGenerate 默认会跳三级工作区）。 */
  function refreshPublishedHead(out, okText) {
    var rebuilt = false, err = null;
    try {
      if (typeof root.tlAutoGenerate === 'function') {
        rebuilt = root.tlAutoGenerate({ scroll: false, stay: true, publishSnapshot: true, rethrowError: true }) === true;
      }
    } catch (eR) { err = eR; }
    /* 新快照提交后主动刷新规划卡片，保留轮灌组和播放状态；不能等轮询清空选中组。 */
    try { if (root.RyMapFlowDemo && typeof root.RyMapFlowDemo.refresh === 'function') root.RyMapFlowDemo.refresh(); } catch (eD) { }
    if (root.RyFlowPublication && typeof root.RyFlowPublication.refreshPlanning === 'function') root.RyFlowPublication.refreshPlanning();
    if (out) {
      out.textContent = rebuilt ? okText
        : '口径已写入图面，但演示快照重建未成功（' + ((err && err.message) || '水路未闭环或生成模块未就绪') + '）；请检查管线连通后重试，演示卡暂为上一版结果';
    }
    return rebuilt;
  }

  /* ---- 应用一组口径（tlApplyEconCombo 规划页版：AE 图面 + 总管写库 + 校验回滚） ---- */
  /* [v1385 用户实测]「应用这组」恒报「未应用：管径组合无效，请重新反推」，每次只能
     先点「反推扬程」再去右缘「管径反推」明细逐行点「用」才能驱动轮灌演示卡。根因：
     result.best 是含 head/kw/lossM/… 指标的整行，而 applyComboNow 的三键白名单要求
     Object.keys(combo) 仅限 front/main/branch ⇒ 整行被误杀；明细「用」传的三键对象则通过。
     收口为三键口径，「应用这组」与明细「用」自此同构、都能重建发布快照刷新演示卡。 */
  function applyCombo(combo, out) {
    /* 只保留存在的三键，剥掉 best 整行附带的 head/kw/lossM 等指标字段；
       不凭空补 undefined 键，以免误杀只传局部键的调用（如仅改总管）。 */
    if (combo) {
      var picked = {};
      ['front', 'main', 'branch'].forEach(function (k) { if (combo[k] != null) picked[k] = combo[k]; });
      combo = picked;
    }
    var history = root.RyUndo;
    var action = function () { return applyComboNow(combo, out); };
    return history && typeof history.transact === 'function'
      ? history.transact('pipe.probe-combo', action) : action();
  }
  function applyComboNow(combo, out) {
    var advice = st.advice;
    if (!advice || !advice.ok || !combo || !Array.isArray(advice.groups) || !advice.groups.length ||
        !Array.isArray(advice.pids) || !advice.baseCalibers) {
      if (out) out.textContent = '未应用：比选数据不完整，请重新反推';
      return false;
    }
    if (!Object.keys(combo).every(function (k) { var n=Number(combo[k]); return ['front','main','branch'].includes(k)&&Number.isFinite(n)&&n>0&&n<=2000; }) ||
        !advice.pids.every(function(pid){return combo[pid==='front'?'front':pid.indexOf('main-')===0?'main':'branch']!=null;})) {
      if (out) out.textContent = '未应用：管径组合无效，请重新反推'; return false;
    }
    var AE = root.RyTlAutoEdits, data = root.tlDiagramData;
    if (!AE || !data) { if (out) out.textContent = '未应用：图面数据不可用'; return false; }
    if (AE.geometryKey(data) !== advice.geometryKey) { if (out) out.textContent = '未应用：管网已变化，请重新反推'; return false; }
    var baseResult;
    try {
      baseResult = root.computeThreeLevel();
      if (JSON.stringify(baseResult.zoneAreas) !== advice.areasKey) {
        if (out) out.textContent = '未应用：分区面积已变化，请重新反推'; return false;
      }
    } catch (eCk) { if (out) out.textContent = '未应用：当前计算数据不可用，请重新反推'; return false; }
    function tierOf(pid) { return pid === 'front' ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch'); }
    var changes = [];
    advice.pids.forEach(function (pid) {
      var tier = tierOf(pid), to = Number(combo[tier]);
      /* 撤销会恢复现场口径，但面板建议仍可能是上次应用后的基线；差异必须按现场计算。 */
      /* [v1342 数据唯一性] 当前口径走唯一合成器（AE 逐管 || 整类档，v1340 逐管优先），
         原自拼兜底链 (AE.caliberOf||tlManualCals[tier]) 与合成器优先级一致纯属巧合，已收敛。 */
      var from = Number((root.tlEffectiveCaliberOf ? root.tlEffectiveCaliberOf(pid) : null) ||
        (baseResult[tier + 'Pipe'] && baseResult[tier + 'Pipe'].od) || advice.baseCalibers[pid] || advice.design[tier] || 0);
      if (to > 0 && to !== from) changes.push({ pid: pid, tier: tier, from: from, to: to });
    });
    /* [v1275 用户实测] 明细表点「用」选的那行恰好是当前口径（蓝行）时，过去没有一处
       要改就直接跳过，水泵与轮灌卡一个都没重算 ⇒ 看起来「点了没反应」。口径没变 ≠
       什么都不用做：仍要按当前口径重建发布快照并刷新演示卡（库里可能被别处改过，
       正好校准）。与地图版 tlApplyEconCombo 同口径。 */
    if (!changes.length) {
      refreshPublishedHead(out, '当前已是 Ø' + combo.front + '/' + combo.main + '/' + combo.branch +
        '，口径无需改动；水泵扬程与演示已按它重算');
      return true;
    }
    var trunkChange = changes.filter(function (c) { return c.pid === 'front'; })[0];
    var trunkIsStored = !!(advice.frontFromMapTrunk);
    var trunkBefore = (trunkChange && trunkIsStored) ? root.tlMapTrunkLen() : null;
    if (trunkChange && trunkIsStored && (!trunkBefore || trunkBefore.plotId !== advice.trunkPlotId ||
        trunkBefore.revision !== advice.trunkRevision)) {
      if (out) out.textContent = '手绘总管已变化，请重新反推后再应用'; return false;
    }
    var manualFrontBefore = root.tlManualCals && root.tlManualCals.front;
    var saved = {};
    changes.forEach(function (c) { if (c.pid !== 'front') saved[c.pid] = AE.caliberOf(c.pid); });
    if (trunkChange && trunkIsStored) {
      var r1 = setTrunkOd(trunkChange.to);
      if (!r1 || !r1.ok) { if (out) out.textContent = '总管写入失败：' + ((r1 && r1.error) || '存储不可用'); return false; }
      root.tlManualCals.front = trunkChange.to;
    } else if (trunkChange) {
      root.tlManualCals.front = trunkChange.to;
    }
    var applied = true;
    AE.beginBatch();
    try {
      changes.forEach(function (c) {
        if (c.pid !== 'front' && !AE.setCaliber(c.pid, c.to, data, 'pp-od-probe')) applied = false;
      });
    } catch (eApply) { applied = false; } finally { AE.endBatch(); }
    try { if (typeof root.tlBuildPipeOverride === 'function') root.tlBuildPipeOverride(); } catch (eB) { }
    /* 改径会使已发布快照失效；几何未变，复用写入前已校验的路径，按新口径复算。
       不能在此从过期发布重新寻路，否则真实路径退成估算、每次应用都被误回滚。 */
    var verifyCalibers = Object.assign({}, advice.baseCalibers);
    changes.forEach(function (c) { verifyCalibers[c.pid] = c.to; });
    var overVelocity = false;
    var verify = applied && advice.groups.every(function (group) {
      var x = root.tlMapGroupHydraulicsOf(group, { groups: advice.groups, baseResult: baseResult, calibers: verifyCalibers });
      if (!x || x.estimated || !isFinite(x.head)) return false;
      var pipes = x.pipes || {};
      var detailed = pipes.velocitiesByPipe;
      var values = detailed && Object.keys(detailed).length ? detailed : { frontV: pipes.frontV, mainV: pipes.mainV };
      var keys = Object.keys(values).filter(function (pid) {
        return pid === 'frontV' || pid === 'mainV' || pid === 'front' || /^main-\d+$/.test(pid);
      });
      return keys.every(function (key) {
        if (values[key] == null) return true;
        var v = Number(values[key]);
        if (v > 2.001) overVelocity = true;
        /* 明细橙色行也是可应用的试算组合；超速提示复核，不把试算当作验收。 */
        return isFinite(v) && v >= 0;
      });
    });
    if (!verify) {
      AE.beginBatch();
      try {
        changes.forEach(function (c) {
          if (c.pid === 'front') return;
          if (saved[c.pid]) AE.setCaliber(c.pid, saved[c.pid], data, 'pp-od-probe-rollback');
          else AE.clearCaliber(c.pid, 'pp-od-probe-rollback');
        });
      } finally { AE.endBatch(); }
      if (trunkChange && trunkIsStored && trunkBefore) {
        var rollback = setTrunkOd(trunkBefore.dnById, true, r1.trunk);
        var actualEntry=mainEntry();
        root.tlManualCals.front = rollback.ok ? manualFrontBefore : (actualEntry && actualEntry.params && actualEntry.params.dn);
      } else if (trunkChange) {
        root.tlManualCals.front = manualFrontBefore;
      }
      try { if (typeof root.tlBuildPipeOverride === 'function') root.tlBuildPipeOverride(); } catch (eB2) { }
      if (out) out.textContent = rollback && !rollback.ok
        ? '应用校验失败，且总管回滚未完成（' + rollback.error + '）；请保留当前工程并重新核对管径，勿继续应用旧建议。'
        : '应用后校验未通过，已回滚本次修改';
      /* 回滚后按旧口径重建一次快照，避免演示卡停在被回滚的新口径结果上。 */
      try {
        if (typeof root.tlAutoGenerate === 'function') root.tlAutoGenerate({ scroll: false, stay: true, publishSnapshot: true });
        if (root.RyMapFlowDemo && typeof root.RyMapFlowDemo.refresh === 'function') root.RyMapFlowDemo.refresh();
        if (root.RyFlowPublication && typeof root.RyFlowPublication.refreshPlanning === 'function') root.RyFlowPublication.refreshPlanning();
      } catch (eRebuildRollback) { }
      /* 回滚也会推进总管修订；保留明细供改选另一组，更新已恢复的基线。 */
      if (rollback && !rollback.ok) {
        st.advice = null; st.chosen = null;
        renderDetail(null);
      } else if (trunkIsStored && typeof root.tlMapTrunkLen === 'function') {
        var restoredTrunk = root.tlMapTrunkLen();
        if (restoredTrunk && restoredTrunk.plotId === advice.trunkPlotId) advice.trunkRevision = restoredTrunk.revision;
      }
      if (out) tip(out.textContent);
      return false;
    }
    try { if (typeof root.tlPumpUpdateRun === 'function') root.tlPumpUpdateRun(); } catch (eP) { }
    /* 同步基线：几何没变但手绘总管 revision +1、各 pid 的 from 已变；不同步的话
       用户「这行用、那行用」连着比时，第二次会被修订校验误判成「总管已变化」。 */
    if (advice.baseCalibers) changes.forEach(function (c) { advice.baseCalibers[c.pid] = c.to; });
    if (trunkIsStored) {
      var nowTrunk = typeof root.tlMapTrunkLen === 'function' ? root.tlMapTrunkLen() : null;
      if (nowTrunk && nowTrunk.plotId === advice.trunkPlotId && isFinite(Number(nowTrunk.revision))) {
        advice.trunkRevision = Number(nowTrunk.revision);
      }
    }
    if (advice.design) changes.forEach(function (c) { advice.design[c.tier] = c.to; });
    st.chosen = combo;
    /* 用新口径重建发布快照——演示卡的扬程/流速/管损来自冻结结果，不重建就不会跟着变。 */
    refreshPublishedHead(out, '已应用 Ø' + combo.front + '/' + combo.main + '/' + combo.branch +
      '（改了 ' + changes.length + ' 处口径）；水泵扬程与流速已按新口径重算，轮灌演示卡已更新');
    if (overVelocity && out) {
      out.textContent += '；注意：总管/主管流速超过 2 m/s，仅作试算，施工需复核';
      tip(out.textContent);
    }
    renderDetail(advice);
    return true;
  }

  /* ---- 绑定（守卫标记占用，地图页同名绑定自动空跑） ---- */
  function setupProbe() {
    var probeRun = $('mapOdProbeRun'), probeApply = $('mapOdProbeApply'), probeOut = $('mapOdProbeResult');
    if (!probeRun || probeRun.__econBound || probeRun.__ppProbeBound) return;
    probeRun.__econBound = true; probeRun.__ppProbeBound = true;
    var inFront = $('mapOdFront'), inMain = $('mapOdMain'), inBranch = $('mapOdBranch');
    st.advice = null; st.chosen = null; st.busy = false;
    function probeTiers() {
      var t = {};
      if (inFront) { var a = parseTiers(inFront.value); if (a) t.front = a; }
      if (inMain) { var b = parseTiers(inMain.value); if (b) t.main = b; }
      if (inBranch) { var c = parseTiers(inBranch.value); if (c) t.branch = c; }
      return (t.front || t.main || t.branch) ? t : null;
    }
    probeRun.addEventListener('click', function () {
      if (st.busy) return;
      var groups = groupsNow();
      if (!groups || typeof root.tlEconBalanceAdvice !== 'function') {
        probeOut.textContent = '请先生成管线图（无轮灌组可算）'; return;
      }
      st.busy = true;
      probeOut.textContent = '正在按你给的档位逐组反推扬程…';
      if (probeApply) probeApply.disabled = true;
      renderDetail(null);
      setTimeout(function () {
        var result, tiers = probeTiers();
        try {
          var opts = { orderBy: 'head', tiers: tiers };
          if (!tiers) { opts.below = 1; opts.above = 1; }
          result = root.tlEconBalanceAdvice(groups, opts);
          if (result && result.ok && !tiers && result.tierLists) {
            if (inFront) inFront.value = (result.tierLists.front || []).join(',');
            if (inMain) inMain.value = (result.tierLists.main || []).join(',');
            if (inBranch) inBranch.value = (result.tierLists.branch || []).join(',');
          }
        } catch (e) { result = { ok: false, reason: '计算失败：' + ((e && e.message) || e) }; }
        st.busy = false;
        if (!result || !result.ok) {
          st.advice = null; st.chosen = null;
          probeOut.textContent = (result && result.reason) || '反推未完成';
          renderDetail(null);
          return;
        }
        st.advice = result; st.chosen = result.best || null;
        var b = result.best, tiers2 = result.tierLists || {};
        var lines = ['扬程最低 Ø' + b.front + '/Ø' + b.main + '/Ø' + b.branch +
          ' · 扬程 ' + b.head.toFixed(1) + ' m' + (b.lossM == null ? '' : '（管损 ' + b.lossM.toFixed(1) + ' m）') +
          ' · ' + b.kw.toFixed(2) + ' kW'];
        if (tiers2.front) lines.push('档位 总' + tiers2.front.join('/') + ' · 主' + (tiers2.main || []).join('/') +
          ' · 支' + (tiers2.branch || []).join('/') + '，共 ' + result.rows.length + ' 组（扬程升序）');
        var cur = result.design;
        var curRow = result.rows.filter(function (r) {
          return cur && r.front === cur.front && r.main === cur.main && r.branch === cur.branch;
        })[0];
        if (curRow) {
          var diff = curRow.head - b.head;
          lines.push('当前 Ø' + cur.front + '/' + cur.main + '/' + cur.branch + ' = ' + curRow.head.toFixed(2) + ' m' +
            (Math.abs(diff) < 0.05 ? '（与最低档相同）' : '（高 ' + diff.toFixed(2) + ' m）'));
        } else if (cur && cur.front) {
          lines.push('当前 Ø' + cur.front + '/' + cur.main + '/' + cur.branch + ' 不在本次档位内（或违反 支≤主≤总）');
        }
        /* [v1258→v1259] 旧版结果区还有两行：超速组数提示、逐组明细指引。规划页明细
           就在右缘「管径反推」抽屉里（v1259 起与旧版同构），指引措辞与旧版一致。 */
        var overN = result.rows.filter(function (r) { return Number(r.maxFrontMainV) > 2 + 1e-3; }).length;
        if (overN) lines.push(overN + ' 组总/主流速超 2 m/s（明细表标橙，施工需复核）');
        lines.push('逐组明细见右缘「管径反推」：口径 / 扬程 / 总损 / 流速');
        probeOut.textContent = lines.join('\n');
        renderDetail(result);
        if (probeApply) probeApply.disabled = !st.chosen;
      }, 0);
    });
    if (probeApply && !probeApply.__ppProbeBound) {
      probeApply.__ppProbeBound = true;
      probeApply.addEventListener('click', function () { applyCombo(st.chosen, probeOut); });
    }
    /* [v1259] 明细容器的委托统一在 wireDetailBox（右缘面板体 / 回退明细框共用），
       这里不再重复绑。 */
  }
  /* [v1346 段级化] changes 命名：段级 pid 'main-<i>:<k>' 显示「主管N·第K段」。
     整管 pid 显示不变（主管N/支管N/手绘总管）。 */
  function changeName(pid) {
    if (pid === 'front') return '手绘总管';
    var m = /^(main|branch)-(\d+)(?::(\d+))?$/.exec(String(pid));
    if (!m) return pid;
    var n = (m[1] === 'main' ? '主管' : '支管') + (Number(m[2]) + 1);
    return m[3] != null ? n + '·第' + (Number(m[3]) + 1) + '段' : n;
  }

  /* [v1358 用户指令] 反推结果改列表显示（形制参照左栏「分区管径明细」表格）：
     摘要一行 + 逐段改径表（序号/管段/改径）。样式类 .pp-hc-* 在 map-flow-demo.js
     injectCss 定义（与 .map-head-cap 同一出处）。 */
  /* [v1359 用户指令] 序号列改显示对应分区（N区，与「分区管径明细」同先例）更好定位；
     手绘总管（front，不属于任何区）显示「—」。 */
  function zoneOf(pid) {
    var m = /^(?:main|branch)-(\d+)/.exec(String(pid));
    return m ? (Number(m[1]) + 1) + '区' : '—';
  }
  function changesTable(changes) {
    if (!changes || !changes.length) return '';
    var rows = changes.map(function (c, i) {
      return '<div class="pp-hc-row" role="row">'
        + '<span role="cell">' + zoneOf(c.pid) + '</span>'
        + '<span role="cell">' + changeName(c.pid) + '</span>'
        + '<span role="cell">Ø' + c.from + '→Ø' + c.to + '</span></div>';
    }).join('');
    return '<div class="pp-hc-table" role="table" aria-label="改径明细">'
      + '<div class="pp-hc-row pp-hc-header" role="row">'
      + '<span role="columnheader">序号</span><span role="columnheader">管段</span>'
      + '<span role="columnheader">改径</span></div>' + rows + '</div>';
  }

  /* [v1348] 均衡建议的规范校核摘要（RyComplianceCheck）：fail 项明示条款与建议，
     warn 计数，unassessed 归入「待补参数」——缺参数不默认，不拦截应用（模块声明
     为设计辅助、不替代验收）。 */
  function complianceSummary(c) {
    if (!c || !c.summary) return '';
    var parts = ['规范校核：' + c.summary.pass + ' 项通过'];
    if (c.summary.warn) parts.push(c.summary.warn + ' 项预警');
    var fails = (c.checks || []).filter(function (k) { return k.status === 'fail'; });
    if (fails.length) {
      parts.push(c.summary.fail + ' 项不合格');
      var first = fails[0];
      parts.push('「' + first.item + '」' + (first.actual != null ? '实测 ' + first.actual + first.unit + ' 超 ' + first.limit : '') + '——' + (first.suggestion || '见水力校核'));
    }
    if (c.summary.unassessed) parts.push(c.summary.unassessed + ' 项待补参数');
    return '；' + parts.join('、');
  }

  function setupHeadCap() {
    var input = $('mapHeadCap'), output = $('mapHeadCapResult'), button = $('mapHeadCapApply');
    if (!input || !output || !button || input.__headCapBound) return;
    input.__headCapBound = true;
    var advice = null, timer = null;
    function calculate() {
      advice = null; button.disabled = true;
      var groups = groupsNow();
      if (!groups || typeof root.tlHeadCapAdvice !== 'function') {
        output.textContent = '请先生成管线图'; return;
      }
      output.textContent = '正在按当前管网反推…';
      setTimeout(function () {
        try { advice = root.tlHeadCapAdvice(Number(input.value), groups); }
        catch (e) { advice = { ok: false, reason: '计算失败' }; }
        if (!advice || !isFinite(advice.before)) { output.textContent = (advice && advice.reason) || '缺少有效路径'; return; }
        var changes = advice.changes || [];
        /* [v1358] 摘要一行 + 改径列表（原为一整段顿号串联长文，用户要求列表化）。 */
        var sum = '最大扬程 ' + advice.before.toFixed(2) + ' → ' + advice.after.toFixed(2) + ' m' +
          (changes.length && isFinite(advice.extraCost) && Math.abs(advice.extraCost) >= 0.5
            ? '；估算' + (advice.extraCost < 0 ? '节省' : '增加') + '管材费约 ' + Math.abs(advice.extraCost).toFixed(0) + ' 元' : '') +
          (advice.ok ? '' : '。' + advice.reason);
        output.innerHTML = '<div class="pp-hc-sum">' + sum + '</div>' +
          (changes.length ? changesTable(changes) : '');
        button.disabled = !advice.ok || !changes.length;
      }, 0);
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(calculate, 400); });
    input.addEventListener('change', function () { clearTimeout(timer); calculate(); });
    button.addEventListener('click', function () {
      if (!advice || !advice.ok || typeof root.tlApplyHeadCapAdvice !== 'function') return;
      if (root.tlApplyHeadCapAdvice(advice)) { output.textContent = '建议管径已应用，扬程已重新校核'; button.disabled = true; advice = null; }
      else { output.textContent = '管网已变化或应用校验未通过；请重新计算建议'; button.disabled = true; advice = null; }
    });
  }

  function setupHeadSpread() {
    var input = $('mapHeadSpread'), output = $('mapHeadSpreadResult'), button = $('mapHeadSpreadApply');
    if (!input || !output || !button || input.__spreadBound) return;
    input.__spreadBound = true;
    var advice = null, timer = null;
    function calculate() {
      advice = null; button.disabled = true;
      var groups = groupsNow();
      if (!groups || typeof root.tlHeadSpreadAdvice !== 'function') {
        output.textContent = '请先生成管线图'; return;
      }
      output.textContent = '正在按当前管网均衡各区扬程…';
      setTimeout(function () {
        try { advice = root.tlHeadSpreadAdvice(Number(input.value), groups); }
        catch (e) { advice = { ok: false, reason: '计算失败' }; }
        if (!advice || !isFinite(advice.spreadBefore)) { output.textContent = (advice && advice.reason) || '缺少有效路径'; return; }
        var ch = advice.changes || [];
        /* [v1358] 摘要一行 + 改径列表（与分区扬程上限结果同一形制）。 */
        var sum = '区际差 ' + advice.spreadBefore.toFixed(2) + ' → ' + advice.spreadAfter.toFixed(2) + ' m' +
          '（最高 ' + (advice.hiAfter.zi + 1) + '区 ' + advice.hiAfter.head.toFixed(2) + ' / 最低 ' + (advice.loAfter.zi + 1) + '区 ' + advice.loAfter.head.toFixed(2) + ' m）' +
          (ch.length && isFinite(advice.extraCost) ? '；估算增加管材费约 ' + Math.abs(advice.extraCost).toFixed(0) + ' 元' : '') +
          complianceSummary(advice.compliance) +
          (advice.ok ? '' : '。' + advice.reason);
        output.innerHTML = '<div class="pp-hc-sum">' + sum + '</div>' + (ch.length ? changesTable(ch) : '');
        button.disabled = !advice.ok || !ch.length;
      }, 0);
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(calculate, 400); });
    input.addEventListener('change', function () { clearTimeout(timer); calculate(); });
    button.addEventListener('click', function () {
      if (!advice || !advice.ok || typeof root.tlApplyHeadCapAdvice !== 'function') return;
      if (root.tlApplyHeadCapAdvice(advice)) { output.textContent = '均衡管径已应用，轮灌演示卡已同步刷新'; button.disabled = true; advice = null; }
      else { output.textContent = '管网已变化或应用校验未通过；请重新计算建议'; button.disabled = true; advice = null; }
    });
  }

  function boot() {
    if (!$('ppTrunkPanelHost')) return;
    syncPanel();
    setupProbe();
    setupHeadCap();
    setupHeadSpread();
    /* [v1259] 右缘抽屉宿主（共享绘图宿主）挂载可能晚于本模块——轮询兜底补建。 */
    if (!document.getElementById('ppEconDrawerTab')) ensureEconDrawer();
    if (!st.poll) st.poll = setInterval(function () {
      syncPanel();
      if (!document.getElementById('ppEconDrawerTab')) ensureEconDrawer();
    }, 2000);
  }
  /* [v1252 实测坑] 绑定不能等 DOMContentLoaded：online-map.js 在**脚本求值期**就调
     RyMapFlowDemo.init → refresh → setupEcon/setupHeadCap，比 DOMContentLoaded 早。
     pp 脚本在 map-flow-demo/online-map 之前加载，且 #ryCadGrpTrunk 是静态 DOM
     （在脚本标签之前），所以求值期直接绑定即可先占守卫（__econBound 等），
     地图页同名绑定见到标记自动空跑。boot 系列只负责面板挂载与轮询兜底。 */
  setupProbe();
  setupHeadCap();
  setupHeadSpread();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.addEventListener('load', function () { setTimeout(boot, 600); });

  /* ---- 只读探针（CDP）---- */
  root.RyPpTrunkPanel = {
    VERSION: 'v1252-pp-trunkpanel',
    debug: function () {
      var host = $('ppTrunkPanelHost');
      var doc = trunkDoc();
      return {
        host: !!host, panel: !!st.panel, visible: !!(st.panel && st.panel.el && !st.panel.el.hidden),
        plotId: root.currentPlotId || null, trunkRev: doc ? doc.revision : null,
        trunks: doc ? doc.trunks.length : 0,
        mainDn: (mainEntry() && mainEntry().params) ? (mainEntry().params.dn != null ? mainEntry().params.dn : null) : null,
        probeBound: !!($('mapOdProbeRun') && $('mapOdProbeRun').__ppProbeBound),
        headCapBound: !!($('mapHeadCap') && $('mapHeadCap').__headCapBound),
        spreadBound: !!($('mapHeadSpread') && $('mapHeadSpread').__spreadBound),
        demoSkip: !!($('mapOdProbeRun') && $('mapOdProbeRun').__econBound)
      };
    },
    refreshNow: function () { st.lastSig = ''; syncPanel(); },
    /* [v1339] 统一的「重建发布快照 + 刷新演示卡」收口，供 tlApplyHeadCapAdvice
       （含分区扬程均衡）与右键改径「应用」共用；演示卡读冻结 flowPresentation，
       只重算水泵不重建 ⇒ 卡停在「规划已修改，演示结果已过期」。 */
    refreshPublishedHead: refreshPublishedHead
  };
})(typeof window !== 'undefined' ? window : this);
