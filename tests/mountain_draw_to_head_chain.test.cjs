'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Routes = require('../terrain/mountain-network-draft.js');
const Flow = require('../terrain/mountain-network-flow.js');
const Size = require('../terrain/mountain-pipe-sizing.js');
const Loss = require('../terrain/mountain-head-loss.js');
const Assembly = require('../core/mountain-plan-assembly.js');
const Demand = require('../terrain/mountain-flow-demand.js');
require('../core/mountain-plan-contract.js');

function outletDraft() {
  let draft = { projectId: 'outlet-test', revision: 1,
    site: { id: 'site', boundary: { outer: [[-20,-10],[60,-10],[60,40],[-20,40]], holes: [] }, features: [] },
    zones: [], devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { flowMode: 'outlets', groups: [] }, drawing: { annotations: [], visibleLayers: [] },
    frame: { id: 'metres', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1,0,0,1,37400000,2100000], engineeringEligible: true },
    basemap: { kind: 'none', calibration: { status: 'calibrated', rmsMeters: 0,
      controlPointPairs: [[0,0],[100,0],[0,100],[100,100]].map(local => ({local,world:[local[0]+37400000,local[1]+2100000],weight:1})) } } };
  for (const [kind, id, vertices] of [ ['trunk','t',[[-10,0],[0,0]]], ['main','m',[[0,0],[50,0]]],
    ['branch','b1',[[20,0],[20,20]]], ['branch','b2',[[40,0],[40,20]]] ]) {
    const route = Routes.addRoute(draft.network, kind, vertices, { id, snapToleranceM: 0.1 });
    assert.equal(route.ok, true); draft.network = route.network;
  }
  const source = draft.network.segments.find(s => s.id === 't').fromNodeId;
  draft = Routes.markSource(draft, source).draft;
  for (const [id, flow] of [['b1',12], ['b2',18]]) {
    const seg = draft.network.segments.find(s => s.id === id);
    const updated = Routes.setOutletDemand(draft, id, seg.toNodeId,
      { flowM3h: flow, requiredInletPressureM: 10, groupId: 'together' });
    assert.equal(updated.ok, true); draft = updated.draft;
  }
  const flows = Flow.calculate(draft);
  assert.equal(flows.ok, true);
  assert.equal(flows.designFlowM3h, 30);
  assert.equal(flows.segmentFlows.find(s => s.segmentId === 't').peakFlowM3h, 30);
  draft.operation.designLimits = { pipeSeriesMm: [50,63,90,110,160], sdr: 13.6, hazenC: 150,
    targetVelocityMps: 1.5, maxVelocityMps: 2, sourceElevationM: 0, requiredInletPressureM: 10,
    safetyFactor: 1.1, zoneElevationMById: Object.fromEntries(draft.network.outletDemands.map(d => [d.id,10])),
    localLossMBySegmentId: Object.fromEntries(draft.network.segments.map(s => [s.id,0])) };
  return draft;
}

