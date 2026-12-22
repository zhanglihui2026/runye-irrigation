#!/usr/bin/env node
/* v1154-main-snap：手绘主管吸附对齐手绘总管参数
   （用户原话「手绘主管的捕捉似乎不那么灵敏，按照手绘总管的相关参数来要求手绘主管的节点参数吧」）。

   根因：手绘主管用的 ppSnapValveAt(p, 2) 是**固定 2 米**容差、而且只吸阀门；
   手绘总管用的是 RyTrunkSnap 的**屏幕像素**口径（SNAP_PX=14、节点类 ×2=28px、PRIORITY 表）。
   本项目常见比例尺 1067m/700px ≈ 1.5 m/px ⇒ 2 米只有 1.3px，「点不准就不吸」= 用户说的不灵敏。

   修法：新增 ppSnapMainAt（像素容差 + 四类目标），落点 / hover 预览 / 拖顶点**同一函数**
   （v852 原则：预览与落点各写一份迟早漂移）。ppSnapValveAt 退役删除。
   本文件直接 eval 源码里的 ppSnapPxToM / ppArcPointAt / ppSnapMainAt（不是复述逻辑）。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8');

function sliceFn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at > 0, '源码里找不到 function ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error('函数体不闭合：' + name);
}

/* 沙箱：把 ppSnapMainAt 依赖的四个外部件做成可控 stub
   （显示几何 / 分区 gap / 手绘注册判定 / 总管捕捉引擎参数）。 */
function sandboxOf(opts) {
  const body = `
  "use strict";
  var __DISP=(opts && opts.disp) || {main:[],branch:[],valves:[]};
  var __MANUAL=(opts && opts.manual) || function(){return true;};
  var window={RyTrunkSnap:(opts && opts.ts) || null};
  if(opts && opts.nodes) window.RyTlNodes={list:function(){return opts.nodes;}};
  var ppState={transform:(opts && opts.transform) || null,
    mainPipes:(opts && opts.mainPipes) || [],
    branchPipes:(opts && opts.branchPipes) || [],
    valves:(opts && opts.valves) || []};
  var ppGapM=function(){return 20;};
  var ppGetPipeDisplayGeometry=function(){return __DISP;};
  /* [v1319] 节点命中分支 now 组装 nodeRef 时调用 ppMainPipeIdAt 取稳定主管 id；
     沙箱补桩（原先缺失⇒ReferenceError 被 catch(eN) 吞掉⇒节点不命中、阀门误胜）。 */
  var ppMainPipeIdAt=function(){return 'manual-1';};
  var ppIsManualMainAt=__MANUAL;
  ${sliceFn('ppSnapPxToM')}
  ${sliceFn('ppArcPointAt')}
  ${sliceFn('ppSnapMainAt')}
  return {snap:ppSnapMainAt, pxToM:ppSnapPxToM, arc:ppArcPointAt};
  `;
  return new Function('opts', body)(opts);
}
/* 1px = 1m：scaleX=scaleY=scale=1 ⇒ 14px 容差 = 14m，节点类 = 28m（整数好断言） */
const T1 = { scale: 1, scaleX: 1, scaleY: 1 };
/* 总管捕捉引擎真实参数（与 mod/trunk-snap.js 一致；缺失时 ppSnapMainAt 也要落到同样的兜底值） */
const TRUNK_TS = {
  SNAP_PX: 14, COUPLER_PX_MULT: 2,
  PRIORITY: { 'main-coupler': 0, 'plot-vertex': 1, 'water-source': 2, 'trunk-vertex': 3,
    'seg-coupler': 4, 'valve-node': 5, 'branch-start': 6, 'zone-vertex': 7 }
};

