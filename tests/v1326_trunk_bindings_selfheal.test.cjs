'use strict';
/* tests/v1326_trunk_bindings_selfheal.test.cjs —— 三级图面残留依赖深挖审计修复（用户 2026-12-22
 * 指令「关于三级页面的你仔细深挖一下……我担心还有其他隐藏的问题」，拍板方案：自动解除 + 同代校验）。
 *
 * H1 孤儿绑定锁死编辑：ppCommitPlotTrunk 管道编辑路径（ptsOverride，refs 恒空）必走旧
 *   nodeBindings 重建校验，任一绑定 nodeById 落空（几何换代 resyncGeometry 剔除节点 /
 *   localStorage 丢失 / 换设备 geoSig 拒载）即整个提交被拒，且无清理路径（绑定解除只有
 *   节点拖拽 detach 与总管重提两条路，前者节点没了触发不了，后者正是被挡的路）。
 * H2 异代误拒：0.15m 锁定校验拿三级几何当真值，ppBoundTrunkPoint 无同代 length 校验，
 *   tlDiagramData 过期时锁定点投影在旧几何上，未动绑定顶点的编辑也误拒。
 *
 * 修复口径：
 *   ① 重建块：节点不存在 → 孤儿绑定自动解除 + 顶点保留原位（提交后写库整体替换 bindings
 *      自愈）；节点在但图面缺失/异代 → 跳过 0.15m 锁定校验；节点在且同代但顶点拖离 >0.15m
 *      → 照旧拒绝（既有语义）。
 *   ② ppPrepareTrunkNodes：ddSame（三级 mainPipes 与二级主管数量一致）才三级投影定位；
 *      异代/缺图面时顶点直接用画线落点（二级口径），绑定仍写入。
 *   ③ main-edge 吸附：异代时不提供，避免沿旧 effPts 记录错误桩号。
 * 防回流：恢复孤儿绑定整体拒绝 / 无 ddSame 守卫 / 误伤 ppSyncBoundTrunkNode，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const src = read('mod/plot-editor.js');
const sw = read('sw.js');
const idxHtml = read('index.html');
const terrainHtml = read('terrain/index.html');

function sliceFn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, '源码须含函数 ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  assert.fail('函数体不闭合：' + name);
}

/* ---------- ① 源码契约：孤儿绑定自动解除 + 同代校验 ---------- */

test('① 重建块：孤儿绑定自动解除，不再整体拒绝', () => {
  const fn = sliceFn('ppCommitPlotTrunk');
  const orphanAt = fn.indexOf('if(!nd){orphanDetached++;return;}');
  assert.ok(orphanAt >= 0, '节点不存在时必须自动解除绑定并跳出（orphanDetached++），不得置 refs.invalid');
  assert.match(fn, /已有 '\+orphanDetached\+' 个接入节点不存在，接入绑定已自动解除/,
    '必须提示孤儿绑定已解除');
  /* 锁定校验只允许「节点在且同代且有投影」三条件齐才拒绝；v1327 起偏差先经改长甄别 */
  assert.ok(!/!locked\|\|!proposed\|\|/.test(fn), '旧口径 !locked||!proposed 即拒必须移除');
  assert.match(fn, /var dLock=Math\.hypot\(locked\.x-proposed\.x,locked\.y-proposed\.y\);/, '锁定偏差先算 dLock');
  assert.match(fn, /var rawPt=ppTrunkRawPointAt\(window\.tlDiagramData,Number\(String\(b\.pid\)\.slice\(5\)\),nd\.atM\);/,
    '锁定偏差 >0.15 必须经 dd 原始线甄别（改长覆盖不误拒）');
  assert.match(fn, /if\(!rawOk\)refs\.invalid=true;/, '甄别不通过才置 refs.invalid');
});

test('② ppPrepareTrunkNodes：孤儿/异代路径保留画线落点，绑定照写（v1327 终版语义）', () => {
  const fn = sliceFn('ppPrepareTrunkNodes');
  /* v1327 终版：prepare 彻底不看三级图面，顶点一律画线落点直通 */
  assert.ok(fn.indexOf('ppBoundTrunkPoint') < 0 && fn.indexOf('ddSame') < 0,
    'prepare 不得引用三级投影/同代校验（v1326 的 ddSame 已被 v1327 终版取代）');
  assert.match(fn, /result\.points\[vi\]=\{x:drawnPt\.x,y:drawnPt\.y\};/, '顶点直通画线落点');
  assert.match(fn, /result\.bindings\.push\(\{vertexIndex:vi,nodeId:nd\.id,pid:nd\.pid,mainPipeId:stable\}\);/,
    '绑定仍须写入');
});

