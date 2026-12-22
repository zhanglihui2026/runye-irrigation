'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function world(setup) {
  let seq=0; const jobs=new Map(),events={},storage=new Map();
  const w={console, sec:'pipePlanSection',currentPlotId:'A',value:0,cals:{},saves:[],loads:0,
    document:{querySelector:()=>({id:w.sec}),getElementById:()=>null,body:{appendChild(){}},
      createElement:()=>({style:{}}),addEventListener(k,f){(events[k]??=[]).push(f);}},
    setTimeout(f,ms){const id=++seq;jobs.set(id,{f,ms});return id;},clearTimeout(id){jobs.delete(id);},
    setInterval(){return 0;},clearInterval(){},
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  w.window=w;
  w.runyeSaveProject=(silent,key,snapshotOnly)=>{w.saves.push({snapshotOnly});storage.set(key,JSON.stringify({value:w.value,savedAt:new Date().toISOString()}));return !w.failCapture;};
  w.runyeLoadProject=key=>{w.loads++;w.value=JSON.parse(storage.get(key)).value;if(w.failRestore&&w.value===0)return false;w.cals={};return true;};
  w.RyTlAutoEdits={calibersMap:()=>({...w.cals}),clearCaliber:k=>delete w.cals[k],setCaliber(k,v){if(!w.rejectCaliber)w.cals[k]=v;return !w.rejectCaliber;}};
  vm.createContext(w);
  if(setup)setup(w);
  const src=fs.readFileSync(path.join(__dirname,'../runye-undo.js'),'utf8');
  vm.runInContext(src.replace('  global.RyUndo = {','  global.snapshotAll = snapshotAll;\n  global.RyUndo = {'),w);
  return {w,jobs,events,flush(ms){for(const [id,j] of [...jobs])if(ms==null||j.ms===ms){jobs.delete(id);j.f();}},
    push(v){w.value=v;return w.RyUndo.push(w.snapshotAll(),'test');},
    key(target,extra={}){const e={key:'z',ctrlKey:true,target,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};for(const f of events.keydown||[])f(e);return e;}};
}

test('U4 文本框、可编辑区和输入法保留原生撤销，画布快捷键只消费一次',()=>{
  const x=world();x.push(0);x.push(1);
  for(const target of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{isContentEditable:true},{closest:()=>({})}]){
    assert.equal(x.key(target).prevented,undefined);assert.equal(x.w.value,1);
  }
  assert.equal(x.key({tagName:'DIV'},{isComposing:true}).prevented,undefined);
  const e=x.key({tagName:'CANVAS'});assert(e.prevented&&e.stopped);assert.equal(x.w.value,0);
  x.key({tagName:'CANVAS'},{key:'y'});assert.equal(x.w.value,1);
  x.key({tagName:'CANVAS'});x.key({tagName:'CANVAS'},{shiftKey:true});assert.equal(x.w.value,1);
});
test('U4 同页切换地块历史隔离，返回原地块可继续撤销',()=>{
  const x=world();x.push(0);x.push(1);x.w.currentPlotId='B';x.push(10);x.push(11);
  assert(x.w.RyUndo.undo());assert.equal(x.w.value,10);
  x.w.currentPlotId='A';x.w.value=1;assert(x.w.RyUndo.undo());assert.equal(x.w.value,0);
});
test('U4 延迟手势捕获不串入新页面或新地块',()=>{
  for(const switchScope of [w=>w.sec='areaTool',w=>w.currentPlotId='B']){
    const x=world();x.push(0);x.events.pointerdown[0]();x.w.value=1;switchScope(x.w);x.flush(0);
    assert.equal(x.w.RyUndo.depth(),-1);
  }
});
test('U4 输入首次修改前态不被 change 事件覆盖',()=>{
  const x=world();x.push(0);x.w.value=7;x.events.change[0]();x.flush(0);
  assert(x.w.RyUndo.undo());assert.equal(x.w.value,0);assert(x.w.RyUndo.redo());assert.equal(x.w.value,7);
});
test('U4 私有状态采集失败拒绝捕获与撤销，保留模型和游标',()=>{
  const x=world();x.push(0);x.push(1);
  x.w.RyUndo.registerSource({id:'bad',snapshot(){throw Error('unavailable');},restore(){return true;}});
  assert.equal(x.w.snapshotAll(),null);assert.equal(x.w.RyUndo.undo(),false);
  assert.equal(x.w.value,1);assert.equal(x.w.RyUndo.depth(),1);assert.equal(x.w.loads,0);
});
test('U4 纯工程恢复部分失败也回滚，不能只保护复合状态源',()=>{
  const x=world();x.push(0);x.push(1);x.w.failRestore=true;
  assert.equal(x.w.RyUndo.undo(),false);assert.equal(x.w.value,1);assert.equal(x.w.RyUndo.depth(),1);
});
test('U4 管径恢复拒绝不得吞错、不得移动游标',()=>{
  const x=world();x.w.cals={'main-0':110};x.push(0);x.w.cals={};x.push(1);x.w.rejectCaliber=true;
  assert.equal(x.w.RyUndo.undo(),false);assert.equal(x.w.value,1);assert.equal(x.w.RyUndo.depth(),1);
  assert.deepEqual(x.w.cals,{});
});
test('U4 快照不再顺便归档，snapshotOnly 保存不触发历史捕获',()=>{
  const x=world();assert(x.w.saves.every(s=>s.snapshotOnly===true));
  x.push(0);x.w.value=1;x.w.runyeSaveProject(true,'other',true);x.flush(150);
  assert.equal(x.w.RyUndo.depth(),0);
});
test('U4 撤销中取消旧延迟任务，不能再拍一份截断 redo',()=>{
  const x=world();x.push(0);x.events.pointerdown[0]();x.w.value=1;
  assert(x.w.RyUndo.undo());assert.equal(x.w.value,0);x.flush(0);
  assert.equal(x.w.RyUndo.redoDepth(),1);assert(x.w.RyUndo.redo());assert.equal(x.w.value,1);
});
test('U4 UTF-8 字节预算覆盖截尾、去重、30条淘汰、超限与新分支',()=>{
  const x=world();for(let i=0;i<40;i++)x.push('中😀'+i);
  assert.equal(x.w.RyUndo.debug().len,30);
  assert.equal(x.w.RyUndo.budget().current,x.w.RyUndo.dump().reduce((n,r)=>n+r.utf8Bytes,0));
  assert(x.w.RyUndo.undo());x.push('新分支');assert.equal(x.w.RyUndo.redoDepth(),0);
  const b=x.w.RyUndo.budget().current;x.push('新分支');assert.equal(x.w.RyUndo.budget().current,b);
  x.push('x'.repeat(13*1024*1024));assert.equal(x.w.RyUndo.debug().len,1);assert(x.w.RyUndo.budget().oversized);
  assert.equal(x.w.value.length,13*1024*1024,'预算不得删除当前工程');
  x.push('small');assert(x.w.RyUndo.budget().total<=x.w.RyUndo.budget().limit);
});
test('U4 业务日期和大数值不被误当时间戳抹除',()=>{
  const x=world();x.w.value={surveyDate:'2026-01-01T12:00:00Z',amount:1700000000000};
  const obj=JSON.parse(x.w.snapshotAll());assert.equal(obj.value.surveyDate,x.w.value.surveyDate);assert.equal(obj.value.amount,x.w.value.amount);
});