test('quick estimate needs only a plot, connected routes, source and terminal flows, without engineering calibration', () => {
  const draft = outletDraft();
  draft.operation.designLimits = {};
  draft.frame.engineeringEligible = false;
  draft.basemap = {kind:'none',calibration:{status:'uncalibrated'}};
  draft.network.outletDemands.forEach(d => { d.groupId=''; d.pressureAssumedForEstimate=true; d.requiredInletPressureM=0; });
  const before=JSON.stringify(draft);
  const r=Loss.estimate(draft);
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.status,'preliminary-estimate'); assert.equal(r.headVerified,false);
  assert.equal(r.designFlowM3h,30);
  assert.equal(r.flow.segmentFlows.find(s=>s.segmentId==='t').peakFlowM3h,30);
  assert(r.requiredHeadM>0); assert(r.sizing.pipePicks.filter(p=>p.status!=='no-demand').every(p=>p.outerDiameterMm>0));
  assert(r.assumptions.some(s=>s.includes('同时运行')));
  assert(r.assumptions.some(s=>s.includes('高程未确认')));
  assert.equal(JSON.stringify(draft),before,'defaults never become measured or saved evidence');
  const raised=Loss.estimate(draft,{outletPressureHeadM:20,unmeasuredElevationRiseM:10});
  assert.equal(raised.ok,true);
  assert(raised.requiredHeadM>r.requiredHeadM+29.9);
  assert.equal(JSON.stringify(draft),before);
});
test('quick estimate respects explicit rotation groups and measured elevations and includes entered fittings', () => {
  let draft=outletDraft(); draft.operation.designLimits={};
  draft.network.outletDemands[0].groupId='A';draft.network.outletDemands[1].groupId='B';
  draft.network.nodes.forEach(n=>{n.elevationM=n.id==='t-start'?100:110;});
  const r=Loss.estimate(draft); assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.designFlowM3h,18); assert(r.paths.every(p=>p.elevationRiseM===10));
  draft.network.segments.find(s=>s.id==='t').fittings=[{kind:'elbow90',count:10}];
  const fitted=Loss.estimate(draft);assert.equal(fitted.ok,true);
  assert(fitted.paths.every(p=>p.localLossM>0));assert(fitted.requiredHeadM>r.requiredHeadM);
});
test('quick estimate rejects missing plots, disconnected pipes, unfilled branch flows and invalid overrides', () => {
  const draft=outletDraft();draft.operation.designLimits={};
  assert.equal(Loss.estimate({...draft,site:null}).error,'site-required');
  const missing=JSON.parse(JSON.stringify(draft));missing.network.outletDemands.pop();
  assert.equal(Loss.estimate(missing).error,'branch-flow-missing');
  const disconnected=Routes.addRoute(draft.network,'branch',[[10,30],[15,35]],{id:'island',snapToleranceM:.01});
  assert.equal(Loss.estimate({...draft,network:disconnected.network}).error,'network-disconnected');
  assert.equal(Loss.estimate(draft,{outletPressureHeadM:-1}).ok,false);
  draft.operation.designLimits.sdr=NaN;assert.equal(Loss.estimate(draft).ok,false);
});
test('unconfirmed terminal pressure survives reload and cannot pass formal hydraulics', () => {
  const draft=outletDraft(), seg=draft.network.segments.find(s=>s.id==='b1');
  const changed=Routes.setOutletDemand(draft,'b1',seg.toNodeId,{flowM3h:12,requiredInletPressureM:0,groupId:'together',pressureAssumedForEstimate:true});
  assert.equal(changed.ok,true);
  const reloaded=JSON.parse(JSON.stringify(changed.draft));
  const H=require('../terrain/mountain-network-hydraulics.js');
  const r=H.analyze(Assembly.mountainPlanFromDraft(reloaded,'plot-outlet'));
  assert(r.missingInputs.some(k=>k.endsWith('.pressure-confirmation')));
  assert.notEqual(r.status,'hydraulics-verified');
  const confirmed=Routes.setOutletDemand(reloaded,'b1',seg.toNodeId,{flowM3h:12,requiredInletPressureM:20,groupId:'together'});
  assert.equal(confirmed.draft.network.outletDemands.find(d=>d.segmentId==='b1').pressureAssumedForEstimate,undefined);
});
test('quick-estimate UI renders results without asking for formal inputs or mutating the plan', () => {
  const vm=require('node:vm'), fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainQuickEstimate()'),source.indexOf('  function mountainPipeOptions('));
  const draft=outletDraft();draft.operation.designLimits={};
  const before=JSON.stringify(draft), box={attrs:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
  const c={state:{mountain:draft},mountainInspect:null,mountainPendingInputs:{},$:id=>id==='mtnEstimateSummary'?box:null,mountainInputNumber:()=>null,MountainHL:Loss,esc:String,mountainStatus(){}};
  vm.runInNewContext(code+';mountainQuickEstimate();',c);
  assert.match(box.innerHTML,/计算结果 · 初步预估（非正式水力校核）/);
  assert.match(box.innerHTML,/水泵所需流量（最大同时供水） 30.00/);
  assert.match(box.innerHTML,/水泵所需扬程/);assert.match(box.innerHTML,/外径 Ø/);
  assert.equal(JSON.stringify(draft),before);
  c.mountainInputNumber=()=>NaN;vm.runInNewContext('mountainQuickEstimate();',c);
  assert.match(box.textContent,/有效数字/);
});
test('terminal editor accepts flow alone and marks omitted pressure as an estimate assumption', () => {
  const vm=require('node:vm'),fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainSaveInspectedObject()'),source.indexOf('  function mountainBatchZoneParams()'));
  const draft=outletDraft(),nodeId=draft.network.segments.find(s=>s.id==='b1').toNodeId;
  const values={flow:'15',pressure:'',elevation:'',group:''};
  const inputs=Object.entries(values).map(([k,v])=>({value:v,type:k==='group'?'text':'number',validity:{badInput:false},getAttribute:()=>k}));
  let saved=0;
  const c={state:{mountain:draft},mountainInspect:{kind:'node',id:nodeId,segmentId:'b1',revision:draft.revision,plotId:draft.boundPlotId},
    $:()=>({querySelectorAll:()=>inputs}),MountainN:Routes,mountainClone:o=>JSON.parse(JSON.stringify(o)),
    mountainPendingInputs:{},mountainStatus(message){throw Error(message);},mountainInspectObject(){},mountainHydraulicSummaryRefresh(){},
    mountainSaveMutation(label,fn){saved++;fn(draft);return true;}};
  vm.runInNewContext(code+';mountainSaveInspectedObject();',c);
  assert.equal(saved,1);
  const item=draft.network.outletDemands.find(d=>d.segmentId==='b1');
  assert.equal(item.flowM3h,15);assert.equal(item.requiredInletPressureM,0);assert.equal(item.pressureAssumedForEstimate,true);
});

test('repeated T splits preserve original slope length and retain interpolation provenance', () => {
  const draft=outletDraft();
  draft.network=Routes.setNodeElevation(draft,'t-start',0).network;
  draft.network=Routes.setNodeElevation(draft,'t-end',10).network;
  const expected=Routes.routeLength(draft.network.segments.find(s=>s.id==='t'),draft.network).lengthM;
  const before=JSON.stringify(draft);
  let split=Routes.addRoute(draft.network,'main',[[-5,0],[-5,10]],{id:'tap',devices:draft.devices,snapToleranceM:.01});
  assert.equal(split.ok,true);
  assert.equal(JSON.stringify(draft),before);
  let point=split.network.nodes.find(n=>n.id==='tap-start');
  assert.equal(point.elevationM,5);
  assert.equal(point.elevationSource,'interpolated-from-endpoints');
  assert.equal(point.elevationInterpolation.fraction,.5);
  split=Routes.addRoute(split.network,'main',[[-2.5,0],[-2.5,10]],{id:'tap2',devices:draft.devices,snapToleranceM:.01});
  const restored=JSON.parse(JSON.stringify(split.network));
  assert.equal(restored.nodes.find(n=>n.id==='tap2-start').elevationM,7.5);
  const length=restored.segments.filter(s=>s.kind==='trunk').reduce((sum,s)=>sum+Routes.routeLength(s,restored).lengthM,0);
  assert(Math.abs(length-expected)<1e-12);
  assert(restored.segments.filter(s=>s.kind==='trunk').every(s=>Routes.routeLength(s,restored).lengthBasis==='constant-slope-with-interpolated-node'));
  const changed=Routes.setNodeElevation({...draft,network:restored},'t-start',2);
  assert(changed.network.nodes.find(n=>n.id==='tap-start').elevationNeedsReview);
  assert(changed.network.nodes.find(n=>n.id==='tap2-start').elevationNeedsReview);
  const unknown=outletDraft();
  const noProof=Routes.addRoute(unknown.network,'main',[[-5,0],[-5,10]],{id:'tap',devices:unknown.devices,snapToleranceM:.01});
  assert.equal(noProof.network.nodes.find(n=>n.id==='tap-start').elevationM,undefined);
});

test('pump settings save efficiency and recompute the new revision; failed saves restore the control', () => {
  const fs=require('node:fs'),vm=require('node:vm'),H=require('../terrain/mountain-network-hydraulics.js');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainHydraulicFormChanged()'),source.indexOf('  /* 面板刷新'));
  let draft=outletDraft(),saved=null,power=null,fail=false;
  const controls={mtnPumpEff:{value:'0.8'},mtnPumpSummary:{}};
  const ctx={state:{mountain:draft},mountainPendingInputs:{water:false,flow:false,zones:false},
    mountainHydraulicsResult:{revision:draft.revision,result:H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'))},
    $:id=>controls[id],mountainInputNumber:id=>controls[id]&&controls[id].value.trim()?Number(controls[id].value):null,
    mountainFixed:(n,p)=>Number(n).toFixed(p),esc:String,MountainH:H,MountainFT:require('../terrain/mountain-fittings.js'),
    mountainStatus(){},mountainHydraulicsPlan(){return {ok:true,plan:Assembly.mountainPlanFromDraft(ctx.state.mountain,'plot-outlet')};},
    mountainSaveMutation(label,mutate){if(fail)return false;mutate(ctx.state.mountain);ctx.state.mountain.revision++;saved=JSON.stringify(ctx.state.mountain);return true;},
    window:{RyDesignCore:{motor(p){power=p;return 11;}}}};
  vm.createContext(ctx);vm.runInContext(code+';mountainSavePumpSettings();',ctx);
  assert.equal(JSON.parse(saved).operation.designLimits.pumpEfficiency,.8);
  assert.equal(ctx.mountainHydraulicsResult.result.designRevision,ctx.state.mountain.revision);
  const originalPower=power,stored=saved;
  fail=true;controls.mtnPumpEff.value='0.9';vm.runInContext('mountainSavePumpSettings();',ctx);
  assert.equal(saved,stored);assert.equal(controls.mtnPumpEff.value,'0.8');assert.equal(power,originalPower);
  ctx.state.mountain=JSON.parse(saved);controls.mtnPumpEff.value='';
  ctx.mountainSyncGroupInput=()=>{};
  const start=source.indexOf('  function mountainSyncFlowInputs()');
  vm.runInContext(source.slice(start,source.indexOf('  /* ---------------- [v1188',start))+';mountainSyncFlowInputs();',ctx);
  assert.equal(controls.mtnPumpEff.value,.8);
});

test('pending water or zone edits block pump and old engineering output until saved and recalculated', () => {
  const fs=require('node:fs'),vm=require('node:vm'),H=require('../terrain/mountain-network-hydraulics.js');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainHydraulicFormChanged()'),source.indexOf('  function mountainDraftFromPlan('));
  const draft=outletDraft(),plan=Assembly.mountainPlanFromDraft(draft,'plot-outlet'),boxes={mtnHydraulicSummary:{},mtnPumpSummary:{}};
  let motorCalls=0,status='';
  const ctx={state:{mountain:draft},mountainPendingInputs:{water:false,flow:false,zones:false},mountainHydraulicsResult:{revision:draft.revision,result:H.analyze(plan)},
    $:id=>boxes[id],mountainInputNumber:()=>null,mountainFixed:(n,p)=>Number(n).toFixed(p),esc:String,
    mountainHydraulicsLines:()=>['已校核'],window:{RyDesignCore:{motor(){motorCalls++;return 11;}}}};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  vm.runInContext("mountainTrackPendingInputs({target:{id:'mtnHydraulicFlowCap'}});",ctx);
  assert.equal(motorCalls,0);assert.match(boxes.mtnPumpSummary.textContent,/参数已修改/);
  assert.match(boxes.mtnHydraulicSummary.textContent,/尚未重新/);
  ctx.plan=plan;assert.equal(vm.runInContext('mountainHydraulicsForDrawing(plan)',ctx),null);
  ctx.mountainPendingInputs={water:false,flow:false,zones:false};
  draft.operation.flowMode='zones';
  vm.runInContext("mountainTrackPendingInputs({target:{closest:()=>({})}});",ctx);
  const verify=source.slice(source.indexOf("    if ($('mtnHydraulicVerify'))"),source.indexOf('    /* [v1188 ④] 泵选型：显式动作'));
  let handler;boxes.mtnHydraulicVerify={addEventListener(type,fn){handler=fn;}};
  ctx.mountainStatus=m=>{status=m;};ctx.mountainSaveMutation=()=>{throw Error('must not save unsubmitted flow edits');};
  vm.runInContext(verify,ctx);handler();
  assert.match(status,/先保存第②步/);
  draft.operation.flowMode='outlets';
  assert.equal(vm.runInContext('mountainHydraulicFormChanged()',ctx),false);
  assert.notEqual(vm.runInContext('mountainHydraulicsForDrawing(plan)',ctx),null);
  ctx.MountainH=null;status='';handler();
  assert.match(status,/未加载/);
  assert.equal(ctx.mountainPendingInputs.zones,true,'inactive edits remain available when switching back');
  draft.operation.flowMode='zones';
  assert.equal(vm.runInContext('mountainHydraulicFormChanged()',ctx),true);
});

test('browser bad numeric input is rejected before the empty-efficiency default', () => {
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const parse=source.slice(source.indexOf('  function mountainInputNumber('),source.indexOf('  function mountainInputSeries('));
  const pump=source.slice(source.indexOf('  function mountainPumpSelect('),source.indexOf('  /* 面板刷新'));
  const controls={mtnPumpEff:{value:'',validity:{badInput:true}},mtnPumpSummary:{}};
  const draft=outletDraft(),H=require('../terrain/mountain-network-hydraulics.js');let calls=0;
  const ctx={state:{mountain:draft},$:id=>controls[id],mountainFixed:(n,p)=>Number(n).toFixed(p),esc:String,
    mountainHydraulicsResult:{revision:draft.revision,result:H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'))},
    window:{RyDesignCore:{motor(){calls++;return 11;}}}};
  vm.createContext(ctx);vm.runInContext(parse+pump+';mountainPumpSelect();',ctx);
  assert.equal(calls,0);assert.match(controls.mtnPumpSummary.textContent,/效率/);
  assert(Number.isNaN(vm.runInContext("mountainInputNumber('mtnPumpEff')",ctx)));
  controls.mtnPumpEff.validity.badInput=false;
  assert.equal(vm.runInContext("mountainInputNumber('mtnPumpEff')",ctx),null);
  vm.runInContext('mountainPumpSelect()',ctx);assert.equal(calls,1);
});

test('drawing and formal hydraulics share supply-path order diagnostics', () => {
  const fs=require('node:fs'),vm=require('node:vm'),H=require('../terrain/mountain-network-hydraulics.js');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const start=source.indexOf('  function mountainStepSummary('),end=source.indexOf('  function ',start+12);
  for(const change of ['missing-main','missing-trunk','reversed','valid']) {
    const draft=outletDraft();
    if(change==='missing-main') draft.network.segments.forEach(s=>{if(s.kind==='main')s.kind='trunk';});
    if(change==='missing-trunk') draft.network.segments.forEach(s=>{if(s.kind==='trunk')s.kind='main';});
    if(change==='reversed') draft.network.segments.forEach(s=>{if(s.kind==='trunk')s.kind='main';else if(s.kind==='main')s.kind='trunk';});
    const flow=Flow.calculate(draft),formal=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
    assert.equal(flow.ok,true,'flows remain usable independently of formal path eligibility');
    assert.equal(flow.supplyPathIssues.length===0,change==='valid');
    assert.equal(formal.errors.some(e=>e.code==='invalid-path-order'),change!=='valid');
    const box={};vm.runInNewContext(source.slice(start,end)+';mountainStepSummary(3);',{
      state:{mountain:draft},$:()=>box,MountainF:Demand,MountainNF:Flow});
    if(change==='valid')assert.match(box.textContent,/可进入水力计算/);
    else {assert.doesNotMatch(box.textContent,/可进入水力计算/);assert.match(box.textContent,/待修正/);}
    if(change==='missing-main')assert.match(box.textContent,/缺少主管/);
    if(change==='missing-trunk')assert.match(box.textContent,/缺少总管/);
  }
});

test('rebuilding a site clears physical evidence while retaining reusable preferences', () => {
  const D=require('../terrain/terrain-core.js'),fs=require('node:fs'),vm=require('node:vm');
  const draft=outletDraft();
  Object.assign(draft.operation,{zoneParams:{old:{mode:'drip'}},agronomy:{tapeSpacingM:1,emitterSpacingM:0.5,emitterFlowLh:2,confirmed:true}});
  Object.assign(draft.operation.designLimits,{sourceElevationM:100,sourcePressureHeadM:30,groupFlowCapM3h:15,flatMode:true,
    elevationBeforeFlat:{sourceElevationM:100,zoneElevationMById:{old:120}},localLossMBySegmentId:{oldpipe:3}});
  const before=JSON.stringify(draft);
  const next=D.replaceMountainSite(draft,draft.site,{id:'new-zone',polygon:draft.site.boundary},'new-plot');
  assert.equal(JSON.stringify(draft),before);
  const saved=JSON.parse(JSON.stringify(next)),lim=saved.operation.designLimits;
  assert.equal(lim.sourceElevationM,null);assert.equal(lim.sourcePressureHeadM,null);
  assert.deepEqual(lim.zoneElevationMById,{});assert.deepEqual(lim.localLossMBySegmentId,{});
  assert.equal(lim.groupFlowCapM3h,undefined);assert.equal(lim.elevationBeforeFlat,null);assert.equal(lim.flatMode,false);
  assert.deepEqual(saved.operation.zoneParams,{});assert.equal(saved.operation.agronomy.confirmed,false);
  assert.equal(saved.operation.agronomy.emitterFlowLh,2);
  assert.deepEqual(lim.pipeSeriesMm,draft.operation.designLimits.pipeSeriesMm);
  assert.notEqual(next.operation.designLimits.pipeSeriesMm,draft.operation.designLimits.pipeSeriesMm);
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const start=source.indexOf('  function mountainSyncFlowInputs()');
  const code=source.slice(start,source.indexOf('  /* ---------------- [v1188',start));
  const controls={mtnSourcePressureHead:{value:'30'},mtnSourceElevation:{value:'100'},mtnSegmentLocalLoss:{value:'3'},mtnHydraulicFlowCap:{value:'15'}};
  const context={state:{mountain:saved},$:id=>controls[id],mountainSyncGroupInput(){}};
  vm.runInNewContext(code+';mountainSyncFlowInputs();',context);
  for(const control of Object.values(controls)) assert.equal(control.value,'');
});

test('invalid explicit drip inputs are rejected instead of treated as empty defaults', () => {
  const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainZoneParamsFromUI()'),source.indexOf('  function mountainSyncGroupInput()'));
  const draft={zones:[{id:'z',polygon:{outer:[[0,0],[10,0],[10,10],[0,10]],holes:[]}}],operation:{groups:[]}};
  for(const raw of ['0','-1','bad','Infinity','', '1']) {
    const row={getAttribute:()=> 'z',querySelector:q=>({value:q==='[data-zp-mode]'?'drip':q==='[data-zp-pressure]'?'':raw})};
    const controls={mtnTapeSpacing:{value:'1'},mtnEmitterSpacing:{value:'0.5'},mtnEmitterFlow:{value:'2'},mtnZoneParamList:{querySelectorAll:()=>[row]}};
    const ctx={state:{mountain:draft},$:id=>controls[id],MountainF:Demand};
    const read=vm.runInNewContext(code+';mountainZoneParamsFromUI();',ctx);
    assert.equal(read.ok,raw===''||raw==='1',raw);
    if(raw==='') {assert.deepEqual(Object.keys(read.zoneParams),[]);assert.equal(read.flow.designFlowM3h,0.4);}
    if(raw==='1') assert.equal(read.zoneParams.z.emitterFlowLh,1);
  }
  const badRow={getAttribute:()=> 'z',querySelector:q=>({value:q==='[data-zp-mode]'?'drip':'',validity:{badInput:q==='[data-zp-tape]'}})};
  const controls={mtnTapeSpacing:{value:'1'},mtnEmitterSpacing:{value:'.5'},mtnEmitterFlow:{value:'2'},mtnZoneParamList:{querySelectorAll:()=>[badRow]}};
  assert.equal(vm.runInNewContext(code+';mountainZoneParamsFromUI();',{state:{mountain:draft},$:id=>controls[id],MountainF:Demand}).ok,false);
});

test('step navigation preserves unsaved zone inputs but a changed plot rebuilds the form', () => {
  const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainGotoStep('),source.indexOf('  function mountainZoneParamsFromUI('));
  const box={innerHTML:''},draft={boundPlotId:'A',zones:[{id:'z',name:'Z',polygon:{outer:[[0,0],[10,0],[10,10],[0,10]],holes:[]}}],operation:{agronomy:{emitterFlowLh:2}}};
  const ctx={state:{mountain:draft},mountainStep:1,mountainZoneParamsSig:'',$:id=>id==='mtnZoneParamList'?box:null,
    document:{querySelectorAll:()=>[]},MountainG:require('../terrain/mountain-zone-geometry.js'),esc:String,mountainStepSummary(){},mountainStatus(){},
    mountainRenderOutletFlows(){}}; /* [v1212] 第②步同时刷新末端流量列表 */
  vm.createContext(ctx);vm.runInContext(code+';mountainGotoStep(2);',ctx);
  box.innerHTML='USER-UNSAVED-INPUT';
  vm.runInContext('mountainGotoStep(3);mountainGotoStep(2);',ctx);
  assert.equal(box.innerHTML,'USER-UNSAVED-INPUT');
  draft.boundPlotId='B';vm.runInContext('mountainGotoStep(2);',ctx);
  assert.notEqual(box.innerHTML,'USER-UNSAVED-INPUT');
  assert.match(box.innerHTML,/data-zp-flow value=""/); // inherit the current global default rather than freezing it
});

test('splitting a pipe preserves fitting totals and requires placement review in both editors', () => {
  const FT=require('../terrain/mountain-fittings.js'),H=require('../terrain/mountain-network-hydraulics.js');
  const original=outletDraft();original.network.segments.find(s=>s.id==='t').fittings=[{kind:'elbow90',count:2}];
  original.operation.designLimits.autoLocalLossWhenFittings=true;
  delete original.operation.designLimits.localLossMBySegmentId.t;
  const base=H.analyze(Assembly.mountainPlanFromDraft(original,'plot-outlet'),{fittings:FT});
  const baseLocal=base.segmentRows.find(s=>s.segmentId==='t').localLossM;
  const before=JSON.stringify(original);
  const split=Routes.addRoute(original.network,'main',[[-5,0],[-5,10]],{id:'tap',devices:original.devices,snapToleranceM:0.1});
  assert.equal(split.ok,true);
  assert.equal(JSON.stringify(original),before);
  const pieces=split.network.segments.filter(s=>s.id==='t'||s.id.startsWith('t-split-'));
  assert.equal(pieces.reduce((sum,s)=>sum+(s.fittings||[]).reduce((n,f)=>n+f.count,0),0),2);
  assert(pieces.every(s=>s.fittingsNeedsReview===true));
  const restored=JSON.parse(JSON.stringify({...original,network:split.network}));
  const blocked=H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet'),{fittings:FT});
  assert.notEqual(blocked.status,'hydraulics-verified');
  assert(blocked.missingInputs.some(k=>k.endsWith('.fittings-review')));
  const f=Flow.calculate(restored),size=Size.calculate(f,1.5,{network:restored.network,designLimits:restored.operation.designLimits});
  assert.equal(Loss.calculate(restored,f,size).error,'fittings-review-required');
  restored.network.segments.forEach(s=>{s.fittingsNeedsReview=false;if(!s.fittings||!s.fittings.length)restored.operation.designLimits.localLossMBySegmentId[s.id]=0;});
  const accepted=H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet'),{fittings:FT});
  assert.equal(accepted.status,'hydraulics-verified');
  assert(Math.abs(accepted.segmentRows.reduce((n,s)=>n+s.localLossM,0)-baseLocal)<1e-12);
  const free=Routes.addRoute(original.network,'main',[[60,30],[55,30]],{id:'free',devices:original.devices,snapToleranceM:0.1});
  const movable={...original,network:free.network};
  const moved=Routes.moveNode(movable,'free-start',[-5,0],{snapToleranceM:0.1});
  assert.equal(moved.ok,true);assert.equal(moved.action,'split');
  assert.equal(moved.draft.network.segments.reduce((n,s)=>n+(s.fittings||[]).reduce((a,f)=>a+f.count,0),0),2);
});

test('trial and verification share slope length and expose the unsurveyed assumption', () => {
  const H=require('../terrain/mountain-network-hydraulics.js');
  const draft=outletDraft(),trunk=draft.network.segments.find(s=>s.id==='t');
  const baseline=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
  draft.network=Routes.setNodeElevation(draft,trunk.fromNodeId,0).network;
  draft.network=Routes.setNodeElevation(draft,trunk.toNodeId,10).network;
  const measurement=Routes.routeLength(trunk,draft.network);
  assert.equal(measurement.horizontalLengthM,10);
  assert.equal(measurement.lengthM,Math.hypot(10,10));
  const result=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
  const row=result.segmentRows.find(s=>s.segmentId==='t');
  assert.equal(row.lengthM,measurement.lengthM);
  assert.equal(row.lengthBasis,'constant-slope-between-measured-nodes');
  assert(Math.abs(row.frictionLossM/baseline.segmentRows.find(s=>s.segmentId==='t').frictionLossM-Math.SQRT2)<1e-12);
  const f=Flow.calculate(draft),size=Size.calculate(f,1.5,{network:draft.network,designLimits:draft.operation.designLimits});
  const trial=Loss.calculate(draft,f,size);
  for(const path of trial.paths) assert(Math.abs(path.frictionLossM-result.segmentRows.filter(s=>path.segmentIds.includes(s.segmentId)).reduce((sum,s)=>sum+s.frictionLossM,0))<1e-12);
  assert.equal(Routes.routeLength(trunk,draft.network,{flatMode:true}).lengthM,10);
  const unknown=structuredClone(draft.network);delete unknown.nodes.find(n=>n.id===trunk.toNodeId).elevationM;
  assert.equal(Routes.routeLength(trunk,unknown).lengthBasis,'horizontal-unmeasured-slope');
});

test('pump efficiency defaults only on empty input and rejects explicit invalid values', () => {
  const vm=require('node:vm'),fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const start=source.indexOf('  function mountainPumpSelect()'),code=source.slice(start,source.indexOf('  /* 面板刷新',start));
  for(const efficiency of [null,0.8,1,0,-0.1,1.5,NaN,Infinity]) {
    let power;const box={};const ctx={state:{mountain:{revision:1}},mountainHydraulicsResult:{revision:1,result:{designRevision:1,status:'hydraulics-verified',requiredHeadM:20,groupRows:[{groupId:'a',flowM3h:30,requiredHeadM:20}]}},
      $:()=>box,mountainInputNumber:()=>efficiency,mountainFixed:(n,p)=>Number(n).toFixed(p),esc:String,window:{RyDesignCore:{motor(p){power=p;return 11;}}}};
    vm.runInNewContext(code+';mountainPumpSelect();',ctx);
    if(efficiency===null||Number.isFinite(efficiency)&&efficiency>0&&efficiency<=1) assert.equal(power,2.725e-3*30*20/(efficiency===null?0.6:efficiency));
    else {assert.equal(power,undefined);assert.match(box.textContent,/效率必须大于 0/);}
  }
});

test('formal verification enforces each irrigation group flow capacity', () => {
  const H=require('../terrain/mountain-network-hydraulics.js');
  const draft=outletDraft();
  draft.operation.designLimits.groupFlowCapM3h=15;
  const result=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
  assert.equal(result.groupRows[0].flowM3h,30);
  assert.equal(result.groupRows[0].flowCapM3h,15);
  assert(result.errors.some(e=>e.code==='group-flow-exceeds-cap'&&e.detail.flowM3h===30));
  assert.notEqual(result.status,'hydraulics-verified');
  assert.equal(result.requiredHeadM,null);
  draft.operation.designLimits.groupFlowCapM3h=30;
  assert.equal(H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet')).status,'hydraulics-verified');
  draft.operation.designLimits.groupFlowCapM3h=-1;
  assert.notEqual(H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet')).status,'hydraulics-verified');
});

test('a recorded intermediate crest raises pump head and reports nonnegative residual pressure', () => {
  const H=require('../terrain/mountain-network-hydraulics.js');
  const draft=outletDraft(),crestId=draft.network.segments.find(s=>s.id==='t').toNodeId;
  const baseline=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
  const entered=Routes.setNodeElevation(draft,crestId,100);
  assert.equal(entered.ok,true);
  draft.network=entered.network;
  const restored=JSON.parse(JSON.stringify(draft));
  const result=H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet'));
  assert.equal(result.status,'hydraulics-verified');
  assert(result.requiredHeadM>100&&result.requiredHeadM>baseline.requiredHeadM);
  const crest=result.groupRows[0].knownHighPoints.find(p=>p.nodeId===crestId);
  assert(crest&&crest.remainingPressureHeadM>=0);
  assert(result.outletRows.every(r=>r.controllingHighPointNodeId===crestId));
  restored.network.nodes.forEach(n=>{if(n.id!==crestId)n.elevationM=0;});
  const f=Flow.calculate(restored),s=Size.calculate(f,1.5,{network:restored.network,designLimits:restored.operation.designLimits});
  const trial=Loss.checkSupply(Loss.withElevation(restored,Loss.calculate(restored,f,s)),
    {sourcePressureHeadM:30,outletPressureHeadM:10,localLossAllowanceM:0});
  assert.equal(trial.ok,true);
  assert.equal(trial.allPathsSufficient,false);
  assert(trial.worst.requiredSourcePressureHeadM>=100);
  restored.operation.designLimits.sourcePressureHeadM=130;
  const supplied=H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet'));
  assert.equal(supplied.requiredHeadM,0);
  assert(supplied.groupRows[0].knownHighPoints[0].remainingPressureHeadM>20);
  const moved=Routes.moveNode(restored,crestId,[0,2],{snapToleranceM:0.01});
  assert.equal(moved.ok,true);
  assert.notEqual(H.analyze(Assembly.mountainPlanFromDraft(moved.draft,'plot-outlet')).status,'hydraulics-verified');
});

test('zone inlet outside warning requires UI confirmation and cancellation preserves draft', () => {
  const draft=Routes.switchFlowMode(outletDraft(),'zones').draft;
  draft.zones=[{id:'z',polygon:{outer:[[-20,-10],[0,-10],[0,40],[-20,40]],holes:[]},status:'geometry-valid',valveId:null}];
  const segment=draft.network.segments.find(s=>s.id==='b1'),id=segment.toNodeId;
  const candidate=Routes.linkZoneInlet(draft,'z','b1',id);
  assert.equal(candidate.ok,true);
  assert.equal(candidate.warnings[0].code,'inlet-outside-zone');
  const inside=structuredClone(draft);inside.zones[0].polygon=inside.site.boundary;
  assert.equal(Routes.linkZoneInlet(inside,'z','b1',id).warnings.length,0);
  const vm=require('node:vm'),fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const start=source.indexOf('        var linked = MountainN && MountainN.linkZoneInlet(');
  const code=source.slice(start,source.indexOf('        /* [v1181] 接入成功',start));
  draft.selectedZoneId='z';const before=JSON.stringify(draft);
  let confirmed=false,saves=0;
  const ctx={state:{mountain:draft},MountainN:Routes,inlet:{getAttribute:k=>k==='data-mtn-inlet-node'?id:'b1'},
    confirm(){return confirmed;},mountainStatus(){},mountainSaveMutation(label,mutate){saves++;mutate(draft);}};
  vm.createContext(ctx);vm.runInContext('(function(){'+code+'})()',ctx);
  assert.equal(saves,0);assert.equal(JSON.stringify(draft),before);
  confirmed=true;vm.runInContext('(function(){'+code+'})()',ctx);
  assert.equal(saves,1);
  assert.equal(draft.network.zoneInlets[0].outsideZoneConfirmed,true);
});

test('pressure trial uses individual terminal pressure and agrees with formal duty head', () => {
  const draft = outletDraft();
  draft.network.nodes.forEach(n=>{n.elevationM=0;n.elevationSource='manual-survey-entry';});
  draft.network.outletDemands[1].requiredInletPressureM=30;
  const limits=draft.operation.designLimits;
  Object.assign(limits,{safetyFactor:1,sourcePressureHeadM:20,
    zoneElevationMById:Object.fromEntries(draft.network.outletDemands.map(d=>[d.id,0]))});
  const flow=Flow.calculate(draft),sizing=Size.calculate(flow,1.5,{network:draft.network,designLimits:limits});
  const elevated=Loss.withElevation(draft,Loss.calculate(draft,flow,sizing));
  const trial=Loss.checkSupply(elevated,{sourcePressureHeadM:20,outletPressureHeadM:10,localLossAllowanceM:0});
  const H=require('../terrain/mountain-network-hydraulics.js');
  const formal=H.analyze(Assembly.mountainPlanFromDraft(draft,'plot-outlet'));
  assert.equal(trial.ok,true);
  assert.equal(trial.allPathsSufficient,false);
  assert.equal(trial.worst.requiredInletPressureM,30);
  assert(Math.abs(trial.worst.requiredSourcePressureHeadM-formal.groupRows[0].totalRequiredHeadM)<1e-9);
  assert.equal(Loss.checkSupply(elevated,{sourcePressureHeadM:20,localLossAllowanceM:0}).ok,true);
  const invalid=structuredClone(elevated);invalid.paths[0].requiredInletPressureM=-1;
  assert.equal(Loss.checkSupply(invalid,{sourcePressureHeadM:20,outletPressureHeadM:10,localLossAllowanceM:0}).ok,false);
  const zoned=structuredClone(draft);
  zoned.operation.flowMode='zones';
  zoned.network.zoneInlets=zoned.network.outletDemands.map(d=>({zoneId:d.id,valveDeviceId:d.valveDeviceId,segmentId:d.segmentId}));
  zoned.operation.zoneParams=Object.fromEntries(zoned.network.outletDemands.map(d=>[d.id,{requiredInletPressureM:d.requiredInletPressureM}]));
  const zoneTrial=Loss.checkSupply(Loss.withElevation(zoned,Loss.calculate(zoned,flow,sizing)),
    {sourcePressureHeadM:20,outletPressureHeadM:10,localLossAllowanceM:0});
  assert.equal(zoneTrial.allPathsSufficient,false);
  assert.equal(zoneTrial.worst.requiredInletPressureM,30);
});

test('inactive terminal demands survive merge, T-junction and extension attempts unchanged', () => {
  const original=outletDraft();
  const switched=Routes.switchFlowMode(original,'zones').draft;
  const id=switched.network.segments.find(s=>s.id==='b1').toNodeId;
  const before=JSON.stringify(switched);
  for(const target of [[50,0],[30,0]]) {
    const result=Routes.moveNode(switched,id,target,{snapToleranceM:0.1});
    assert.equal(result.ok,false);
    assert.equal(result.error,'demand-endpoint-locked');
  }
  for(const devices of [undefined,switched.devices]) {
    const result=Routes.addRoute(switched.network,'branch',[[20,20],[20,30]],{id:'extra',devices,snapToleranceM:0.1});
    assert.equal(result.ok,false);
    assert.equal(result.error,'demand-endpoint-locked');
  }
  assert.equal(JSON.stringify(switched),before);
  assert.equal(Routes.switchFlowMode(JSON.parse(before),'outlets').ok,true);
  assert.equal(globalThis.RyMountainPlanContract.validate(Assembly.mountainPlanFromDraft(switched,'plot-outlet')).ok,true);
  const zoneDraft=Routes.switchFlowMode(original,'zones').draft;
  zoneDraft.zones=[{id:'z',polygon:zoneDraft.site.boundary,status:'geometry-valid',valveId:null}];
  const linked=Routes.linkZoneInlet(zoneDraft,'z','b1',id).draft;
  const inactiveZone=Routes.switchFlowMode(linked,'outlets').draft;
  assert.equal(Routes.moveNode(inactiveZone,id,[50,0],{snapToleranceM:0.1}).ok,false);
});

test('moving a surveyed terminal invalidates saved elevation maps until explicit reconfirmation', () => {
  const draft=outletDraft(),segment=draft.network.segments.find(s=>s.id==='b1'),nodeId=segment.toNodeId;
  draft.network=Routes.setNodeElevation(draft,nodeId,120).network;
  draft.operation.designLimits.zoneElevationMById[draft.network.outletDemands[0].id]=120;
  draft.operation.designLimits.elevationBeforeFlat={sourceElevationM:0,
    zoneElevationMById:{[draft.network.outletDemands[0].id]:120}};
  const before=JSON.stringify(draft);
  const moved=Routes.moveNode(draft,nodeId,[20,25],{snapToleranceM:0.1});
  assert.equal(moved.ok,true);
  assert.equal(JSON.stringify(draft),before);
  const restored=JSON.parse(JSON.stringify(moved.draft));
  const node=restored.network.nodes.find(n=>n.id===nodeId);
  assert.equal(node.elevationM,120);
  assert.equal(node.elevationNeedsReview,true);
  assert.equal(restored.operation.designLimits.zoneElevationMById[restored.network.outletDemands[0].id],null);
  assert.equal(restored.operation.designLimits.elevationBeforeFlat.zoneElevationMById[restored.network.outletDemands[0].id],null);
  const H=require('../terrain/mountain-network-hydraulics.js');
  const rejected=H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet'));
  assert.notEqual(rejected.status,'hydraulics-verified');
  assert(rejected.missingInputs.includes('network.nodes.'+nodeId+'.elevation-review'));
  const vm=require('node:vm'),fs=require('node:fs');
  const source=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainNodeElevation('),source.indexOf('  function mountainHydraulicsInputsFromUI('));
  const ctx={draft:restored};vm.createContext(ctx);vm.runInContext(code,ctx);
  assert.equal(vm.runInContext('mountainHydraulicsElevations(draft).zoneElevationMById[draft.network.outletDemands[0].id]',ctx),null);
  restored.network=Routes.setNodeElevation(restored,nodeId,125).network;
  assert.equal(restored.network.nodes.find(n=>n.id===nodeId).elevationNeedsReview,false);
  const heights=vm.runInContext('mountainHydraulicsElevations(draft)',ctx);
  Object.assign(restored.operation.designLimits,{sourceElevationM:heights.sourceElevationM,
    zoneElevationMById:{...restored.operation.designLimits.zoneElevationMById,[restored.network.outletDemands[0].id]:125}});
  // The original fixture's authored source height is still valid; the changed
  // terminal now uses the explicitly confirmed new height.
  assert.equal(H.analyze(Assembly.mountainPlanFromDraft(restored,'plot-outlet')).status,'hydraulics-verified');
});

test('moving a surveyed source invalidates source height and trial until reconfirmed', () => {
  const draft=outletDraft();
  draft.network.nodes.forEach(n=>{n.elevationM=0;});
  const sourceId=draft.devices.find(d=>d.kind==='reservoir').nodeId;
  const moved=Routes.moveNode(draft,sourceId,[-15,0],{snapToleranceM:0.1});
  assert.equal(moved.draft.operation.designLimits.sourceElevationM,null);
  const f=Flow.calculate(moved.draft),s=Size.calculate(f,1.5,{network:moved.draft.network,designLimits:moved.draft.operation.designLimits});
  const trial=Loss.withElevation(moved.draft,Loss.calculate(moved.draft,f,s));
  assert.equal(trial.ok,false);
  assert.equal(trial.error,'source-elevation-missing');
  const H=require('../terrain/mountain-network-hydraulics.js');
  const rejected=H.analyze(Assembly.mountainPlanFromDraft(moved.draft,'plot-outlet'));
  assert(rejected.missingInputs.includes('network.nodes.'+sourceId+'.elevation-review'));
});

test('plot-bound pipe network without zones calculates from real terminal demands and survives reload', () => {
  const draft = outletDraft();
  const plan = JSON.parse(JSON.stringify(Assembly.mountainPlanFromDraft(draft, 'plot-outlet')));
  assert.equal(globalThis.RyMountainPlanContract.validate(plan).ok, true);
  const H = require('../terrain/mountain-network-hydraulics.js');
  const result = H.analyze(plan);
  assert.equal(result.status, 'hydraulics-verified', JSON.stringify(result));
  assert.equal(result.zoneRows.length, 0);
  assert.equal(result.outletRows.length, 2);
  assert.equal(result.groupRows[0].flowM3h, 30);
  assert.equal(plan.zones.length, 0, 'no fictitious zones are created');
  const D = require('../terrain/terrain-core.js');
  const oldStorage = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) };
  try {
    assert.equal(D.saveMountainDraft('plot-outlet', plan, 0).ok, true);
    const restored = D.loadMountainDraft('plot-outlet');
    assert.equal(restored.zones.length, 0);
    assert.equal(restored.network.outletDemands.length, 2);
    assert.equal(Flow.calculate(restored).designFlowM3h, 30);
    assert.equal(D.loadMountainDraft('another-plot').network.outletDemands, undefined);
  } finally { if (oldStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = oldStorage; }
  const badReference = JSON.parse(JSON.stringify(plan)); badReference.network.outletDemands[0].valveDeviceId = 'missing';
  assert.equal(globalThis.RyMountainPlanContract.validate(badReference).ok, false);
  const unconfirmed = JSON.parse(JSON.stringify(plan)); unconfirmed.network.outletDemands[0].confirmed = false;
  assert.equal(Demand.calculateOutlets(unconfirmed).ok, false);
  const missingSite = JSON.parse(JSON.stringify(plan)); delete missingSite.site;
  assert.equal(Demand.calculateOutlets(missingSite).error, 'site-required');
  assert.notEqual(H.analyze(missingSite).status, 'hydraulics-verified');
  const removed = Routes.removeRoute(plan, 'b1');
  assert.equal(removed.ok, true);
  assert.equal(removed.draft.network.outletDemands.length, 1);
  assert.equal(Flow.calculate(removed.draft).designFlowM3h, 18);
});

test('a demand endpoint can move freely but cannot extend or merge into a junction', () => {
  const draft = outletDraft(), before = JSON.stringify(draft);
  const segment = draft.network.segments.find(s => s.id === 'b1');
  const endpoint = draft.network.nodes.find(n => n.id === segment.toNodeId);
  const extend = Routes.addRoute(draft.network, 'branch', [endpoint.point, [20,30]], {id:'extra',snapToleranceM:0.1});
  assert.equal(extend.ok, false);
  assert.equal(extend.error, 'demand-endpoint-locked');
  for (const target of [[50,0],[30,0]]) {
    const merged = Routes.moveNode(draft, endpoint.id, target, {snapToleranceM:0.1});
    assert.equal(merged.ok, false);
    assert.equal(merged.error, 'demand-endpoint-locked');
  }
  assert.equal(JSON.stringify(draft), before);
  const moved = Routes.moveNode(draft, endpoint.id, [20,25], {snapToleranceM:0.1});
  assert.equal(moved.ok, true);
  assert.equal(Flow.calculate(moved.draft).designFlowM3h, 30);
});

test('switching demand modes releases inactive handles and preserves both modes across reload', () => {
  const original = outletDraft(), before = JSON.stringify(original);
  let draft = Routes.switchFlowMode(original,'zones').draft;
  draft.zones = [{id:'z1',polygon:draft.site.boundary,status:'geometry-valid',valveId:null}];
  const endpoint = draft.network.segments.find(s => s.id === 'b1').toNodeId;
  const linked = Routes.linkZoneInlet(draft,'z1','b1',endpoint);
  assert.equal(linked.ok,true);
  const back = Routes.switchFlowMode(JSON.parse(JSON.stringify(linked.draft)),'outlets');
  assert.equal(back.ok,true);
  assert.equal(Flow.calculate(back.draft).designFlowM3h,30);
  assert.equal(back.draft.network.nodes.find(n=>n.id===endpoint).deviceId,'outlet-valve-'+endpoint);
  assert.equal(back.draft.network.zoneInlets.length,1);
  const zonesAgain = Routes.switchFlowMode(back.draft,'zones');
  assert.equal(zonesAgain.draft.network.nodes.find(n=>n.id===endpoint).deviceId,'valve-z1');
  assert.equal(zonesAgain.draft.network.outletDemands.length,2);
  assert.equal(JSON.stringify(original),before);
});

test('a valid plot without zones can be geometry-ready while invalid sites remain drafts', () => {
  const draft = outletDraft();
  assert.equal(Assembly.planReadiness(draft,'plot-outlet').ok,true);
  assert.equal(Assembly.mountainPlanFromDraft(draft,'plot-outlet').status,'geometry-valid');
  const invalid = structuredClone(draft);
  invalid.site.boundary.outer = [[0,0],[100,100],[100,0],[0,100]];
  assert.equal(Assembly.planReadiness(invalid,'plot-outlet').ok,false);
  delete invalid.site;
  assert.equal(Assembly.planReadiness(invalid,'plot-outlet').ok,false);
  assert.equal(draft.zones.length,0);
});

test('hydraulic and assembly entry points apply the same v2 calibration evidence gate', () => {
  const H = require('../terrain/mountain-network-hydraulics.js');
  const draft = outletDraft();
  const points = [[0,0],[10,0],[10,10],[0,10]];
  Object.assign(draft.basemap.calibration, { evidenceSchema:'runye-basemap-calibration/v2',frameRmsMeters:0,
    controlPointPairs:points.map(p=>({local:p,world:[p[0]+37400000,p[1]+2100000],weight:1})),
    imageToLocal:[1,0,0,1,0,0], imageControlPointPairs:points.map(p=>({image:p,local:p,weight:1})) });
  const plan = Assembly.mountainPlanFromDraft(draft,'plot-outlet');
  assert.equal(Assembly.isCalibrationReady(plan),true);
  assert.equal(H.analyze(plan).status,'hydraulics-verified');
  for (const change of [
    c=>{c.frameRmsMeters=8;}, c=>{delete c.controlPointPairs;},
    c=>{c.frameRmsMeters=0.1;}, c=>{c.imageToLocal[4]=2;}
  ]) {
    const bad = structuredClone(plan); change(bad.basemap.calibration);
    assert.equal(Assembly.isCalibrationReady(bad),false);
    const result=H.analyze(bad);
    assert.notEqual(result.status,'hydraulics-verified');
    assert(result.missingInputs.includes('basemap.calibration'));
  }
});

test('browser hydraulic module resolves assembly after its later script loads', () => {
  const vm = require('node:vm'), fs = require('node:fs');
  const ctx = {
    RyHcCore:require('../hydraulic-calc/hc-core.js'), RyDesignCore:require('../hydraulic-calc/design-core.js'),
    RyMountainFlowDemand:Demand, RyMountainPipeSizing:Size, RyMountainNetworkDraft:Routes, RyMountainBasemap:require('../terrain/mountain-basemap.js')
  };
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(require.resolve('../terrain/mountain-network-hydraulics.js'),'utf8'),ctx);
  const plan = Assembly.mountainPlanFromDraft(outletDraft(),'plot-outlet');
  assert.notEqual(ctx.RyMountainNetworkHydraulics.analyze(plan).status,'hydraulics-verified');
  vm.runInContext(fs.readFileSync(require.resolve('../core/mountain-plan-assembly.js'),'utf8'),ctx);
  assert.equal(ctx.RyMountainNetworkHydraulics.analyze(plan).status,'hydraulics-verified');
});

test('moving an existing zone vertex neither adds a point nor auto-merges a nearby vertex', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const start = source.indexOf('  function mountainFinishVertexDrag()');
  const code = source.slice(start, source.indexOf('  /* [v1171] 中点', start));
  const state = { mountain: { site: { boundary: { outer: [[0,0],[100,0],[100,100],[0,100]], holes: [] } },
    zones: [{ id:'a', polygon: {outer:[[0,0],[50,0],[50,100],[0,100]],holes:[]} },
      { id:'b', polygon: {outer:[[50,0],[100,0],[100,100],[50,100]],holes:[]} }] } };
  const context = { state, canvasView: {w:200}, MountainG: require('../terrain/mountain-zone-geometry.js'),
    mountainVertexDrag: { zoneId:'a', vertexIndex:1, origin:[50,0], point:[0.2,0] },
    drawCanvas() {}, mountainStatus(m) { throw Error(m); }, mountainSaveMutation(label, mutate) { mutate(state.mountain); } };
  vm.runInNewContext(code + '\nmountainFinishVertexDrag();', context);
  assert.equal(state.mountain.zones[0].polygon.outer.length, 4);
  assert.equal(state.mountain.zones[1].polygon.outer.length, 4);
  assert.equal(state.mountain.zones[0].polygon.outer[1][0], 0.2);
  assert.match(source, /mountainMode === 'add-vertex' && !selectedZone.locked/);
});

test('cutting a sprinkler zone preserves its demand parameters and group', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const start = source.indexOf('  function mountainFinishCut(');
  const end = source.indexOf('  /* [v1175]', start);
  const polygon = { outer: [[0,0],[100,0],[100,100],[0,100]], holes: [] };
  const draft = { zones: [{ id: 'a', name: '喷灌区', polygon, status: 'geometry-valid', locked: false }],
    site: { boundary: polygon }, operation: { groups: [{ id: 'g', zoneIds: ['a'] }],
      zoneParams: { a: { mode: 'sprinkler', spacingM: 10, headFlowM3h: 0.2 } } } };
  const before = Demand.calculate(draft.zones, {}, draft.operation.groups, draft.operation.zoneParams);
  const context = { state: { mountain: draft }, mountainCut: { zoneId: 'a', points: [{x:50,y:-10},{x:50,y:110}] },
    MountainG: require('../terrain/mountain-zone-geometry.js'), MountainF: Demand,
    drawCanvas() {}, mountainStatus(message) { if(!message.startsWith('切分预览')) throw new Error(message); },
    mountainSaveMutation(label, mutate) { mutate(draft); } };
  vm.runInNewContext(source.slice(start, end) + '\nmountainFinishCut(); mountainFinishCut(true);', context);
  assert.equal(draft.zones.length, 2);
  const newId = draft.zones[1].id;
  assert.deepEqual(draft.operation.zoneParams[newId], draft.operation.zoneParams.a);
  assert.notEqual(draft.operation.zoneParams[newId], draft.operation.zoneParams.a);
  const after = Demand.calculate(draft.zones, {}, draft.operation.groups, draft.operation.zoneParams);
  assert.equal(after.ok, true);
  assert.equal(after.designFlowM3h, before.designFlowM3h);
});

test('merging zones rejects conflicting irrigation and cleans obsolete parameter IDs', () => {
  const defaults = { tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 2 };
  const params = { b: Object.assign({ mode: 'drip' }, defaults) };
  const before = JSON.stringify(params);
  const merged = Demand.mergeZoneParams(params, defaults, 'a', 'b');
  assert.equal(merged.ok, true);
  assert.equal(Object.hasOwn(merged.zoneParams, 'b'), false);
  assert.equal(JSON.stringify(params), before);
  for (const mismatch of [{ mode: 'sprinkler', spacingM: 10, headFlowM3h: 0.2 },
    Object.assign({ mode: 'drip' }, defaults, { emitterFlowLh: 4 })]) {
    const rejected = Demand.mergeZoneParams({ b: mismatch }, defaults, 'a', 'b');
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error, 'irrigation-params-conflict');
  }
});

test('actual sprinkler count overrides area estimation and edits require reconfirmation', () => {
  const zones = [{ id: 'a', polygon: { outer: [[0,0],[100,0],[100,100],[0,100]], holes: [] } }];
  const params = { a: { mode: 'sprinkler', headCount: 7, headFlowM3h: 0.3 } };
  let result = Demand.calculate(zones, {}, [], params);
  assert.equal(result.ok, true);
  assert.equal(result.zoneFlows[0].headCount, 7);
  assert.equal(result.zoneFlows[0].countSource, 'actual');
  assert.equal(result.zoneFlows[0].flowM3h, 7 * 0.3);
  params.a.headCount = 1.5;
  assert.equal(Demand.calculate(zones, {}, [], params).ok, false);
  params.a.headCount = 7;
  const split = Demand.inheritSplitParams(params, 'a', 'b');
  assert.equal(split.a.countNeedsReview, true);
  assert.equal(split.b.countNeedsReview, true);
  assert.equal(Demand.calculate(zones, {}, [], split).error, 'sprinkler-count-needs-review');
  const merged = Demand.mergeZoneParams({ a: params.a, b: { mode: 'sprinkler', headCount: 3, headFlowM3h: 0.3 } }, {}, 'a', 'b');
  assert.equal(merged.ok, true);
  assert.equal(merged.zoneParams.a.headCount, 10);
});

test('unchecking confirmation and flat mode cannot preserve assumed engineering inputs', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const code = source.slice(source.indexOf('  function mountainNodeElevation('), source.indexOf('  function mountainHydraulicsPlan('));
  const draft = { zones: [{ id: 'z' }], network: { nodes: [], segments: [], zoneInlets: [] }, devices: [],
    operation: { agronomy: { confirmed: true }, designLimits: { flatMode: true, sourceElevationM: 0, zoneElevationMById: { z: 0 } } } };
  const context = { state: { mountain: draft }, $: () => ({ checked: false }),
    mountainInputSeries: () => null, mountainInputNumber: () => null };
  vm.runInNewContext(code, context);
  let read = vm.runInNewContext('mountainHydraulicsInputsFromUI()', context);
  assert.equal(read.agronomy.confirmed, false);
  assert.equal(Object.assign({}, draft.operation.agronomy, read.agronomy).confirmed, false);
  assert.equal(read.designLimits.sourceElevationM, null);
  assert.equal(read.designLimits.zoneElevationMById.z, null);
  draft.operation.designLimits.elevationBeforeFlat = { sourceElevationM: 100, zoneElevationMById: { z: 120 } };
  read = vm.runInNewContext('mountainHydraulicsInputsFromUI()', context);
  assert.equal(read.designLimits.sourceElevationM, 100);
  assert.equal(read.designLimits.zoneElevationMById.z, 120);
});