test('③ main-edge 吸附：异代图面不提供主线体吸附', () => {
  const fn = sliceFn('ppSnapMainAt');
  assert.match(fn, /ctx\.dd\.mainPipes\.length===\(ppState\.mainPipes\|\|\[\]\)\.length/,
    '主线体吸附必须带同代数量校验，避免沿旧 effPts 记录错误桩号');
});

/* ---------- sandbox 基建 ---------- */

/* ppPrepareTrunkNodes sandbox：可配置同代/异代。 */
function makePrepare({ tier3Len }) {
  const DESIGN = [{x:0,y:100},{x:1000,y:100}];
  const EFF    = [{x:0,y:100},{x:500,y:100},{x:1000,y:108}];
  const effPipes = tier3Len === 1 ? [EFF] : [EFF, EFF];   /* 异代：三级比二级多一条 */
  const body = `
"use strict";
var window = {};
/* mainPipes 必须是折线数组（生产口径）：[DESIGN] 长度=1 条管线；扁平点数组会污染 ddSame 长度比较 */
var ppState = { mainPipes: [${JSON.stringify(DESIGN)}], branchPipes: [], valves: [] };
var ppMainPipeIdAt = function(){ return 'manual-1'; };
var ppIsManualMainAt = function(){ return true; };
window.RyTlAutoEdits = {
  pointAt: function(pid, data, atM){
    var pts = data.mainPipes[Number(pid.slice(5))];
    var left = Math.max(0, Math.min(atM, 1e9));
    for (var i=0;i+1<pts.length;i++){
      var seg = Math.hypot(pts[i+1].x-pts[i].x, pts[i+1].y-pts[i].y);
      if (seg>0 && left<=seg){ var t=left/seg; return {x:pts[i].x+(pts[i+1].x-pts[i].x)*t, y:pts[i].y+(pts[i+1].y-pts[i].y)*t, along:left}; }
      left -= seg;
    }
    var e=pts[pts.length-1]; return {x:e.x,y:e.y,along:left};
  }
};
window.tlDiagramData = ${JSON.stringify({world:'meter', zones:{frame:null}}).replace('[]', '[]')};
window.tlDiagramData.mainPipes = ${JSON.stringify(effPipes)};
window.RyCoordFrame = { frameToWorld:function(f,p){return p;}, frameToGrid:function(f,p){return p;} };
window.RyTlNodes = {
  _n: {id:'N-1', pid:'main-0', atM:750},
  addAt: function(pid, atM){ this._n = {id:'N-1', pid:pid, atM:atM}; return this._n; },
  nodeById: function(id){ return this._n && this._n.id===id ? this._n : null; },
  list: function(){ return this._n ? [this._n] : []; },
  restore: function(s){ return true; },
  _internals: { serialize: function(){ return {}; } }
};
${sliceFn('ppCouplerCtx')}
${sliceFn('ppTrunkRawPointAt')}
${sliceFn('ppBoundTrunkPoint')}
${sliceFn('ppPrepareTrunkNodes')}
return { prepare: ppPrepareTrunkNodes };
`;
  return new Function(body)().prepare;
}

test('④ sandbox：三级图面异代时，已有节点路径不投影不挪点，绑定照常写入', () => {
  const prepare = makePrepare({ tier3Len: 2 });           /* 三级 mainPipes 数量 ≠ 二级 → ddSame=false */
  const drawn = [{x:0,y:200},{x:750,y:100},{x:900,y:100}]; /* 画线落点吸附二级设计线 */
  const refs  = [null, {pid:'main-0', nodeId:'N-1', mainPipeId:'manual-1'}, null];
  const out = prepare(drawn, refs);                        /* 不得 throw */
  assert.deepEqual(out.points[1], {x:750, y:100}, '异代时顶点必须保留画线落点，不得被旧图面投影挪走');
  assert.equal(out.bindings.length, 1, '绑定仍须写入');
  assert.equal(out.bindings[0].nodeId, 'N-1');
  assert.equal(out.bindings[0].pid, 'main-0');
});