test('U4 大田分区与管路两视图按同一地块时间顺序撤销/重做',()=>{
  const x=world();x.push(0);x.push(1);x.w.sec='tlPipePlanSection';
  x.w.RyUndo.transact('pipe-edit',()=>{x.w.value=2;return true;});
  x.w.sec='pipePlanSection';assert(x.w.RyUndo.undo());assert.equal(x.w.value,1);
  assert(x.w.RyUndo.undo());assert.equal(x.w.value,0);
  x.w.sec='tlPipePlanSection';assert(x.w.RyUndo.redo());assert.equal(x.w.value,1);
  assert(x.w.RyUndo.redo());assert.equal(x.w.value,2);
});
test('U4 同步事务嵌套只记录一步，无变化或失败不入栈',()=>{
  const x=world();x.push(0);
  x.w.RyUndo.transact('outer',()=>{x.w.value=1;return x.w.RyUndo.transact('inner',()=>{x.w.value=2;return true;});});
  assert.equal(x.w.RyUndo.depth(),1);assert(x.w.RyUndo.undo());assert.equal(x.w.value,0);
  x.w.RyUndo.transact('noop',()=>true);assert.equal(x.w.RyUndo.redoDepth(),1);
  x.w.RyUndo.transact('reject',()=>{x.w.value=9;return false;});
  assert.equal(x.w.value,0);assert.equal(x.w.RyUndo.depth(),0);assert.equal(x.w.RyUndo.redoDepth(),1);
  x.w.RyUndo.transact('structured-reject',()=>{x.w.value=8;return {ok:false,error:'rejected'};});
  assert.equal(x.w.value,0);assert.equal(x.w.RyUndo.depth(),0);assert.equal(x.w.RyUndo.redoDepth(),1);
});
test('U4 事务操作前采集失败不执行动作；异常回滚并保留异常',()=>{
  const x=world();x.push(0);x.w.failCapture=true;let called=false;
  assert.equal(x.w.RyUndo.transact('blocked',()=>{called=true;return true;}),null);assert(!called);
  x.w.failCapture=false;assert.throws(()=>x.w.RyUndo.transact('throw',()=>{x.w.value=3;throw Error('domain failure');}),/domain failure/);
  assert.equal(x.w.value,0);assert.equal(x.w.RyUndo.depth(),0);
});
function nodeWorld(){
  const x=world(),w=x.w;
  w.tlDiagramData={mainPipes:[[{x:0,y:0},{x:100,y:0}]],branchPipes:[],valves:[],poly:[]};
  w.RyTlAutoEdits.effPts=()=>w.tlDiagramData.mainPipes[0];w.RyTlAutoEdits.polylineLen=()=>100;
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../tl-workspace/tl-nodes.js'),'utf8'),w);
  w.RyUndo.registerSource({id:'nodes',snapshot:()=>JSON.stringify(w.RyTlNodes._internals.serialize()),restore:s=>w.RyTlNodes.restore(JSON.parse(s))});
  x.push(0);return x;
}
test('U4 真实节点 API 程序化增删、移动、配件、连接也产生可重做历史',()=>{
  const x=nodeWorld(),w=x.w,N=w.RyTlNodes;
  const a=N.addAt('main-0',10),b=N.addAt('main-0',80);
  assert.equal(w.RyUndo.depth(),2);N.setLinkStart(a.id);const link=N.completeLink(b.id);
  assert.equal(N.links().length,1);assert(w.RyUndo.undo());assert.equal(N.links().length,0);
  assert(w.RyUndo.redo());assert.equal(N.links()[0].id,link.id);
  N.moveNode(a.id,30);assert(w.RyUndo.undo());assert.equal(N.nodeById(a.id).atM,10);
  N.setFittings(a.id,{valve:2});assert(w.RyUndo.undo());assert.equal(N.fitTotal(N.nodeById(a.id)),0);
  N.removeNode(b.id);assert.equal(N.links().length,0);assert(w.RyUndo.undo());
  assert(N.nodeById(b.id));assert.equal(N.links().length,1,'级联删除的连线同时恢复');
});
test('U4 节点拖动多次移动只在松手后形成一步',()=>{
  const x=nodeWorld(),w=x.w,N=w.RyTlNodes,a=N.addAt('main-0',10),depth=w.RyUndo.depth();
  x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);
  for(let at=20;at<=60;at+=10)N.moveNode(a.id,at);
  assert.equal(w.RyUndo.depth(),depth);
  x.events.pointerup[0]();x.flush(120);assert.equal(w.RyUndo.depth(),depth+1);
  assert(w.RyUndo.undo());assert.equal(N.nodeById(a.id).atM,10);
  assert(w.RyUndo.redo());assert.equal(N.nodeById(a.id).atM,60);
});
test('U4 恢复器归一化缓存后，下一次点击不能插入空历史',()=>{
  const x=world(),w=x.w;w.cache='old';
  w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,cache:w.cache}));return true;};
  w.runyeLoadProject=key=>{w.value=JSON.parse(w.localStorage.getItem(key)).value;w.cache='normalized';return true;};
  x.push(0);x.push(1);x.push(2);assert(w.RyUndo.undo());assert.equal(w.value,1);
  x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);
  assert(w.RyUndo.undo());assert.equal(w.value,0,'不能因缓存表示差异再次撤到 value=1');
  assert(w.RyUndo.redo());assert.equal(w.value,1);assert(w.RyUndo.redo());assert.equal(w.value,2);
});
function trunkWorld(){
 return world(w=>{
  for(const f of ['core/plot-library-store.js','core/trunk-schema.js','mod/trunk-geo.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),w);
  const base={refLat:18.2,refLng:109.5},poly=[{x:0,y:0},{x:100,y:0},{x:100,y:80},{x:0,y:80}];
  w.__runyeGeoBase=base;w.ppGetPolyPts=()=>poly;
  const ring=poly.map(p=>w.RyTrunkGeo.m2ll(p.x,p.y,base,-1));
  const a={id:'A',name:'地块A',polyLatLng:ring,geo:base},b={id:'B',name:'地块B',note:'保留其他地块'};
  assert(w.RyPlotLibraryStore.replace([a,b],null).ok);
  w.makeTrunk=x=>({schema:w.RyTrunkSchema.VERSION,source:'pp',coordinateSystem:'GCJ-02',revision:1,
   trunks:[{id:'T1',main:true,points:[w.RyTrunkGeo.m2ll(x,0,base,-1),w.RyTrunkGeo.m2ll(x,60,base,-1)],params:{}}]});
  w.writeTrunk=trunk=>{const state=w.RyPlotLibraryStore.read();return w.RyPlotLibraryStore.replace(state.plots.map(p=>p.id==='A'?{...p,trunk}:p),state.revision).ok;};
 });
}
test('U4 地块库总管创建可撤销重做，恢复投影并保留其他地块和单调修订',()=>{
 const x=trunkWorld(),w=x.w;x.push(0);const b=JSON.stringify(w.RyPlotLibraryStore.read().plots[1]);
 assert(w.RyUndo.transact('trunk',()=>w.writeTrunk(w.makeTrunk(10))));
 assert.equal(w.RyUndo.depth(),1);assert(w.RyUndo.undo());
 assert.equal(w.RyPlotLibraryStore.read().plots[0].trunk,undefined);assert.equal(w.__runyeImportedTrunk,null);
 assert(w.RyUndo.redo());let a=w.RyPlotLibraryStore.read().plots[0];assert(a.trunk);
 assert(Math.abs(w.__runyeImportedTrunk.points[0].x-10)<1e-6);assert(Math.abs(w.__runyeImportedTrunk.points[1].y-60)<1e-6);
 const rev=a.trunk.revision;
 assert(w.RyUndo.transact('trunk.edit',()=>{const t=w.makeTrunk(25);t.revision=rev+1;return w.writeTrunk(t);}));
 assert(w.RyUndo.undo());a=w.RyPlotLibraryStore.read().plots[0];assert(a.trunk.revision>rev+1);
 assert(Math.abs(w.__runyeImportedTrunk.points[0].x-10)<1e-6);
 assert.equal(JSON.stringify(w.RyPlotLibraryStore.read().plots[1]),b);
});
test('U4 外部总管修改不能由键盘或撤销按钮覆盖，也不能偷偷入栈',()=>{
 const x=trunkWorld(),w=x.w;x.push(0);w.RyUndo.transact('trunk',()=>w.writeTrunk(w.makeTrunk(10)));
 w.writeTrunk(w.makeTrunk(35));const before=JSON.stringify(w.RyPlotLibraryStore.read().plots),depth=w.RyUndo.depth();
 const target={closest:selector=>selector.includes('#ppUndo')?{}:null};
 x.events.pointerdown[0]({type:'pointerdown',target});x.events.click[0]({type:'click',target});x.events.pointerup[0]({target});x.flush(0);x.flush(120);
 assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);
 assert.equal(w.RyUndo.transact('edit',()=>{throw Error('不应执行');}),null);
 assert.equal(JSON.stringify(w.RyPlotLibraryStore.read().plots),before);assert.match(w.__ryUndoLastError,/其他编辑/);
});
test('U4 总管历史 CAS 拒绝时游标和工程不变',()=>{
 const x=trunkWorld(),w=x.w;x.push(0);w.RyUndo.transact('trunk',()=>w.writeTrunk(w.makeTrunk(10)));
 const before=JSON.stringify(w.RyPlotLibraryStore.read().plots),depth=w.RyUndo.depth();w.RyPlotLibraryStore.replace=()=>({ok:false,error:'revision-conflict'});
 assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);assert.equal(JSON.stringify(w.RyPlotLibraryStore.read().plots),before);
});
test('U4 恢复途中出现其他会话总管修改，不用回滚覆盖它',()=>{
 const x=trunkWorld(),w=x.w;x.push(0);w.RyUndo.transact('trunk',()=>w.writeTrunk(w.makeTrunk(10)));
 const original=w.runyeLoadProject;w.runyeLoadProject=key=>{const ret=original(key);w.writeTrunk(w.makeTrunk(45));return ret;};
 const depth=w.RyUndo.depth();assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);
 const current=w.RyPlotLibraryStore.read().plots[0].trunk.trunks[0].points;
 assert(Math.abs(w.RyTrunkGeo.ll2m(current[0],w.__runyeGeoBase,-1).x-45)<1e-6,'外部修改仍保留');
 assert.match(w.__ryUndoLastError,/回滚未完整确认/);
});

