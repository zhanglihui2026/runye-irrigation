#!/usr/bin/env node
'use strict';
/* tests/worst_path_seg.test.cjs —— 段总管时代最不利路径引擎（v879-worst-path-seg）
 *
 * 背景旧引擎 tlWorstPathLen 读 frontPipe —— 自 v873 生成时恒 null ⇒ 引擎整体失效，
 * 扬程退化为「手绘全长/输入值 + 段总管全长」的全长近似：最不利分区不在干线末端时
 * 虚高（用户体感「计算麻烦/泵偏大」的根源）。
 *
 * 锁定：
 * ① segWorstPath：run = 手绘全长 + 沿段总管到该区串联点的部分长度；worst = totPath 最大区；
 *    输出形状与 legacy 引擎逐字段兼容（fromFigure/front/main/branch/zones/taps，另加 fromSeg）。
 * ② tlSegAnchorIdx：手绘总管折线端点与干线两端（管网快照 latLng，v878）haversine 最近匹配；
 *    读不到 ⇒ 退回起点 0。
 * ③ tlFrontLenUse：fromSeg 时段总管不再按全长叠加；引擎不可用时兜底口径逐字节保持 v859。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');


const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'mod', 'inline-09.js'), 'utf8');

function extract(s, name) {
  const start = s.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' 缺失');
  const begin = s.indexOf('{', start);
  let depth = 1, i = begin + 1;
  while (depth && i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      for (i++; i < s.length; i++) {
        if (s[i] === '\\') i++;
        else if (s[i] === quote) { i++; break; }
      }
    } else if (s.slice(i, i + 2) === '/*') i = s.indexOf('*/', i + 2) + 2;
    else if (s.slice(i, i + 2) === '//') i = s.indexOf('\n', i + 2) + 1;
    else { if (c === '{') depth++; if (c === '}') depth--; i++; }
  }
  assert.equal(depth, 0, name + ' 函数提取失败');
  return s.slice(start, i);
}

function makeCtx(fixture, stubs) {
  const schemaSrc = fs.readFileSync(path.join(ROOT, 'core', 'trunk-schema.js'), 'utf8');
  const geoSrc = fs.readFileSync(path.join(ROOT, 'mod', 'trunk-geo.js'), 'utf8');
  const extracted = ['tlWorstPathLen', 'legacyWorstPath', 'segWorstPath', 'tlSegAnchorIdx', 'tlFrontLenUse',
    'tlRoutesWorstPath', 'tlBranchCalcLenOf', 'tlSegTrunkUsable', 'tlDiagramHasPipes']
    .map(n => extract(src, n)).join('\n');
  const win = Object.assign({ tlDiagramData: fixture }, stubs.win || {});
  /* new Function 在当前 realm 执行（不用 vm）：跨 realm 的数组原型不同，
     deepStrictEqual 会报「结构相同但非引用相等」（trunk_panel.test 同款教训）。 */
  const factory = new Function('window', 'readSelectedInt', 'readNumber', 'tlMapTrunkLen',
    geoSrc + '\n' + schemaSrc + '\n' + extracted +
    '\nreturn { tlWorstPathLen: tlWorstPathLen, segWorstPath: segWorstPath,' +
    ' tlSegAnchorIdx: tlSegAnchorIdx, tlFrontLenUse: tlFrontLenUse };');
  return factory(win,
    function (sel, def) { return (stubs.readSelectedInt !== undefined) ? stubs.readSelectedInt : def; },
    function (id, def) { return def; },
    stubs.tlMapTrunkLen || function () { return null; });
}

/* 干线横穿三根竖直主管：干线 y=50，主管 x=0/10/20，各长 100；手绘总管 200 m。 */
function fixture() {
  return {
    world: 'meter',
    mainPipes: [
      [{ x: 0, y: 0 }, { x: 0, y: 100 }],
      [{ x: 10, y: 0 }, { x: 10, y: 100 }],
      [{ x: 20, y: 0 }, { x: 20, y: 100 }]
    ],
    branchPipes: [], branchFullSpans: [], branchDrawnLens: [],
    segTrunk: {
      axis: 'x', base: 50, side: 'lo', stub: 0, len: 30, lenJoin: 30,
      points: [{ x: -5, y: 50 }, { x: 25, y: 50 }],
      couplers: [{ x: -5, y: 50 }, { x: 25, y: 50 }],
      joinPts: [{ x: 0, y: 50 }, { x: 10, y: 50 }, { x: 20, y: 50 }]
    },
    frontPipe: null, sourcePos: null
  };
}

const MT_OK = { ok: true, len: 200, id: 't1', source: 'map', count: 1 };

