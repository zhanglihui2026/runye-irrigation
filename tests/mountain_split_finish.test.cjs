'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../terrain/terrain-ui.js'), 'utf8');
function section(first, next) {
  const a = source.indexOf('  function ' + first + '('), b = source.indexOf('  function ' + next + '(', a);
  assert(a >= 0 && b > a); return source.slice(a, b);
}
function fixture() {
  const values = new Map(), nodes = {};
  ['mtnDrawActions','mtnDrawHint','mtnDrawFinish','mtnDrawEdit','mtnDrawRepick','mtnDrawBack','mtnDrawCancel','mtnSplitMode'].forEach(id => {
    nodes[id] = { hidden:true, classList:{ remove() {} }, addEventListener(type, fn) { this[type] = fn; } };
  });
  const c = { console, $:id => nodes[id], localStorage:{getItem:k=>values.get(k)||null,setItem(k,v){if(c.failSave)throw Error('quota');values.set(k,v);}},
    state:{}, MountainG:require('../terrain/mountain-zone-geometry.js'), MountainF:require('../terrain/mountain-flow-demand.js'),
    mountainMode:'split', mountainSplitTargetPicked:false, mountainCut:null, mountainCutPreview:null, mountainRoad:null, mountainPipe:null,
    mountainUndo:[], mountainRedo:[], activeMountainPlotId:null, mountainDrawingPointerId:null,
    mountainClone:p=>JSON.parse(JSON.stringify(p)), mountainSyncGroupInput() {}, mountainActiveParkIdSafe:()=> 'unbound',
    svgPointFromEvent:()=>({x:c.at[0],y:-c.at[1]}), mountainFlip:0, mountainLocalPoint:p=>p,
    mountainFlashStatus() {}, messages:[], mountainStatus(s){c.messages.push(s);},
    drawCanvas(){if(c.mountainDrawActionsRefresh)c.mountainDrawActionsRefresh();} };
  c.window = c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../terrain/terrain-core.js'),'utf8'),c); c.D = c.RyTerrainData;
  const draft = c.D.createMountainDraft(); draft.revision = 1;
  draft.site = {boundary:{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]},features:[]};
  draft.zones = [{id:'a',name:'A',locked:false,status:'geometry-valid',polygon:JSON.parse(JSON.stringify(draft.site.boundary))}];
  c.state.mountain = draft; c.D.saveMountainDraft('unbound',draft,0);
  vm.runInContext(section('mountainSaveMutation','mountainInitSite') + section('mountainAddDrawingPoint','mountainInspectObject') +
    section('mountainInitInteractionTools','initMountainEditor') + section('mountainFinishCut','mountainFinishExclusion'),c);
  c.mountainInitInteractionTools();
  const a = source.indexOf("      if (mountainMode !== 'split') {"), b = source.indexOf("    svg.addEventListener('pointermove'", a);
  const fragment = source.slice(a,b); const end = fragment.lastIndexOf('    });');
  assert(a>0 && end>0);
  vm.runInContext('function clickSplit(e) { '+fragment.slice(0,end)+' }',c);
  function click(point, screen, time, zone) {
    c.at = point; c.zoneEl = zone ? {getAttribute:()=>zone} : null;
    c.clickSplit({clientX:screen[0],clientY:screen[1],timeStamp:time,preventDefault(){},stopPropagation(){}});
  }
  return {c,nodes,click};
}
function draw(f) {
  f.click([50,50],[150,150],0,'a');
  f.click([50,-10],[150,250],1000);
  f.click([50,110],[150,50],2000);
}
test('split action bar is visible before target selection and explains each unfinished stage', () => {
  const f = fixture(), {c,nodes} = f;
  c.mountainDrawActionsRefresh(); assert.equal(nodes.mtnDrawActions.hidden,false); assert.equal(nodes.mtnDrawFinish.disabled,true);
  assert.match(nodes.mtnDrawHint.textContent,/先点击要切分/);
  f.click([50,50],[150,150],0,'a'); assert.equal(c.mountainCut,null); assert.match(nodes.mtnDrawHint.textContent,/画切分线/);
  f.click([50,-10],[150,250],1000); assert.equal(nodes.mtnDrawFinish.disabled,true);
  f.click([50,110],[150,50],2000); assert.equal(nodes.mtnDrawFinish.disabled,false);
  assert.equal(nodes.mtnDrawFinish.textContent,'结束画线并预览');
});
test('visible finish previews first, confirmation saves both pieces and exits drawing mode', () => {
  const f = fixture(),{c,nodes} = f; draw(f);
  nodes.mtnDrawFinish.click(); assert(c.mountainCutPreview); assert.equal(c.D.loadMountainDraft('unbound').zones.length,1);
  assert.equal(nodes.mtnDrawFinish.textContent,'确认分区并结束'); assert.equal(nodes.mtnDrawEdit.hidden,false);
  nodes.mtnDrawFinish.click(); assert.equal(c.mountainMode,'select'); assert.equal(c.mountainCut,null);
  assert.equal(c.D.loadMountainDraft('unbound').zones.length,2); assert.equal(c.D.loadMountainDraft('unbound').revision,2);
  assert.equal(nodes.mtnDrawActions.hidden,true);
});
test('screen-jitter double click ends the line without relying on SVG native dblclick or committing preview', () => {
  const f = fixture(),{c,nodes} = f; draw(f);
  f.click([50.4,110.3],[153,52],2200);
  assert(c.mountainCutPreview); assert.equal(c.mountainCut.points.length,2); assert.equal(c.mountainCut.pendingDbl,false);
  assert.equal(c.D.loadMountainDraft('unbound').zones.length,1); assert.match(nodes.mtnDrawHint.textContent,/画线已结束/);
});
test('preview canvas clicks cannot append vertices; Continue Drawing retains the line for editing', () => {
  const f = fixture(),{c,nodes} = f; draw(f); nodes.mtnDrawFinish.click();
  f.click([80,80],[180,180],3000); assert.equal(c.mountainCut.points.length,2);
  nodes.mtnDrawEdit.click(); assert.equal(c.mountainCutPreview,null); assert.equal(c.mountainCut.points.length,2);
  assert.equal(nodes.mtnDrawEdit.hidden,true); assert.equal(nodes.mtnDrawFinish.textContent,'结束画线并预览');
});
test('a line ending inside the zone gives actionable feedback without saving or losing points', () => {
  const f = fixture(),{c,nodes} = f;
  f.click([50,50],[150,150],0,'a'); f.click([50,-10],[150,250],1000); f.click([50,50],[150,150],2000);
  nodes.mtnDrawFinish.click(); assert.equal(c.mountainCutPreview,null); assert.equal(c.mountainCut.points.length,2);
  assert.match(nodes.mtnDrawHint.textContent,/无法结束分区：折线两端没有到达分区边界或外侧/);
  assert.equal(c.D.loadMountainDraft('unbound').revision,1);
});
test('quota failure on confirmation preserves original zones and editable preview for retry', () => {
  const f = fixture(),{c,nodes} = f; draw(f); nodes.mtnDrawFinish.click(); c.failSave = true; nodes.mtnDrawFinish.click();
  assert.equal(c.state.mountain.zones.length,1); assert.equal(c.state.mountain.revision,1); assert.equal(c.mountainMode,'split');
  assert(c.mountainCutPreview); assert.equal(c.mountainCut.points.length,2); assert.match(c.messages.at(-1),/保存失败/);
  c.failSave = false; nodes.mtnDrawFinish.click(); assert.equal(c.D.loadMountainDraft('unbound').zones.length,2); assert.equal(c.mountainMode,'select');
});
test('repick button clears a wrong target selection and returns to the picking stage', () => {
  const f = fixture(),{c,nodes} = f;
  nodes.tCanvas = { classList:{ _s:new Set(), toggle(n,on){ if(on)this._s.add(n); else this._s.delete(n); }, contains(n){return this._s.has(n);} } };
  f.click([50,50],[150,150],0,'a');            /* 选目标 */
  assert.equal(c.mountainSplitTargetPicked,true);
  assert.equal(nodes.tCanvas.classList.contains('mtn-picking'),false);
  assert.equal(nodes.tCanvas.classList.contains('mtn-drawing'),true);
  assert.equal(nodes.mtnDrawRepick.hidden,false);
  f.click([50,-10],[150,250],1000);            /* 落一点（画线中） */
  assert.equal(c.mountainCut.points.length,1);
  nodes.mtnDrawRepick.click();                 /* 一键纠正 */
  assert.equal(c.mountainCut,null); assert.equal(c.mountainCutPreview,null);
  assert.equal(c.mountainSplitTargetPicked,false);
  assert.equal(nodes.tCanvas.classList.contains('mtn-picking'),true);
  assert.equal(nodes.tCanvas.classList.contains('mtn-drawing'),false);
  assert.equal(nodes.mtnDrawRepick.hidden,true);
  assert.match(c.messages.at(-1),/重新点击要切分的分区/);
  /* 纠正后仍可完整走通切分 */
  draw(f); nodes.mtnDrawFinish.click(); nodes.mtnDrawFinish.click();
  assert.equal(c.D.loadMountainDraft('unbound').zones.length,2); assert.equal(c.mountainMode,'select');
});
test('picking stage hover affordance class is removed after exiting split mode', () => {
  const f = fixture(),{c,nodes} = f;
  nodes.tCanvas = { classList:{ _s:new Set(), toggle(n,on){ if(on)this._s.add(n); else this._s.delete(n); }, contains(n){return this._s.has(n);} } };
  c.mountainDrawActionsRefresh();
  assert.equal(nodes.tCanvas.classList.contains('mtn-picking'),true);
  c.mountainExitDrawingMode();
  assert.equal(nodes.tCanvas.classList.contains('mtn-picking'),false);
  assert.equal(nodes.tCanvas.classList.contains('mtn-drawing'),false);
});