test('U4 手绘主管提交失败保留折线和吸附证据，修正后可再次完成',()=>{
 const x=world(),w=x.w;
 const pe=fs.readFileSync(path.join(__dirname,'../mod/plot-editor.js'),'utf8'),espree=require('espree');
 const ast=espree.parse(pe,{ecmaVersion:'latest',range:true});let declaration;
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id.name==='ppFinishCurrentLine')declaration=pe.slice(...n.range);for(const [k,v] of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}
 find(ast);assert(declaration);
 w.ppState={mode:'manualMain',currentLine:[{x:0,y:0},{x:40,y:0}],currentSnap:[{kind:'valve',vi:0,x:0,y:0},{kind:'valve',vi:1,x:40,y:0}],mainPipes:[],manualMeta:{}};
 Object.assign(w,{ppHistoryAction:(label,action)=>w.RyUndo.transact(label,action),ppPushHistory:()=>{},ppDiscardLatestHistoryEntry:()=>{},
  ppGetState:()=>JSON.parse(JSON.stringify(w.ppState)),ppEnsurePipeIds:()=>{},ppMainPipeIdAt:()=> 'manual-1',ppManualMetaMap:()=>w.ppState.manualMeta,
  ppAddPipe:(type,line)=>w.ppState.mainPipes.push(line),ppZoneAngle:()=>0,ppManualZoneSigCur:()=> 'zones',ppGroupMemberPreimage:()=>null,
  ppCommitSinglePlotEdit:pre=>{if(!w.rejectCommit)return true;w.ppState.mainPipes=pre.mainPipes;w.ppState.manualMeta=pre.manualMeta;return false;}});
 w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,mains:w.ppState.mainPipes,meta:w.ppState.manualMeta}));return true;};
 w.runyeLoadProject=key=>{const p=JSON.parse(w.localStorage.getItem(key));w.value=p.value;w.ppState.mainPipes=p.mains;w.ppState.manualMeta=p.meta;return true;};
 vm.runInContext(declaration,w);x.push(0);const draft=JSON.stringify(w.ppState.currentLine),snaps=JSON.stringify(w.ppState.currentSnap);
 w.rejectCommit=true;assert.equal(w.ppFinishCurrentLine(),false);assert.equal(w.ppState.mainPipes.length,0);assert.equal(w.RyUndo.depth(),0);
 assert.equal(JSON.stringify(w.ppState.currentLine),draft);assert.equal(JSON.stringify(w.ppState.currentSnap),snaps);
 w.rejectCommit=false;assert.equal(w.ppFinishCurrentLine(),true);assert.equal(w.ppState.mainPipes.length,1);assert.equal(w.RyUndo.depth(),1);
 assert(w.RyUndo.undo());assert.equal(w.ppState.mainPipes.length,0);assert(w.RyUndo.redo());assert.equal(w.ppState.mainPipes.length,1);
});
function materialWorld(){
 const x=world(w=>{
  w.document.querySelectorAll=()=>[];w.render=()=>{};
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../mod/material-table.js'),'utf8'),w);
  w.matRows=()=>[];w.matOrderedColIds=()=>['note'];
 });
 x.push(0);return x;
}
test('U4 材料表增删行列可撤销，返回规划页保持同一时间顺序',()=>{
 const x=materialWorld(),w=x.w;w.sec='detailsSection';
 w.matInsertCol('note',true,'验收列');const col=JSON.parse(w.RyMaterialTableHistory.snapshot()).extraCols[0];
 assert.equal(w.RyUndo.depth(),1);w.matInsertRow('__top__',true);const row=JSON.parse(w.RyMaterialTableHistory.snapshot()).custom.at(-1);
 assert.equal(w.RyUndo.depth(),2);w.matDeleteCol(col.id);w.matDeleteRow(row.id);assert.equal(w.RyUndo.depth(),4);
 assert(w.RyUndo.undo());assert(JSON.parse(w.RyMaterialTableHistory.snapshot()).custom.some(r=>r.id===row.id));
 w.sec='pipePlanSection';assert(w.RyUndo.undo());assert.equal(JSON.parse(w.RyMaterialTableHistory.snapshot()).extraCols[0].id,col.id);
 assert(w.RyUndo.undo());assert.equal(JSON.parse(w.RyMaterialTableHistory.snapshot()).custom.length,0);
 assert(w.RyUndo.redo());assert.equal(JSON.parse(w.RyMaterialTableHistory.snapshot()).custom[0].id,row.id);
});
test('U4 材料内容恢复不修改全局价目表或列宽偏好，坏载荷不写入',()=>{
 const x=materialWorld(),w=x.w;w.matInsertCol('note',true,'保留列');
 const original=w.RyMaterialTableHistory.snapshot();
 vm.runInContext('matTbl.colW.price=230;matTbl.extraCols[0].w=222;matTbl.notes.a="工程备注";matTbl.priceF.mainPipe="=2*50";matTblSave();',w);
 w.localStorage.setItem('runye_tlEconPrices','{"160":99}');
 assert(w.RyMaterialTableHistory.restore(original));
 assert.equal(w.localStorage.getItem('runye_tlEconPrices'),'{"160":99}');
 assert.equal(vm.runInContext('matTbl.colW.price',w),230);assert.equal(vm.runInContext('matTbl.extraCols[0].w',w),222);
 const bytes=w.localStorage.getItem('runyeMatTable_v1');assert.equal(w.RyMaterialTableHistory.restore('{"ver":1}'),false);
 assert.equal(w.localStorage.getItem('runyeMatTable_v1'),bytes);
});
test('U4 材料表写入失败回滚内存和历史，保留已保存内容',()=>{
 const x=materialWorld(),w=x.w,before=w.RyMaterialTableHistory.snapshot(),stored=w.localStorage.getItem('runyeMatTable_v1');
 const write=w.localStorage.setItem;w.localStorage.setItem=(key,value)=>{if(key==='runyeMatTable_v1')throw Error('quota');write(key,value);};
 assert.equal(w.matInsertCol('note',true,'不能保存'),false);assert.equal(w.RyUndo.depth(),0);
 assert.equal(w.RyMaterialTableHistory.snapshot(),before);assert.equal(w.localStorage.getItem('runyeMatTable_v1'),stored);
});
test('U4 材料单价/公式/备注源恢复失败不移动历史位置',()=>{
 const x=materialWorld(),w=x.w;
 w.RyUndo.transact('material-test',()=>vm.runInContext('matTbl.priceF.mainPipe="123";matTbl.notes.mainPipe="材料备注";matTblSave();',w));
 const depth=w.RyUndo.depth(),snapshot=w.RyMaterialTableHistory.snapshot();w.RyMaterialTableHistory.restore=()=>false;
 assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);assert.equal(w.RyMaterialTableHistory.snapshot(),snapshot);
});
test('U4 失败事务恢复后的归一化不会产生空历史',()=>{
 const x=world(),w=x.w;w.cache='old';
 w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,cache:w.cache}));return true;};
 w.runyeLoadProject=key=>{w.value=JSON.parse(w.localStorage.getItem(key)).value;w.cache='normalized';return true;};
 x.push(0);x.push(1);assert.equal(w.RyUndo.transact('fail',()=>{w.value=2;return false;}),false);
 assert.equal(w.RyUndo.depth(),1);x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);
 assert.equal(w.RyUndo.depth(),1);assert(w.RyUndo.undo());assert.equal(w.value,0);
});
test('U4 Tab 经过空备注或空扩展格不写空记录、不增加历史',()=>{
 const x=materialWorld(),w=x.w;
 const inp={value:'',dataset:{},classList:{contains:c=>c==='mat-note'}};
 const tr={dataset:{key:'mainPipe'},children:[]},td={parentNode:tr,querySelector:()=>inp};tr.children=[td];
 Object.assign(w,{matRows:()=>[tr],matColIds:()=>['note'],matKey:()=> 'mainPipe',matApplyEdits:()=>{},matApplyFormulas:()=>{},updateMaterialTotals:()=>{}});
 w.matCommitCell(td,'');assert.equal(w.RyUndo.depth(),0);assert.deepEqual(JSON.parse(w.RyMaterialTableHistory.snapshot()).notes,{});
 w.matCommitCell(td,'工程备注');assert.equal(w.RyUndo.depth(),1);assert(w.RyUndo.undo());
 assert.deepEqual(JSON.parse(w.RyMaterialTableHistory.snapshot()).notes,{});
 inp.classList.contains=c=>c==='mat-extra';inp.dataset.mcol='extra-test';
 w.matCommitCell(td,'');assert.equal(w.RyUndo.depth(),0);assert.deepEqual(JSON.parse(w.RyMaterialTableHistory.snapshot()).extraCells,{});
});
function headerWorld(){
 return world(w=>{
  function el(){return {attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},
   addEventListener(k,f){(this.listeners[k]??=new Set()).add(f);},removeEventListener(k,f){this.listeners[k]?.delete(f);},
   fire(k,e={}){for(const f of [...(this.listeners[k]||[])])f({preventDefault(){},stopPropagation(){},button:0,...e});},
   querySelectorAll(){return [];},insertBefore(){},remove(){}};}
  const group=el(),handle=el(),bg=el(),svg=el(),ctn=el();svg.getBoundingClientRect=()=>({width:1190});
  ctn.querySelector=s=>s==='svg'?svg:s==='#tlHeaderGroup'?group:null;
  svg.querySelector=s=>s==='#tlHeaderGroup'?group:s==='#tlHeaderHandle'?handle:null;
  group.querySelector=s=>s==='#tlHeaderHandle'?handle:s==='#tlHeaderBg'?bg:null;
  const get=w.document.getElementById;w.document.getElementById=k=>k==='tlDiagramContent'?ctn:get(k);
  w.document.createElementNS=()=>el();w.document.body.style={userSelect:'text'};
  w.tlMeasureText=s=>s.length*7;w._tlHeaderSegs=['测试标题'];
  const add=w.document.addEventListener.bind(w.document),docEvents={};
  w.document.addEventListener=(k,f)=>{(docEvents[k]??=new Set()).add(f);add(k,f);};w.document.removeEventListener=(k,f)=>docEvents[k]?.delete(f);
  w.headerFixture={group,handle,bg,docEvents};
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../mod/tl-header-layout.js'),'utf8'),w);
 });
}
test('U4 标题位置/宽度及默认值可撤销重做，复位整组只一步',()=>{
 const x=headerWorld(),w=x.w;x.push(0);w.tlInitHeaderDrag();
 assert(w.RyTlHeaderLayout.commit({position:{x:35,y:20},width:450}));assert.equal(w.RyUndo.depth(),1);
 assert.equal(w.headerFixture.group.getAttribute('transform'),'translate(35.0,20.0)');assert.equal(w.headerFixture.bg.getAttribute('width'),'466');
 w.sec='detailsSection';assert(w.RyUndo.undo());assert.equal(w.localStorage.getItem('tl-header-pos'),null);
 assert.equal(w.headerFixture.group.getAttribute('transform'),'translate(0.0,0.0)');
 assert(w.RyUndo.redo());assert.equal(JSON.parse(w.RyTlHeaderLayout.snapshot()).width,450);
 assert(w.RyTlHeaderLayout.commit({position:null,width:null}));assert.equal(w.RyUndo.depth(),2);
 assert(w.RyUndo.undo());assert.equal(JSON.parse(w.RyTlHeaderLayout.snapshot()).position.x,35);
});
test('U4 标题拖动和缩放仅提交一次，预览不落盘，无变化点击不入历史',()=>{
 const x=headerWorld(),w=x.w;x.push(0);w.tlInitHeaderDrag();const g=w.headerFixture.group;
 w._tlHdrUp();assert.equal(w.localStorage.getItem('tl-header-pos'),null);
 g.fire('mousedown',{clientX:10,clientY:10,target:g});w._tlHdrUp();assert.equal(w.localStorage.getItem('tl-header-w'),null);assert.equal(w.RyUndo.depth(),0);
 x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);g.fire('mousedown',{clientX:10,clientY:10,target:g});
 for(let p=15;p<=40;p+=5)w._tlHdrMove({clientX:p,clientY:p});
 assert.equal(w.localStorage.getItem('tl-header-pos'),null);assert.equal(w.RyUndo.depth(),0);
 x.events.pointerup[0]();w._tlHdrUp();x.flush(120);assert.equal(w.RyUndo.depth(),1);assert.equal(w.document.body.style.userSelect,'text');
 assert(w.RyUndo.undo());assert.equal(w.headerFixture.group.getAttribute('transform'),'translate(0.0,0.0)');assert(w.RyUndo.redo());
 x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);w.headerFixture.handle.fire('mousedown',{clientX:0,clientY:0});
 w._tlHdrMove({clientX:-100,clientY:0});x.events.pointerup[0]();w._tlHdrUp();x.flush(120);
 assert.equal(w.RyUndo.depth(),2);assert.equal(JSON.parse(w.RyTlHeaderLayout.snapshot()).width,860);
 assert(w.RyUndo.undo());assert.equal(JSON.parse(w.RyTlHeaderLayout.snapshot()).width,960);
});
test('U4 标题反复重绘不叠加监听；半写失败和非法载荷保留布局及游标',()=>{
 const x=headerWorld(),w=x.w;x.push(0);for(let i=0;i<5;i++)w.tlInitHeaderDrag();const f=w.headerFixture;
 assert.equal(f.group.listeners.mousedown.size,1);assert.equal(f.group.listeners.dblclick.size,1);assert.equal(f.handle.listeners.mousedown.size,1);
 assert.equal(f.docEvents.mousemove.size,1);
 const before=w.RyTlHeaderLayout.snapshot(),write=w.localStorage.setItem;
 w.localStorage.setItem=(k,v)=>{if(k==='tl-header-w')throw Error('quota');write(k,v);};
 assert.equal(w.RyTlHeaderLayout.commit({position:{x:20,y:30},width:400}),false);
 assert.equal(w.RyTlHeaderLayout.snapshot(),before);assert.equal(w.RyUndo.depth(),0);assert.equal(w.localStorage.getItem('tl-header-pos'),null);
 assert.equal(w.RyTlHeaderLayout.commit({position:{x:1,y:null},width:500}),false);
 assert.equal(w.RyTlHeaderLayout.snapshot(),before);
});
test('U4 标题拖动 Escape/局部 Ctrl+Z/指针取消只撤预览，不写历史',()=>{
 const x=headerWorld(),w=x.w;x.push(0);w.tlInitHeaderDrag();
 for(const type of ['Escape','z','cancel']){
  w.headerFixture.group.fire('mousedown',{clientX:0,clientY:0,target:w.headerFixture.group});w._tlHdrMove({clientX:40,clientY:30});
  if(type==='cancel')w.tlHeaderBinding.abort();else{const e={key:type,ctrlKey:type==='z',preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};w.tlHeaderBinding.key(e);assert(e.prevented&&e.stopped);}
  w._tlHdrUp();assert.equal(w.localStorage.getItem('tl-header-pos'),null);assert.equal(w.RyUndo.depth(),0);
  assert.equal(w.headerFixture.group.getAttribute('transform'),'translate(0.0,0.0)');assert.equal(w.document.body.style.userSelect,'text');
 }
});
let dimensionHelpers;
function dimensionWorld(direction){
 direction=direction||1;
 if(!dimensionHelpers){const src=fs.readFileSync(path.join(__dirname,'../mod/inline-09.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true});const names=['tlBindDimensionBaseline','tlSyncDimensionLayout','tlReadDimensionLayout','tlPrepareDimensionLayout','tlRestoreDimensionLayout','tlSetDimensionLayout','tlDrawingViewBinding','tlRecordDrawingView','tlCaptureDrawingView','tlRestoreDrawingView'];dimensionHelpers=ast.body.filter(n=>n.type==='FunctionDeclaration'&&names.includes(n.id.name)).map(n=>src.slice(...n.range)).join('\n');const a=src.indexOf('  var dimDrag=null;',src.indexOf('function tlInitDrag()'));const b=src.indexOf("  document.addEventListener('mousemove',window._tlDimMove);",a);dimensionHelpers+='\nfunction __bindDimensionFixture(svgEl){'+src.slice(a,b)+'\nwindow.__startDim=function(hit,g,x,y,k){dimDrag=tlDimDragObj(hit,g,x,y,k);};}\n';}
 const x=world(w=>{vm.runInContext(dimensionHelpers,w);});const w=x.w;
 w._tlDimState={sig:'dimension-test',offs:{},dtot:{}};w._tlDimMulti=false;w._tlDimSel=[];w.document.body.style={};
 function node(attrs){return {attrs:{...attrs},getAttribute(k){return this.attrs[k]??null;},setAttribute(k,v){this.attrs[k]=String(v);},hasAttribute(k){return k in this.attrs;}};}
 function rebuild(){const groups=[node({'data-dim':'h','data-axis':'y'}),node({'data-dim':'v','data-axis':'x'})],lines=[node({'data-dimext':'h','data-dimextfix':'y1',y1:'60'}),node({'data-dimext':'v','data-dimextfix':'x1',x1:'40'})];
  w._tlDimHits=[{id:'h',axis:'y',x1:0,y1:100+(w._tlDimState.offs.h||0),x2:100,y2:100+(w._tlDimState.offs.h||0),minOff:-20},{id:'v',axis:'x',direction,x1:50+direction*(w._tlDimState.offs.v||0),y1:0,x2:50+direction*(w._tlDimState.offs.v||0),y2:100,minOff:-20}];
  const originals=[...groups,...lines],svg={style:{},querySelectorAll:()=>originals};w.tlBindDimensionBaseline(svg);const clones=originals.map(n=>node(n.attrs));
  w.document.querySelectorAll=()=>[...originals,...clones];w.__bindDimensionFixture(svg);w.dimFixture={groups,lines,clones,svg};w.tlSyncDimensionLayout();}
 rebuild();w.rebuildDimensions=rebuild;
 w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,tlAux:{dims:Object.keys(w._tlDimState.offs).length?{sig:w._tlDimState.sig,offs:w._tlDimState.offs}:null}}));return true;};
 w.runyeLoadProject=key=>{const d=JSON.parse(w.localStorage.getItem(key));w.value=d.value;return w.tlRestoreDimensionLayout(d.tlAux.dims);};x.push(0);return x;
}
test('U4 尺寸绝对偏移恢复同步两份图面与固定锚点，不依赖旧 dtot',()=>{
 const x=dimensionWorld(),w=x.w;assert(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:15,v:10}}));
 assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,15.0)');assert.equal(w.dimFixture.lines[0].getAttribute('y1'),'45.0');
 assert.equal(w.dimFixture.clones[0].getAttribute('transform'),'translate(0,15.0)');assert.equal(w.dimFixture.clones[2].getAttribute('y1'),'45.0');
 w._tlDimState.dtot={h:999,v:999};assert(w.RyUndo.undo());assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,0.0)');assert.equal(w.dimFixture.lines[0].getAttribute('y1'),'60.0');
 assert(w.RyUndo.redo());assert.equal(w.dimFixture.clones[1].getAttribute('transform'),'translate(10.0,0)');
 w.rebuildDimensions();assert(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:20,v:10}}));
 assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,5.0)','重新生成后只追加相对新基线的5，不重复累计20');
 assert.equal(w._tlDimHits[0].y1,120);assert(w.RyUndo.undo());assert.equal(w._tlDimHits[0].y1,115);
});
test('U4 尺寸拖动只预览，松手一步；局部取消和轻点多选不留历史',()=>{
 const x=dimensionWorld(),w=x.w;
 x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);w.__startDim(w._tlDimHits[0],null,0,0,1);
 for(let y=5;y<=30;y+=5)w._tlDimMove({clientX:0,clientY:y});
 assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});assert.equal(w.RyUndo.depth(),0);
 x.events.pointerup[0]();w._tlDimUp();x.flush(120);assert.equal(w.RyUndo.depth(),1);assert.equal(w._tlDimState.offs.h,30);
 assert(w.RyUndo.undo());w.__startDim(w._tlDimHits[0],null,0,0,1);w._tlDimMove({clientX:0,clientY:20});
 const e={key:'Escape',preventDefault(){this.prevented=true;},stopImmediatePropagation(){}};w._tlDimKey(e);assert(e.prevented);w._tlDimUp();assert.equal(w.RyUndo.depth(),0);
 assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,0.0)');
 w._tlDimMulti=true;w.__startDim(w._tlDimHits[0],null,0,0,1);w._tlDimMove({clientX:0,clientY:2});w._tlDimUp();
 assert.equal(w._tlDimSel[0],'h');assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});assert.equal(w.RyUndo.depth(),0);
});
test('U4 尺寸多选合一步；存储失败、非法偏移、签名不匹配不误写',()=>{
 const x=dimensionWorld(),w=x.w;w.__startDim(w._tlDimHits[0],[{id:'h',axis:'y',minOff:-20,off0:0},{id:'v',axis:'x',minOff:-20,off0:0}],0,0,1);
 w._tlDimMove({clientX:12,clientY:16});w._tlDimUp();assert.equal(w.RyUndo.depth(),1);assert.equal(w._tlDimState.offs.h,16);assert.equal(w._tlDimState.offs.v,12);
 assert(w.RyUndo.undo());assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
 const bad={sig:'dimension-test',offs:{h:Infinity}};assert.equal(w.tlSetDimensionLayout(bad),false);assert.equal(w.tlSetDimensionLayout({sig:'other',offs:{h:2}}),false);
 w._tlDimSaveOn=true;const write=w.localStorage.setItem;w.localStorage.setItem=(k,v)=>{if(k==='tl-dim-offs')throw Error('quota');write(k,v);};
 assert.equal(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:30}}),false);assert.equal(w.RyUndo.depth(),0);assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
 assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,0.0)');
});
test('U4 左侧尺寸线拖动和重新生成使用同一方向，固定锚点不漂移',()=>{
 const x=dimensionWorld(-1),w=x.w;w.__startDim(w._tlDimHits[1],null,0,0,1);w._tlDimMove({clientX:-12,clientY:0});w._tlDimUp();
 assert.equal(w._tlDimState.offs.v,12);assert.equal(w.dimFixture.groups[1].getAttribute('transform'),'translate(-12.0,0)');
 assert.equal(Number(w.dimFixture.lines[1].getAttribute('x1'))-12,40);
 w.rebuildDimensions();w.__startDim(w._tlDimHits[1],null,0,0,1);w._tlDimMove({clientX:-5,clientY:0});w._tlDimUp();
 assert.equal(w._tlDimState.offs.v,17);assert.equal(w.dimFixture.groups[1].getAttribute('transform'),'translate(-5.0,0)');assert.equal(w._tlDimHits[1].x1,33);
});
test('U4 已保存尺寸撤销遇存储拒绝，数据、图面、游标保持，恢复后可重试',()=>{
 const x=dimensionWorld(),w=x.w;w._tlDimSaveOn=true;assert(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:24}}));
 const saved=w.localStorage.getItem('tl-dim-offs'),depth=w.RyUndo.depth(),write=w.localStorage.setItem;
 w.localStorage.setItem=(k,v)=>{if(k==='tl-dim-offs')throw Error('quota');write(k,v);};
 assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);assert.equal(w._tlDimState.offs.h,24);assert.equal(w.dimFixture.clones[0].getAttribute('transform'),'translate(0,24.0)');assert.equal(w.localStorage.getItem('tl-dim-offs'),saved);
 w.localStorage.setItem=write;assert(w.RyUndo.undo());assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
});
test('U4 尺寸先恢复后绘图：待恢复数据可再次捕获，到匹配布局才消费',()=>{
 const x=dimensionWorld(),w=x.w;w._tlDimState=null;
 const value={sig:'future-layout',offs:{h:26}};assert(w.tlRestoreDimensionLayout(value));
 assert.deepEqual(JSON.parse(JSON.stringify(w.tlReadDimensionLayout())),value);
 w.tlPrepareDimensionLayout('unrelated-layout');assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
 assert.deepEqual(JSON.parse(JSON.stringify(w.tlReadDimensionLayout())),value);assert(w.__ryDimensionRestoreNotice);
 w.tlPrepareDimensionLayout('future-layout');assert.equal(w._tlDimState.offs.h,26);assert.equal(w.__ryPendingDimensionLayout,null);
 assert.equal(w.__ryDimensionRestoreNotice,null);
});
test('U4 跨布局尺寸恢复不套用旧图，不串地块，显式清空可覆盖待恢复数据',()=>{
 const x=dimensionWorld(),w=x.w;
 assert(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:12}}));
 assert(w.tlRestoreDimensionLayout({sig:'layout-B',offs:{h:35}}));
 assert.equal(w._tlDimState.sig,'dimension-test');assert.equal(w._tlDimState.offs.h,12);
 assert.equal(w.dimFixture.groups[0].getAttribute('transform'),'translate(0,12.0)');
 w.currentPlotId='B';w.tlPrepareDimensionLayout('layout-B');assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
 assert.equal(w.__ryPendingDimensionLayout,null,'其他地块不消费 A 的待恢复数据');
 w._tlDimState=null;assert(w.tlRestoreDimensionLayout({sig:'layout-C',offs:{h:30}}));assert(w.tlRestoreDimensionLayout(null));w.tlPrepareDimensionLayout('layout-C');
 assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});
});
test('U4 懒恢复尺寸的坏载荷/写入失败不替换最后有效候选',()=>{
 const x=dimensionWorld(),w=x.w;w._tlDimState=null;
 const value={sig:'layout-A',offs:{h:18}};assert(w.tlRestoreDimensionLayout(value));
 assert.equal(w.tlRestoreDimensionLayout({sig:'bad',offs:{h:'23'}}),false);
 assert.deepEqual(JSON.parse(JSON.stringify(w.tlReadDimensionLayout())),value);
 w._tlDimSaveOn=true;const write=w.localStorage.setItem;w.localStorage.setItem=(k,v)=>{if(k==='tl-dim-offs')throw Error('quota');write(k,v);};
 assert.equal(w.tlRestoreDimensionLayout({sig:'layout-B',offs:{h:80}}),false);assert.deepEqual(JSON.parse(JSON.stringify(w.tlReadDimensionLayout())),value);
});
test('U4 图面缓存只绑定当前地块几何，不把实时预览拍进历史',()=>{
 const x=dimensionWorld(),w=x.w,svg={outerHTML:'<svg xmlns="http://www.w3.org/2000/svg"></svg>'},host={innerHTML:'unchanged',querySelector:()=>svg};
 const get=w.document.getElementById;w.document.getElementById=id=>id==='tlDiagramContent'?host:get(id);
 w.tlPlanView={s:1,ox:0,oy:0,minX:0,minY:0,w:1190,h:900};w.tlDiagramData={poly:[{x:0,y:0},{x:100,y:0},{x:100,y:100}],zones:{cols:2,rows:2}};
 w.RyTlAutoEdits.geometryKey=d=>JSON.stringify(d.poly);w.__tlPlanGeo={frontPipe:[],mainPipes:[],branchPipes:[]};
 w.tlRecordDrawingView();const raw=w.tlCaptureDrawingView();assert(JSON.parse(raw));
 svg.outerHTML='<svg>临时拖动预览</svg>';assert.equal(w.tlCaptureDrawingView(),raw,'缓存只在完整生成时记录，不能拍到未提交 DOM 预览');
 w.currentPlotId='B';assert.equal(w.tlCaptureDrawingView(),'null');assert.equal(w.tlRestoreDrawingView(raw),false);assert.equal(host.innerHTML,'unchanged');
 w.currentPlotId='A';w.tlDiagramData.poly[1].x=120;assert.equal(w.tlCaptureDrawingView(),'null');assert.equal(w.tlRestoreDrawingView(raw),false);assert.equal(host.innerHTML,'unchanged');
});
test('U4 同签名不同地块也不能继承上一地块内存偏移',()=>{
 const x=dimensionWorld(),w=x.w;w.tlPrepareDimensionLayout('dimension-test');assert(w.tlSetDimensionLayout({sig:'dimension-test',offs:{h:16}}));
 w.currentPlotId='B';assert.equal(w.tlReadDimensionLayout(),null);w.tlPrepareDimensionLayout('dimension-test');
 assert.deepEqual(JSON.parse(JSON.stringify(w._tlDimState.offs)),{});assert.equal(w._tlDimState.plotId,'B');
});
test('U4 显式生成已完成时旧防抖任务不得重复布管；真正的新修改仍触发布管',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../mod/plot-editor.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true});let callback;
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='AssignmentExpression'&&n.left.type==='Identifier'&&n.left.name==='ppAutoRegenTimer'&&n.right.type==='CallExpression'&&n.right.callee.name==='setTimeout'&&n.right.arguments[0]?.type==='FunctionExpression')callback=src.slice(...n.right.arguments[0].range);for(const[k,v]of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}
 find(ast);assert(callback);let calls=0;const w={console,ppState:{__ppGenCutSig:'ready'},ppCurrentCutSignature:()=> 'ready',ppAutoRegenTimer:42,ppAutoRegenRunning:false,hasPipes:true,ppAutoGeneratePipes(){calls++;throw Error('new-generation-entered');}};
 vm.createContext(w);vm.runInContext('('+callback+')()',w);assert.equal(calls,0);assert.equal(w.ppAutoRegenRunning,false);assert.equal(w.ppAutoRegenTimer,0);
 w.ppCurrentCutSignature=()=> 'new';w.console={warn(){}};vm.runInContext('('+callback+')()',w);assert.equal(calls,1);assert.equal(w.ppAutoRegenRunning,false,'失败也必须退出自动重排状态');
});