test('① segWorstPath：run=手绘全长+干线部分长度，worst 取 totPath 最大区（锚点=起点）', () => {
  const ctx = makeCtx(fixture(), { tlMapTrunkLen: () => MT_OK });
  const wp = ctx.tlWorstPathLen();
  assert.equal(wp.fromFigure, true);
  assert.equal(wp.fromSeg, true);
  /* 锚点=起点 (-5,50)：runs = 200 + |join.x-(-5)| = 205/215/225 */
  assert.deepEqual(wp.zones.map(z => z.run), [205, 215, 225]);
  assert.deepEqual(wp.zones.map(z => z.main), [100, 100, 100]);
  assert.equal(wp.zoneIndex, 2);
  assert.equal(wp.front, 225);
  assert.equal(wp.main, 100);
  assert.equal(wp.link, 0);
});

test('② 锚点=终点（手绘驳接下/右端）：runs 镜像，worst 换到首区', () => {
  const net = { plotId: 'p1', segments: [{ id: 'segTrunk', kind: 'segTrunk', latLng: [[30, 120], [30.01, 120]] }] };
  const trunkDoc = { schema: 2, source: 'map', coordinateSystem: 'GCJ-02', revision: 1,
    trunks: [{ id: 't1', main: true, points: [[30.000, 119.999], [30.0095, 120.000]], params: {} }] };
  const ctx = makeCtx(fixture(), {
    tlMapTrunkLen: () => MT_OK,
    win: {
      currentPlotId: 'p1',
      RyIrrigationDataStore: { readNetworkLayout: () => net },
      RyPlotLibraryStore: { read: () => ({ plots: [{ id: 'p1', trunk: trunkDoc }] }) }
    }
  });
  /* 手绘折线首端 (30.0008,120) 离 LB(30.01,120) 最近 ⇒ 驳接端=终点 ⇒ 锚点=points[1] */
  assert.equal(ctx.tlSegAnchorIdx(), 1);
  const wp = ctx.tlWorstPathLen();
  assert.deepEqual(wp.zones.map(z => z.run), [225, 215, 205]);
  assert.equal(wp.zoneIndex, 0);
  assert.equal(wp.front, 225);
});

test('③ 无快照/无手绘：锚点退回起点，handLen=0', () => {
  const ctx = makeCtx(fixture(), {});
  assert.equal(ctx.tlSegAnchorIdx(), 0);
  const wp = ctx.tlWorstPathLen();
  assert.deepEqual(wp.zones.map(z => z.run), [5, 15, 25]);
  assert.equal(wp.zoneIndex, 2);
});

