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
 await p.locator('#ppTrunkDrawBtn').click();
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
 assert(await p.locator('#tlDemoCard').isVisible(),'planning card visible from real play button');
 const planningCards=[];
 for(let g=0;g<4;g++){
   await p.locator('[data-planning-demo-group="'+g+'"]').click();
   const result=await p.evaluate(g=>({same:document.getElementById('tlDemoCard').innerHTML===RyMapFlowDemo.getPublishedCard(g,currentPlotId).html,paths:document.querySelectorAll('#ppPublishedFlow polyline').length}),g);
   assert(result.same&&result.paths>0,'planning visible group controls drive card and flow');planningCards.push(result);
 }
 const skin=await p.locator('[data-planning-demo-group="0"]').evaluate(e=>{const s=getComputedStyle(e);return {w:s.width,h:s.height,r:s.borderRadius,text:e.textContent};});assert.equal(skin.w,skin.h);assert.equal(skin.r,'50%');assert.equal(skin.text,'1');console.log('PLANNING-CONTROLS PASS',JSON.stringify({planningCards,skin}));
 await p.locator('#tlDemoExit').click();assert(await p.locator('#tlDemoCard').isHidden(),'exit hides card');
 await p.evaluate(()=>{document.getElementById('fld_lift').value='6';});
 await p.locator('#tlDemoPlay').click();
 assert(await p.evaluate(()=>RyFlowPublication.read(currentPlotId).ok),'play rebuilds obsolete publication');
 await p.waitForTimeout(1200);
 assert(await p.evaluate(()=>window.__tlDemoGroup===1),'play timer actually advances group');
 await p.locator('#tlDemoPlay').click();
 console.log('AUTO-REGENERATE-PLAY PASS');
 await p.evaluate(()=>{location.hash='onlineMapSection';RyMapHost.refresh();});
 await p.locator('.place-go[data-plot-id="pub-test"]').click();
 await p.evaluate(()=>RyMapFlowDemo.refresh());
 const rows=[];
 for(let g=0;g<4;g++){
   await p.locator('[data-mapdemo-g="'+g+'"]').click();
   const row=await p.evaluate(g=>{
     const card=RyMapFlowDemo.getPublishedCard(g,currentPlotId),map=document.getElementById('mapFlowGroupInfo');
     ppRenderPublishedFlow(g);
     return {g,same:map.innerHTML===card.html,flow:RyMapFlowDemo.currentHydraulics()?.loss?.flow,head:RyMapFlowDemo.currentHydraulics()?.loss?.head,
       expected:card.hydraulics?.loss,active:RyMapFlowDemo.isActive(),paths:document.querySelectorAll('#ppPublishedFlow polyline').length};
   },g);
   console.log('ROW',JSON.stringify(row));console.log('WHY',await p.evaluate(()=>RyMapFlowDemo.whyNot(0)));
   assert(row.same&&row.active&&row.paths>0,'same cards and animated routes group '+g);
   assert.equal(row.flow,row.expected.flow);assert.equal(row.head,row.expected.head);rows.push({g,flow:row.flow,head:row.head,paths:row.paths});
 }
 console.log('ALL-GROUPS PASS',JSON.stringify(rows));
 await p.evaluate(()=>{location.hash='pipePlanSection';RyDrawingWorkspace?.setToolMode?.('pipeline');});
 await p.locator('#ppTrunkDrawBtn').click();
 const snapPoints=await p.evaluate(()=>{const a=RyTlAutoEdits.pointAt('main-0',tlDiagramData,0);return {a,canvas:[ppMapToCanvas(a.x-15,a.y-65),ppMapToCanvas(a.x,a.y)]};});
 const rr=await canvas.boundingBox(),dd=await canvas.evaluate(e=>({w:e.width,h:e.height}));
 for(let i=0;i<2;i++){const q=snapPoints.canvas[i];await p.mouse.click(rr.x+q.x*rr.width/dd.w+(i?3:0),rr.y+q.y*rr.height/dd.h+(i?2:0));}
 await p.locator('#ppTrunkFinish').click();
 const snapped=await p.evaluate(()=>{const t=RyPlotLibraryStore.read().plots[0].trunk.trunks[0];return t.points.map(q=>RyTrunkGeo.ll2m(q,__runyeGeoBase,-1));});
 console.log('SNAP-DIAG',JSON.stringify({snapped,snapPoints}));assert(Math.hypot(snapped[1].x-snapPoints.a.x,snapped[1].y-snapPoints.a.y)<0.03,'trunk snaps exactly to construction node');
 assert(snapped[0].x<0,'outside trunk point retained');
 console.log('NODE-SNAP-OUTSIDE PASS',JSON.stringify(snapped));
 const pixel=await p.evaluate(()=>{const a=window.__runyeImportedTrunk.points[0],q=ppMapToCanvas(a.x,a.y);return Array.from(document.getElementById('ppCanvas').getContext('2d').getImageData(Math.round(q.x),Math.round(q.y),1,1).data);});
 assert(pixel[0]>80&&pixel[0]>pixel[1]*1.5&&pixel[3]>0,'outside plot trunk remains visible above plot');
 console.log('OUTSIDE-PIXEL PASS',pixel);
 const eight=await p.evaluate(()=>{
   const ll=(x,y)=>[18+y/110540,109+x/(111320*Math.cos(18*Math.PI/180))];
   const net={flowPresentation:{groups:Array.from({length:8},(_,i)=>[i]),source:{lat:18,lng:109},trunk:{trunks:[{points:[ll(0,0),ll(0,170)]}]}},routeGeometry:{mains:[],branches:[],nodes:[],valves:[]}};
   for(let r=0;r<4;r++){const y=20+r*40;net.routeGeometry.mains.push([ll(0,y),ll(100,y)]);net.routeGeometry.nodes.push({kind:'main',mi:r,ll:ll(0,y)});
     for(let c=0;c<2;c++){const x=25+c*50;net.routeGeometry.branches.push([ll(x-20,y+10),ll(x+20,y+10)]);net.routeGeometry.valves.push({mi:r,zi:r*2+c,ll:ll(x,y+10),anchorLL:ll(x,y)});}}
   const good=RyMapFlowDemo.validatePublication(net),routes=RyMapFlowDemo.routesOfPublication(net);
   net.routeGeometry.valves[7].anchorLL=ll(75,180);
   const bad=RyMapFlowDemo.validatePublication(net);return {good,covered:routes.total,routeCount:routes.routes.length,bad};
 });
 assert(eight.good.ok&&eight.covered===8&&eight.routeCount===16&&!eight.bad.ok,'8 zones shared mains retain takeoff anchors');
 console.log('EIGHT-ZONES-ANCHORS PASS',JSON.stringify(eight));
 fs.writeFileSync('tmp/planning-browser-errors.json',JSON.stringify(errors));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});