test('U4 复合历史跨布局恢复模型、图面和尺寸，图面拒绝时整步回滚后可重试',()=>{
 const x=dimensionWorld(),w=x.w,copy=v=>JSON.parse(JSON.stringify(v));
 let html='<svg xmlns="http://www.w3.org/2000/svg" data-layout="A"/>',renders=0;
 const host={get innerHTML(){return html;},set innerHTML(v){html=v;},querySelector:()=>html?{get outerHTML(){return html;}}:null};
 const get=w.document.getElementById;w.document.getElementById=id=>id==='tlDiagramContent'?host:id==='tlWsContent'?{}:get(id);
 w.DOMParser=function(){this.parseFromString=()=>({documentElement:{localName:'svg'},querySelector:()=>null,querySelectorAll:()=>[]});};
 w.tlInitDrag=()=>w.rebuildDimensions();w.tlInitHeaderDrag=()=>{};w.tlRefreshTlNodesLayer=()=>{};
 w.RyTlWs={render(h,d){renders++;w.renderedGeometry=copy(d);},getView:()=>({scale:2}),setView:v=>{w.camera=v;}};
 w.RyTlAutoEdits.geometryKey=d=>JSON.stringify([d.poly,d.mainPipes]);
 w.tlPlanView={s:1,ox:0,oy:0,minX:0,minY:0,w:1190,h:900};
 function generate(label){w.tlDiagramData={poly:[{x:0,y:0},{x:label==='A'?100:200,y:0}],mainPipes:[],zones:{cols:label==='A'?4:13}};w.__tlPlanGeo={frontPipe:[],mainPipes:[],branchPipes:[]};w.tlPrepareDimensionLayout(label);w.rebuildDimensions();html='<svg xmlns="http://www.w3.org/2000/svg" data-layout="'+label+'"/>';w.tlRecordDrawingView();}
 w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,geometry:w.tlDiagramData,dims:w.tlReadDimensionLayout()}));return true;};
 w.runyeLoadProject=key=>{const d=JSON.parse(w.localStorage.getItem(key));w.value=d.value;w.tlDiagramData=d.geometry;return w.tlRestoreDimensionLayout(d.dims);};
 generate('A');assert(w.tlSetDimensionLayout({sig:'A',offs:{h:14}}));const before=w.tlCaptureDrawingView();
 assert(w.RyUndo.transact('layout-change',()=>{generate('B');return true;}));assert(w.tlSetDimensionLayout({sig:'B',offs:{h:27}}));
 const depth=w.RyUndo.depth();assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w._tlDimState.sig,'B');
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w._tlDimState.sig,'A');assert.equal(w._tlDimState.offs.h,14);assert.equal(w.tlCaptureDrawingView(),before);assert.match(html,/data-layout="A"/);assert.equal(w.renderedGeometry.zones.cols,4);assert.equal(w.camera.scale,2);
 assert(w.RyUndo.redo(),w.__ryUndoLastError);assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(w._tlDimState.sig,'B');assert.equal(w._tlDimState.offs.h,27);assert.equal(w.RyUndo.depth(),depth);assert(renders>=4);
 const restore=w.tlRestoreDrawingView;w.tlRestoreDrawingView=raw=>JSON.parse(raw)?.dimSig==='A'?false:restore(raw);
 assert(w.RyUndo.undo());const stable=w.tlCaptureDrawingView(),stableDepth=w.RyUndo.depth();assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),stableDepth);assert.equal(w._tlDimState.sig,'B');assert.equal(w.tlCaptureDrawingView(),stable);assert.equal(w.tlDiagramData.zones.cols,13);
 w.tlRestoreDrawingView=restore;assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w._tlDimState.sig,'A');
});