test('④ 标注几何（needGeom）：v1019 起仅路由引擎产出，段总管兜底不产几何', () => {
  /* [v1019 主引擎切换] needGeom 几何从 segWorstPath 迁移到 tlRoutesWorstPath（走 R.routes）：
     - 段总管兜底引擎（本 fixture 无 routes）不产 geom；
     - 当前生产代码所有 tlWorstPathLen() 调用均不传 needGeom，几何标注无消费者。
     原断言锁 v880 段总管几何（frontPts/endPt），该能力已随主引擎切换下线。 */
  const ctx = makeCtx(fixture(), { tlMapTrunkLen: () => MT_OK });
  const wp = ctx.tlWorstPathLen(true);
  /* 兜底引擎口径不变：路径长与扬程同源，但不附带标注几何。 */
  assert.equal(wp.front, 225);
  assert.equal(wp.main, 100);
  assert.ok(!wp.geom, '段总管兜底引擎不得伪造标注几何（几何统一由路由引擎 R.routes 产出）');
  /* 守护 needGeom 几何构造仍留在源码（路由引擎 + legacy 引擎备用）。 */
  assert.ok((src.match(/if \(needGeom\) \{/g) || []).length >= 2,
    'needGeom 几何构造必须仍留在路由/legacy 引擎（不可整体删除）');
});

test('⑤ 无段总管/缺 joinPts ⇒ EMPTY（兜底口径不变）', () => {
  const f1 = fixture(); delete f1.segTrunk;
  const f2 = fixture(); f2.segTrunk.joinPts = [];
  for (const f of [f1, f2]) {
    const ctx = makeCtx(f, { tlMapTrunkLen: () => MT_OK });
    const wp = ctx.tlWorstPathLen();
    assert.equal(wp.fromFigure, false);
    assert.equal(wp.front, 0);
  }
});

test('⑦ [v1019] 塌缩守卫：接点缺失/错位 ⇒ 整体 EMPTY（宁缺不错，两排布局实测 392×300 曾产假最远）', () => {
  /* 3 主管只给 1 个接点 ⇒ skipped>0 ⇒ EMPTY */
  const f1 = fixture(); f1.segTrunk.joinPts = [{ x: 10, y: 50 }];
  assert.equal(makeCtx(f1, { tlMapTrunkLen: () => MT_OK }).tlWorstPathLen().fromFigure, false);
  /* 区0 的接点不在其主管(x=0)上（塌缩序号错位的典型形态）⇒ EMPTY */
  const f2 = fixture(); f2.segTrunk.joinPts = [{ x: 5, y: 50 }, { x: 10, y: 50 }, { x: 20, y: 50 }];
  assert.equal(makeCtx(f2, { tlMapTrunkLen: () => MT_OK }).tlWorstPathLen().fromFigure, false);
});

test('⑧ [v1019] routes 引擎优先：routesAll 可用 ⇒ fromRoutes=true；missing ⇒ 整体放弃', () => {
  const routes = [
    { zi: 0, trunk: [{ key: 'segment:0', points: [{ lat: 30, lng: 120 }, { lat: 30, lng: 120.001 }] }],
      main: [{ key: 'main:0', points: [{ lat: 30, lng: 120 }, { lat: 30, lng: 120.001 }] }], branch: [] },
    { zi: 1, trunk: [], main: [{ key: 'main:1', points: [{ lat: 30, lng: 120 }, { lat: 30, lng: 120.002 }] }], branch: [] },
    { zi: 2, trunk: [], main: [{ key: 'main:2', points: [{ lat: 30, lng: 120 }, { lat: 30, lng: 120.003 }] }], branch: [] }
  ];
  const ctx = makeCtx(fixture(), {
    tlMapTrunkLen: () => MT_OK,
    win: { RyMapFlowDemo: { routesAll: () => ({ routes: routes, total: 3, missing: [] }) } }
  });
  const wp = ctx.tlWorstPathLen();
  assert.equal(wp.fromRoutes, true);
  assert.equal(wp.fromFigure, true);
  assert.equal(wp.fromSeg, true);
  assert.equal(wp.zones.length, 3);
  assert.equal(wp.zoneIndex, 2);        /* 0.003° ≈ 289 m，三区里最长 */
  /* 任一分区缺路径 ⇒ routes 引擎放弃 ⇒ 落到兜底段总管引擎（本夹具单排布局其模型成立，
     fromRoutes 应缺省、兜底正常接手；塌缩布局的兜底拒绝由 ⑦ 锁定） */
  const ctx2 = makeCtx(fixture(), {
    tlMapTrunkLen: () => MT_OK,
    win: { RyMapFlowDemo: { routesAll: () => ({ routes: routes.slice(0, 2), total: 3, missing: [2] }) } }
  });
  const wp2 = ctx2.tlWorstPathLen();
  assert.equal(wp2.fromRoutes, undefined);
  assert.equal(wp2.fromFigure, true);
  assert.equal(wp2.fromSeg, true);
});

test('⑥ tlFrontLenUse：fromSeg 时段总管不按全长叠加；引擎不可用兜底口径逐字节保持 v859', () => {
  /* 引擎可用 + 手绘总管：len = run(含手绘+部分干线)，无 segLen */
  let ctx = makeCtx(fixture(), { tlMapTrunkLen: () => MT_OK });
  assert.deepEqual(
    ctx.tlFrontLenUse(225, 0, true),
    { len: 225, src: 'mapTrunk', mapLen: 200, mapId: 't1', segLen: 30 });
  /* 引擎可用 + 无手绘：input 长度照加（run 只含干线部分长度） */
  ctx = makeCtx(fixture(), {});
  assert.deepEqual(
    ctx.tlFrontLenUse(25, 150, true),
    { len: 175, src: 'input', mapLen: null, mapId: null, segLen: 30 });
  /* 引擎不可用（wpFront=0）+ 手绘：v859 全长兜底逐字节保持 */
  ctx = makeCtx(fixture(), { tlMapTrunkLen: () => MT_OK });
  assert.deepEqual(
    ctx.tlFrontLenUse(0, 150, false),
    { len: 230, src: 'mapTrunk', mapLen: 200, mapId: 't1', segLen: 30 });
  /* 引擎不可用 + 无手绘：input + 全长 */
  ctx = makeCtx(fixture(), {});
  assert.deepEqual(
    ctx.tlFrontLenUse(0, 150, false),
    { len: 180, src: 'input', mapLen: null, mapId: null, segLen: 30 });
});

/* [v1020] routes 引擎切片的经纬点反投基建：与 inline-09 localToLL 同一公式
   （R=6378137, mlat=R·π/180, cosLat=cos(refLat)），测试里据此由图面米生成 rawLL。 */
const MLAT = 6378137 * Math.PI / 180, CL30 = Math.cos(30 * Math.PI / 180);
const llOf = (x, y) => ({ lat: 30 + y / MLAT, lng: 120 + x / (MLAT * CL30) });

test('⑨ [v1020 待办②] routes 长度走 AE 有效几何：effPts(pid, d) 传参锁定', () => {
  /* main-2 被 AE 拉伸到 150 m：collect 同源（slice points 由拉伸后几何反投生成）。
     effPts 第二参必须是整个 tlDiagramData —— v1019 曾误传折线当 data，
     stub 里 data.mainPipes 访问会抛错 ⇒ effOf 静默回退 ⇒ main 停在 100 m，本用例即红。 */
  const f = fixture();
  const routes = [0, 1, 2].map(zi => {
    const yEnd = (zi === 2) ? 150 : 100;
    return { zi, trunk: [], main: [{ key: 'main:' + zi, points: [llOf(zi * 10, 0), llOf(zi * 10, yEnd)], a: 0, b: yEnd }], branch: [] };
  });
  const AE = { effPts: function (pid, data) {
    if (pid === 'main-2') return [data.mainPipes[2][0], { x: 20, y: 150 }];
    return null;
  } };
  const ctx = makeCtx(f, {
    tlMapTrunkLen: () => MT_OK,
    win: { RyMapFlowDemo: { routesAll: () => ({ routes, total: 3, missing: [] }) },
      RyTlAutoEdits: AE, __runyeGeoBase: { refLat: 30, refLng: 120 } }
  });
  const wp = ctx.tlWorstPathLen();
  assert.equal(wp.fromRoutes, true);
  assert.equal(wp.zones.length, 3);
  assert.ok(Math.abs(wp.zones[0].main - 100) < 0.5, 'main-0 无改长应 100 m，实得 ' + wp.zones[0].main);
  assert.ok(Math.abs(wp.zones[2].main - 150) < 0.5, 'main-2 改长后应 150 m，实得 ' + wp.zones[2].main);
  assert.ok(Math.abs(wp.zones[2].mainSegs[0].len - 150) < 0.5);
  assert.deepEqual(wp.zones[2].mainSegs[0].downZi, [2]);
});

test('⑩ [v1020 待办③] 链式主管过境段 downZi：共享切片 = 下游分区号集', () => {
  const f = fixture();
  const seg = (zi, a, b) => ({ key: 'main:' + zi, points: [llOf(zi * 10, a), llOf(zi * 10, b)], a: a, b: b });
  const s0 = seg(0, 0, 100), s1 = seg(1, 0, 100), s2 = seg(2, 0, 100);
  const routes = [
    { zi: 0, trunk: [], main: [s0], branch: [] },
    { zi: 1, trunk: [], main: [s1, s2], branch: [] },
    { zi: 2, trunk: [], main: [s0, s1, s2], branch: [] }
  ];
  const ctx = makeCtx(f, {
    tlMapTrunkLen: () => MT_OK,
    win: { RyMapFlowDemo: { routesAll: () => ({ routes, total: 3, missing: [] }) },
      __runyeGeoBase: { refLat: 30, refLng: 120 } }
  });
  const wp = ctx.tlWorstPathLen();
  assert.equal(wp.fromRoutes, true);
  const z2 = wp.zones.find(z => z.zi === 2);
  assert.ok(Math.abs(z2.main - 300) < 1, '过境链 main 合计应 ≈300 m，实得 ' + z2.main);
  assert.deepEqual(z2.mainSegs.map(s => s.downZi), [[0, 2], [1, 2], [1, 2]],
    '过境段流量口径 = 路径同样经过该切片的全部分区（含本区；zone1 也过境 s2 ⇒ [1,2]）');
  assert.deepEqual(z2.mainSegs.map(s => s.len).reduce((a, b) => a + b, 0).toFixed(3), z2.main.toFixed(3),
    'mainSegs 段长和必须与 main 同源');
  const z0 = wp.zones.find(z => z.zi === 0);
  assert.deepEqual(z0.mainSegs[0].downZi, [0, 2]);
});

test('⑪ [v1020 待办④] tlFrontLenUse segLen 塌缩守卫：joinPts 塌缩 ⇒ segLen=0', () => {
  /* 塌缩形态：三根主管拿到同一个接点（x=0）⇒ 区1/区2 接点不在本区主管上。 */
  const f = fixture();
  f.segTrunk.joinPts = [{ x: 0, y: 50 }, { x: 0, y: 50 }, { x: 0, y: 50 }];
  const ctx = makeCtx(f, { tlMapTrunkLen: () => MT_OK });
  const r = ctx.tlFrontLenUse(0, 150, false);
  assert.equal(r.segLen, 0, '塌缩时段总管全长不得进扬程兜底');
  assert.equal(r.len, 200, '兜底 = 手绘 200 + 输入 150，无 segLen');
  /* 合法 joinPts（⑥ 已锁 segLen=30）在此对照不重复。 */
});
