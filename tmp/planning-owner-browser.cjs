const {chromium}=require('playwright');
const fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
 const c=await b.newContext({serviceWorkers:'block',viewport:{width:1600,height:1000}});
 const errors=[];const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>{console.log('DIALOG',d.message());d.dismiss();});
 await c.route(/^https?:\/\//,r=>r.abort());
 await p.goto('file:///C:/Users/AHS/runye-irrigation/index.html?full=1#pipePlanSection',{waitUntil:'domcontentloaded',timeout:60000});
 console.log('READY',await p.evaluate(()=>({state:document.readyState,pp:typeof ppGetState,flow:typeof RyFlowPublication,demo:typeof RyMapFlowDemo})),errors);
 console.log('SEED',await p.evaluate(()=>{const q={id:'pub-test',name:'验收地块',sqm:20000,polyLatLng:[[18.2,109.5],[18.2,109.502],[18.201,109.502],[18.201,109.5]]};RyPlotLibraryStore.replace([q],null);return {ret:runyeApplyMapPayload({ryPlotRef:{id:q.id}}),poly:window.ppGetPolyPts?.(),state:window.ppGetState?.()};}));
 console.log('GENERATE',await p.evaluate(()=>{var ret=ppRunGenerateFlow();return {ret,state:ppGetState(),dd:window.tlDiagramData};}));
 await p.evaluate(()=>{window.RyAnnounce?.close?.();window.RyDrawingWorkspace?.setToolMode?.('pipeline');});
 if(await p.locator('#guideGateStart').isVisible())await p.locator('#guideGateStart').click();
 await p.waitForTimeout(700);
 await p.locator('#ppDrawMenuBtn').click();await p.locator('#ppTrunkDrawBtn').click();
 await p.waitForTimeout(200);
 const canvas=p.locator('#ppCanvas');const rect=await canvas.boundingBox();
 const pts=await p.evaluate(()=>{const ps=ppGetPolyPts();return [ppMapToCanvas(ps[0].x+10,ps[0].y-10),ppMapToCanvas(ps[0].x+10,0)];});
 const dim=await canvas.evaluate(e=>({w:e.width,h:e.height}));
 for(const q of pts)await p.mouse.click(rect.x+q.x*rect.width/dim.w,rect.y+q.y*rect.height/dim.h);
 assert(await p.locator('#ppTrunkFinish').isEnabled(),'two real canvas clicks enable finish');
 await p.locator('#ppTrunkFinish').click();
 const saved=await p.evaluate(()=>RyPlotLibraryStore.read().plots[0].trunk);
 assert(saved?.trunks?.[0]?.points?.length>=2,'real trunk drawing persisted');
 console.log('TRUNK-MOUSE PASS',JSON.stringify(saved));
 await p.locator('[data-planning-demo-group="0"]').waitFor({state:'visible'});
 assert.equal(await p.locator('[data-planning-demo-group]').count(),4,'未发布成功时也显示当前4个轮灌圆点');
 console.log('UNPUBLISHED-DOTS PASS');
 console.log('PUBLISH',JSON.stringify(await p.evaluate(()=>{
   const pre=ppGetState(),s=ppGetState(),v=s.valves;
   s.mainPipes=[[{x:10,y:0},{x:211,y:5}]];s.pipeIds.main=['audit-main'];s.manualMeta={'audit-main':{anchors:[null,null],stale:false,zoneAngleDeg:0}};s.source=null;
   ppSetState(s); console.log(ryCommitSinglePlotL2Snapshot(pre,ppGetState()));tlAutoGenerate({scroll:false});
   RyTlNodes.addAt('main-0',0);
   try{const ret=tlAutoGenerate({scroll:false,publishToMap:true,rethrowError:true});return {ret,view:RyFlowPublication.read(currentPlotId),sync:tlSyncGeneratedMapSnapshot()};}
   catch(e){return {error:e.message,nodes:RyTlNodes.list(),mains:tlDiagramData.mainPipes};}
 })));
 assert(await p.evaluate(()=>RyFlowPublication.read(currentPlotId).ok&&RyFlowPublication.read(currentPlotId).presentation.source===null),'无水源标记正常发布且不伪造水源');
 await p.locator('[data-planning-demo-group="0"]').waitFor({state:'visible'});
 await p.locator('#tlDemoPlay').click();
 await p.locator('#tlDemoPlay').click();
 console.log('PLAY-STATE',await p.evaluate(()=>({capture:window.auditCapture,hint:document.getElementById('tlDemoHint').textContent,parents:(()=>{let a=[],e=document.getElementById('tlWsGroupInfo');for(;e;e=e.parentElement)a.push([e.id,getComputedStyle(e).display,e.hidden]);return a;})(),areas:tlDiagramData.zoneAreasM2,cols:tlDiagramData.zones?.cols,rows:tlDiagramData.zones?.rows,area:measuredArea,group:__tlDemoGroup,view:RyFlowPublication.read(currentPlotId).ok})));assert(await p.locator('#tlWsGroupInfo').isVisible(),'planning card visible from real play button');
 const planningCards=[];
 for(let g=0;g<4;g++){
   await p.locator('[data-planning-demo-group="'+g+'"]').click();
   const result=await p.evaluate(g=>({same:document.getElementById('tlWsGroupInfo').innerHTML===RyMapFlowDemo.getPublishedCard(g,currentPlotId).html,highlight:document.querySelectorAll('[data-planning-active-zone]').length,paths:document.querySelectorAll('#ppPublishedFlow polyline').length}),g);
   assert(result.same&&result.paths>0&&result.highlight===1,'planning visible group controls drive card and flow');planningCards.push(result);
 }
 const skin=await p.locator('[data-planning-demo-group="0"]').evaluate(e=>{const s=getComputedStyle(e);return {w:s.width,h:s.height,r:s.borderRadius,text:e.textContent};});assert.equal(skin.w,skin.h);assert.equal(skin.r,'50%');assert.equal(skin.text,'1');console.log('PLANNING-CONTROLS PASS',JSON.stringify({planningCards,skin}));
 await p.locator('#tlDemoExit').click();assert(await p.locator('#tlWsGroupInfo').isHidden(),'exit hides card');
 await p.evaluate(()=>{document.getElementById('fld_lift').value='6';});
 await p.locator('#tlDemoPlay').click();
 assert(await p.evaluate(()=>RyFlowPublication.read(currentPlotId).ok),'play rebuilds obsolete publication');
 await p.waitForFunction(()=>window.__tlDemoGroup===1,{},{timeout:6000});
 assert(await p.evaluate(()=>window.__tlDemoGroup===1),'play timer actually advances group');
 await p.locator('#tlDemoPlay').click();
 console.log('AUTO-REGENERATE-PLAY PASS');
 await p.locator('#tlDemoExit').click();
 await p.evaluate(()=>{window.tlManualGroups=[[0,1],[2,3]];const cap=RyMapPartition.capture;RyMapPartition.capture=function(...a){window.auditCapture={areas:tlDiagramData.zoneAreasM2,zones:tlDiagramData.zones,plot:RyPlotLibraryStore.read().plots[0].sqm};return cap(...a);};});
 await p.locator('#tlDemoPlay').click();await p.locator('#tlDemoPlay').click();
 console.log('MULTI-STATE',await p.evaluate(()=>({capture:window.auditCapture,hint:document.getElementById('tlDemoHint').textContent,areas:tlDiagramData.zoneAreasM2,cols:tlDiagramData.zones?.cols,rows:tlDiagramData.zones?.rows,area:measuredArea,group:__tlDemoGroup,view:RyFlowPublication.read(currentPlotId).ok})));assert.equal(await p.locator('[data-planning-active-zone]').count(),2,'联合轮灌同时高亮两个分区');
 assert.equal(await p.locator('#tlWsGroupInfo').count(),1,'反复生成只保留一张卡片');
 await p.locator('#tlDemoExit').click();
 assert.equal(await p.locator('[data-planning-active-zone]').count(),0,'退出清除高亮');
 console.log('MULTI-ZONE-HIGHLIGHT PASS');
 const pure=await p.evaluate(()=>{const before=tlMapTrunkLen();const host=window.RyMapHost;window.RyMapHost=undefined;const routes=RyMapFlowDemo.routesAll(),after=tlMapTrunkLen();window.RyMapHost=host;return {before:before&&before.len,after:after&&after.len,routes:routes&&routes.total};});assert(pure.before>0);assert.equal(pure.before,pure.after);assert.equal(pure.routes,4);console.log('NO-MAP-DEPENDENCY PASS',pure);
 await p.evaluate(()=>{location.hash='onlineMapSection';RyMapHost.refresh();});
 assert(await p.locator('#mapDemoBar').isHidden(),'map has no demo controls');
 await p.evaluate(()=>{location.hash='pipePlanSection';});
 await p.locator('#tlDemoPlay').click();assert(await p.locator('#tlWsGroupInfo').isVisible());await p.locator('#tlDemoPlay').click();console.log('PLANNING-ONLY PASS');
 fs.writeFileSync('tmp/planning-owner-errors.json',JSON.stringify(errors));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