function areaHistoryWorld(){
 const x=world(),w=x.w,controls={};w.sec='areaTool';w.document.getElementById=id=>controls[id]??=( {style:{},value:'',textContent:''} );
 w.atState={polygon:[{x:0,y:0},{x:10,y:0},{x:10,y:10}],polygonClosed:true,calibPoints:[{x:0,y:0},{x:10,y:0}],realDistance:10,realUnit:'m',metersPerPixel:1};
 w.atRender=()=>{};w.atCalculateArea=()=>{w.area=50*w.atState.metersPerPixel*w.atState.metersPerPixel;if(w.rejectArea)throw Error('area-render-failed');};
 const src=fs.readFileSync(path.join(__dirname,'../mod/inline-10.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true});let registration;
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionExpression'&&n.id?.name==='registerAreaToolSource')registration=src.slice(...n.range);for(const[k,v]of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}find(ast);assert(registration);
 const register=w.RyUndo.registerSource;w.RyUndo.registerSource=def=>{w.areaSource=def;return register(def);};vm.runInContext('('+registration+')()',w);x.push(0);return {x,w,controls};
}
test('U4 面积标定撤销同时恢复比例尺、面积和输入，重选标定点不改变已确认比例尺',()=>{
 const {w,controls}=areaHistoryWorld();assert(w.RyUndo.transact('calibrate',()=>{w.atState.realDistance=20;w.atState.metersPerPixel=2;w.atCalculateArea();return true;}));assert.equal(w.area,200);
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w.atState.metersPerPixel,1);assert.equal(w.area,50);assert.equal(controls.atRealDistance.value,10);assert.equal(controls.atRealUnit.value,'m');
 assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(w.atState.metersPerPixel,2);assert.equal(w.area,200);
 assert(w.RyUndo.transact('new-calibration-point',()=>{w.atState.calibPoints=[{x:5,y:5}];return true;}));assert(w.RyUndo.undo());assert(w.RyUndo.redo());assert.equal(w.atState.calibPoints.length,1);assert.equal(w.atState.metersPerPixel,2,'选点未确认，不能丢掉已有标定结果');
});
test('U4 面积源拒绝不完整/非法快照，不部分覆盖；恢复抛错保留状态与历史位置',()=>{
 const {w}=areaHistoryWorld(),raw=w.areaSource.snapshot(),valid=JSON.parse(raw);
 for(const bad of [{...valid,polygon:[{x:null,y:0}]},{...valid,realUnit:'unknown'},{...valid,metersPerPixel:0},{...valid,metersPerPixel:'2'},{...valid,polygon:[]},{polygon:valid.polygon}]){assert.equal(w.areaSource.restore(JSON.stringify(bad)),false);assert.equal(w.areaSource.snapshot(),raw);}
 assert(w.RyUndo.transact('calibrate',()=>{w.atState.metersPerPixel=2;return true;}));const depth=w.RyUndo.depth();w.rejectArea=true;
 assert.equal(w.RyUndo.undo(),false);assert.equal(w.RyUndo.depth(),depth);assert.equal(w.atState.metersPerPixel,2);w.rejectArea=false;assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w.atState.metersPerPixel,1);
 const clear={...valid,calibPoints:[],realDistance:0,metersPerPixel:null,polygon:[],polygonClosed:false};assert(w.areaSource.restore(JSON.stringify(clear)));assert.equal(w.atState.metersPerPixel,null);
});

