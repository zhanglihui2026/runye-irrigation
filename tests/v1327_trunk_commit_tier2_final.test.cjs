'use strict';
/* tests/v1327_trunk_commit_tier2_final.test.cjs —— 手绘总管提交彻底二级口径（用户 2026-12-22
 * 报障「手绘总管不能直接双击结束了，完成绘制按钮也不行，越改问题越多」+ 拍板「不应该有
 * 三级页面什么事了」的彻底落地）。
 *
 * 真实应用探针（_p1/_probe_trunk_commit_v1327.cjs）定位：
 *   提交链本身完好（自由手绘/吸管线体/吸节点均成功）；回归根因 = v1325 drift>0.5m 守卫——
 *   用户环境里三级镜像 dd 与二级设计线本就有分歧（正是其最初「总管偏移」抱怨的根源），
 *   探针 S4 实测「主管几何与画线时不一致（偏移 70.0 m）」且重捕捉永远无效；
 *   AE 改长（pointAt 基于 effPts）在改长段同样放大偏差（H5）。
 *
 * 终版语义（语义演进：v1319 三级投影静默挪点 → v1325 尊重画线+分歧报错 →
 * v1326 同代校验+异代回落 → v1327 彻底二级口径）：
 *   ① ppPrepareTrunkNodes 不再调用三级投影，顶点无条件 = 画线/草稿落点；
 *   ② 绑定仍按 pid+nodeId+mainPipeId 写入（节点拖动同步 ppSyncBoundTrunkNode 三级定义域不变）；
 *   ③ 管道编辑路径重建块保留孤儿绑定自愈 + 0.15m 锁定校验 + rawPt 改长甄别；
 *   ④ ppSnapMainAt main-edge 吸附保留同代 length 校验。
 * 防回流：三级投影回到提交链 / drift 报错回归 / 分歧场景挪点，任一即红。 */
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

/* ---------- 源码契约 ---------- */

test('① ppPrepareTrunkNodes：三级投影彻底退出提交链，顶点=画线落点', () => {
  const fn = sliceFn('ppPrepareTrunkNodes');
  assert.ok(fn.indexOf('ppBoundTrunkPoint') < 0, '不得调用三级投影 ppBoundTrunkPoint');
  assert.ok(fn.indexOf('drift') < 0, '不得保留 drift 守卫（分歧一律保留画线落点）');
  assert.ok(fn.indexOf('tlDiagramData') < 0, '不得引用三级图面（tlDiagramData）');
  assert.match(fn, /result\.points\[vi\]=\{x:drawnPt\.x,y:drawnPt\.y\};/, '顶点直通画线/草稿落点');
  assert.match(fn, /result\.bindings\.push\(\{vertexIndex:vi,nodeId:nd\.id,pid:nd\.pid,mainPipeId:stable\}\);/,
    '绑定照常写入（pid+nodeId+mainPipeId）');
  /* 节点只是参数对象：创建/查找不依赖 dd */
  assert.match(fn, /if\(!nd\)nd=N\.addAt\(ref\.pid,ref\.atM\);/, '节点创建仍经 N.addAt');
});

test('② ppSyncBoundTrunkNode：三级定义域不受影响（仍走 ppBoundTrunkPoint）', () => {
  const fn = sliceFn('ppSyncBoundTrunkNode');
  assert.match(fn, /ppBoundTrunkPoint\(node,atM\)/, '节点拖动同步保留三级口径');
});

