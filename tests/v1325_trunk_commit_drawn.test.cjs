'use strict';
/* tests/v1325_trunk_commit_drawn.test.cjs —— 手绘总管「最终确定」偏移 bug 修复（用户 2026-12-22）。
 * 用户原话：「怎么我点手绘总管最终确定时候 总管无缘无故就偏移走了？」「现在没有三级图面什么事了，
 * 不应该有三级图面的东西呀?」
 *
 * 根因（v1319 既有机制，非本轮 UI 改动）：提交时 ppPrepareTrunkNodes 把顶点替换为
 * ppBoundTrunkPoint 的三级投影点（tlDiagramData→RyTlAutoEdits.pointAt(effPts)→frameToGrid），
 * 而画线落点吸附的是二级设计线（ppState.mainPipes+ppSnapMainAt）——两套几何源分歧时顶点被静默挪走。
 *
 * 修复口径（plot-editor.js ppPrepareTrunkNodes）：提交顶点尊重画线吸附落点（二级口径，所见即所得）：
 *   drift = |三级投影点 − 画线点| > 0.5m → throw「主管几何与画线时不一致（偏移 X m），请重新捕捉接入点」并回滚节点；
 *   ≤0.5m → 用投影点对齐节点真位。节点拖动路径 ppSyncBoundTrunkNode（三级定义域）保留不动。
 * 防回流：删守卫 / 恢复无条件 result.points[vi]=point / 误伤 ppSyncBoundTrunkNode，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const src = read('mod/plot-editor.js');
const sw = read('sw.js');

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

/* sandbox：eval 真实源码的 ppCouplerCtx/ppBoundTrunkPoint/ppPrepareTrunkNodes，
   stub 二级设计线（DESIGN 水平线）vs 三级 effPts（EFF 末端分歧 8m）。 */
function makePrepare() {
  const DESIGN = [{x:0,y:100},{x:1000,y:100}];
  const EFF    = [{x:0,y:100},{x:500,y:100},{x:1000,y:108}];
  const body = `
"use strict";
var window = {};
/* v1326：mainPipes 必须是折线数组（生产口径）——扁平点数组会让 ddSame 同代长度比较误判，
   绕过 drift 守卫走异代回落路径。 */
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
window.tlDiagramData = { world:'meter', mainPipes:[${JSON.stringify(EFF)}], zones:{frame:null} };
window.RyCoordFrame = { frameToWorld:function(f,p){return p;}, frameToGrid:function(f,p){return p;} };
window.RyTlNodes = {
  _n: null,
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

test('① 提交顶点二级口径：ppPrepareTrunkNodes 不再用三级投影替换顶点', () => {
  const fn = sliceFn('ppPrepareTrunkNodes');
  /* v1327 终版：三级投影彻底退出提交链（ppBoundTrunkPoint 仅剩节点拖动 ppSyncBoundTrunkNode 使用） */
  assert.ok(fn.indexOf('ppBoundTrunkPoint') < 0, 'ppPrepareTrunkNodes 不得再调用三级投影 ppBoundTrunkPoint');
  assert.ok(fn.indexOf('drift') < 0, 'drift 守卫随三级投影一并移除（分歧一律保留画线落点）');
  assert.match(fn, /result\.points\[vi\]=\{x:drawnPt\.x,y:drawnPt\.y\};/, '顶点必须直通画线/草稿落点');
  assert.match(fn, /result\.bindings\.push\(\{vertexIndex:vi,nodeId:nd\.id,pid:nd\.pid,mainPipeId:stable\}\);/,
    '绑定仍须按 pid+nodeId+mainPipeId 写入');
});

test('② sandbox：几何源分歧时（画线点 vs 三级投影点差 4m）提交成功且顶点保留画线落点', () => {
  const prepare = makePrepare();
  const drawn = [{x:0,y:200},{x:750,y:100}];            // 画线吸附二级设计线
  const refs  = [null, {pid:'main-0', atM:750}];        // 三级 effPts atM=750 → (750,104)
  const out = prepare(drawn, refs);                     /* v1327：不得 throw */
  assert.deepEqual(out.points[1], {x:750, y:100}, '顶点必须保留画线落点，不得被三级投影挪走');
  assert.equal(out.bindings.length, 1, '绑定照常写入');
});

test('③ sandbox：几何一致时提交照常通过，bindings 照常写入', () => {
  const prepare = makePrepare();
  const drawn = [{x:0,y:200},{x:500,y:100}];            // atM=500 处两套几何重合
  const refs  = [null, {pid:'main-0', atM:500}];
  const out = prepare(drawn, refs);
  assert.equal(out.points[1].x, 500);
  assert.equal(out.points[1].y, 100);
  assert.equal(out.bindings.length, 1);
  assert.equal(out.bindings[0].vertexIndex, 1);
  assert.equal(out.bindings[0].pid, 'main-0');
  assert.equal(out.bindings[0].mainPipeId, 'manual-1');
});

test('④ 节点拖动路径不受误伤：ppSyncBoundTrunkNode 仍走 ppBoundTrunkPoint（三级定义域）', () => {
  const fn = sliceFn('ppSyncBoundTrunkNode');
  assert.match(fn, /ppBoundTrunkPoint\(node,atM\)/, '节点拖动同步必须保留三级口径');
  assert.ok(!/drift>0\.5/.test(fn), 'ppSyncBoundTrunkNode 不得被加入 drift 守卫');
});

test('⑤ 版本契约', () => {
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
  assert.ok(/VERSION 沿革：v1325-trunk-commit-drawn-point/.test(sw), 'VERSION 沿革必须含 v1325 条目');
});
