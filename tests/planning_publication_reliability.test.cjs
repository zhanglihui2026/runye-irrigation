'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
function world() {
  const data = new Map();
  const w = { console, document: { readyState: 'loading', activeElement: null, getElementById: () => null, addEventListener() {} },
    addEventListener() {}, setTimeout() {}, clearTimeout() {}, setInterval() {}, atShowToast() {}, ppRender() {},
    localStorage: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) } };
  w.window = w; w.globalThis = w; vm.createContext(w);
  vm.runInContext(read('core/plot-library-store.js'), w);
  vm.runInContext(read('core/trunk-schema.js'), w);
  const trunk = { schema: w.RyTrunkSchema.VERSION, coordinateSystem: 'GCJ-02', revision: 1,
    trunks: [{ id: 'T1', main: true, points: [{ lat: 18, lng: 109 }, { lat: 18.001, lng: 109 }], params: { dn: 100 } }] };
  w.RyPlotLibraryStore.replace([{ id: 'P', trunk }], null); w.currentPlotId = 'P';
  return w;
}
test('总管结束：失败保留草稿，成功才清除并退出', () => {
  const src = read('mod/plot-editor.js');
  const body = src.slice(src.indexOf('  function ppFinishPlotTrunk(){'), src.indexOf('  window.ppFinishPlotTrunk='));
  const w = { ppState: { currentLine: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mode: 'trunk' },
    ppCommitPlotTrunk: () => false, ppRender() {}, ppUpdateAutoPipeButton() {}, ppSetMode(mode) { this.ppState.mode = mode; } };
  vm.createContext(w); vm.runInContext(body, w);
  assert.equal(vm.runInContext('ppFinishPlotTrunk()', w), false); assert.equal(w.ppState.currentLine.length, 2);
  w.ppCommitPlotTrunk = () => true; w.ppSetMode = mode => { w.ppState.mode = mode; };
  assert.equal(vm.runInContext('ppFinishPlotTrunk()', w), true); assert.equal(w.ppState.currentLine.length, 0); assert.equal(w.ppState.mode, 'main');
});
test('总管面板CAS：读取后别人修改路线，本次写入拒绝而非覆盖', () => {
  const w = world(), store = w.RyPlotLibraryStore, replace = store.replace;
  vm.runInContext(read('mod/pp-trunk-panel.js'), w);
  let injected = false;
  store.replace = (plots, expected) => {
    if (!injected) {
      injected = true; const s = store.read(); s.plots[0].trunk.revision++;
      s.plots[0].trunk.trunks[0].points.push({ lat: 18.002, lng: 109 });
      assert.equal(replace(s.plots, s.revision).ok, true);
    }
    return replace(plots, expected);
  };
  assert.equal(w.RyPpTrunkOdWrite.setTrunkOd(180).ok, false);
  assert.equal(store.read().plots[0].trunk.trunks[0].points.length, 3);
  assert.equal(store.read().plots[0].trunk.trunks[0].params.dn, 100);
});
test('改径回滚写入失败不得谎报已全量回滚', () => {
  const w = world(), store = w.RyPlotLibraryStore;
  Object.assign(w, { tlManualCals: { front: 100 }, computeThreeLevel: () => ({ zoneAreas: [1] }),
    tlMapTrunkLen: () => ({ plotId: 'P', revision: 1, dnById: { T1: 100 } }),
    tlDiagramData: {}, tlMapGroupHydraulicsOf: () => ({ head: 10, estimated: true }),
    RyTlAutoEdits: { geometryKey: () => 'g', beginBatch() {}, endBatch() {} } });
  vm.runInContext(read('mod/pp-trunk-panel.js').replace('root.RyPpTrunkPanel = {', 'root.auditApply=applyCombo;root.auditState=st;root.RyPpTrunkPanel = {'), w);
  w.auditState.advice = { ok: true, groups: [[0]], pids: ['front'], baseCalibers: { front: 100 }, design: { front: 100 },
    geometryKey: 'g', areasKey: '[1]', frontFromMapTrunk: true, trunkPlotId: 'P', trunkRevision: 1 };
  const replace = store.replace; let calls = 0;
  store.replace = (p, r) => ++calls === 2 ? { ok: false, error: 'quota-injected' } : replace(p, r);
  const out = { textContent: '' }; w.auditApply({ front: 180 }, out);
  assert.equal(store.read().plots[0].trunk.trunks[0].params.dn, 180);
  assert.match(out.textContent, /回滚未完成/); assert.doesNotMatch(out.textContent, /已全量回滚/);
  assert.equal(w.auditState.advice, null);
});
test('卫星底图：同顶点数的边界移动也重新验证对齐', () => {
  const w = world(); let poly = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }], count = 0;
  const s = w.RyPlotLibraryStore.read(); Object.assign(s.plots[0], { geo: { refLat: 18, refLng: 109 }, polyLatLng: [[18, 109], [18, 109.001], [18.001, 109]] });
  w.RyPlotLibraryStore.replace(s.plots, s.revision); w.ppGetPolyPts = () => poly;
  w.RyTrunkGeo = { autoSign: () => { count++; return poly[0].x === 0 ? { ok: true, sign: 1, rms: 0 } : { ok: false, why: 'not-aligned' }; } };
  vm.runInContext(read('mod/pp-satbase.js'), w);
  assert.equal(w.RyPpSatbase._align().ok, true); poly = poly.map(p => ({ x: p.x + 1000, y: p.y }));
  assert.equal(w.RyPpSatbase._align().ok, false); assert.equal(count, 2);
});
function publication(w) {
  vm.runInContext(read('mod/flow-publication.js'), w);
  const owner = w.RyPlotLibraryStore.read().plots[0];
  const net = { plotId: 'P', diagramGeometrySig: 'geo', hydraulicSignature: 'inputs', sourcePos: { lat: 18, lng: 109 } };
  net.flowPresentation = w.RyFlowPublication.create(net, [[0], [1]], [
    { flow: 20, head: 30, totalLoss: 3, frontLoss: 1, mainLoss: 1, branchLoss: 1, trunkAdvice: { ok: true, od: 100 } },
    { flow: 40, head: 25, totalLoss: 2, trunkAdvice: { ok: true, od: 100 } }], owner);
  return { net, owner };
}
test('发布快照冻结水源/组流量/扬程；改总管、参数或图面必须重新生成', () => {
  const w = world(), { net, owner } = publication(w), R = w.RyFlowPublication;
  assert.equal(R.inspect(net, owner, 'inputs').ok, true);
  assert.equal(net.flowPresentation.results[0].head, 30); assert.equal(net.flowPresentation.source.lat, 18);
  assert.equal(R.inspect(net, owner, 'new-inputs').ok, false);
  const changed = structuredClone(owner); changed.trunk.revision++;
  assert.equal(R.inspect(net, changed, 'inputs').ok, false);
  assert.equal(R.inspect(net, owner, 'inputs', { poly: [] }).ok, false);
  assert.throws(() => R.create(net, [[0]], [{ flow: 20, head: NaN }], owner), /尚未算出/);
});
test('两页共用冻结结果和卡片：实时引擎变化不串入卡片，水泵扬程不等同管损', () => {
  const w = world(), { net } = publication(w);
  w.RyIrrigationDataStore = { readNetworkLayoutForPlot: id => id === 'P' ? net : null };
  w.tlHydraulicInputSignature = () => 'inputs';
  w.tlMapGroupHydraulicsOf = () => { throw Error('must not recompute published cards'); };
  vm.runInContext(read('mod/map-flow-demo.js'), w);
  const card = w.RyMapFlowDemo.getPublishedCard(0, 'P');
  const p = net.flowPresentation;
  const mapCard = w.RyMapFlowDemo.buildGroupCard({ manual: p.groups, total: 2, nPer: 1, gCount: 2, flowPresentation: p }, 0);
  assert.equal(card.html, mapCard.html); assert.match(card.html, /20\.00 m³\/h/); assert.match(card.html, /30\.00 m/);
  assert.match(card.html, /管损 3\.00 m/); assert.match(card.html, /扬程王/);
  assert.equal(w.RyMapFlowDemo.getPublishedCard(0, 'OTHER').ok, false);
  assert.match(read('tl-workspace/tl-workspace.js'), /getPublishedCard\(g,global.currentPlotId\)/);
});