test('drip-only form replaces retired sprinkler settings only after explicit save and rejects partial overrides', () => {
  const vm=require('node:vm');
  const source=require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainZoneParamsFromUI()'),source.indexOf('  function mountainSyncGroupInput()'));
  const fields={'[data-zp-tape]':'','[data-zp-emitter]':'','[data-zp-flow]':''};
  const row={getAttribute:()=> 'a',querySelector:q=>({value:fields[q]||''})};
  const draft={zones:[{id:'a',polygon:{outer:[[0,0],[10,0],[10,10],[0,10]],holes:[]}}],operation:{groups:[],zoneParams:{a:{mode:'sprinkler',headCount:7,headFlowM3h:.3}}}};
  const before=JSON.stringify(draft);
  const controls={mtnTapeSpacing:{value:'1'},mtnEmitterSpacing:{value:'.5'},mtnEmitterFlow:{value:'2'},mtnZoneParamList:{querySelectorAll:()=>[row]}};
  const ctx={$:id=>controls[id],state:{mountain:draft},MountainF:Demand};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  let read=ctx.mountainZoneParamsFromUI();assert.equal(read.ok,true);assert.equal(read.flow.zoneFlows[0].mode,'drip');
  assert.equal(read.flow.zoneFlows[0].flowM3h,.4);assert.deepEqual(JSON.parse(JSON.stringify(read.zoneParams)),{});
  assert.equal(JSON.stringify(draft),before,'read alone must not erase legacy project data');
  fields['[data-zp-tape]']='2';assert.equal(ctx.mountainZoneParamsFromUI().ok,false);
  fields['[data-zp-emitter]']='.5';fields['[data-zp-flow]']='4';
  read=ctx.mountainZoneParamsFromUI();assert.equal(read.ok,true);assert.equal(read.zoneParams.a.mode,'drip');
  assert.equal(read.flow.zoneFlows[0].flowM3h,.4);
});