function probeComboWorld(){
 const x=world(),w=x.w;w.root=w;w.tlDiagramData={};w.tlManualCals={front:null,main:null,branch:null};
 w.st={advice:{ok:true,groups:[[1]],pids:['main-0','branch-0'],baseCalibers:{'main-0':180,'branch-0':125},design:{front:180,main:180,branch:125},geometryKey:'geo',areasKey:'[10]',frontFromMapTrunk:false}};
 w.RyTlAutoEdits.geometryKey=()=> 'geo';w.RyTlAutoEdits.caliberOf=k=>w.cals[k]||null;w.RyTlAutoEdits.beginBatch=()=>{};w.RyTlAutoEdits.endBatch=()=>{};
 const set=w.RyTlAutoEdits.setCaliber;w.RyTlAutoEdits.setCaliber=(k,v)=>w.rejectPipe===k?false:set(k,v);
 w.computeThreeLevel=()=>{if(w.rejectCompute)throw Error('compute-unavailable');return {zoneAreas:[10],frontPipe:{od:180},mainPipe:{od:180},branchPipe:{od:125}};};
 w.tlMapGroupHydraulicsOf=()=>({head:40,estimated:false,pipes:{frontV:1,mainV:1}});w.tlBuildPipeOverride=()=>{};w.tlPumpUpdateRun=()=>{};
 w.refreshPublishedHead=()=>{w.refreshed=(w.refreshed||0)+1;};w.renderDetail=()=>{};w.tip=()=>{};
 w.runyeSaveProject=(silent,key)=>{if(w.failCapture)return false;w.localStorage.setItem(key,JSON.stringify({value:w.value,manual:w.tlManualCals}));return true;};
 w.runyeLoadProject=key=>{const d=JSON.parse(w.localStorage.getItem(key));w.value=d.value;w.tlManualCals=d.manual;w.cals={};return true;};
 const src=fs.readFileSync(path.join(__dirname,'../mod/pp-trunk-panel.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true}),parts=[];
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&['applyCombo','applyComboNow'].includes(n.id.name))parts.push(src.slice(...n.range));for(const[k,v]of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}find(ast);assert.equal(parts.length,2);vm.runInContext(parts.join('\n'),w);x.push(0);return x;
}
test('U4 反推明细整组用一次一步，撤销重做后可再次应用同一行，重复应用不入栈',()=>{
 const {w}=probeComboWorld(),combo={front:180,main:160,branch:110};assert(w.applyCombo(combo,{}));assert.equal(w.RyUndo.depth(),1);assert.deepEqual(w.cals,{'main-0':160,'branch-0':110});
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.deepEqual(w.cals,{});assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.deepEqual(w.cals,{'main-0':160,'branch-0':110});
 assert(w.RyUndo.undo());assert(w.applyCombo(combo,{}),'面板基线已更新，但撤销后现场仍须重新应用');assert.equal(w.RyUndo.depth(),1);assert.deepEqual(w.cals,{'main-0':160,'branch-0':110});
 const refreshed=w.refreshed;assert(w.applyCombo(combo,{}));assert.equal(w.RyUndo.depth(),1);assert(w.refreshed>refreshed,'重复行仍刷新卡片');
});
test('U4 反推明细坏组合、计算不可用及部分改径拒绝，保持原口径与历史',()=>{
 const {w}=probeComboWorld(),combo={front:180,main:160,branch:110},depth=w.RyUndo.depth();
 for(const bad of [{...combo,branch:0},{...combo,main:NaN},{...combo,front:Infinity}])assert.equal(w.applyCombo(bad,{}),false);
 w.rejectCompute=true;const out={};assert.equal(w.applyCombo(combo,out),false);assert.match(out.textContent,/当前计算数据不可用/);w.rejectCompute=false;
 w.rejectPipe='branch-0';assert.equal(w.applyCombo(combo,{}),false);assert.deepEqual(w.cals,{});assert.equal(w.RyUndo.depth(),depth);w.rejectPipe=null;assert(w.applyCombo(combo,{}));
});
test('U4 反推明细前态采集失败不执行，后验异常回滚口径并保留异常',()=>{
 const {w}=probeComboWorld(),combo={front:180,main:160,branch:110};w.failCapture=true;assert.equal(w.applyCombo(combo,{}),null);assert.deepEqual(w.cals,{});w.failCapture=false;
 w.tlMapGroupHydraulicsOf=()=>{throw Error('verify-failed');};assert.throws(()=>w.applyCombo(combo,{}),/verify-failed/);assert.deepEqual(w.cals,{});assert.equal(w.RyUndo.depth(),0);
});

function calculationWorld(){return world(w=>{
 w.network={plotId:'A',revision:1,flowPresentation:{results:[{head:30}]}};w.design={plotId:'A',hydraulics:{pumpHead:30}};
 const clone=v=>v==null?null:JSON.parse(JSON.stringify(v));
 w.RyIrrigationDataStore={readNetworkLayoutForPlot:()=>clone(w.network),readHydraulicDesignForPlot:()=>clone(w.design),writeNetworkLayout(v,id){assert.equal(id,w.currentPlotId);w.network=clone(v);return true;},writeHydraulicDesign(v,id){assert.equal(id,w.currentPlotId);if(w.failDesignOnce){w.failDesignOnce=false;return false;}w.design=clone(v);return true;}};
 });}
test('U4 撤销同步恢复发布路径与水力快照，存储第二步失败不留半份快照',()=>{
 const x=calculationWorld(),w=x.w;x.push(0);assert(w.RyUndo.transact('calculation',()=>{w.network.flowPresentation.results[0].head=40;w.design.hydraulics.pumpHead=40;return true;}));
 const depth=w.RyUndo.depth();w.failDesignOnce=true;assert.equal(w.RyUndo.undo(),false);assert.equal(w.network.flowPresentation.results[0].head,40);assert.equal(w.design.hydraulics.pumpHead,40);assert.equal(w.RyUndo.depth(),depth);
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w.network.flowPresentation.results[0].head,30);assert.equal(w.design.hydraulics.pumpHead,30);assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(w.network.flowPresentation.results[0].head,40);
 w.design.caliberAppliedAt=Date.now();w.design.hydraulics.pumpHead=41;assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(w.design.hydraulics.pumpHead,30,'同版结果缓存刷新不得误报其他会话修改，原结果仍完整恢复');
});
test('U4 外部发布更新不被旧历史覆盖；切地块不写其他地块计算槽',()=>{
 const x=calculationWorld(),w=x.w;x.push(0);assert(w.RyUndo.transact('calculation',()=>{w.design.hydraulics.pumpHead=40;return true;}));
 w.network.revision=2;assert.equal(w.RyUndo.undo(),false);assert.equal(w.network.revision,2);assert.equal(w.design.hydraulics.pumpHead,40);
 w.currentPlotId='B';assert.equal(w.RyUndo.undo(),false);assert.equal(w.network.plotId,'A');
});
test('U4 真实改径模块重做必须传入当前几何，几何拒绝时不推进游标',()=>{
 const x=world(),w=x.w;vm.runInContext(fs.readFileSync(path.join(__dirname,'../tl-workspace/tl-auto-edits.js'),'utf8'),w);
 w.tlDiagramData={frontPipe:[],mainPipes:[[{x:0,y:0},{x:100,y:0}]],branchPipes:[],valves:[],poly:[]};
 const ae=w.RyTlAutoEdits;ae.syncGeometry(w.tlDiagramData);assert.equal(ae.setCaliber('main-0',160,null,'test'),false,'真实 API 拒绝缺几何');
 w.runyeLoadProject=key=>{w.value=JSON.parse(w.localStorage.getItem(key)).value;ae.reset();ae.syncGeometry(w.tlDiagramData);return true;};x.push(0);
 assert(w.RyUndo.transact('pipe-caliber',()=>ae.setCaliber('main-0',160,w.tlDiagramData,'test')));assert(w.RyUndo.undo());assert.equal(ae.caliberOf('main-0'),null);
 assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(ae.caliberOf('main-0'),160);assert(w.RyUndo.undo());const depth=w.RyUndo.depth();
 w.tlDiagramData.mainPipes=[];assert.equal(w.RyUndo.redo(),false);assert.equal(w.RyUndo.depth(),depth);assert.equal(ae.caliberOf('main-0'),null);
});