test('发布沿用真实寻路：连接完整才允许发布，反向画总管仍从水源出发', () => {
  const w = world(); vm.runInContext(read('mod/map-flow-demo.js'), w);
  const ll = (x, y) => [18 + y / 110540, 109 + x / (111320 * Math.cos(18 * Math.PI / 180))];
  const net = { flowPresentation: { groups: [[0]], source: {lat:18,lng:109}, trunk: { trunks: [{points:[ll(0,100),ll(0,0)]}] } },
    routeGeometry: {mains:[[ll(0,50),ll(100,50)]], branches:[[ll(50,40),ll(50,60)]],
      nodes:[{kind:'main',mi:0,ll:ll(0,50)}],valves:[{mi:0,zi:0,ll:ll(50,50)}]} };
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok, true);
  net.routeGeometry.nodes[0].ll=ll(80,90);
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok, false);
});

test('水源与发布管网一起提交：失败不改水源，成功保留完整发布快照', () => {
  // Reuse the existing map-capture fixture, with the real capture transaction.
  const src=read('tests/data_bridge_stores.test.cjs');
  const helper=src.slice(src.indexOf('function makePartitionCaptureContext('),src.indexOf("test('economic settings store"));
  const sandbox={fs,path,vm,assert,ROOT:path.join(__dirname,'..')};vm.createContext(sandbox);
  vm.runInContext(helper+';globalThis.makeCapture=makePartitionCaptureContext;',sandbox);
  const source={lat:18.2,lng:109.5}, packet={version:1,trunk:null,results:[{flow:20,head:30}]};
  const failed=sandbox.makeCapture();
  const readFailed=failed.RyPlotLibraryStore.read;
  failed.RyPlotLibraryStore.read=()=>JSON.parse(JSON.stringify(readFailed()));
  assert.equal(failed.RyMapPartition.capture({plotId:'plot-1',sourcePos:source,flowPresentation:packet},null).ok,false);
  assert.equal(failed.RyPlotLibraryStore.read().plots[0].waterSource,undefined);
  let committed;
  const ok=sandbox.makeCapture({replace:plots=>{committed=plots;return {ok:true};}});
  assert.equal(ok.RyMapPartition.capture({plotId:'plot-1',sourcePos:source,flowPresentation:packet},null).ok,true);
  assert.deepEqual(JSON.parse(JSON.stringify(committed[0].waterSource)),source);
  assert.deepEqual(JSON.parse(ok.__networkRaw).flowPresentation,packet);
});

