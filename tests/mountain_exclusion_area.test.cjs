'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const G=require('../terrain/mountain-zone-geometry.js');
const D=require('../terrain/mountain-flow-demand.js');
const F=require('../terrain/mountain-network-flow.js');
const L=require('../terrain/mountain-head-loss.js');
const Routes=require('../terrain/mountain-network-draft.js');
const fs=require('node:fs'),vm=require('node:vm');
const rectangle=(x,y,w,h)=>({outer:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]],holes:[]});
const feature=(id,p)=>({id,kind:'exclude',geometry:{type:'polygon',...p},source:{kind:'manual',ref:'test'},locked:false,excludeFromIrrigation:true});
const site=(...p)=>({boundary:rectangle(0,0,100,100),features:p.map((p,i)=>feature('x'+i,p))});
const area=s=>G.irrigationArea(s.boundary,s);
function near(actual,expected){assert(Math.abs(actual-expected)<1e-6,actual+' != '+expected);}
test('重叠扣除只扣一次，横穿道路留下两块可灌溉地仍是同一工程',()=>{
 const s=site(rectangle(40,0,20,100),rectangle(50,20,20,40));
 const before=JSON.stringify(s);near(area(s),7600);near(area(JSON.parse(before)),7600);assert.equal(JSON.stringify(s),before);
});
test('凹多边形、园区洞、扣除面自身的洞与重复嵌套面按集合处理',()=>{
 let s=site(rectangle(10,10,50,50),rectangle(20,20,10,10));near(area(s),7500);
 s.boundary.holes=[rectangle(15,15,5,5).outer];near(area(s),7500);
 s=site({...rectangle(10,10,50,50),holes:[rectangle(20,20,10,10).outer]});near(area(s),7600);
 s={boundary:{outer:[[0,0],[100,0],[100,20],[20,20],[20,100],[0,100]],holes:[]},features:[feature('x',rectangle(10,10,50,50))]};near(area(s),2700);
});
test('相交斜边的分带必须包含交点，细窄区域不能被采样跳过',()=>{
 const triangle={outer:[[0,0],[100,0],[50,100]],holes:[]};
 near(area(site(triangle, {outer:[[0,100],[100,100],[50,0]],holes:[]})),2500);
 near(area(site(rectangle(50,0,.1,100))),9990);
 near(area(site(rectangle(0,0,100,100))),0);
 near(area(site(rectangle(200,0,50,50))),10000);
});
test('工程大坐标与贴边扣除稳定；无效扣除面不能退回毛面积',()=>{
 const s={boundary:rectangle(37400000,2100000,100,100),features:[feature('x',rectangle(37400040,2100000,20,100))]};near(area(s),8000);
 const bad=site({outer:[[0,0],[100,100],[100,0],[0,100]],holes:[]});assert(Number.isNaN(area(bad)));
 const zones=[{id:'z',polygon:bad.boundary}];assert.equal(D.calculate(zones,{tapeSpacingM:1,emitterSpacingM:1,emitterFlowLh:1},[],{},bad).ok,false);
});
function draft(){
 let d={site:site(rectangle(40,20,20,40)),zones:[{id:'z',polygon:rectangle(0,0,100,100)}],devices:[],network:{nodes:[],segments:[],zoneInlets:[]},
 operation:{flowMode:'zones',agronomy:{tapeSpacingM:1,emitterSpacingM:1,emitterFlowLh:1},groups:[],zoneParams:{}}};
 for(const [id,kind,points] of [['t','trunk',[[0,0],[10,0]]],['m','main',[[10,0],[20,0]]],['b','branch',[[20,0],[20,50]]]]){
 const r=Routes.addRoute(d.network,kind,points,{id,snapToleranceM:.01});assert(r.ok);d.network=r.network;}
 d=Routes.markSource(d,d.network.segments.find(s=>s.id==='t').fromNodeId).draft;
 const b=d.network.segments.find(s=>s.id==='b');
 d.devices.push({id:'valve',kind:'valve',nodeId:b.toNodeId});d.network.zoneInlets=[{zoneId:'z',valveDeviceId:'valve',segmentId:'b'}];return d;
}
test('净面积驱动支管/主管/总管流量与统一初估；删除扣除恢复，直接流量不缩放',()=>{
 let d=draft();const before=JSON.stringify(d),r=F.calculate(d);assert(r.ok,JSON.stringify(r));near(r.designFlowM3h,9.2);
 r.segmentFlows.forEach(p=>near(p.peakFlowM3h,9.2));
 const estimate=L.estimate(d);assert(estimate.ok,JSON.stringify(estimate));near(estimate.designFlowM3h,9.2);
 assert.equal(JSON.stringify(d),before);d.site.features=[];near(F.calculate(d).designFlowM3h,10);
 d=draft();const b=d.network.segments.find(s=>s.id==='b');
 d=Routes.setOutletDemand(d,'b',b.toNodeId,{flowM3h:12,requiredInletPressureM:10,groupId:'together'}).draft;
 d.operation.flowMode='outlets';near(F.calculate(d).designFlowM3h,12);
});
test('真实 UI 提交函数拒绝自交/越界/覆盖整区，保存扣除记录而不改分区 ID 或管网',()=>{
 const src=fs.readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
 const start=src.indexOf('  function mountainFinishExclusion()'),end=src.indexOf('  function mountainFinishRoad()',start);
 let d=draft();d.site.features=[];let saved=0,message='';
 const c={state:{mountain:d},MountainG:G,MountainA:require('../terrain/mountain-basemap.js'),mountainRoad:null,
 mountainClone:o=>JSON.parse(JSON.stringify(o)),mountainStatus:s=>{message=s;},mountainExitDrawingMode(){},
 mountainSaveMutation(label,fn){saved++;fn(d);return true;}};vm.createContext(c);vm.runInContext(src.slice(start,end),c);
 const draw=p=>{c.mountainRoad={exclusion:true,points:p.outer.map(([x,y])=>({x,y}))};vm.runInContext('mountainFinishExclusion()',c);};
 draw(rectangle(-10,0,20,20));assert.equal(saved,0);assert.match(message,/未保存/);
 draw(rectangle(0,0,100,100));assert.equal(saved,0);assert.match(message,/完全覆盖/);
 const zones=JSON.stringify(d.zones),network=JSON.stringify(d.network);draw(rectangle(40,20,20,40));assert.equal(saved,1);assert.equal(d.site.features[0].excludeFromIrrigation,true);
 assert.equal(JSON.stringify(d.zones),zones);assert.equal(JSON.stringify(d.network),network);near(area(d.site),9200);
});
test('退役成组入口拒绝写库，历史组适配器与恢复代码保留',()=>{
 const map=fs.readFileSync(require.resolve('../runye-map-enhance.js'),'utf8');
 const start=map.indexOf('  function doMergeSelected('),end=map.indexOf('\n  function ',start+5);
 let writes=0;const c={groupPlotsFromLibrary(){writes++;throw Error('should not write');}};
 vm.runInNewContext(map.slice(start,end)+';result=doMergeSelected({mergeOpts:{allowGrouping:false},selected:{a:1,b:1}},{});',c);
 assert.equal(c.result.reason,'grouping-retired');assert.equal(writes,0);
 assert.match(fs.readFileSync(require.resolve('../mod/online-map.js'),'utf8'),/allowGrouping:false/);
 assert.doesNotMatch(fs.readFileSync(require.resolve('../runye-nav.js'),'utf8'),/id:\s*'multi-plot'/);
 require('../core/drawing-design-group-adapter.js');
 assert.equal(typeof globalThis.RyDrawingDesignGroupAdapter.fromGroupSnapshot,'function');
});