test('① 源码锚点：三处交互同一个函数，旧「固定 2 米」吸附退役', () => {
  assert.ok(/\[v1154 用户「手绘主管的捕捉似乎不那么灵敏/.test(src), '注释锚点缺失（用户原话/根因）');
  assert.ok(!/function ppSnapValveAt\(/.test(src), 'ppSnapValveAt 应已删除（米制固定容差无手感）');
  assert.ok(src.includes('ppSnapMainAt(mLinePt)'), '落点未走新吸附');
  assert.ok(src.includes('?ppSnapMainAt(ppState.mouseWorld):null'), 'hover 预览未走新吸附');
  assert.ok(src.includes('var __ms=ppSnapMainAt(__mw);'), '拖顶点未走新吸附');
  const seg = sliceFn('ppSnapMainAt');
  assert.ok(seg.includes('RyTrunkSnap'), '未复用总管捕捉引擎参数');
  assert.ok(/SNAP_PX/.test(seg) && /COUPLER_PX_MULT/.test(seg) && /PRIORITY/.test(seg),
    '像素容差/节点放大/优先级三项未全部取自 RyTrunkSnap');
  assert.ok(seg.includes('score=pr*1e6+d'), '缺少「主键优先级、次键距离」打分（会闪）');
});

test('② 像素→米换算：14px 按当前比例尺折成米，横竖不等取几何平均', () => {
  const a = sandboxOf({ transform: T1 });
  assert.strictEqual(a.pxToM(14), 14, '1px=1m 时 14px 应折成 14m');
  const b = sandboxOf({ transform: { scale: 0.5, scaleX: 1, scaleY: 1 } });   // 1px = 2m
  assert.strictEqual(b.pxToM(14), 28, '0.5 缩放时 14px 应折成 28m');
  const c = sandboxOf({ transform: { scale: 1, scaleX: 1, scaleY: 4 } });
  assert.ok(Math.abs(c.pxToM(14) - 7) < 1e-9, '横竖比例不同应取几何平均（sqrt(14*3.5)=7）');
  const d = sandboxOf({ transform: null });
  assert.strictEqual(d.pxToM(14), 14, '无变换（探针/未加载）退化为 1px=1m');
});

test('③ 阀门命中：按显示位判距离、放宽 ×2（28m），回落设计位', () => {
  const sb = sandboxOf({
    transform: T1, ts: TRUNK_TS,
    mainPipes: [], branchPipes: [],
    valves: [{ x: 100, y: 100 }],
    disp: { main: [], branch: [], valves: [{ x: 110, y: 100 }] }   // 主管避让 +10m
  });
  const hit = sb.snap({ x: 105, y: 120 });                        // 到显示位 hypot(5,20)=20.6
  assert.ok(hit && hit.kind === 'valve', '阀门应被吸住，实际 ' + JSON.stringify(hit));
  assert.strictEqual(hit.x, 100, '落点必须是设计位 x（写进 mainPipes）');
  assert.strictEqual(hit.dx, 110, '白圈位置必须是显示位 dx（用户看到的符号）');
  assert.strictEqual(hit.vi, 0, '阀门吸附必须带 vi（重锚唯一依据）');
  assert.strictEqual(sb.snap({ x: 105, y: 135 }), null, '到显示位 35m > 28m 不应吸住');
  /* 若无 ×2 放宽，20.6m 会被 14m 挡下 —— 这条断言锁住「节点类放宽」这条总管口径 */
  const noMult = sandboxOf({
    transform: T1, ts: { SNAP_PX: 14, COUPLER_PX_MULT: 1, PRIORITY: TRUNK_TS.PRIORITY },
    valves: [{ x: 100, y: 100 }], disp: { main: [], branch: [], valves: [{ x: 110, y: 100 }] }
  });
  assert.strictEqual(noMult.snap({ x: 105, y: 120 }), null, '乘数应为 2；为 1 时 20.6m 超出 14m');
});

test('④ 主管端点不放宽：14m 内才吸（节点类才 ×2）', () => {
  const mk = (manual) => sandboxOf({
    transform: T1, ts: TRUNK_TS,
    mainPipes: [[{ x: 0, y: 0 }, { x: 50, y: 0 }]],
    disp: { main: [[{ x: 0, y: 0 }, { x: 50, y: 0 }]], branch: [], valves: [] },
    valves: [], manual: manual
  });
  const sb = mk();
  const near = sb.snap({ x: 0, y: 10 });
  assert.ok(near && near.kind === 'main-vertex', '端点 10m 内应吸住');
  assert.deepStrictEqual([near.x, near.y], [0, 0], '端点吸附回落的是顶点设计位');
  assert.strictEqual(sb.snap({ x: 0, y: 20 }), null, '端点 20m 超出 14m 不应吸住（×2 只给节点/阀门）');
  /* 旧存档遗留的自动主管不上屏 ⇒ 挂在它上面的端点/节点不该吸 */
  assert.strictEqual(mk(() => false).snap({ x: 0, y: 10 }), null, '非手绘（旧存档）主管的端点不应吸附');
});

test('⑤ 优先级：施工节点(0) > 主管端点(3) > 阀门(5) > 支管起点(6)', () => {
  const dispMain = [[{ x: 0, y: 10 }, { x: 100, y: 10 }]];
  const base = {
    transform: T1, ts: TRUNK_TS,
    mainPipes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]],
    disp: { main: dispMain, branch: [], valves: [] },
    nodes: [{ id: 'N-01', pid: 'main-0', atM: 50 }]
  };
  /* 节点(设计 50,0 / 显示 50,10) 与阀门(设计 50,0 / 显示 50,10) 完全重合：节点胜 */
  const sb = sandboxOf(Object.assign({}, base, {
    valves: [{ x: 50, y: 0 }],
    disp: { main: dispMain, branch: [], valves: [{ x: 50, y: 10 }] }
  }));
  const n = sb.snap({ x: 50, y: 10 });
  assert.ok(n && n.kind === 'node', '节点与阀门同位时节点优先，实际 ' + JSON.stringify(n));
  assert.deepStrictEqual([n.dx, n.dy], [50, 10], '节点显示位应落在显示折线的同一弧长处');
  /* 阀门 vs 支管起点：阀门 prio 5 胜 6 */
  const sb2 = sandboxOf({
    transform: T1, ts: TRUNK_TS,
    mainPipes: [], valves: [{ x: 50, y: 0 }],
    branchPipes: [[{ x: 52, y: 0 }, { x: 52, y: 40 }]],
    disp: { main: [], branch: [], valves: [{ x: 50, y: 0 }] }
  });
  const v = sb2.snap({ x: 51, y: 1 });
  assert.ok(v && v.kind === 'valve', '阀门应优先于支管起点，实际 ' + JSON.stringify(v));
});