test('两列四排共用主管：发布适配必须保留阀门取水锚点与连接短管',()=>{
  const w=world();vm.runInContext(read('mod/map-flow-demo.js'),w);
  const ll=(x,y)=>[18+y/110540,109+x/(111320*Math.cos(18*Math.PI/180))];
  const net={flowPresentation:{groups:Array.from({length:8},(_,i)=>[i]),source:{lat:18,lng:109},trunk:{trunks:[{points:[ll(0,0),ll(0,170)]}]}},routeGeometry:{mains:[],branches:[],nodes:[],valves:[]}};
  for(let row=0;row<4;row++){
    const y=20+row*40;net.routeGeometry.mains.push([ll(0,y),ll(100,y)]);
    net.routeGeometry.nodes.push({kind:'main',mi:row,ll:ll(0,y)});
    for(let col=0;col<2;col++){
      const x=25+col*50,zi=row*2+col;
      net.routeGeometry.branches.push([ll(x-20,y+10),ll(x+20,y+10)]);
      net.routeGeometry.valves.push({mi:row,zi,ll:ll(x,y+10),anchorLL:ll(x,y)});
    }
  }
  const before=JSON.stringify(net);
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok,true);
  const routes=w.RyMapFlowDemo.routesOfPublication(net);
  assert.equal(routes.missing.length,0);assert.equal(new Set(routes.routes.map(r=>r.zi)).size,8);
  assert.equal(JSON.stringify(net),before,'寻路不得为通过而移动原始节点或管线');
  net.flowPresentation.source=null;
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok,true,'未标水源不阻断演示');
  net.flowPresentation.source={lat:19,lng:110};
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok,true,'独立水源标记不决定动画拓扑');
  net.routeGeometry.valves[7].anchorLL=ll(75,180);
  assert.equal(w.RyMapFlowDemo.validatePublication(net).ok,false,'真实断开的锚点仍拒绝');
});