test('⑤ sandbox：同代分歧时不再 throw（v1327 终版：顶点保留画线落点）', () => {
  const prepare = makePrepare({ tier3Len: 1 });            /* 同代 */
  const drawn = [{x:0,y:200},{x:750,y:100}];
  const refs  = [null, {pid:'main-0', atM:750}];           /* 三级 effPts atM=750 → (750,104)，距画线点 4m */
  const out = prepare(drawn, refs);                        /* v1327：分歧不再 throw */
  assert.deepEqual(out.points[1], {x:750, y:100}, '分歧时顶点必须保留画线落点');
  assert.equal(out.bindings.length, 1, '绑定照常写入');
});

/* ---------- ppCommitPlotTrunk sandbox：孤儿绑定自愈 / 锁定语义三分支 ---------- */

function makeCommit({ nodeExists, proposedVertex }) {
  const DESIGN = [{x:0,y:100},{x:1000,y:100}];
  const draft = [{x:0,y:200},{x:proposedVertex,y:100},{x:900,y:100}];
  const bindings = nodeExists
    ? [{vertexIndex:1, nodeId:'N-1', pid:'main-0', mainPipeId:'m1'}]
    : [{vertexIndex:1, nodeId:'N-9', pid:'main-0', mainPipeId:'m1'}];
  const plot = {
    id:'P1', polyLatLng:[{lat:30.0000,lng:120.0000},{lat:30.0000,lng:120.0100},{lat:30.0100,lng:120.0000}],
    trunk:{schema:2, revision:5, trunks:[{id:'T1', main:true,
      points:[{lat:30.0000,lng:120.0000},{lat:30.0000,lng:120.0075},{lat:30.0000,lng:120.0090}],
      params:{nodeBindings: bindings}}]}
  };
  let captured = null;
  const body = `
"use strict";
var window = {};
var __captured = null;
var __plot = ${JSON.stringify(plot)};
var __draft = ${JSON.stringify(draft)};
var __design = ${JSON.stringify(DESIGN)};
var __nodeExists = ${JSON.stringify(!!nodeExists)};
var ppState = { mainPipes: [__design], branchPipes: [], valves: [],
  pipeIds:{ main:['m1'] }, manualMeta:{ m1:{} }, currentLine: [] };
var __tips = [];
function tip(msg){ __tips.push(String(msg)); }
window.currentPlotId = 'P1';
window.__runyeGeoBase = { refLat:30, refLng:120 };
window.ppGetPolyPts = function(){ return [{x:0,y:0},{x:1000,y:0},{x:0,y:1000}]; };
window.RyTrunkSchema = {
  VERSION: 2,
  normalize: function(doc){ return JSON.parse(JSON.stringify(doc)); },
  pickMainTrunk: function(doc){ return (doc.trunks||[]).filter(function(t){return t&&t.main;})[0]||doc.trunks[0]; },
  validate: function(){ return {ok:true}; }
};
window.RyTrunkGeo = {
  autoSign: function(){ return {ok:true, sign:1}; },
  m2ll: function(x, y, base, sign){ return {lat:30 + y*1e-5, lng:120 + x*1e-5}; }
};
window.RyPlotLibraryStore = {
  read: function(){ return {ok:true, revision:1, plots:[JSON.parse(JSON.stringify(__plot))]};; },
  replace: function(next, rev){ __captured = JSON.parse(JSON.stringify(next)); return {ok:true}; }
};
window.RyTlAutoEdits = {
  pointAt: function(pid, data, atM){
    var pts = data.mainPipes[Number(pid.slice(5))];
    var left = Math.max(0, Math.min(atM, 1e9));
    for (var i=0;i+1<pts.length;i++){
      var seg = Math.hypot(pts[i+1].x-pts[i].x, pts[i+1].y-pts[i].y);
      if (seg>0 && left<=seg){ var t=left/seg; return {x:pts[i].x+(pts[i+1].x-pts[i].x)*t, y:pts[i].y+(pts[i+1].y-pts[i].y)*t, along:left}; }
      left -= seg;
    }
    var e=pts[pts.length-1]; return {x:e.x,y:e.y,along:left};
  }
};
window.tlDiagramData = { world:'meter', mainPipes:[${JSON.stringify(DESIGN)}], zones:{frame:null}, poly:__plot.polyLatLng };
window.RyCoordFrame = { frameToWorld:function(f,p){return p;}, frameToGrid:function(f,p){return p;} };
window.RyTlNodes = {
  _n: __nodeExists ? {id:'N-1', pid:'main-0', atM:750} : null,
  addAt: function(pid, atM){ this._n = {id:'N-1', pid:pid, atM:atM}; return this._n; },
  nodeById: function(id){ return (this._n && this._n.id===id) ? this._n : null; },
  list: function(){ return this._n ? [this._n] : []; },
  restore: function(s){ return true; },
  _internals: { serialize: function(){ return {}; } }
};
function ppHistoryAction(name, fn){ return fn(); }
${sliceFn('ppCouplerCtx')}
${sliceFn('ppTrunkRawPointAt')}
${sliceFn('ppBoundTrunkPoint')}
${sliceFn('ppMainPipeIdAt')}
${sliceFn('ppIsManualMainAt')}
${sliceFn('ppPrepareTrunkNodes')}
${sliceFn('ppRollbackTrunkNodes')}
var ppQueueTrunkRepublish = function(){ return true; };   /* [v1331] 去抖重发布 stub（保存路径调用） */
${sliceFn('ppCommitPlotTrunk')}
return { commit: ppCommitPlotTrunk, tips: function(){ return __tips; }, captured: function(){ return __captured; } };
`;
  const env = new Function(body)();
  return {
    commit: () => env.commit(draft),          /* ptsOverride 路径（管道编辑），refs 恒 null */
    tips: () => env.tips(),
    captured: () => env.captured()
  };
}

