
// ===== 地块库：保存/召回多个实际地块（localStorage 数组，不覆盖） =====
(function(){
  window.currentPlotId=null;
  var groupSelection=Object.create(null);
  function readLibState(){
    var store=window.RyPlotLibraryStore;
    return store?store.read():{ok:false,error:'plot-library-store-unavailable'};
  }
  function loadLib(){ var state=readLibState(); return state.ok?state.plots:[]; }
  function publishCurrentMountainPlan(plot){
    window.__runyeCurrentMountainPlan=plot&&plot.mountainPlan||null;
    try{if(window.RyTerrainUI&&typeof window.RyTerrainUI.loadMountainPlan==='function')window.RyTerrainUI.loadMountainPlan(window.__runyeCurrentMountainPlan,plot&&plot.id||null);}catch(e){console.warn('[mountain] terrain draft restore failed',e);}
  }
  window.runyePublishCurrentMountainPlanForCurrentPlot=function(){
    var id=window.currentPlotId==null||window.currentPlotId===''?null:String(window.currentPlotId);
    if(!id){publishCurrentMountainPlan(null);return true;}
    var state=readLibState();
    if(!state.ok||!Array.isArray(state.plots))return false;
    var matches=state.plots.filter(function(plot){return plot&&String(plot.id)===id;});
    if(matches.length!==1)return false;
    publishCurrentMountainPlan(matches[0]);
    return true;
  };
  function saveLib(a,state){
    var store=window.RyPlotLibraryStore;
    return store&&state?store.replace(a,state.revision):{ok:false,error:'plot-library-store-unavailable'};
  }
  function mountainBoundaryMatches(plan,poly,crs){
    var assembly=window.RyMountainPlanAssembly;
    return !!(assembly&&typeof assembly.matchesSiteBoundary==='function'&&assembly.matchesSiteBoundary(plan,poly,crs));
  }
  function mountainPlanMatchesPlot(plan,plot){
    if(!plan||!plot||!Array.isArray(plot.poly))return false;
    var assembly=window.RyMountainPlanAssembly;
    if(plan.frame&&plan.frame.engineeringEligible===true){
      var crs=plot.sourceCrs||plot.crs||plot._cs||null;
      return !!crs&&mountainBoundaryMatches(plan,plot.poly,crs);
    }
    return !!(assembly&&typeof assembly.matchesUncalibratedSiteBoundary==='function'&&
      assembly.matchesUncalibratedSiteBoundary(plan,plot.poly));
  }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function fmtDate(ts){ var d=new Date(ts); if(isNaN(d)) return ''; var p=function(n){return (n<10?'0':'')+n;}; return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes()); }
  function srcLabel(s){ return s==='map'?'地图测量':(s==='area'?'图片测量':'手动'); }
  // 统一提示：优先用页内 toast(#atToast)，页面没有该容器/调用异常时兜底到原生 alert。
  // 加 try 是为了「提示失败不能中断后续流程」—— 例如 setCurrent 里提示之后还要跳转二级管路制图区。
  function toast(m){ try{ if(typeof atShowToast==='function'){ atShowToast(m); return; } }catch(e){} alert(m); }

  function hasSavedPlotDesign(id){
    try{
      var raw=localStorage.getItem('runye_plot_design_v1:'+encodeURIComponent(String(id)));
      if(!raw)return false;
      var saved=JSON.parse(raw),d=saved&&saved.design;
      return !!(d&&Array.isArray(d.polyPts)&&d.polyPts.length>=3);
    }catch(e){return false;}
  }
  function renderPlotWorkflow(arr){
    var list=document.getElementById('ppPlotWorkflowList');
    var groupBtn=document.getElementById('ppCreatePlotGroup');
    var status=document.getElementById('ppPlotWorkflowStatus');
    if(!list)return;
    var available=(arr||[]).filter(function(p){return p&&!p.mergedInto&&!p.merged&&!p.grouped;});
    Object.keys(groupSelection).forEach(function(id){
      if(!available.some(function(p){return String(p.id)===id;}))delete groupSelection[id];
    });
    list.innerHTML='';
    if(!available.length){
      list.innerHTML='<div class="pp-plot-workflow-empty">在线地图传递的地块会列在这里</div>';
    }else available.forEach(function(p){
      var row=document.createElement('div');
      row.className='pp-plot-workflow-row'+(String(p.id)===String(window.currentPlotId)?' is-current':'');
      var hasBoundary=Array.isArray(p.polyLatLng)&&p.polyLatLng.length>=3;
      var hasPlan=hasSavedPlotDesign(p.id);
      var canGroup=hasBoundary&&hasPlan;
      var plan=hasPlan?'已保存规划':'尚未保存规划';
      row.innerHTML='<label class="pp-plot-workflow-check"><input type="checkbox" data-group-id="'+esc(p.id)+'"'+(groupSelection[String(p.id)]?' checked':'')+(canGroup?'':' disabled')+' aria-label="选择'+esc(p.name||'地块')+'加入组"></label>'+
        '<div class="pp-plot-workflow-main"><div class="pp-plot-workflow-name">'+esc(p.name||'未命名地块')+'</div><div class="pp-plot-workflow-meta">'+(Number(p.mu)||0).toFixed(2)+' 亩 · '+plan+(!hasBoundary?' · 缺少地图边界':(!hasPlan?' · 完成单块规划后可成组':''))+'</div></div>'+
        '<button type="button" class="pp-plot-workflow-edit" data-edit-id="'+esc(p.id)+'">编辑</button>';
      var check=row.querySelector('[data-group-id]');
      if(check)check.addEventListener('change',function(){groupSelection[String(p.id)]=!!check.checked;renderPlotWorkflow(arr);});
      var edit=row.querySelector('[data-edit-id]');
      if(edit)edit.addEventListener('click',function(){setCurrent(p.id);});
      list.appendChild(row);
    });
    var selected=Object.keys(groupSelection).filter(function(id){return groupSelection[id];});
    if(groupBtn)groupBtn.disabled=selected.length<2;
    if(status)status.textContent=selected.length?'已勾选 '+selected.length+' 块；成组后将进入多地块规划。':'请先完成并保存各地块的分区与单块管路规划，再勾选至少两块成组。未保存规划或缺少边界的地块暂不能加入组。';
  }
  var groupBtn=document.getElementById('ppCreatePlotGroup');
  if(groupBtn)groupBtn.addEventListener('click',function(){
    var ids=Object.keys(groupSelection).filter(function(id){return groupSelection[id];});
    if(ids.length<2){toast('请至少勾选 2 个地块后成组');return;}
    try{
      if(window.currentPlotId){
        if(typeof window.runyeSaveCurrentPlotBeforeSwitch!=='function')throw new Error('当前地块安全保存接口未加载');
        if(window.runyeSaveCurrentPlotBeforeSwitch()!==true)throw new Error('当前地块快照未确认写入');
      }
    }
    catch(eSave){
      /* [v820] 存储满不阻断：二级管网留档已先行写入，成组可以继续，只提示。 */
      if(eSave && eSave.storageFull){ toast(window.__ryLastSaveFullMessage||'本机存储空间已满：当前地块完整方案未保存（二级管网已留档）。建议清理旧档案后重试。'); }
      else { toast('当前地块方案未能保存，暂不成组：'+(eSave&&eSave.message?eSave.message:'本地存储失败')); return; }
    }
    var api=window.RunyeMapEnhance&&window.RunyeMapEnhance.merge;
    if(!api||typeof api.groupFromLibrary!=='function'){toast('成组功能暂不可用，请刷新页面后重试');return;}
    var result=api.groupFromLibrary(ids,{});
    if(!result||!result.ok){toast(result&&result.reason?result.reason:'成组失败，地块库未更改');return;}
    groupSelection=Object.create(null);
    renderLib();
    setCurrent(result.merged.id);
  });

  function renderLib(){
    // 列表渲染只读展示：损坏存档时显示空列表，不得阻断页面启动；写入入口仍严格拒绝。
    var arr=loadLib();
    var list=document.getElementById('plotLibList');
    var sum=document.getElementById('plotLibSummary');
    var cnt=document.getElementById('plotLibCount');
    if(cnt) cnt.textContent=arr.length;
    if(sum){ if(!arr.length) sum.textContent='还没有保存的地块'; else { var t=arr.reduce(function(a,p){return a+(p.mu||0);},0); sum.innerHTML='已保存 <b>'+arr.length+'</b> 个 · 合计 <b>'+t.toFixed(2)+'</b> 亩'; } }
    renderPlotWorkflow(arr);
    if(!list) return;
    list.innerHTML='';
    arr.forEach(function(p){
      var item=document.createElement('div');
      item.className='at-lib-item'+(p.id===window.currentPlotId?' current':'');
      item.innerHTML='<div class="pli-main"><div class="pli-name">'+esc(p.name)+'</div><div class="pli-meta">'+((p.mu!=null)?p.mu.toFixed(2):'0')+' 亩 · '+srcLabel(p.source)+' · '+fmtDate(p.ts)+'</div></div><div class="pli-actions"><button class="at-btn-action pli-btn" data-act="current">设为当前</button><button class="at-btn-action pli-btn" data-act="rename">重命名</button><button class="at-btn-action danger pli-btn" data-act="del">删除</button></div>';
      item.querySelector('[data-act="current"]').addEventListener('click',function(){ setCurrent(p.id); });
      item.querySelector('[data-act="rename"]').addEventListener('click',function(){ renamePlot(p.id); });
      item.querySelector('[data-act="del"]').addEventListener('click',function(){ delPlot(p.id); });
      list.appendChild(item);
    });
  }
  window.runyeRenderPlotLib=renderLib;   /* v161：供方案/地块恢复后刷新「当前地块」高亮 */
  // 地图实测回传消费后调用：把当前 window.measuredPolygon 作为地块落库(runye_plot_library)，
  // 使「在线地图绘制」链能持久化。plotId 稳定以支持去重（重复回传同一地块只更新不新增）。
  // [2026-10-12 数字农业剥离] 原先这里还往对端模块的地块中心回写一份，
  //   该耦合已按用户决定整体切除 —— 对端页面仍在站上，但与灌溉工具零数据往来。
  window.runyePersistMeasuredPlot=function(opts){
    opts=opts||{};
    var area=window.measuredArea||0;
    if(area<=0) return null;
    var state=readLibState();
    if(!state.ok) throw new Error('地块库读取失败，未保存地块：'+state.error);
    var arr=state.plots;
    var id=opts.plotId || ('pm'+Date.now());
    if(opts.preserveSource){
      var matches=arr.filter(function(x){return x&&String(x.id)===String(id);});
      if(matches.length!==1) throw new Error('地块库编号重复或地块已删除，无法安全设为当前');
      if(opts.mountainPlan){
        var sourcePlan=opts.mountainPlan, sourceContract=window.RyMountainPlanContract;
        if(!sourceContract||!sourceContract.validate(sourcePlan).ok)throw new Error('山地方案契约校验失败');
        if(String(sourcePlan.plotId)!==String(id))throw new Error('山地方案地块身份不匹配');
        if(!mountainBoundaryMatches(sourcePlan,matches[0].poly,matches[0].sourceCrs||matches[0].crs||matches[0]._cs))throw new Error('山地方案园区边界或坐标系与已保存地块不一致');
        var oldPlan=matches[0].mountainPlan;
        if(oldPlan&&(String(oldPlan.projectId)!==String(sourcePlan.projectId)||Number(sourcePlan.revision)<Number(oldPlan.revision)||
            (Number(sourcePlan.revision)===Number(oldPlan.revision)&&JSON.stringify(oldPlan)!==JSON.stringify(sourcePlan))))
          throw new Error('山地方案修订冲突，请先载入地块库中的最新方案');
        matches[0].mountainPlan=JSON.parse(JSON.stringify(sourcePlan));
        var sourceSaved=saveLib(arr,state);
        if(!sourceSaved.ok)throw new Error('山地方案保存失败：'+sourceSaved.error);
      }
      window.currentPlotId=id; renderLib();
      publishCurrentMountainPlan(matches[0]);
      if(typeof window.ppSetState==='function') window.ppSetState({});
      else if(window.measuredPolygon && window.measuredPolygon.length>=3 && typeof window.ppLoadPolygon==='function') window.ppLoadPolygon();
      if(typeof window.ppRestorePlotDesign==='function') window.ppRestorePlotDesign(id);
      if(typeof window.runyeRestoreGroupDesign==='function') window.runyeRestoreGroupDesign(id);
      if(typeof window.ppGenerateDiagram==='function') window.ppGenerateDiagram({scroll:false});
      if(typeof window.runyeSetCurrentPlot==='function') window.runyeSetCurrentPlot(id);
      return matches[0];
    }
    var matches=arr.map(function(x,i){return x&&String(x.id)===String(id)?i:-1;}).filter(function(i){return i>=0;});
    if(matches.length>1) throw new Error('地块库中存在重复编号，无法安全更新');
    var existingIndex=matches.length?matches[0]:-1;
    var exist=existingIndex>=0?arr[existingIndex]:null;
    var name=opts.name || (exist&&exist.name) || ('地块 '+(arr.length+1));
    var incomingMountain=opts.mountainPlan||null;
    if(incomingMountain){
      var planContract=window.RyMountainPlanContract;
      if(!planContract||!planContract.validate(incomingMountain).ok)throw new Error('山地方案契约校验失败');
      if(String(incomingMountain.plotId)!==String(id))throw new Error('山地方案地块身份不匹配');
      if(exist&&exist.mountainPlan&&(String(exist.mountainPlan.projectId)!==String(incomingMountain.projectId)||
          Number(incomingMountain.revision)<Number(exist.mountainPlan.revision)||
          (Number(incomingMountain.revision)===Number(exist.mountainPlan.revision)&&JSON.stringify(exist.mountainPlan)!==JSON.stringify(incomingMountain))))
        throw new Error('山地方案修订冲突，请先载入地块库中的最新方案');
    }
    var plot={ id:id, name:name, mu:Math.round(area/666.67*100)/100, sqm:Math.round(area*100)/100,
      poly:(window.measuredPolygon||[]).map(function(pt){return {x:Math.round((pt.x||0)*100)/100,y:Math.round((pt.y||0)*100)/100};}),
      source:'map', sourceCrs:opts.sourceCrs||(exist&&(exist.sourceCrs||exist.crs||exist._cs))||null,
      ts:Date.now(), note:(exist&&exist.note)||'' };
    if(incomingMountain){
      if(!mountainBoundaryMatches(incomingMountain,plot.poly,plot.sourceCrs))throw new Error('山地方案园区边界或坐标系与本次地块不一致');
      plot.mountainPlan=JSON.parse(JSON.stringify(incomingMountain));
    }
    else if(exist&&exist.mountainPlan){
      if(!mountainBoundaryMatches(exist.mountainPlan,plot.poly,plot.sourceCrs))throw new Error('地块边界或坐标系已变化；为避免沿用失效山地方案，请先重新校准方案或明确清除旧方案');
      plot.mountainPlan=JSON.parse(JSON.stringify(exist.mountainPlan));
    }
    /* 地块边界/面积更新只维护 L2 几何；地图拥有的总管是独立 L3 输入，更新时必须保留。 */
    if(exist&&exist.trunk)plot.trunk=JSON.parse(JSON.stringify(exist.trunk));
    /* [map-enhance 补全 2026-09-28] 回传落库时补 polyLatLng + geo，否则地图页叠加地块
       框线因缺经纬度被 runye-map-enhance.js 跳过。基准 __runyeGeoBase 来自地图页画框
       的 GCJ-02 经纬度，反投结果与地图页 btnSavePlot 存的 polyLatLng 同坐标系。 */
    try{
      var base=window.__runyeGeoBase;
      /* [v217] measuredPolygon 自 v217 起是**垂直镜像后**的图面坐标
         （y = −(lat−refLat)·mlat，见 applyMapMeasuredArea），故反算经纬度必须取反号：
         lat = refLat − y/mlat。仍写成 `+` 会把地块南北整个翻过去 ⇒ 在线地图叠加的框线跟着翻。
         ★ 刻意**不改数据来源**（仍用 measuredPolygon）：改成读 __runyeMapFramePoly 会让
           polyLatLng 不再随旋转/镜像变化 ⇒ 既有闸门 R2「旋转后框线与基线一致」退化成恒绿
           （实测 J2 注入不再命中），属于把判据改废。这里的取舍：保住闸门有效性。
         （base 存在 ⟺ 来源是地图回传 ⟺ measuredPolygon 已镜像，故减号在此分支恒正确。） */
      if(base && isFinite(base.refLat) && isFinite(base.refLng) && window.measuredPolygon && window.measuredPolygon.length>=3){
        var R=6378137, mlat=R*Math.PI/180, cosLat=Math.cos(base.refLat*Math.PI/180);
        var pll=window.measuredPolygon.map(function(pt){
          return [ +(base.refLat - pt.y/mlat).toFixed(7), +(base.refLng + pt.x/(mlat*cosLat)).toFixed(7) ];
        });
        plot.polyLatLng = pll;
        var sl=0,sn=0; pll.forEach(function(q){ sl+=q[0]; sn+=q[1]; });
        plot.center = { lat:+(sl/pll.length).toFixed(6), lng:+(sn/pll.length).toFixed(6) };
        plot.geo = { refLat:+base.refLat.toFixed(6), refLng:+base.refLng.toFixed(6), proj:'mercatorLocal' };
      }
    }catch(ePll){}
    /* [v191] 成组地块：把各子地块环一并落库（本地米 poly + 经纬度 polyLatLng）。
       否则「设为当前 / 刷新」后只剩凸包外框，块间空隙被吞、看起来像合并。 */
    try{
      var subs=window.__runyeSubPlots;
      if(subs && subs.length){
        plot.merged=true; plot.grouped=true;
        plot.subPlots=subs.map(function(s){
          return { id:s.id, name:s.name, mu:s.mu, sqm:s.sqm,
                   poly:(s.poly||[]).map(function(q){return{x:Math.round((q.x||0)*100)/100,y:Math.round((q.y||0)*100)/100};}),
                   polyLatLng:s.polyLatLng||null };
        });
      }
    }catch(eSub){}
    if(exist){ arr[existingIndex]=plot; }
    else { arr.push(plot); }
    var saved=saveLib(arr,state);
    if(!saved.ok) throw new Error('地块库写入失败：'+saved.error);
    window.currentPlotId=id; renderLib();
    publishCurrentMountainPlan(plot);
    // 同步本页「管线绘图区」（管道规划）
    try{
      if(typeof window.ppSetState==='function') window.ppSetState({});
      else if(window.measuredPolygon && window.measuredPolygon.length>=3 && typeof window.ppLoadPolygon==='function') window.ppLoadPolygon();
    }catch(e){}
    try{ if(typeof window.ppRestorePlotDesign==='function') window.ppRestorePlotDesign(id); }catch(e){}
    try{ if(typeof window.runyeRestoreGroupDesign==='function') window.runyeRestoreGroupDesign(id); }catch(e){}
    try{ if(typeof window.ppGenerateDiagram==='function') window.ppGenerateDiagram({scroll:false}); }catch(e){}
    /* v161：回传落库后该地块即为当前地块 → 记锚点 + 静默留存，供切页返回恢复 */
    try{ if(typeof window.runyeSetCurrentPlot==='function') window.runyeSetCurrentPlot(id); }catch(e){}
    return plot;
  };

  /* 山地规划按 plotId 单独写入地块库；revision 精确 CAS，失败时调用方保留编辑草稿。 */
  window.runyePersistMountainPlan=function(plan,expectedRevision){
    var contract=window.RyMountainPlanContract;
    if(!contract||!contract.validate(plan).ok)return {ok:false,error:'invalid-mountain-plan'};
    var snapshot=readLibState();
    if(!snapshot.ok)return {ok:false,error:'plot-library-read-failed:'+snapshot.error};
    var arr=snapshot.plots, matches=[];
    arr.forEach(function(p,i){if(p&&String(p.id)===String(plan.plotId))matches.push(i);});
    if(matches.length!==1)return {ok:false,error:matches.length?'duplicate-plot-id':'plot-not-found'};
    var at=matches[0], plot=arr[at], current=plot.mountainPlan||null;
    if(!mountainPlanMatchesPlot(plan,plot))return {ok:false,error:'site-boundary-or-crs-mismatch'};
    var actual=current&&Number.isSafeInteger(current.revision)?current.revision:0;
    if(actual!==Number(expectedRevision))return {ok:false,error:'revision-conflict',expected:Number(expectedRevision),actual:actual};
    if(Number(plan.revision)!==actual+1)return {ok:false,error:'invalid-next-revision',expected:actual+1,actual:plan.revision};
    if(current&&String(current.projectId)!==String(plan.projectId))return {ok:false,error:'project-id-conflict'};
    var next=arr.slice();
    next[at]=Object.assign({},plot,{mountainPlan:JSON.parse(JSON.stringify(plan))});
    var saved=saveLib(next,snapshot);
    if(!saved.ok)return {ok:false,error:saved.error||'plot-library-write-failed'};
    if(String(window.currentPlotId)===String(plan.plotId))window.__runyeCurrentMountainPlan=JSON.parse(JSON.stringify(plan));
    return {ok:true,revision:plan.revision,plotId:plan.plotId,projectId:plan.projectId};
  };

  /* ---------- [v219 2026-10-04 用户要求] 地块库「设为当前」也要自动垂直镜像 ----------
   * 用户原话：「存入地块库的地块 点击设为当前之后，地块也要自动垂直镜像。」
   * 背景：v217 只管了「在线地图回传」那一条入口（applyMapMeasuredArea）。地块库里存的 .poly
   *       （本地米）对**地图来源**的地块而言可能是**两种口径之一**：
   *         · v217 之前落库 / 地图页自行落库（btnSavePlot）⇒ 仍是「地图口径」（北 = +y，图面上下颠倒）
   *         · v217 之后由本页落库（poly 取自 measuredPolygon）⇒ 已经是镜像后的图面口径
   *       ⇒ 若「每次设为当前都无脑翻一次」，正本页存的那些会被翻回去（负负得正）。
   *         ★ 这是本轮最容易踩的坑 —— 幂等必须**用几何判据**保证，不能靠版本号或记忆。
   * 判据：拿一个**独立于 poly 的参考 REF**（= 地图口径，来自 p.mapFramePoly 或由 polyLatLng 还原）
   *       与 poly 比一比（容差 0.5 m，覆盖台账里 poly 保留 2 位小数造成的量化误差）：
   *         poly ≈ REF      ⇒ 未镜像 ⇒ 翻一次；
   *         poly ≈ mirror(REF) ⇒ 已镜像 ⇒ 原样不动。
   *       两者都不像 ⇒ 不翻（宁可不翻，也不猜）。
   * ★ REF 若退化成 poly 自身（地块没有经纬度、只能落到 `p.poly` 兜底）⇒ 恒满足第一条 ⇒ 会误翻
   *   手画地块。所以调用方必须先判断「REF 是否独立于 poly」，退化情形一律不进本函数。
   * ★ 主环与子环必须同口径：同一个翻转决定要让 __runyeSubPlots 的每个环一起跟上，
   *   否则子地块与外框上下错位（v217 在 applyMapMeasuredArea 里就是这么配对的）。 */
  function ryOrientPlotPoly(poly, ref) {
    var NO = { pts: poly, flipped: false };
    try {
      if (!Array.isArray(poly) || poly.length < 3 || !Array.isArray(ref) || ref.length !== poly.length) return NO;
      var dSame = 0, dFlip = 0, tol = 0.5;
      for (var i = 0; i < poly.length; i++) {
        var px = +poly[i].x, py = +poly[i].y, rx = +ref[i].x, ry = +ref[i].y;
        if (!isFinite(px) || !isFinite(py) || !isFinite(rx) || !isFinite(ry)) return NO;
        dSame = Math.max(dSame, Math.abs(px - rx), Math.abs(py - ry));
        dFlip = Math.max(dFlip, Math.abs(px - rx), Math.abs(py + ry));
      }
      if (dFlip <= tol && dFlip < dSame) return NO;                                   /* 已是图面口径 */
      if (dSame <= tol) return { pts: poly.map(function (q) { return { x: +q.x, y: -(+q.y) }; }), flipped: true };
      return NO;
    } catch (e) { return NO; }
  }

  function saveCurrent(){
    var area=window.measuredArea||0;
    if(area<=0){ toast('请先测量/生成地块再保存'); return; }
    var nameInput=document.getElementById('plotNameInput');
    var state=readLibState();
    if(!state.ok){ toast('地块库读取失败，未保存：'+state.error); return; }
    var arr=state.plots;
    var name=(nameInput&&nameInput.value||'').trim();
    if(!name) name='地块 '+(arr.length+1);
    var id='p'+Date.now()+Math.floor(Math.random()*1000);
    var plot={ id:id, name:name, mu:Math.round(area/666.67*100)/100, sqm:Math.round(area*100)/100, poly:(window.measuredPolygon||[]).map(function(pt){return {x:Math.round((pt.x||0)*100)/100,y:Math.round((pt.y||0)*100)/100};}), source:(window.measuredPolygonSource||'area'), ts:Date.now(), note:'' };
    if(window.__runyeGeoBase && window.RunyeGeo){
      plot.geo=Object.assign({},window.__runyeGeoBase);
      var frame=window.__runyeMapFramePoly;
      if(Array.isArray(frame) && frame.length===plot.poly.length) plot.mapFramePoly=frame.map(function(p){return {x:p.x,y:p.y};});
      plot.polyLatLng=RunyeGeo.polyM2ll(plot.mapFramePoly || plot.poly,plot.geo);plot.crs='GCJ-02';
    }
    arr.push(plot);
    var saved=saveLib(arr,state);
    if(!saved.ok){ toast('保存失败，地块库未更改：'+saved.error); return; }
    window.currentPlotId=id;
    publishCurrentMountainPlan(plot);
    /* Saving a new library plot changes the design identity; do not leave the
       previous plot's canonical model active while the new snapshot is built. */
    window.__runyeSingleCanonicalDesign=null;
    window.__runyeSingleDrawingDesignShadow=null;
    if(nameInput) nameInput.value='';
    renderLib(); toast('已保存到地块库：'+name);
    // 同步到本页「管线绘图区」（管道规划）：即时把刚画好的边界载入管线画布
    try{ if(window.measuredPolygon && window.measuredPolygon.length>=3 && typeof window.ppLoadPolygon==='function') window.ppLoadPolygon(); }catch(e){}
    try{ if(typeof window.ppGenerateDiagram==='function') window.ppGenerateDiagram({scroll:false}); }catch(e){}
    /* v161：保存地块后该地块即为当前地块 → 记锚点 + 静默留存，供切页返回恢复 */
    try{ if(typeof window.runyeSetCurrentPlot==='function') window.runyeSetCurrentPlot(id); }catch(e){}
  }
  function setCurrent(id){
    var state=readLibState();
    if(!state.ok){ toast('地块库读取失败，无法设为当前：'+state.error); return; }
    var arr=state.plots; var matches=arr.filter(function(x){return x&&String(x.id)===String(id);});
    if(matches.length>1){ toast('地块库中存在重复编号，无法确定当前地块；请先检查重复记录'); return; }
    var p=matches[0];
    if(!p) return;
    /* Validate and, where possible, repair the incoming plot before clearing the
       outgoing plot's runtime design. A broken library entry must not strand the
       user with the old plot still selected but its L2/L3 state already erased. */
    try{
      if(p.polyLatLng && p.polyLatLng.length>=3 && window.RunyeGeo){
        if(!p.geo) p.geo=RunyeGeo.baseOfFeature(p);
        if(!Array.isArray(p.poly) || p.poly.length<3) p.poly=RunyeGeo.toCanvasPoly(p);
        if(typeof p.sqm!=='number' || !isFinite(p.sqm) || p.sqm<=0){
          p.sqm=Math.round(RunyeGeo.geodesicArea(p.polyLatLng));
          p.mu=+(p.sqm/666.67).toFixed(2);
          var repaired=saveLib(arr,state);
          if(!repaired.ok){toast('地块信息修复未保存：'+repaired.error);return;}
        }
      }
    }catch(eGeometry){toast('目标地块几何无法读取，当前设计未切换');return;}
    if(!Array.isArray(p.poly)||p.poly.length<3||p.poly.some(function(q){return !q||!isFinite(+q.x)||!isFinite(+q.y);})){
      toast('目标地块边界无效，当前设计未切换');
      return;
    }
    if(window.currentPlotId && String(window.currentPlotId)===String(id)){
      try{ if(typeof window.runyeSaveCurrentPlotBeforeSwitch==='function') window.runyeSaveCurrentPlotBeforeSwitch(); }
      catch(eSaveSame){
        /* [v820] 存储满只提示不中断：同一地块重设当前，二级管网留档已先行写入 */
        if(!(eSaveSame && eSaveSame.storageFull)){ toast('当前地块未能保存：'+(eSaveSame&&eSaveSame.message?eSaveSame.message:'本地存储失败')); return; }
        toast(window.__ryLastSaveFullMessage||'本机存储空间已满：完整方案未保存（二级管网已留档）。建议清理旧档案后重试。');
      }
      var sameSection=(p.merged||p.grouped)&&Array.isArray(p.subPlots)&&p.subPlots.length>=2?'grPipeSection':'pipePlanSection';
      publishCurrentMountainPlan(p);
      try{ if(typeof window.ryJumpToSection==='function') window.ryJumpToSection(sameSection); }catch(eSameRoute){}
      return;
    }
    if(window.currentPlotId && String(window.currentPlotId)!==String(id)){
      try{
        if(typeof window.runyeSaveCurrentPlotBeforeSwitch!=='function') throw new Error('旧地块安全保存接口未加载');
        window.runyeSaveCurrentPlotBeforeSwitch();
      }catch(eSave){
        /* [v820] 存储满只提示不中断：切地块时二级管网留档已在主快照之前写入 */
        if(!(eSave && eSave.storageFull)){ toast('当前地块未能先行保存：'+(eSave&&eSave.message?eSave.message:'本地存储失败')); return; }
        toast(window.__ryLastSaveFullMessage||'本机存储空间已满：上一地块完整方案未保存（二级管网已留档）。建议清理旧档案后重试。');
      }
    }
    /* 已保存上一块后清除全局三级临时管网与编辑器缓存；目标块只从自身 ID 档案恢复 L2。 */
    try{ if(typeof window.runyeResetPlotScopedNetworkState==='function') window.runyeResetPlotScopedNetworkState(); }
    catch(eReset){ toast('切换地块前的临时管网状态未能清理：'+(eReset&&eReset.message?eReset.message:'请重试')); return; }
    window.measuredArea=p.sqm||0;
    window.measuredPolygon=Array.isArray(p.poly)?p.poly:[];
    /* [map-enhance] 任务2（2026-09-26）：「设为当前」同步 geo 反投基准 —— 地图页存的地块带
       geo（refLat/refLng），带基准的地块在主程序生成管网后也能反投卫星图；手画地块无 geo →
       置 null，反投按既有逻辑静默跳过。 */
    window.__runyeGeoBase = (p.geo && typeof p.geo.refLat==='number' && typeof p.geo.refLng==='number' && isFinite(p.geo.refLat) && isFinite(p.geo.refLng)) ? p.geo : null;
    window.measuredPolygonSource=p.source || 'area';
    /* [map-enhance 2026-09-29] 有 geo 基准的地块：同时记录「地图口径」顶点（地块库里的 poly
       是回传当时的几何，未叠加二级页旋转/镜像），供旋转后反投还原方位。 */
    window.__runyeMapFramePoly = (window.__runyeGeoBase && Array.isArray(p.poly) && p.poly.length>=3)
      ? (p.mapFramePoly || (p.polyLatLng && window.RunyeGeo ? RunyeGeo.polyLL2m(p.polyLatLng,p.geo) : p.poly)).map(function(q){return {x:q.x,y:q.y};}) : null;
    window.currentPlotId=id;
    publishCurrentMountainPlan(p);
    /* [v219] 上面的 __runyeMapFramePoly 就是「地图口径」参考 REF。只有 REF **独立于 p.poly**
       （来自 p.mapFramePoly 或 polyLatLng 还原）时才能用几何判据定方向；退化到 p.poly 本身
       （无经纬度的手画地块）恒等于 REF ⇒ 不翻（手画的地块本来就是图面口径）。 */
    var _v219Flip = false;
    try {
      var _refInd = !!(p.mapFramePoly || (p.polyLatLng && p.polyLatLng.length >= 3 && p.geo && window.RunyeGeo));
      if (_refInd && window.__runyeMapFramePoly && Array.isArray(window.measuredPolygon) &&
          window.__runyeMapFramePoly.length === window.measuredPolygon.length) {
        var _o = ryOrientPlotPoly(window.measuredPolygon, window.__runyeMapFramePoly);
        if (_o.flipped) { window.measuredPolygon = _o.pts; _v219Flip = true; }
      }
    } catch (e219) { }
    /* 地图总管随当前地块恢复；与边界共用 geo 原点，并遵循本次 setCurrent 的镜像修正。
       [v831] 改走 RyTrunkSchema：v1 单段与 v2 多干线都能读，且下游统一只取主干
       （pickMainTrunk = main 优先，否则 trunks[0]）—— 施工图仍是一根 frontPipe，
       多干线只在地图页编辑，不在这里铺开。 */
    window.__runyeImportedTrunk=null;
    try{
      var _S=window.RyTrunkSchema, tb=p.geo;
      var _tr=_S&&_S.normalize(p.trunk);
      var _trMain=_tr&&_S.pickMainTrunk(_tr);
      if(!(p.merged||p.grouped) && _tr && _tr.coordinateSystem==='GCJ-02' && _trMain &&
         tb && isFinite(tb.refLat) && isFinite(tb.refLng)){
        var trM=6378137*Math.PI/180, trCos=Math.cos(tb.refLat*Math.PI/180);
        var trPts=_trMain.points.map(function(q){
          var rd=_S.readPoint(q);
          if(!rd)return null;
          return {x:(rd.lng-tb.refLng)*trM*trCos,y:(rd.lat-tb.refLat)*trM*(_v219Flip?1:-1)};
        });
        if(trPts.length>=2&&trPts.every(Boolean))window.__runyeImportedTrunk={plotId:String(id),revision:Number(_tr.revision)||0,trunkId:_trMain.id,points:trPts};
      }
    }catch(eTrunk){window.__runyeImportedTrunk=null;}
    /* [v191] 恢复成组地块的各子环（本地米坐标，与 measuredPolygon 同坐标系）。
       无库存子环则置 null，二级页回退画单块凸包。
       ★ [v219] 主环翻了子环必须跟着翻，否则子地块相对外框上下错位。 */
    try{
      if(p && Array.isArray(p.subPlots) && p.subPlots.length){
        var _rec=[];
        p.subPlots.forEach(function(s){
          var _sourceRing=s&&Array.isArray(s.poly)&&s.poly.length>=3?s.poly:null;
          if(!_sourceRing&&s&&Array.isArray(s.polyLatLng)&&s.polyLatLng.length>=3&&p.geo&&window.RunyeGeo){
            try{_sourceRing=RunyeGeo.polyLL2m(s.polyLatLng,p.geo);}catch(eConvert){_sourceRing=null;}
          }
          if(s && _sourceRing && _sourceRing.length>=3){
            var _ring = _sourceRing.map(function(q){return{x:+q.x,y:_v219Flip?-(+q.y):+q.y};});
            _rec.push({ id:s.id, name:s.name, mu:s.mu, sqm:s.sqm,
                        polyLatLng:s.polyLatLng||null,
                        poly:_ring });
          }
        });
        window.__runyeSubPlots=_rec.length?_rec:null;
      } else { window.__runyeSubPlots=null; }
    }catch(e){ window.__runyeSubPlots=null; }
    try{ if(typeof updatePlan==='function') updatePlan(); }catch(e){}
    try{
      if(typeof window.ppSetState==='function') window.ppSetState({});
      else if(typeof window.ppLoadPolygon==='function') window.ppLoadPolygon();
      if(typeof window.ppRestorePlotDesign==='function') window.ppRestorePlotDesign(id);
      if(typeof window.runyeRestoreGroupDesign==='function') window.runyeRestoreGroupDesign(id);
    }catch(e){}
    try{ if(typeof window.ppGenerateDiagram==='function') window.ppGenerateDiagram({scroll:false}); }catch(e){}
    renderLib();
    // 2026-09-13：按用户要求去掉「已设为当前地块」提示（该提示在页面无 toast 容器时兜底为
    // 阻塞式原生 alert，需多点一次「确定」）——点击「设为当前」后直接跳转「二级管路制图区」。
    // 落点几何复用导航的 ryJumpToSection（stickyOffset() 已含吸顶栏真实高度 43px）。
    var targetSection=(p.merged||p.grouped)&&Array.isArray(p.subPlots)&&p.subPlots.length>=2?'grPipeSection':'pipePlanSection';
    try{ if(typeof window.ryJumpToSection==='function') window.ryJumpToSection(targetSection); }catch(e){}
    /* v161：设为当前后记锚点并静默留存完整工作状态（地块 + 二级/三级划分）。
       否则整页跳到「在线地图」再切回时内存状态全丢 —— 见 ryAutoRestoreProject。 */
    try{ if(typeof window.runyeSetCurrentPlot==='function') window.runyeSetCurrentPlot(id); }catch(e){}
  }
  function renamePlot(id){
    var state=readLibState();
    if(!state.ok){ toast('地块库读取失败，未重命名：'+state.error); return; }
    var arr=state.plots, matches=arr.filter(function(x){return x&&String(x.id)===String(id);});
    if(matches.length>1){ toast('地块库中存在重复编号，无法安全重命名'); return; }
    var p=matches[0]; if(!p) return;
    var n=prompt('重命名地块', p.name); if(n==null) return; n=n.trim(); if(!n) return;
    p.name=n; var saved=saveLib(arr,state); if(!saved.ok){toast('重命名失败，地块库未更改：'+saved.error);return;} renderLib();
  }
  function delPlot(id){
    if(!confirm('确定删除该地块？此操作不可撤销。')) return;
    var state=readLibState();
    if(!state.ok){ toast('地块库读取失败，未删除：'+state.error); return; }
    var arr=state.plots, matches=arr.map(function(x,i){return x&&String(x.id)===String(id)?i:-1;}).filter(function(i){return i>=0;});
    if(matches.length>1){ toast('地块库中存在重复编号，无法安全删除'); return; }
    if(!matches.length) return;
    arr.splice(matches[0],1);
    var saved=saveLib(arr,state); if(!saved.ok){toast('删除失败，地块库未更改：'+saved.error);return;}
    if(window.currentPlotId===id){ window.currentPlotId=null; try{ if(window.runyeSetCurrentPlot) window.runyeSetCurrentPlot(null); }catch(e){} }
    renderLib();
  }
  var sb=document.getElementById('savePlotBtn');
  if(sb) sb.addEventListener('click', saveCurrent);
  renderLib();
})();