test('100 mu cut into 60 and 32 automatically leaves an editable 8 mu zone', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const cutStart = source.indexOf('  function mountainFinishCut(');
  const code = source.slice(cutStart, source.indexOf('  /* [v1175]', cutStart));
  const G = require('../terrain/mountain-zone-geometry.js');
  const polygon = { outer: [[0,0],[100,0],[100,666.67],[0,666.67]], holes: [] };
  const draft = { zones: [{ id: 'a', name: '园区', polygon, status: 'geometry-valid', locked: false }],
    site: { boundary: polygon }, operation: { groups: [], agronomy: {
      tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 2 } } };
  let savedCount = 0;
  const context = { state: { mountain: draft }, MountainG: G, MountainF: Demand,
    drawCanvas() {}, mountainStatus(message) { if(!message.startsWith('切分预览')) throw new Error(message); },
    mountainSaveMutation(label, mutate) { mutate(draft); savedCount++; } };
  vm.runInNewContext(code, context);
  for (const x of [60, 92]) {
    const target = draft.zones.find(z => z.polygon.outer.some(p => p[0] === 100));
    context.mountainCut = { zoneId: target.id, points: [{ x, y: -10 }, { x, y: 680 }] };
    vm.runInNewContext('mountainFinishCut();', context);
    assert.equal(savedCount, draft.zones.length-1);
    vm.runInNewContext('mountainFinishCut(true);', context);
  }
  assert.equal(savedCount, 2);
  assert.equal(draft.zones.length, 3);
  const areas = draft.zones.map(z => G.areaM2(z.polygon) / 666.67).sort((a,b) => a-b);
  [8,32,60].forEach((expected, i) => assert(Math.abs(areas[i] - expected) < 1e-8));
  const remainder = draft.zones.find(z => Math.abs(G.areaM2(z.polygon) / 666.67 - 8) < 1e-8);
  assert.equal(remainder.status, 'geometry-valid');
  assert.equal(remainder.locked, false);
  const reloaded = JSON.parse(JSON.stringify(draft));
  const flows = Demand.calculate(reloaded.zones, reloaded.operation.agronomy, reloaded.operation.groups);
  assert.equal(flows.ok, true);
  assert.equal(flows.zoneFlows.length, 3);
  assert(flows.zoneFlows.some(row => row.zoneId === remainder.id && row.flowM3h > 0));
});