function economicApplyWorld(){
 const x=world(),w=x.w;vm.runInContext(fs.readFileSync(path.join(__dirname,'../tl-workspace/tl-auto-edits.js'),'utf8'),w);
 w.tlDiagramData={frontPipe:[{x:0,y:0},{x:0,y:10}],mainPipes:[[{x:0,y:0},{x:100,y:0}]],branchPipes:[[{x:50,y:0},{x:50,y:20}]],valves:[],poly:[]};
 const ae=w.RyTlAutoEdits;ae.syncGeometry(w.tlDiagramData);w.runyeLoadProject=key=>{w.value=JSON.parse(w.localStorage.getItem(key)).value;ae.reset();ae.syncGeometry(w.tlDiagramData);return true;};
 w.st={cache:{combos:[{f:200,m:160,b:110}]},selF:200,selM:160,selB:110};w.pumpCalls=0;w.tlPumpUpdateRun=()=>{w.pumpCalls++;if(w.rejectPump)throw Error('recompute-failed');return !w.pendingPump;};
 const src=fs.readFileSync(path.join(__dirname,'../mod/inline-27.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true}),parts=[];
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&['applySel','applySelNow','cacheKey','kindOf'].includes(n.id.name))parts.push(src.slice(...n.range));for(const[k,v]of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}find(ast);assert.equal(parts.length,4);vm.runInContext(parts.join('\n'),w);w.st.cacheKey=w.cacheKey();x.push(0);return x;
}
test('U4 经济组合用真实改径模块整组一步，可撤销重做，无变化应用不入历史',()=>{
 const {w}=economicApplyWorld(),ae=w.RyTlAutoEdits;assert(w.applySel());assert.equal(w.RyUndo.depth(),1);assert.equal(ae.caliberOf('front'),200);assert.equal(ae.caliberOf('main-0'),160);assert.equal(ae.caliberOf('branch-0'),110);
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.deepEqual(JSON.parse(JSON.stringify(ae.calibersMap())),{});assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(ae.caliberOf('branch-0'),110);
 const depth=w.RyUndo.depth(),calls=w.pumpCalls;assert(w.applySel());assert.equal(w.RyUndo.depth(),depth);assert(w.pumpCalls>calls);
});
test('U4 经济组合部分失败在鼠标手势与无协调器路径也完整撤回原管径',()=>{
 for(const mode of ['gesture','legacy']){
   const x=economicApplyWorld(),w=x.w,ae=w.RyTlAutoEdits,set=ae.setCaliber;
   ae.setCaliber=(pid,...args)=>pid==='branch-0'?false:set(pid,...args);
   if(mode==='gesture'){x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);}else w.RyUndo=null;
   assert.equal(w.applySel(),false);assert.deepEqual(JSON.parse(JSON.stringify(ae.calibersMap())),{});assert.match(w.st.notice,/原管径已保留/);
   if(mode==='gesture'){x.events.pointerup[0]();x.flush(120);assert.equal(w.RyUndo.depth(),0);}
 }
});
test('U4 经济组合拒绝陈旧几何和非法组合，计算异常回滚，路径待校核不冒充完成',()=>{
 const {w}=economicApplyWorld(),ae=w.RyTlAutoEdits;w.st.cacheKey='old';assert.equal(w.applySel(),false);assert.deepEqual(JSON.parse(JSON.stringify(ae.calibersMap())),{});w.st.cacheKey=w.cacheKey();
 w.st.cache.combos[0].b=Infinity;w.st.selB=Infinity;assert.equal(w.applySel(),false);w.st.cache.combos[0].b=110;w.st.selB=110;
 w.rejectPump=true;assert.equal(w.applySel(),false);assert.equal(w.RyUndo.depth(),0);assert.deepEqual(JSON.parse(JSON.stringify(ae.calibersMap())),{});w.rejectPump=false;w.pendingPump=true;assert(w.applySel());assert.match(w.st.notice,/水力路径不可用/);assert.equal(ae.caliberOf('branch-0'),110);
});

