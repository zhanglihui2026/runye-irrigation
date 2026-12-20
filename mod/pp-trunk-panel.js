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
  function writeTrunk(mutator, tipText) {
    var S = root.RyTrunkSchema, store = root.RyPlotLibraryStore;
    if (!S || !store || typeof store.update !== 'function') return { ok: false, error: 'no_store' };
    var plot = currentPlot();
    if (!plot) return { ok: false, error: 'no_plot' };
    var doc = S.normalize(plot.trunk) ||
      { schema: S.VERSION, source: 'pp', coordinateSystem: 'GCJ-02', revision: 0, trunks: [] };
    doc = JSON.parse(JSON.stringify(doc));
    var r = mutator(doc, plot);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || '编辑未生效' };
    var out = Object.prototype.hasOwnProperty.call(r, 'trunk') ? r.trunk : doc;
    var empty = !out || !Array.isArray(out.trunks) || !out.trunks.length;
    if (!empty) {
      if (!out.trunks.some(function (t) { return t && t.main === true; })) out.trunks[0].main = true;
      var chk = S.validate(out);
      if (!chk.ok) return { ok: false, error: '总管数据校验未通过：' + chk.errors.join('；') };
      out.revision = (Number(plot.trunk && plot.trunk.revision) || 0) + 1;
    }
    var pid = String(root.currentPlotId);
    var wr = store.update(function (plots) {
      return plots.map(function (p) {
        if (!p || String(p.id) !== pid) return p;
        var copy = JSON.parse(JSON.stringify(p));
        copy.trunk = empty ? null : out;
        return copy;
      });
    });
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
        getActiveHydraulics: function () { return null; },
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
        onRecheck: function (id) { recheckEntry(id); },
        onMarkNode: function (id) { tip('节点类型请在面板的「节点」下拉里设置（规划页不弹顶点对话框）。'); },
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
          hint.style.cssText = 'padding:8px 10px;font-size:11.5px;color:#64748b;line-height:1.7';
          hint.textContent = '当前地块还没有总管：先用上方工具栏「手绘总管」画一条，或到在线地图绘制；保存后这里显示编号/管材/管径/设计流量与水力派生量。';
          host.insertBefore(hint, host.firstChild);
        }
      }
    }
  }
  function recheckEntry(id) {
    var P = root.RyTrunkPanel, entry = null;
    var doc = trunkDoc();
    if (doc) {
      for (var i = 0; i < doc.trunks.length; i++) {
        if (String(doc.trunks[i].id) === String(id)) { entry = doc.trunks[i]; break; }
      }
    }
    if (!entry) { tip('当前地块还没有总管可复核。'); return false; }
    if (!P || typeof P.compute !== 'function') { tip('面板计算模块未加载，请刷新页面。'); return false; }
    var d = P.compute(entry);
    var code = (entry.params && entry.params.code) || String(entry.id);
    if (d.v == null) {
      tip('总管复核尚缺参数（' + code + '）：请填写管径与设计流量。');
      return false;
    }
    var label = { econ: '经济', low: '偏低', high: '偏高', warn: '超标', bad: '超标' }[d.vLevel] || '—';
    tip('已复核 ' + code + '：流速 ' + d.v.toFixed(2) + ' m/s（' + label + '），沿程 ' +
      (isFinite(d.hf) ? d.hf.toFixed(2) + ' m' : '—') + '，局部 ' + (isFinite(d.hj) ? d.hj.toFixed(2) + ' m' : '—'));
    return true;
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
  function renderDetail(result) {
    var box = $('mapOdDetailBox');
    if (!box) return;
    var byHead = !!(result && result.ok && result.orderBy === 'head');
    if (!byHead) { box.innerHTML = ''; return; }
    var list = Array.isArray(result.rows) ? result.rows : [];
    var bestRow = result.best || list[0] || {};
    var design = result.design || {};
    var lim = 60;
    var shown = list.slice(0, lim);
    var overN = list.filter(function (r) { return Number(r.maxFrontMainV) > (result.velocityCap || 2) + 1e-3; }).length;
    var h = '<table style="width:100%;border-collapse:collapse;font-size:10.5px;margin-top:6px">' +
      '<thead><tr>' + ['口径', '扬程', '总损', '总/主流速', 'kW', ''].map(function (t) {
        return '<th style="text-align:left;padding:2px 4px;border-bottom:1px solid #cbd5e1;color:#475569;font-weight:600">' + t + '</th>';
      }).join('') + '</tr></thead><tbody>';
    shown.forEach(function (r) {
      var isDesign = design && r.front === design.front && r.main === design.main && r.branch === design.branch;
      var fast = Number(r.maxFrontMainV) > (result.velocityCap || 2) + 1e-3;
      h += '<tr' + (isDesign ? ' style="background:#dbeafe"' : (fast ? ' style="background:#fef3c7"' : '')) + '>' +
        '<td style="padding:2px 4px">Ø' + r.front + '/' + r.main + '/' + r.branch + '</td>' +
        '<td style="padding:2px 4px">' + fmt(r.head, 2) + '</td>' +
        '<td style="padding:2px 4px">' + fmt(r.lossM, 2) + '</td>' +
        '<td style="padding:2px 4px">' + fmt(r.maxFrontMainV, 2) + '</td>' +
        '<td style="padding:2px 4px">' + fmt(r.kw, 2) + '</td>' +
        '<td style="padding:2px 4px"><button type="button" data-od-apply="' + r.front + '/' + r.main + '/' + r.branch +
        '" style="font-size:10px;padding:1px 6px;cursor:pointer" title="把这组口径写回图面（应用后水泵扬程按新口径重算）">用</button></td></tr>';
    });
    h += '</tbody></table><div style="font-size:10.5px;color:#64748b;margin-top:4px">扬程最低 Ø' + bestRow.front + '/' +
      bestRow.main + '/' + bestRow.branch + ' · ' + fmt(bestRow.head, 2) + ' m · 共 ' + list.length + ' 组' +
      (overN ? ' · ' + overN + ' 组总/主流速超 ' + (result.velocityCap || 2) + ' m/s（橙行）' : '') +
      (design && design.front ? ' · 蓝行＝当前口径 Ø' + design.front + '/' + design.main + '/' + design.branch : '') + '</div>';
    box.innerHTML = h;
  }

  /* ---- 总管口径写入（给 inline-09 的应用回滚用；同 online-map setTrunkOd 语义） ---- */
  function setTrunkOd(od, rollback) {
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
    }, rollback ? null : '手绘总管已更新为 Ø' + Number(od) + ' mm');
  }
  root.RyPpTrunkOdWrite = { setTrunkOd: setTrunkOd };
  /* [v1252] 宿主标记：online-map ensureTrunkPanel 见到它就早退——
     总管参数面板由本模块（规划页）独家持有，地图页不再挂第二份。 */
  root.__ppTrunkPanelOwnsPanel = true;

  /* ---- 应用一组口径（tlApplyEconCombo 规划页版：AE 图面 + 总管写库 + 校验回滚） ---- */
  function applyCombo(combo, out) {
    var advice = st.advice;
    if (!advice || !advice.ok || !combo || !Array.isArray(advice.groups) || !advice.groups.length ||
        !Array.isArray(advice.pids) || !advice.baseCalibers) {
      if (out) out.textContent = '比选数据不完整，请重新反推';
      return;
    }
    var AE = root.RyTlAutoEdits, data = root.tlDiagramData;
    if (!AE || !data) { if (out) out.textContent = '图面数据不可用'; return; }
    if (AE.geometryKey(data) !== advice.geometryKey) { if (out) out.textContent = '管网已变化，请重新反推'; return; }
    try {
      if (JSON.stringify(root.computeThreeLevel().zoneAreas) !== advice.areasKey) {
        if (out) out.textContent = '分区面积已变化，请重新反推'; return;
      }
    } catch (eCk) { }
    function tierOf(pid) { return pid === 'front' ? 'front' : (pid.indexOf('main-') === 0 ? 'main' : 'branch'); }
    var changes = [];
    advice.pids.forEach(function (pid) {
      var tier = tierOf(pid), to = Number(combo[tier]);
      var from = Number(advice.baseCalibers[pid] || advice.design[tier] || 0);
      if (to > 0 && to !== from) changes.push({ pid: pid, tier: tier, from: from, to: to });
    });
    var trunkChange = changes.filter(function (c) { return c.pid === 'front'; })[0];
    var trunkIsStored = !!(advice.frontFromMapTrunk);
    var trunkBefore = (trunkChange && trunkIsStored) ? root.tlMapTrunkLen() : null;
    if (trunkChange && trunkIsStored && (!trunkBefore || trunkBefore.plotId !== advice.trunkPlotId ||
        trunkBefore.revision !== advice.trunkRevision)) {
      if (out) out.textContent = '手绘总管已变化，请重新反推后再应用'; return;
    }
    var manualFrontBefore = root.tlManualCals && root.tlManualCals.front;
    var saved = {};
    changes.forEach(function (c) { if (c.pid !== 'front') saved[c.pid] = AE.caliberOf(c.pid); });
    if (trunkChange && trunkIsStored) {
      var r1 = setTrunkOd(trunkChange.to);
      if (!r1 || !r1.ok) { if (out) out.textContent = '总管写入失败：' + ((r1 && r1.error) || '存储不可用'); return; }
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
    } finally { AE.endBatch(); }
    try { if (typeof root.tlBuildPipeOverride === 'function') root.tlBuildPipeOverride(); } catch (eB) { }
    var verify = applied && advice.groups.every(function (group) {
      var x = root.tlMapGroupHydraulicsOf(group, { groups: advice.groups });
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
        return isFinite(v) && v <= 2.001;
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
        setTrunkOd(trunkBefore.dnById, true);
        root.tlManualCals.front = manualFrontBefore;
      } else if (trunkChange) {
        root.tlManualCals.front = manualFrontBefore;
      }
      try { if (typeof root.tlBuildPipeOverride === 'function') root.tlBuildPipeOverride(); } catch (eB2) { }
      if (out) out.textContent = '应用后校验未通过（流速超限），已全量回滚';
      return;
    }
    try { if (typeof root.tlPumpUpdateRun === 'function') root.tlPumpUpdateRun(); } catch (eP) { }
    if (out) {
      out.textContent = changes.length
        ? '已应用 Ø' + combo.front + '/' + combo.main + '/' + combo.branch + '，扬程按新口径重算'
        : '口径与当前一致，已按当前口径重算校核';
    }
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
        probeOut.textContent = '请先在规划页划出分区并生成施工图（无轮灌组可算）'; return;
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
          lines.push('当前口径不在本次档位内（或违反 支≤主≤总）');
        }
        probeOut.textContent = lines.join('\n');
        renderDetail(result);
        if (probeApply) probeApply.disabled = !st.chosen;
      }, 0);
    });
    if (probeApply && !probeApply.__ppProbeBound) {
      probeApply.__ppProbeBound = true;
      probeApply.addEventListener('click', function () { applyCombo(st.chosen, probeOut); });
    }
    /* 明细表行「用」：事件委托（表每次整块重建）。 */
    var box = $('mapOdDetailBox');
    if (box && !box.__ppBound) {
      box.__ppBound = true;
      box.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-od-apply]') : null;
        if (!btn) return;
        var parts = String(btn.getAttribute('data-od-apply') || '').split('/').map(Number);
        if (parts.length !== 3 || !isFinite(parts[0]) || !isFinite(parts[1]) || !isFinite(parts[2])) return;
        applyCombo({ front: parts[0], main: parts[1], branch: parts[2] }, probeOut);
      });
    }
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
        output.textContent = '请先在规划页划出分区并生成施工图'; return;
      }
      output.textContent = '正在按当前管网反推…';
      setTimeout(function () {
        try { advice = root.tlHeadCapAdvice(Number(input.value), groups); }
        catch (e) { advice = { ok: false, reason: '计算失败' }; }
        if (!advice || !isFinite(advice.before)) { output.textContent = (advice && advice.reason) || '缺少有效路径'; return; }
        var changes = advice.changes || [];
        output.textContent = '最大扬程 ' + advice.before.toFixed(2) + ' → ' + advice.after.toFixed(2) + ' m；' +
          (changes.length ? changes.map(function (c) {
            var name = c.pid === 'front' ? '手绘总管' : c.pid.indexOf('main-') === 0 ? '主管' + (Number(c.pid.slice(5)) + 1) : '支管' + (Number(c.pid.slice(7)) + 1);
            return name + ' Ø' + c.from + '→Ø' + c.to;
          }).join('、') : '无须改径') +
          (changes.length && isFinite(advice.extraCost) && Math.abs(advice.extraCost) >= 0.5
            ? '；估算' + (advice.extraCost < 0 ? '节省' : '增加') + '管材费约 ' + Math.abs(advice.extraCost).toFixed(0) + ' 元' : '') +
          (advice.ok ? '' : '。' + advice.reason);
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

  function boot() {
    if (!$('ppTrunkPanelHost')) return;
    syncPanel();
    setupProbe();
    setupHeadCap();
    if (!st.poll) st.poll = setInterval(function () { syncPanel(); }, 2000);
  }
  /* [v1252 实测坑] 绑定不能等 DOMContentLoaded：online-map.js 在**脚本求值期**就调
     RyMapFlowDemo.init → refresh → setupEcon/setupHeadCap，比 DOMContentLoaded 早。
     pp 脚本在 map-flow-demo/online-map 之前加载，且 #ryCadGrpTrunk 是静态 DOM
     （在脚本标签之前），所以求值期直接绑定即可先占守卫（__econBound 等），
     地图页同名绑定见到标记自动空跑。boot 系列只负责面板挂载与轮询兜底。 */
  setupProbe();
  setupHeadCap();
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
        demoSkip: !!($('mapOdProbeRun') && $('mapOdProbeRun').__econBound)
      };
    },
    refreshNow: function () { st.lastSig = ''; syncPanel(); }
  };
})(typeof window !== 'undefined' ? window : this);