test('parameter panel refreshes after geometry changes and restores saved zone settings', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const code = source.slice(source.indexOf('  function mountainZoneParamDefaults('), source.indexOf('  function mountainZoneParamsFromUI('));
  const box = { innerHTML: '' };
  const draft = { zones: [{ id: 'a', name: 'A', polygon: { outer: [[0,0],[100,0],[100,100],[0,100]], holes: [] } }],
    operation: { zoneParams: { a: { mode: 'drip', tapeSpacingM: 1, emitterSpacingM: .5, emitterFlowLh: 2 } } } };
  const context = { state: { mountain: draft }, mountainZoneParamsSig: '', $: () => box, esc: String,
    MountainG: require('../terrain/mountain-zone-geometry.js') };
  vm.runInNewContext(code + '\nmountainRenderZoneParams(false);', context);
  assert.match(box.innerHTML, /15.00 亩/);
  draft.zones[0].polygon.outer = [[0,0],[50,0],[50,100],[0,100]];
  vm.runInNewContext('mountainRenderZoneParams(false);', context);
  assert.match(box.innerHTML, /7.50 亩/);
  draft.operation.zoneParams.a.emitterFlowLh = 4;
  vm.runInNewContext('mountainRenderZoneParams(false);', context);
  assert.match(box.innerHTML, /data-zp-flow value="4"/);
  box.innerHTML = 'unsaved input';
  vm.runInNewContext('mountainRenderZoneParams(false);', context);
  assert.equal(box.innerHTML, 'unsaved input', 'selection-only refresh preserves unsubmitted inputs');
});