test('③ 管道编辑重建块：孤儿自愈 + 0.15m 锁定 + rawPt 改长甄别保留', () => {
  const fn = sliceFn('ppCommitPlotTrunk');
  assert.match(fn, /if\(!nd\)\{orphanDetached\+\+;return;\}/, '孤儿绑定自动解除保留');
  assert.match(fn, /var rawPt=ppTrunkRawPointAt\(window\.tlDiagramData,Number\(String\(b\.pid\)\.slice\(5\)\),nd\.atM\);/,
    '锁定偏差先经 dd 原始线甄别（AE 改长覆盖不误拒）');
  assert.match(fn, /if\(!rawOk\)refs\.invalid=true;/, '甄别不通过才置 refs.invalid');
  const helper = sliceFn('ppTrunkRawPointAt');
  assert.match(helper, /frameToGrid/, 'rawPt 投影须走 frameToGrid（格系对齐）');
});

test('④ main-edge 吸附：异代图面不提供主线体吸附', () => {
  const fn = sliceFn('ppSnapMainAt');
  assert.match(fn, /ctx\.dd\.mainPipes\.length===\(ppState\.mainPipes\|\|\[\]\)\.length/,
    '主线体吸附保留同代数量校验');
});

/* ---------- sandbox：S4 用户回归场景（dd 过期分歧 70m）不再卡死提交 ---------- */

function makePrepare() {
  const DESIGN = [{x:0,y:100},{x:1000,y:100}];
  const STALE  = [{x:100,y:120},{x:300,y:120}];   /* dd 过期镜像（几何分歧） */
  const body = `
"use strict";
var window = {};
var ppState = { mainPipes: [${JSON.stringify(DESIGN)}], branchPipes: [], valves: [] };
var ppMainPipeIdAt = function(){ return 'manual-1'; };
var ppIsManualMainAt = function(){ return true; };
window.tlDiagramData = { world:'meter', mainPipes:[${JSON.stringify(STALE)}], zones:{frame:null} };
window.RyTlAutoEdits = {};
window.RyTlNodes = {
  _n: {id:'N-01', pid:'main-0', atM:150},
  addAt: function(pid, atM){ this._n = {id:'N-01', pid:pid, atM:atM}; return this._n; },
  nodeById: function(id){ return this._n && this._n.id===id ? this._n : null; },
  list: function(){ return this._n ? [this._n] : []; },
  restore: function(s){ return true; },
  _internals: { serialize: function(){ return {}; } }
};
${sliceFn('ppPrepareTrunkNodes')}
return { prepare: ppPrepareTrunkNodes };
`;
  return new Function(body)().prepare;
}

test('⑤ sandbox：dd 过期分歧 70m（探针 S4 用户场景）提交成功且顶点=画线落点', () => {
  const prepare = makePrepare();
  const drawn = [{x:250,y:50},{x:150,y:200}];                 /* 节点画线落点 = drawn[1] */
  const refs  = [null, {pid:'main-0', nodeId:'N-01', mainPipeId:'manual-1'}];
  const out = prepare(drawn, refs);                           /* v1325 下此处 throw（偏移 70m） */
  assert.deepEqual(out.points[1], drawn[1], '顶点必须保留画线落点，三级分歧不得卡死提交');
  assert.equal(out.bindings.length, 1, '绑定照常写入');
  assert.equal(out.bindings[0].nodeId, 'N-01');
});

test('⑥ sandbox：main-edge 吸附（无既有节点，提交时创建）在 dd 过期下同样放行', () => {
  const prepare = makePrepare();
  const drawn = [{x:250,y:50},{x:150,y:200}];
  const refs  = [null, {pid:'main-0', atM:150, mainPipeId:'manual-1'}];
  const out = prepare(drawn, refs);                           /* v1326 下此处 throw「主管图面不一致」 */
  assert.deepEqual(out.points[1], drawn[1], '顶点保留画线落点');
  assert.equal(out.bindings[0].nodeId, 'N-01', '节点照常创建并绑定');
});

/* ---------- 版本契约 ---------- */

test('⑦ 版本契约：v1327 沿革在案（当前版本 v1328，meta 断言见 v1328 测试）', () => {
  assert.ok(/VERSION 沿革：v1327-trunk-commit-tier2-final/.test(sw), 'sw.js 沿革必须含 v1327 条目');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});