test('⑥ 注册表只收阀门：节点/端点吸附不写 manualMeta（否则重锚判 stale）', () => {
  const fin = src.slice(src.indexOf("else if(ppState.mode==='manualMain'){"),
    src.indexOf("else if(ppState.mode==='manualMain'){") + 2400);
  assert.ok(/a\.kind==='valve'&&isFinite\(a\.vi\)/.test(fin), '收线未过滤非阀门吸附（会污染 anchors/points）');
  assert.ok(fin.includes('points:mSnaps.map('), 'points 仍按 currentSnap 对位');
  const commit = sliceFn('ppMainEditCommit');
  assert.ok(/var __snapV=\(snap&&snap\.kind==='valve'&&isFinite\(snap\.vi\)\)/.test(commit),
    '主管编辑落定未过滤非阀门吸附');
  assert.ok(commit.includes('pts[vi]=__snapV?{pi:vi,vi:__snapV.vi,x:__snapV.x,y:__snapV.y}:null'),
    '落定写入口径变化（应写 __snapV 且非阀门置 null）');
});

test('⑦ 视觉一致：白圈/橡皮筋终点/段长提示全部按吸附结果走', () => {
  assert.ok(src.includes('var p=ppToCanvas(isFinite(s.dx)?s.dx:s.x,isFinite(s.dy)?s.dy:s.y);'),
    'currentSnap 白圈未贴显示位（阀门有 gap/2≈10m 避让，圈错位置）');
  assert.ok(src.includes('var __hp=ppToCanvas(isFinite(ppState.hoverSnap.dx)'),
    'hover 高亮圈未贴显示位');
  assert.ok(/var mw=\(\(ppState\.mode==='manualMain'\|\|ppState\.mode==='trunk'\)&&ppState\.hoverSnap\)/.test(src),
    '段长/总长提示未按真实落点（吸附后设计位）计算');
  assert.ok(src.includes('PP_SNAP_CN[ppState.hoverSnap.kind]'), '提示未告诉用户吸到了什么');
});