test('switching plots discards hydraulic results even when both revisions match', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const start = source.indexOf('  function loadMountainPlan(');
  const end = source.indexOf('  /* [v512', start);
  const plan = { schema: 'runye-mountain-plan', version: '0.1', plotId: 'B', revision: 4, status:'draft' };
  const context = { state: {}, window:{}, mountainClone:p=>JSON.parse(JSON.stringify(p)), mountainStatus(){}, mountainHydraulicsResult: { revision: 4, result: { designRevision: 4 } },
    mountainZoneParamsSig: 'old', MountainPlan: { validate: () => ({ ok: true }) },
    mountainDraftFromPlan: p => Object.assign({}, p), mountainImageUrl: null,
    mountainRestoreImage() {}, mountainSyncFlowInputs() {}, $: () => null };
  vm.runInNewContext(source.slice(start, end) + '\nloadMountainPlan(' + JSON.stringify(plan) + ', "B");', context);
  assert.equal(context.state.mountain.boundPlotId, 'B');
  assert.equal(context.mountainHydraulicsResult, null);
  assert.equal(context.mountainZoneParamsSig, '');
});

test('drawn routes carry irregular zone demand through branch, main and trunk into a saved head trial', () => {
  const draft = {
    projectId: 'mountain-chain', revision: 0,
    site: { id: 'site', boundary: { outer: [[-20,-10],[40,-10],[40,30],[-20,30]], holes: [] }, features: [] },
    zones: [
      { id: 'a', name: '北坡', status: 'geometry-valid', locked: false, polygon: { outer: [[0,0],[20,0],[20,20],[10,18],[0,20]], holes: [] } },
      { id: 'b', name: '东坡', status: 'geometry-valid', locked: false, polygon: { outer: [[20,0],[30,0],[30,20],[25,18],[20,20]], holes: [] } }
    ],
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { agronomy: { tapeSpacingM: 1, emitterSpacingM: 0.5, emitterFlowLh: 2 },
      groups: [{ id: 'both', zoneIds: ['a', 'b'] }], designLimits: { targetVelocity: 1.5 } },
    drawing: { annotations: [], visibleLayers: [] }
  };
  for (const [kind, vertices, id] of [
    ['trunk', [[-10,0],[0,0]], 'trunk'],
    ['main', [[0,0],[30,0]], 'main'],
    ['branch', [[10,0],[10,10]], 'branch-a'],
    ['branch', [[25,0],[25,10]], 'branch-b']
  ]) {
    const added = Routes.addRoute(draft.network, kind, vertices, { id, snapToleranceM: 0.5 });
    assert.equal(added.ok, true, id);
    draft.network = added.network;
  }
  for (const [zoneId, segmentId] of [['a','branch-a'], ['b','branch-b']]) {
    const segment = draft.network.segments.find(s => s.id === segmentId);
    const linked = Routes.linkZoneInlet(draft, zoneId, segmentId, segment.toNodeId);
    assert.equal(linked.ok, true, zoneId);
    draft.zones = linked.draft.zones;
    draft.devices = linked.draft.devices;
    draft.network = linked.draft.network;
  }
  const sourceNode = draft.network.segments.find(s => s.id === 'trunk').fromNodeId;
  const source = Routes.markSource(draft, sourceNode);
  assert.equal(source.ok, true);
  draft.devices = source.draft.devices;
  draft.network = source.draft.network;
  for (const [nodeId, elevationM] of [
    [sourceNode, 100],
    [draft.network.segments.find(s => s.id === 'branch-a').toNodeId, 105],
    [draft.network.segments.find(s => s.id === 'branch-b').toNodeId, 110]
  ]) {
    const entered = Routes.setNodeElevation(draft, nodeId, elevationM);
    assert.equal(entered.ok, true);
    draft.network = entered.network;
  }
  const flow = Flow.calculate(draft);
  assert.equal(flow.ok, true);
  const byPipe = Object.fromEntries(flow.segmentFlows.map(s => [s.segmentId, s.peakFlowM3h]));
  assert.ok(byPipe.trunk > byPipe['branch-a']);
  assert.ok(byPipe.trunk > byPipe['branch-b']);
  assert.equal(byPipe.trunk, flow.designFlowM3h);
  assert.equal(byPipe['branch-a'] + byPipe['branch-b'], byPipe.trunk);
  const sizing = Size.calculate(flow, draft.operation.designLimits.targetVelocity);
  const friction = Loss.calculate(draft, flow, sizing);
  const elevated = Loss.withElevation(draft, friction);
  assert.equal(sizing.ok, true);
  assert.equal(friction.ok, true);
  assert.equal(elevated.ok, true);
  assert.equal(elevated.paths.length, 2);
  const localLossAllowanceM = 2, outletPressureHeadM = 10;
  const required = elevated.worst.frictionAndRiseM + localLossAllowanceM + outletPressureHeadM;
  draft.operation.designLimits = Object.assign({}, draft.operation.designLimits,
    { sourcePressureHeadM: required - 0.1, outletPressureHeadM, localLossAllowanceM });
  const plan = JSON.parse(JSON.stringify(Assembly.mountainPlanFromDraft(draft, 'plot-chain')));
  assert.deepEqual(globalThis.RyMountainPlanContract.validate(plan).errors, []);
  const savedFlow = Flow.calculate(plan);
  const savedSize = Size.calculate(savedFlow, plan.operation.designLimits.targetVelocity);
  const savedLoss = Loss.calculate(plan, savedFlow, savedSize);
  const savedHead = Loss.checkSupply(Loss.withElevation(plan, savedLoss), plan.operation.designLimits);
  assert.equal(savedHead.ok, true);
  assert.equal(savedHead.allPathsSufficient, false);
  assert.ok(Math.abs(savedHead.worst.marginM + 0.1) < 1e-8);
  assert.equal(savedHead.headVerified, false);
  assert.equal(plan.status, 'draft', 'uncalibrated geometry cannot become an engineering plan');
  // The final verifier must accept the topology created by the real editor,
  // including terminal valves and routes drawn toward the source.
  const Hydraulics = require('../terrain/mountain-network-hydraulics.js');
  plan.frame = { engineeringEligible: true, localToSource: [1,0,0,1,0,0] };
  plan.basemap = { calibration: { status: 'calibrated', rmsMeters: 0,
    controlPointPairs: [[0,0],[100,0],[0,100],[100,100]].map(local=>({local,world:local.slice(),weight:1})) } };
  plan.operation.agronomy.confirmed = true;
  Object.assign(plan.operation.designLimits, { pipeSeriesMm: [50, 63, 90, 110], sdr: 13.6, hazenC: 150,
    targetVelocityMps: 1.5, maxVelocityMps: 2, requiredInletPressureM: 10, sourceElevationM: 100,
    zoneElevationMById: { a: 105, b: 110 }, safetyFactor: 1.1,
    localLossMBySegmentId: Object.fromEntries(plan.network.segments.map(s => [s.id, 0])) });
  const before = JSON.stringify(plan);
  const verified = Hydraulics.analyze(plan);
  assert.deepEqual(verified.errors, []);
  assert.equal(verified.status, 'hydraulics-verified');
  assert.equal(verified.groupRows[0].flowM3h, flow.designFlowM3h);
  assert.equal(JSON.stringify(plan), before);
  plan.network.segments = plan.network.segments.map(s => Object.assign({}, s,
    { fromNodeId: s.toNodeId, toNodeId: s.fromNodeId, vertices: s.vertices.slice().reverse() }));
  const reversed = Hydraulics.analyze(plan);
  assert.equal(reversed.status, 'hydraulics-verified');
  assert.equal(reversed.requiredHeadM, verified.requiredHeadM);
  const broken = JSON.parse(JSON.stringify(plan));
  broken.network.segments.find(s => s.id === 'branch-a').vertices[0][0] += 2;
  const rejected = Hydraulics.analyze(broken);
  assert.notEqual(rejected.status, 'hydraulics-verified');
  assert.equal(rejected.requiredHeadM, null);
  assert(rejected.errors.some(e => e.code === 'segment-endpoint-mismatch'));
});

