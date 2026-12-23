/* One published design revision for both planning and map presentations. No formulas. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.RyFlowPublication = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var refreshPlanningView = null;
  function copy(x) { return x == null ? null : JSON.parse(JSON.stringify(x)); }
  function geometry(d) { return JSON.stringify([d.frontPipe, d.mainPipes, d.branchPipes, d.valves, d.poly]); }
  function edits() {
    var a = root.RyTlAutoEdits;
    var p = typeof root.ppGetState === 'function' ? root.ppGetState() : null;
    return JSON.stringify({ groups: root.tlManualGroups || null, calibers: root.tlManualCals || null,
      planning: p ? { poly: root.ppGetPolyPts ? root.ppGetPolyPts() : null, source: p.source,
        mains: p.mainPipes, branches: p.branchPipes, valves: p.valves, cuts: p.cutOverrides,
        cutSnapshot: p.cutSnapshot, angle: p.zoneAngleDeg } : null,
      pipeCalibers: a && a.calibersMap ? a.calibersMap() : null,
      lengths: a && a.lensMap ? a.lensMap() : null, moves: a && a.movesMap ? a.movesMap() : null,
      hidden: a && a.hiddenMap ? a.hiddenMap() : null, fittings: a && a.fitsList ? a.fitsList() : null });
  }
  function plot(id) {
    var s = root.RyPlotLibraryStore && root.RyPlotLibraryStore.read();
    var matches = s && s.ok ? s.plots.filter(function (p) { return p && String(p.id) === String(id); }) : [];
    return matches.length === 1 ? matches[0] : null;
  }
  function create(net, groups, results, owner) {
    if (net && net.sourcePos && (!Number.isFinite(net.sourcePos.lat) || !Number.isFinite(net.sourcePos.lng)))
      throw new Error('水源标记坐标无效');
    if (!net || !owner || String(net.plotId) !== String(owner.id) || !Array.isArray(groups) || !groups.length ||
        !Array.isArray(results) || results.length !== groups.length) throw new Error('轮灌发布数据不完整');
    if (results.some(function (r) { return !r || !Number.isFinite(r.flow) || r.flow <= 0 || !Number.isFinite(r.head); }))
      throw new Error('轮灌流量或扬程尚未算出，请补齐管路后重新生成');
    return copy({ version: 1, plotId: String(owner.id), geometrySig: net.diagramGeometrySig,
      hydraulicSignature: net.hydraulicSignature, trunk: owner.trunk || null,
      source: net.sourcePos || null, groups: groups, results: results,
      editSignature: edits(), manual: !!(root.tlManualGroups && root.tlManualGroups.length) });
  }
  /* [v1342 数据唯一性] 卡片口径 ≡ 图面有效口径 一致性断言。
     背景（2026-12-23 用户实测）：editSignature 只证「签名没变」，不证「数据没分叉」——
     整类档+逐管并存时签名一致，但演示卡口径（覆盖链）与图面标注（逐管链）可以是两套数。
     断言：发布快照 results 的支管/主管档位集合，必须包含当前有效口径覆盖层
     （root.tlEffectiveCalibers，逐管||整类档）的同前缀全部档位；违反即快照带病，fail-closed。
     纯设计档（覆盖层为空）不触发，保证零误报。 */
  function prefixVals(map, prefix) {
    /* [v1346 均衡引擎段级化] 段级键恢复参与断言：均衡引擎段级改径（写入前过
       advice.segIndex 校验 + AE segGuard，只写被路由覆盖的合法段）的档位必须
       在卡片口径汇总（pipes.mainOds 已按段级优先链汇总逐段 od）中真实生效；
       段号漂移 / 覆盖未生效 → 该档位值在 mainOds 缺失 → 断言红 → 发布被拦。
       手写垃圾段级键由写入层 segGuard 拦截，不依赖本断言。 */
    var exact = new RegExp('^' + prefix.replace(/[-]/g, '\\-') + '(\\d+)?(:\\d+)?$');
    return Object.keys(map || {}).filter(function (k) { return exact.test(k); })
      .map(function (k) { return Number(map[k]); }).filter(Number.isFinite)
      .sort(function (a, b) { return a - b; });
  }
  function cardVals(results, field) {
    var vals = [];
    (results || []).forEach(function (r) {
      var pipes = r && r.pipes;
      if (pipes && Array.isArray(pipes[field])) pipes[field].forEach(function (v) {
        var n = Number(v); if (Number.isFinite(n)) vals.push(n);
      });
    });
    return vals.sort(function (a, b) { return a - b; });
  }
  function cardCoversEff(effVals, cardArr) {
    var seen = {};
    cardArr.forEach(function (v) { seen[v] = true; });
    for (var i = 0; i < effVals.length; i++) if (!seen[effVals[i]]) return false;
    return true;
  }
  function inspect(net, owner, signature, diagram, editSignature, effectiveCalibers) {
    var p = net && net.flowPresentation;
    if (!owner || !p || p.version !== 1) return { ok: false, error: '请先在规划页完成分区与管路规划（管线图自动生成）' };
    if (net.needsReplan || String(owner.id) !== String(net.plotId) || p.plotId !== String(owner.id) ||
        p.geometrySig !== net.diagramGeometrySig || p.hydraulicSignature !== net.hydraulicSignature ||
        (signature != null && signature !== p.hydraulicSignature) ||
        (diagram && geometry(diagram) !== p.geometrySig) ||
        (editSignature != null && editSignature !== p.editSignature) ||
        JSON.stringify(p.trunk) !== JSON.stringify(owner.trunk || null))
      return { ok: false, error: '规划已修改，演示结果已过期；请用「更新管路」重排管线后重新演示' };
    if (!Array.isArray(p.groups) || !p.groups.length || !Array.isArray(p.results) || p.results.length !== p.groups.length ||
        p.results.some(function (r) { return !r || !Number.isFinite(r.flow) || !Number.isFinite(r.head); }))
      return { ok: false, error: '已发布轮灌结果不完整，请重新生成' };
    /* [v1342] 卡片口径 ≡ 图面有效口径：覆盖层每个档位必须出现在演示卡档位集合里。
       branch（branch-* → branchOds）与 main（main-* → mainOds）两条都要过。 */
    if (effectiveCalibers && Object.keys(effectiveCalibers).length) {
      var pairs = [['branch-', 'branchOds'], ['main-', 'mainOds']];
      for (var i = 0; i < pairs.length; i++) {
        var eff = prefixVals(effectiveCalibers, pairs[i][0]);
        if (eff.length && !cardCoversEff(eff, cardVals(p.results, pairs[i][1])))
          return { ok: false, error: '演示卡口径与图面标注不一致；请用「更新管路」重排管线后重新演示' };
      }
    }
    return { ok: true, presentation: copy(p), network: net };
  }
  /* [v1353 递归闭环修复] read() 计算有效口径时会经
     tlEffectiveCalibers→tlBuildPipeOverride→tlWorstPathLen→tlRoutesWorstPath→
     RyMapFlowDemo.routesAll() 反查同一份发布快照；若 routesAll 再调 read() 即无限重入
     （实测手绘主管收线 ppGetState 被调用 122,959 次、单一长任务 4.75s）。
     重入分支仍从同一 net 走完整 fail-closed 校验（签名/几何/编辑态/结果完整性），
     只省去正在计算中的 eff 覆盖断言——该断言由外层同一次 read() 完成，
     最终 ok 判定与数据链完全一致，routesAll 契约不动。 */
  var reading = 0;
  function read(id) {
    if (!id || String(id) !== String(root.currentPlotId || ''))
      return { ok: false, error: '请先在规划页打开地图所选地块，再演示同版管网' };
    var store = root.RyIrrigationDataStore, net = store && store.readNetworkLayoutForPlot(id);
    var sig = typeof root.tlHydraulicInputSignature === 'function' ? root.tlHydraulicInputSignature() : null;
    if (!sig) return { ok: false, error: '规划参数校验器未就绪' };
    if (reading > 0) return inspect(net, plot(id), sig, root.tlDiagramData, edits(), null);
    reading++;
    try {
      /* [v1342] 传当前有效口径覆盖层（唯一合成器产物）给 inspect 做一致性断言。 */
      var eff = typeof root.tlEffectiveCalibers === 'function' ? root.tlEffectiveCalibers() : null;
      return inspect(net, plot(id), sig, root.tlDiagramData, edits(), eff);
    } finally {
      reading--;
    }
  }
  function setupPlanningDemo() {
    var doc=root.document,bar=doc.getElementById('tlDemoBar');if(!bar||bar.__wired)return;
    bar.__wired=true;
    if(root.RyMapFlowDemo&&root.RyMapFlowDemo.ensureStyles)root.RyMapFlowDemo.ensureStyles();
    var timer=null,group=null,lastKey='',chips=doc.getElementById('tlDemoChips'),hint=doc.getElementById('tlDemoHint');
    /* [v1256] 面板内演示数字卡已删（用户拍板）：与简图画布左下角 #tlWsGroupInfo
       浮卡（tl-workspace buildGroupInfo，同一份 getPublishedCard html）完全重复。 */
    function sync(){var b=doc.getElementById('tlDemoPlay');if(b)b.textContent=timer?'⏸':'▶';
      chips.querySelectorAll('[data-planning-demo-group]').forEach(function(b){b.classList.toggle('selected',Number(b.dataset.planningDemoGroup)===group);});}
    function pause(){if(timer)root.clearInterval(timer);timer=null;sync();}
    function stop(){pause();group=null;root.__tlDemoGroup=null;
      if(root.ppRenderPublishedFlow)root.ppRenderPublishedFlow(null);
      if(root.RyTlWs&&root.RyTlWs.setSelGroup)root.RyTlWs.setSelGroup(null);}
    function show(g){
      var view=read(root.currentPlotId);if(!view.ok){stop();hint.textContent=view.error;return false;}
      group=g%view.presentation.groups.length;root.__tlDemoGroup=group;
      var result=root.RyMapFlowDemo.getPublishedCard(group,root.currentPlotId);
      if(!result.ok){stop();hint.textContent='当前结果不可用，请重新生成';return false;}
      root.ppRenderPublishedFlow(group);
      if(root.RyTlWs&&root.RyTlWs.setSelGroup)root.RyTlWs.setSelGroup(group);
      hint.textContent='第 '+(group+1)+' 轮灌组 · 当前规划管网结果';sync();return true;
    }
    function refresh(keepSelection){
      var view=read(root.currentPlotId),groups=[];
      if(view.ok)groups=view.presentation.groups;
      else if(root.tlResolveGroups){
        var dd=root.tlDiagramData||{};
        groups=root.tlResolveGroups(dd.zoneAreasM2||[],{zoneCount:typeof root.tlGetZoneCount==='function'?root.tlGetZoneCount():1});
      }
      var key=view.ok?JSON.stringify([root.currentPlotId,view.presentation]):JSON.stringify([root.currentPlotId,view.error,groups]);
      if(key===lastKey&&!keepSelection)return;
      var previousGroup=group,wasPlaying=!!timer;
      lastKey=key;stop();chips.innerHTML='';
      hint.textContent=view.ok?'点击播放或选择轮灌组，查看流量与扬程':view.error;
      var demo=root.RyMapFlowDemo;if(demo&&demo.demoChipsHtml)chips.innerHTML=demo.demoChipsHtml(groups.length,true);
      if(keepSelection&&view.ok&&show(previousGroup==null?0:previousGroup)){
        if(wasPlaying)timer=root.setInterval(function(){show(group+1);},1000);
        sync();
      }
    }
    refreshPlanningView=function(){refresh(true);};
    chips.addEventListener('click',function(e){
      var b=e.target.closest('button');if(!b)return;
      if(b.id==='tlDemoExit'){stop();sync();hint.textContent='演示已退出';return;}
      if(b.id==='tlDemoPlay'&&timer){pause();return;}
      /* 编辑/绘制管路后，直接从当前规划生成同一发布快照，无需用户来回切页。 */
      if(!read(root.currentPlotId).ok){
        try{
          if(typeof root.tlAutoGenerate!=='function')throw Error('规划计算模块尚未就绪');
          if(root.tlAutoGenerate({scroll:false,publishSnapshot:true,rethrowError:true})!==true)throw Error('当前管网未生成');
        }catch(err){stop();hint.textContent='暂不能演示：'+err.message;return;}
        lastKey='';refresh();
      }
      if(b.dataset.planningDemoGroup!=null){pause();show(Number(b.dataset.planningDemoGroup));return;}
      if(b.id==='tlDemoPlay'&&show(group==null?0:group)){timer=root.setInterval(function(){show(group+1);},1000);sync();}
    });
    root.addEventListener('hashchange',function(){pause();});
    /* [v1282] 地块分区填充样式切换 → 规划页演示 chips 按新色板重建：
       demoChipsHtml 实时读 window.RyPlotPalette，此处只按原组数重排并复原选中态，
       不打断演示状态（不改 lastKey，1s 轮询照常）。 */
    if(root.addEventListener){
      root.addEventListener('ry-plot-palette-change',function(){
        try{
          if(!chips)return;
          var demo=root.RyMapFlowDemo;
          if(demo&&demo.demoChipsHtml){
            var n=chips.querySelectorAll('[data-planning-demo-group]').length;
            if(n){chips.innerHTML=demo.demoChipsHtml(n,true);sync();}
          }
        }catch(ePal){}
      });
    }
    root.setInterval(refresh,1000);refresh();
  }
  if(root.document&&root.document.querySelector&&root.document.addEventListener){
    if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',setupPlanningDemo);
    else setupPlanningDemo();
  }
  return { create: create, inspect: inspect, read: read, geometry: geometry,
    refreshPlanning: function(){if(refreshPlanningView)refreshPlanningView();} };
});