test('⑥ sandbox：孤儿绑定（节点已不存在）自动解除，提交成功且写库不再带死绑定', () => {
  const env = makeCommit({ nodeExists: false, proposedVertex: 750 });
  const r = env.commit();
  assert.equal(r, true, '孤儿绑定不得阻塞提交');
  assert.ok(env.tips().some(m => /接入节点不存在，接入绑定已自动解除/.test(m)), '必须提示自动解除');
  const doc = env.captured()[0].trunk;
  const main = doc.trunks.filter(t => t.main)[0] || doc.trunks[0];
  assert.equal(main.params.nodeBindings, undefined, '写库必须整体替换 bindings（死绑定被清掉）');
  assert.equal(doc.trunks[0].points.length, 3, '顶点数量保留');
  assert.equal(doc.revision, 6, 'revision 从库里当前那份 +1');
});

test('⑦ sandbox：节点在且同代、顶点未拖离 → 提交成功且绑定保留', () => {
  const env = makeCommit({ nodeExists: true, proposedVertex: 750 });
  const r = env.commit();
  assert.equal(r, true);
  const doc = env.captured()[0].trunk;
  const main = doc.trunks.filter(t => t.main)[0] || doc.trunks[0];
  assert.deepEqual(main.params.nodeBindings, [{vertexIndex:1, nodeId:'N-1', pid:'main-0', mainPipeId:'m1'}],
    '有效绑定必须原样保留');
  assert.ok(!env.tips().some(m => /自动解除/.test(m)), '健康绑定不得误报解除');
});

test('⑧ sandbox：节点在且同代、顶点被拖离 >0.15m → 照旧拒绝（绑定顶点不可自由拖动）', () => {
  const env = makeCommit({ nodeExists: true, proposedVertex: 760 });  /* 拖离 10m */
  const r = env.commit();
  assert.equal(r, false, '拖离绑定顶点必须拒绝');
  assert.ok(env.tips().some(m => /由主管节点控制/.test(m)), '拒绝提示保留');
  assert.equal(env.captured(), null, '不得写库');
});

/* ---------- 版本契约 ---------- */

test('⑨ 版本契约：v1326 沿革在案（当前版本 v1327，meta 断言见 v1327 测试）', () => {
  assert.ok(/VERSION 沿革：v1326-trunk-bindings-selfheal/.test(sw), 'sw.js 沿革必须保留 v1326 条目');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});