test('pump selection covers every operating group and invalidates after editing', () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
  const pump = source.slice(source.indexOf('  function mountainPumpSelect()'), source.indexOf('  /* 面板刷新是'));
  const box = { textContent: '', innerHTML: '' };
  let requestedPower;
  const context = { state: { mountain: { revision: 3 } },
    mountainHydraulicsResult: { result: { designRevision: 3, status: 'hydraulics-verified', requiredHeadM: 100,
      groupRows: [{ groupId: 'high-head', flowM3h: 1, requiredHeadM: 100 },
        { groupId: 'high-flow', flowM3h: 100, requiredHeadM: 20 }] } },
    $: () => box, mountainInputNumber: () => 0.6, esc: String,
    mountainFixed: (n, digits) => n.toFixed(digits),
    window: { RyDesignCore: { motor: p => { requestedPower = p; return 11; } } } };
  vm.runInNewContext(pump + '\nmountainPumpSelect();', context);
  assert.equal(requestedPower, 2.725e-3 * 100 * 20 / 0.6);
  assert.match(box.innerHTML, /high-flow Q 100.00/);
  assert.match(box.innerHTML, /high-head Q 1.00/);
  context.state.mountain.revision++;
  vm.runInNewContext('mountainPumpSelect();', context);
  assert.match(box.textContent, /暂无可用校核结果/);
  assert.match(source, /function mountainHydraulicSummaryRefresh\(\)\s*\{\s*mountainPumpSelect\(\);/);
});

