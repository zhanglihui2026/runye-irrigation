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

 await p.evaluate(()=>{const pre=ppGetState(),s=ppGetState();s.mainPipes=[[{x:10,y:0},{x:210,y:0}]];s.pipeIds.main=['flip-main'];s.manualMeta={'flip-main':{anchors:[null,null],stale:false,zoneAngleDeg:0}};ppSetState(s);ryCommitSinglePlotL2Snapshot(pre,ppGetState());tlAutoGenerate({scroll:false});RyTlNodes.addAt('main-0',60);});
 await p.evaluate(()=>{window.RyAnnounce?.close?.();});
 if(await p.locator('#guideGateStart').isVisible())await p.locator('#guideGateStart').click();
 const id=await p.evaluate(()=>RyTlNodes.list().find(n=>n.pid==='main-0').id);
 const snap=()=>p.evaluate(id=>{const n=RyTlNodes.list().find(n=>n.id===id),pts=RyTlAutoEdits.effPts(n.pid,tlDiagramData);return {at:n.atM,pt:RyTlAutoEdits.pointAt(n.pid,tlDiagramData,n.atM),L:RyTlAutoEdits.polylineLen(pts)};},id);
 await p.evaluate(id=>RyTlNodes.openPanel(id,400,300),id);
 const panel=p.locator('#tlNodePanel');
 assert((await panel.innerText()).includes('桩号（距管起点）'));
 assert.equal(await p.locator('#tlWsFlipBtn').count(),0);
 const before=await snap();
 await panel.locator('[data-np="flip"]').click();
 const after=await snap();
 assert(Math.abs(after.at-(before.L-before.at))<0.11);
 assert(Math.hypot(after.pt.x-before.pt.x,after.pt.y-before.pt.y)<0.11);
 assert.equal(Number(await panel.locator('[data-npat]').inputValue()),after.at);
 await panel.locator('[data-np="flip"]').click();
 assert(Math.abs((await snap()).at-before.at)<0.11);
 await panel.locator('[data-npat]').fill('70');
 await panel.locator('[data-np="flip"]').click();
 console.log('PENDING',JSON.stringify({before,now:await snap(),input:await panel.locator('[data-npat]').inputValue()}));
 assert(Math.abs((await snap()).at-(before.L-70))<0.11,'pending stake committed before one-click flip');
 await p.screenshot({path:'tmp/node-flip-panel.png'});
 assert.deepEqual(errors,[]);
 console.log('NODE PANEL PASS: label, toolbar removal, real mouse flip, position preserved, double flip, pending input',JSON.stringify({before,after}));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