test('发布允许未标水源：不伪造水源坐标或改写水力结果',()=>{
  const w=world(),{net,owner}=publication(w);net.sourcePos=null;
  const packet=w.RyFlowPublication.create(net,[[0]],[{flow:20,head:30}],owner);
  assert.equal(packet.source,null);assert.equal(packet.results[0].head,30);
});

test('规划总管长度不受地图当前地块影响，也不要求地图宿主就绪',()=>{
  const w=world();vm.runInContext(read('mod/trunk-geo.js'),w);
  const src=read('mod/inline-09.js');
  const begin=src.indexOf('function tlMapTrunkLen()');
  vm.runInContext(src.slice(begin,src.indexOf('/* [v1020 待办④]',begin)),w);
  w.RyMapHost={currentPlotId:()=> 'OTHER'};
  const a=w.tlMapTrunkLen();assert(a&&a.len>0);assert.equal(a.plotId,'P');
  delete w.RyMapHost;
  assert.equal(w.tlMapTrunkLen().len,a.len);
  w.currentPlotId=null;assert.equal(w.tlMapTrunkLen(),null,'未选规划地块仍拒绝猜测归属');
});

test('轻微倾斜主管：45度连接外观不能把取水锚点算到真实管线外',()=>{
  const src=read('mod/inline-09.js');
  const body=src.slice(src.indexOf('  function tlValveConnPt(v){'),src.indexOf('  valves.forEach(function(v){ if(v.ax'));
  const w={mainPipes:[[{x:0,y:0},{x:100,y:5}]]};vm.createContext(w);vm.runInContext(body,w);
  const q=w.tlValveConnPt({x:80,y:10});
  assert(q);assert(Math.abs(q.y-q.x*0.05)<1e-9,'锚点严格在真实斜主管上');
});

test('阀门跟随支管弧长中点和显示位移，取水锚点跟随主管',()=>{
  const src=read('mod/plot-editor.js');
  const body=src.slice(src.indexOf('  function ppGetPipeDisplayGeometry('),src.indexOf('  try { window.ppGetPipeDisplayGeometry='));
  const w={PP_MAIN_BRANCH_GAP_M:20};vm.createContext(w);vm.runInContext(body,w);
  const main=[[{x:0,y:0},{x:100,y:0}]],branch=[[{x:0,y:0},{x:100,y:0}]];
  const out=w.ppGetPipeDisplayGeometry(main,branch,[{x:42,y:2}],20);
  assert.equal(out.valves[0].x,50);
  assert.equal(out.valves[0].y,(out.branch[0][0].y+out.branch[0][1].y)/2);
  assert.equal(out.valveAnchors[0].y,out.main[0][0].y);
  assert.equal(branch[0][0].y,0,'显示偏移不得移动实体支管');
});
