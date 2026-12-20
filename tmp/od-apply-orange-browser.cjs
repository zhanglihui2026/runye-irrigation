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

 await p.waitForTimeout(1200);
 await p.locator('[data-planning-demo-group="0"]').click();
 await p.locator('#mapOdFront').fill('110,160,200');await p.locator('#mapOdMain').fill('90,125,160');await p.locator('#mapOdBranch').fill('75,90,110');
 await p.locator('#mapOdProbeRun').click();
 await p.locator('[data-od-apply]').first().waitFor({state:'visible'});
 console.log('BEFORE',await p.locator('#tlWsGroupInfo').innerText());
 await p.locator('[data-od-apply="200/160/110"]').click();
 console.log('AFTER-IMMEDIATE',await p.locator('#tlWsGroupInfo').innerText(),await p.locator('#mapOdProbeResult').innerText());
 await p.waitForTimeout(1300);
 console.log('AFTER-POLL',await p.locator('#tlWsGroupInfo').isVisible(),await p.locator('#tlDemoHint').innerText());

 assert.match(await p.locator('#mapOdProbeResult').innerText(),/轮灌演示卡已更新/);
 assert(await p.locator('#tlWsGroupInfo').isVisible(),'applied card remains visible after polling');
 const view=await p.evaluate(()=>RyFlowPublication.read(currentPlotId));assert(view.ok,'new packet is current');
 assert.equal(await p.locator('#tlWsGroupInfo').innerHTML(),await p.evaluate(()=>RyMapFlowDemo.getPublishedCard(0,currentPlotId).html),'visible card reads new frozen calculation');
 const first=view.presentation.results[0].head;
 await p.locator('[data-od-apply="160/125/90"]').click();
 assert.match(await p.locator('#mapOdProbeResult').innerText(),/轮灌演示卡已更新/);
 const second=await p.evaluate(()=>RyFlowPublication.read(currentPlotId).presentation.results[0].head);
 console.log('CAL-STATE',JSON.stringify(await p.evaluate(()=>({ae:RyTlAutoEdits.calibersMap(),ov:window.tlPipeOdOverride,r:computeThreeLevel().inversePath,stored:RyFlowPublication.read(currentPlotId).presentation.results[0]}))));
 assert.notEqual(first,second,'different diameters must change pump head');
 await p.locator('[data-od-apply="160/125/90"]').click();
 assert(await p.locator('#tlWsGroupInfo').isVisible(),'same diameter also refreshes card');
 await p.locator('#tlDemoPlay').click();
 await p.locator('[data-od-apply="200/160/110"]').click();
 assert.equal(await p.locator('#tlDemoPlay').innerText(),'⏸','apply preserves playing state');
 await p.waitForFunction(()=>__tlDemoGroup===1,{},{timeout:5000});
 await p.locator('#tlDemoPlay').click();
 await p.locator('#ppEconDrawerTab').click();await p.locator('#ppEconDrawerTab').click();
 await p.locator('#mapOdProbeRun').click();await p.waitForTimeout(500);
 assert.deepEqual(errors,[]);

 await p.locator('[data-od-apply="110/90/75"]').waitFor({state:'visible'});
 await p.locator('[data-od-apply="110/90/75"]').click();
 assert.match(await p.locator('#mapOdProbeResult').innerText(),/仅作试算，施工需复核/);
 assert(await p.locator('#tlWsGroupInfo').isVisible());
 const fast=await p.evaluate(()=>RyFlowPublication.read(currentPlotId));assert(fast.ok);
 assert.equal(fast.presentation.results[0].pipes.front.od,110);
 assert(fast.presentation.results[0].pipes.mainOds.includes(90));
 assert.equal(await p.locator('#tlWsGroupInfo').innerHTML(),await p.evaluate(()=>RyMapFlowDemo.getPublishedCard(__tlDemoGroup,currentPlotId).html));
 await p.locator('[data-od-apply="200/160/110"]').click();
 assert.match(await p.locator('#mapOdProbeResult').innerText(),/轮灌演示卡已更新/);
 assert.deepEqual(errors,[]);
 await p.screenshot({path:'tmp/od-apply-orange-proof.png'});
 console.log('ORANGE ROW + NEXT ROW PASS',JSON.stringify({fastHead:fast.presentation.results[0].head,front:fast.presentation.results[0].pipes.front.od}));
 console.log('OD APPLY PASS',JSON.stringify({first,second,errors}));

 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