function headCapHistoryWorld(){
 const x=probeComboWorld(),w=x.w,src=fs.readFileSync(path.join(__dirname,'../mod/inline-09.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true});
 const assignment=ast.body.find(n=>n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'&&n.expression.left.type==='MemberExpression'&&n.expression.left.property.name==='tlApplyHeadCapAdvice');assert(assignment);vm.runInContext(src.slice(...assignment.range),w);
 w.headAdvice={ok:true,changes:[{pid:'main-0',to:160},{pid:'branch-0',to:110}],groups:[[1]],velocityBaselineByGroup:[{frontV:1,mainV:1}],geometryKey:'geo',areasKey:'[10]',limit:50};return x;
}
test('U4 扬程建议整组 API 可撤销重做，嵌套于现有操作时不多记一步',()=>{
 const {w}=headCapHistoryWorld();assert(w.RyUndo.transact('head-cap-button',()=>w.tlApplyHeadCapAdvice(w.headAdvice)));assert.equal(w.RyUndo.depth(),1);assert.deepEqual(w.cals,{'main-0':160,'branch-0':110});
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.deepEqual(w.cals,{});assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.deepEqual(w.cals,{'main-0':160,'branch-0':110});
});
test('U4 扬程建议前态不可读则不执行，后验失败或异常不留下部分改径',()=>{
 const {w}=headCapHistoryWorld();w.failCapture=true;assert.equal(w.tlApplyHeadCapAdvice(w.headAdvice),null);assert.deepEqual(w.cals,{});w.failCapture=false;
 w.tlMapGroupHydraulicsOf=()=>({estimated:false,head:60,pipes:{frontV:1,mainV:1}});assert.equal(w.tlApplyHeadCapAdvice(w.headAdvice),false);assert.deepEqual(w.cals,{});assert.equal(w.RyUndo.depth(),0);
 w.tlMapGroupHydraulicsOf=()=>{throw Error('head-cap-verify-failed');};assert.equal(w.tlApplyHeadCapAdvice(w.headAdvice),false);assert.deepEqual(w.cals,{});assert.equal(w.RyUndo.depth(),0);
 const x=headCapHistoryWorld(),v=x.w;x.events.pointerdown[0]({type:'pointerdown'});x.flush(0);v.tlMapGroupHydraulicsOf=()=>{throw Error('gesture-verify-failed');};assert.equal(v.tlApplyHeadCapAdvice(v.headAdvice),false);assert.deepEqual(v.cals,{});x.events.pointerup[0]();x.flush(120);assert.equal(v.RyUndo.depth(),0);
});

function autoTrunkNodeWorld(){
 const x=trunkWorld(),w=x.w;
 for(const f of ['core/coord-frame.js','tl-workspace/tl-auto-edits.js','tl-workspace/tl-nodes.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),w);
 w.tlDiagramData={version:1,world:'meter',frontPipe:[],mainPipes:[[{x:0,y:0},{x:100,y:0}]],branchPipes:[],valves:[],poly:w.ppGetPolyPts(),zones:{frame:null}};
 w.RyTlAutoEdits.syncGeometry(w.tlDiagramData);w.ppState={mode:'trunk',mainPipes:w.tlDiagramData.mainPipes,branchPipes:[],valves:[],currentLine:[{x:-20,y:30},{x:30,y:0}],currentSnap:[null,{pid:'main-0',atM:30,mainPipeId:'manual-1'}],transform:{scale:1,scaleX:1,scaleY:1}};
 Object.assign(w,{ppMainPipeIdAt:()=> 'manual-1',ppIsManualMainAt:()=>true,ppToCanvas:(x,y)=>({x,y}),ppGapM:()=>20,ppCouplerShiftOf:()=>({x:0,y:10}),ppGetPipeDisplayGeometry:m=>({main:m.map(line=>line.map(p=>({x:p.x,y:p.y+10}))),branch:[],valves:[]}),ppGetConstrainedPoint:p=>p,tip:m=>{w.lastTip=m;},ppRender(){},ppHistoryAction:(label,fn)=>w.RyUndo.transact(label,fn)});
 const src=fs.readFileSync(path.join(__dirname,'../mod/plot-editor.js'),'utf8'),ast=require('espree').parse(src,{ecmaVersion:'latest',range:true}),names=['ppCouplerCtx','ppSnapPxToM','ppArcPointAt','ppSnapMainAt','ppBoundTrunkPoint','ppTrunkRawPointAt','ppPrepareTrunkNodes','ppRollbackTrunkNodes','ppQueueTrunkRepublish','ppSyncBoundTrunkNode','ppCommitPlotTrunk'],parts=[];
 function find(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&names.includes(n.id.name))parts.push(src.slice(...n.range));for(const[k,v]of Object.entries(n)){if(k==='range')continue;if(Array.isArray(v))v.forEach(find);else if(v&&typeof v==='object')find(v);}}find(ast);assert.equal(parts.length,names.length);vm.runInContext(parts.join('\n'),w);
 w.RyPlanningTrunkNodes={move:(n,v)=>w.ppSyncBoundTrunkNode(n,v,false),remove:n=>w.ppSyncBoundTrunkNode(n,null,true)};
 w.runyeSaveProject=(silent,key)=>{w.localStorage.setItem(key,JSON.stringify({value:w.value,nodes:w.RyTlNodes._internals.serialize()}));return true;};
 w.runyeLoadProject=key=>{const d=JSON.parse(w.localStorage.getItem(key));w.value=d.value;return w.RyTlNodes.restore(d.nodes);};x.push(0);return x;
}
test('U4 总管直接捕捉主管线体：显示/真实位置同一落点，非等比框架仍用世界米桩号',()=>{
 const {w}=autoTrunkNodeWorld();const visible=w.ppSnapMainAt({x:30,y:12});assert.equal(visible.kind,'main-edge');assert.equal(visible.pid,'main-0');assert.equal(visible.atM,30);assert.equal(visible.y,0);assert.equal(visible.dy,10);assert.equal(w.RyTlNodes.list().length,0,'吸附预览不创建节点');
 const physical=w.ppSnapMainAt({x:30,y:1});assert.equal(physical.atM,30);assert.equal(physical.y,0);
 w.tlDiagramData.zones.frame={scaleX:2,scaleY:3};w.ppState.mainPipes=[[{x:0,y:0},{x:200,y:0}]];const scaled=w.ppSnapMainAt({x:50,y:12});assert.equal(scaled.atM,25);assert.equal(scaled.x,50);
});
test('U4 总管收线自动建节点和持久绑定，节点移动/删除与总管同一步撤销重做',()=>{
 const {w}=autoTrunkNodeWorld(),N=w.RyTlNodes;assert(w.ppCommitPlotTrunk());assert.equal(w.RyUndo.depth(),1);const node=N.list()[0],read=()=>w.RyPlotLibraryStore.read().plots[0].trunk;
 assert.equal(N.list().length,1);assert.equal(read().trunks[0].params.nodeBindings[0].nodeId,node.id);assert.equal(read().trunks[0].params.nodeBindings[0].vertexIndex,1);
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(N.list().length,0);assert.equal(read(),undefined);assert(w.RyUndo.redo(),w.__ryUndoLastError);assert.equal(N.list()[0].id,node.id);
 const before=JSON.stringify(read().trunks[0].points);assert(N.moveNode(node.id,45));assert.equal(N.nodeById(node.id).atM,45);assert.notEqual(JSON.stringify(read().trunks[0].points),before);assert(Math.abs(w.__runyeImportedTrunk.points[1].x-45)<0.02);assert(Math.abs(w.__runyeImportedTrunk.points[1].y)<0.02);
 assert(w.RyUndo.undo(),w.__ryUndoLastError);assert.equal(N.nodeById(node.id).atM,30);assert.equal(JSON.stringify(read().trunks[0].points),before);assert(w.RyUndo.redo(),w.__ryUndoLastError);
 const keep=JSON.stringify(read().trunks[0].points);assert(N.removeNode(node.id));assert.equal(read().trunks[0].params.nodeBindings,undefined);assert.equal(JSON.stringify(read().trunks[0].points),keep);assert(w.RyUndo.undo());assert(N.nodeById(node.id));assert(read().trunks[0].params.nodeBindings.length);
});
test('U4 总管保存/CAS/节点存储失败无残留，已有节点复用、自由拖拽不解除绑定',()=>{
 const {w}=autoTrunkNodeWorld(),N=w.RyTlNodes,store=w.RyPlotLibraryStore,replace=store.replace;store.replace=()=>({ok:false,error:'revision-conflict'});
 assert.equal(w.ppCommitPlotTrunk(),false);assert.equal(N.list().length,0);assert.equal(w.RyUndo.depth(),0);assert.equal(store.read().plots[0].trunk,undefined);store.replace=replace;
 assert(w.ppCommitPlotTrunk());const node=N.list()[0],before=JSON.stringify(store.read().plots),depth=w.RyUndo.depth();store.replace=()=>({ok:false,error:'revision-conflict'});assert.equal(N.moveNode(node.id,60),null);assert.equal(N.nodeById(node.id).atM,30);assert.equal(JSON.stringify(store.read().plots),before);assert.equal(w.RyUndo.depth(),depth);store.replace=replace;
 const set=w.localStorage.setItem;w.localStorage.setItem=(k,v)=>{if(k==='runye_tlNodes_v1')throw Error('quota');set(k,v);};assert.equal(N.moveNode(node.id,60),null);assert.equal(N.nodeById(node.id).atM,30);assert.equal(JSON.stringify(store.read().plots),before);w.localStorage.setItem=set;
 assert.equal(w.ppCommitPlotTrunk([{x:-20,y:30},{x:60,y:20}]),false);assert.match(w.lastTip,/主管节点控制/);assert.equal(JSON.stringify(store.read().plots),before);
 assert(w.ppCommitPlotTrunk());assert.equal(N.list().length,1,'同一位置重画不重复插节点');
});