// Pipe drawing completion regression coverage.
{
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../terrain/terrain-ui.js'), 'utf8');
const Routes = require('../terrain/mountain-network-draft.js');
const Basemap = require('../terrain/mountain-basemap.js');
function section(start, end) {
  const a = source.indexOf('  function ' + start);
  const b = source.indexOf('  function ' + end, a + 1);
  assert(a >= 0 && b > a);
  return source.slice(a, b);
}
function controls() {
  const nodes = Object.fromEntries(['mtnDrawActions', 'mtnDrawHint', 'mtnDrawFinish', 'mtnDrawBack', 'mtnDrawCancel']
    .map(id => [id, { hidden: true, addEventListener(type, fn) { this[type] = fn; } }]));
  const context = { $: id => nodes[id], mountainMode: 'trunk', mountainCut: null, mountainPipe: null,
    mountainRoad: null, mountainCutPreview: null, drawCanvas() {}, mountainCancelDrawing() {}, mountainStatus() {},
    mountainFinishPipe() {}, mountainFinishRoad() {}, mountainFinishCut() {} };
  vm.createContext(context);
  vm.runInContext(section('mountainExitDrawingMode()', 'mountainInspectObject('), context);
  vm.runInContext(section('mountainInitInteractionTools()', 'initMountainEditor()'), context);
  context.mountainInitInteractionTools();
  return { nodes, context };
}
test('page ships finish/back/cancel controls outside the icon-only toolbar', () => {
  const html = fs.readFileSync(require.resolve('../terrain/index.html'), 'utf8');
  for (const id of ['mtnDrawActions', 'mtnDrawFinish', 'mtnDrawBack', 'mtnDrawCancel']) {
    assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, id);
  }
  /* [v1237] mtnStatus 已迁出工具轨 → 制图区右下角浮层（.t-canvas-wrap 内）。
     原断言「status 在 drawActions 之前」只是「drawActions 不在图标工具轨内」的代理，
     改为直接断言结构：drawActions 在工具轨之后（平级兄弟），status 在画布容器内。 */
  assert(html.indexOf('id="mtnDrawActions"') > html.indexOf('class="t-mountain-tools"'));
  assert(html.indexOf('id="mtnStatus"') > html.indexOf('id="canvasWrap"'));
  assert(!/class="t-mountain-tools"[^>]*>[\s\S]{0,900}?id="mtnStatus"/.test(html), 'mtnStatus 不得回到工具轨内');
});
test('finish controls work without the optional object inspector, in all three pipe modes', () => {
  const { nodes, context: c } = controls();
  for (const kind of ['trunk', 'main', 'branch']) {
    c.mountainMode = kind;
    c.mountainPipe = null; c.mountainDrawActionsRefresh();
    assert.equal(nodes.mtnDrawActions.hidden, false);
    assert.equal(nodes.mtnDrawFinish.disabled, true);
    c.mountainPipe = { kind, points: [{ x: 0, y: 0 }] };
    c.mountainDrawActionsRefresh(); assert.equal(nodes.mtnDrawFinish.disabled, true);
    c.mountainPipe.points.push({ x: 10, y: 0 });
    c.mountainDrawActionsRefresh(); assert.equal(nodes.mtnDrawFinish.disabled, false);
    let finished = 0; c.mountainFinishPipe = () => finished++;
    nodes.mtnDrawFinish.click(); assert.equal(finished, 1);
    let cancelled = 0; c.mountainCancelDrawing = () => cancelled++;
    nodes.mtnDrawCancel.click(); assert.equal(cancelled, 1);
    assert.equal(c.mountainMode, 'select');
    c.mountainPipe.lastClick = { x: 1, y: 1, time: 100 };
    nodes.mtnDrawBack.click();
    assert.equal(c.mountainPipe.points.length, 1);
    assert.equal(c.mountainPipe.lastClick, null);
  }
});
test('double click accepts small screen jitter but fast distinct vertices remain separate', () => {
  const c = {};
  vm.createContext(c);
  vm.runInContext(section('mountainAddDrawingPoint(', 'mountainDrawActionsRefresh()'), c);
  const d = { points: [] };
  const point = (xy, x, y, t) => c.mountainAddDrawingPoint(d, xy, { clientX: x, clientY: y, timeStamp: t });
  assert.equal(point([0, 0], 10, 10, 0), false);
  assert.equal(point([100, 0], 110, 10, 150), false);
  assert.equal(point([101, 1], 112, 11, 300), true);
  assert.equal(d.points.length, 2);
  assert.equal(d.points[1].x, 100);
  d.lastClick = null;
  assert.equal(point([105, 0], 112, 11, 350), false);
  assert.equal(point([108, 0], 115, 11, 1000), false);
  assert.equal(d.points.length, 4);
});
test('batch copies only drip overrides, skips locked zones and preserves groups without saving', () => {
  function row(id,checked,values) {
    const fields=Object.fromEntries(['tape','emitter','flow','group'].map(k=>[k,{value:values[k]||'',validity:{badInput:false}}]));
    fields.batch={checked};return {fields,getAttribute:()=>id,querySelector:q=>fields[q.slice(9,-1)],querySelectorAll:()=>Object.values(fields).filter(f=>f.validity)};
  }
  const a=row('a',false,{tape:'1',emitter:'.25',flow:'.8',group:'g1'}),b=row('b',true,{flow:'2',group:'g2'}),c=row('c',true,{flow:'3',group:'g3'});
  const draft={revision:7,selectedZoneId:'a',zones:[{id:'a'},{id:'b'},{id:'c',locked:true}]},before=JSON.stringify(draft);
  const ctx={state:{mountain:draft},root:{querySelectorAll:()=>[a,b,c]},mountainPendingInputs:{},mountainStatus(){},mountainHydraulicSummaryRefresh(){}};
  vm.createContext(ctx);vm.runInContext(section('mountainBatchZoneParams()', 'mountainConnectionState('),ctx);
  ctx.mountainBatchZoneParams();assert.equal(b.fields.flow.value,'.8');assert.equal(b.fields.tape.value,'1');assert.equal(b.fields.emitter.value,'.25');
  assert.equal(b.fields.group.value,'g2');assert.equal(c.fields.flow.value,'3');assert.equal(JSON.stringify(draft),before);assert.equal(ctx.mountainPendingInputs.zones,true);
  a.fields.flow.validity.badInput=true;a.fields.flow.value='bad';ctx.mountainBatchZoneParams();assert.equal(b.fields.flow.value,'.8');
});

test('visible outlet table saves all branch flows atomically, switches mode, and rejects empty or stale rows', () => {
  function fixture() {
    const draft=outletDraft();draft.network.outletDemands=[];draft.devices=draft.devices.filter(d=>d.kind==='reservoir');
    draft.network.nodes.forEach(n=>{if(n.deviceId && !draft.devices.some(d=>d.id===n.deviceId))n.deviceId=null;});
    draft.operation.flowMode='zones';
    const status={},box={attrs:{},getAttribute(k){return this.attrs[k]||null;},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
    let saved=0;
    const c={state:{mountain:draft},MountainN:Routes,mountainInspect:null,esc:String,
      $:id=>id==='mtnOutletFlowStatus'?status:id==='mtnOutletFlowList'?box:null,mountainStatus(){},
      mountainSaveMutation(label,fn){saved++;fn(draft);draft.revision++;return true;}};
    vm.createContext(c);
    vm.runInContext(section('mountainOutletRows(', 'mountainQuickEstimate()'),c);
    c.mountainRenderOutletFlows(false);
    const data=c.mountainOutletRows(draft);
    const inputs=data.map((r,i)=>({node:r.nodeId,flow:{value:String(i?18:12),validity:{badInput:false},focus(){}},group:{value:''}}));
    box.querySelectorAll=()=>inputs.map(r=>({getAttribute:()=>r.node,querySelector:s=>s==='[data-outlet-flow]'?r.flow:r.group}));
    return {c,box,status,inputs,saves:()=>saved};
  }
  const good=fixture();
  assert.match(good.box.innerHTML,/末端流量/);assert.match(good.box.innerHTML,/m³\/h/);assert.match(good.box.innerHTML,/支管1/);
  assert.equal(good.c.mountainSaveOutletFlows(),true);assert.equal(good.saves(),1);
  assert.equal(good.c.state.mountain.operation.flowMode,'outlets');
  assert.equal(good.c.state.mountain.network.outletDemands.reduce((s,d)=>s+d.flowM3h,0),30);
  assert(good.c.state.mountain.network.outletDemands.every(d=>d.groupId==='默认同时运行'));
  assert.equal(Flow.calculate(good.c.state.mountain).designFlowM3h,30,'drawing flow and quick estimate share the saved simultaneous group');
  assert(good.c.state.mountain.network.outletDemands.every(d=>d.pressureAssumedForEstimate));
  const bad=fixture(),before=JSON.stringify(bad.c.state.mountain);bad.inputs[1].flow.value='';
  assert.equal(bad.c.mountainSaveOutletFlows(),false);assert.equal(bad.saves(),0);assert.equal(JSON.stringify(bad.c.state.mountain),before);
  bad.inputs[1].flow.value='18';bad.inputs[0].flow.validity.badInput=true;
  assert.equal(bad.c.mountainSaveOutletFlows(),false);assert.equal(bad.saves(),0);
  const stale=fixture();stale.c.state.mountain.network.segments.find(s=>s.id==='b1').kind='main';
  assert.equal(stale.c.mountainSaveOutletFlows(),false);assert.equal(stale.saves(),0);assert.match(stale.status.textContent,/重新载入/);
});
for (const kind of ['trunk', 'main', 'branch']) {
  test(kind + ': completing drawing saves a real route; failed persistence retains pending vertices', () => {
    const drawing = { kind, points: [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 40 }] };
    const draft = { site: { id: 'site', boundary: { outer: [[0,0],[100,0],[100,100],[0,100]], holes: [] }, features: [] },
      devices: [], network: { nodes: [], segments: [], zoneInlets: [] } };
    let saves = 0;
    const c = { mountainPipe: drawing, mountainMode: kind, $: () => null, mountainDrawingPointerId: null, MountainN: Routes, MountainA: Basemap,
      state: { mountain: draft }, mountainClone: o => JSON.parse(JSON.stringify(o)), mountainSnapTolM: () => .01,
      drawCanvas() {}, mountainStatus() {}, mountainSaveMutation(label, fn) { saves++; fn(draft); return true; } };
    vm.createContext(c);
    vm.runInContext(section('mountainExitDrawingMode()', 'mountainDrawActionsRefresh()'), c);
    vm.runInContext(section('mountainFinishPipe()', 'mountainFinishVertexDrag()'), c);
    c.mountainFinishPipe();
    assert.equal(saves, 1); assert.equal(c.mountainPipe, null);
    assert.equal(c.mountainMode, 'select');
    assert.equal(draft.network.segments[0].kind, kind);
    assert.equal(draft.network.segments[0].vertices.length, 3);
    c.mountainPipe = drawing;
    c.mountainMode = kind;
    draft.network = { nodes: [], segments: [], zoneInlets: [] };
    let failedSaves = 0;
    c.mountainSaveMutation = () => { failedSaves++; return false; };
    c.mountainFinishPipe();
    assert.equal(failedSaves, 1);
    assert.equal(c.mountainPipe, drawing);
    assert.equal(c.mountainMode, kind);
    assert.equal(c.mountainPipe.points.length, 3);
  });
}

}
