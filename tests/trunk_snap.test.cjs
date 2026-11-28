'use strict';
/* 捕捉引擎的纯函数契约（二期）。
 *
 * 这里钉的是三条"错了但看不出来"的规则：
 *   ① 优先级是**主键**、距离是次键 —— 否则白圈标记会在两类目标之间来回跳。
 *   ② 半径外的目标一律不参与，哪怕它的优先级更高。
 *   ③ 正在编辑的那条干线不吃自己的拐点，否则拐点永远吸在自己脚下、拖不动。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'mod', 'trunk-snap.js');
const MAP_SRC = path.join(__dirname, '..', 'mod', 'online-map.js');

/* 用 new Function 在**当前 realm** 里执行，而不是 vm.runInNewContext。
   跨 realm 返回的对象原型不同，assert.deepStrictEqual 会报
   "Values have same structure but are not reference-equal"，看着像数据错了、其实是原型差异。 */
function loadSnap() {
  const src = fs.readFileSync(SRC, 'utf8');
  const win = {};
  const fn = new Function('window', src + '\nreturn window.RyTrunkSnap;');
  return fn(win);
}

/* 每个用例拿一份全新的实例，避免 targets/lastHit 相互串味 */
function fresh() {
  const S = loadSnap();
  /* 身份投影：直接把经纬度当像素用，测试只关心相对距离 */
  S.setProjector((p) => ({ x: p.lng * 10000, y: p.lat * 10000 }));
  return S;
}

test('① prioOf：7 类目标各有固定优先级，未知类型垫底', () => {
  const S = fresh();
  assert.equal(S.prioOf('plot-vertex'), 1);
  assert.equal(S.prioOf('water-source'), 2);
  assert.equal(S.prioOf('trunk-vertex'), 3);
  assert.equal(S.prioOf('seg-coupler'), 4, '[v872] 驳接点必须注册（此前漏注册落 99 垫底档）');
  assert.equal(S.prioOf('valve-node'), 5);
  assert.equal(S.prioOf('branch-start'), 6);
  assert.equal(S.prioOf('zone-vertex'), 7);
  assert.equal(S.prioOf('mainpipe-edge'), 8);
  assert.equal(S.prioOf('trunk-edge'), 9);
  assert.equal(S.prioOf('whatever'), 99);
  /* 顺序不能乱：地块顶点必须最高；驳接点压过阀门/支管起点（设计落点不被抢） */
  assert.ok(S.prioOf('plot-vertex') < S.prioOf('water-source'));
  assert.ok(S.prioOf('water-source') < S.prioOf('trunk-vertex'));
  assert.ok(S.prioOf('trunk-vertex') < S.prioOf('seg-coupler'));
  assert.ok(S.prioOf('seg-coupler') < S.prioOf('valve-node'));
});

test('② readPoint：三种历史形状都认，非法一律 null', () => {
  const S = fresh();
  assert.deepEqual(S.readPoint([18.2, 109.5]), { lat: 18.2, lng: 109.5 });
  assert.deepEqual(S.readPoint([18.2, 109.5, 33]), { lat: 18.2, lng: 109.5 });
  assert.deepEqual(S.readPoint({ lat: 18.2, lng: 109.5 }), { lat: 18.2, lng: 109.5 });
  assert.deepEqual(S.readPoint({ lat: 18.2, lng: 109.5, z: 9 }), { lat: 18.2, lng: 109.5 });
  assert.equal(S.readPoint([18.2]), null);
  assert.equal(S.readPoint(['a', 'b']), null);
  assert.equal(S.readPoint(null), null);
});

test('③ buildTargets：七类目标各自生成，标签带序号', () => {
  const S = fresh();
  const list = S.buildTargets({
    plotRing: [[18.2, 109.5], [18.2, 109.51], [18.21, 109.51]],
    waterSource: { lat: 18.19, lng: 109.49 },
    savedTrunks: [{ id: 'T1', points: [[18.22, 109.52], [18.23, 109.53]] }],
    valves: [[18.24, 109.54]],
    branchStarts: [[18.25, 109.55]],
    zoneVerts: [[18.26, 109.56]],
    couplers: [[18.27, 109.57], [18.28, 109.58]]
  });
  const kinds = list.map((x) => x.kind);
  assert.equal(kinds.filter((k) => k === 'plot-vertex').length, 3);
  assert.equal(kinds.filter((k) => k === 'water-source').length, 1);
  assert.equal(kinds.filter((k) => k === 'trunk-vertex').length, 2);
  assert.equal(kinds.filter((k) => k === 'valve-node').length, 1);
  assert.equal(kinds.filter((k) => k === 'branch-start').length, 1);
  assert.equal(kinds.filter((k) => k === 'zone-vertex').length, 1);
  assert.equal(kinds.filter((k) => k === 'seg-coupler').length, 2, '[v872] 驳接点目标必须生成');
  assert.equal(list.length, 12, '手绘总管折线还生成一条线段兜底目标');
  assert.ok(list.some((x) => x.label === '地块顶点 1'));
  assert.ok(list.some((x) => x.label.indexOf('T1') >= 0));
  assert.ok(list.some((x) => x.label === '驳接点 1'), '驳接点标签带序号');
});

test('③ b 没有显式水源时退到主干首点', () => {
  const S = fresh();
  const list = S.buildTargets({
    plotRing: [],
    mainTrunkPoints: [[18.2, 109.5], [18.21, 109.51]]
  });
  const ws = list.filter((x) => x.kind === 'water-source');
  assert.equal(ws.length, 1);
  assert.equal(ws[0].lat, 18.2);
  assert.ok(ws[0].label.indexOf('首点') >= 0);
});

test('③ c excludeTrunkId：正在编辑的线不吃自己的拐点', () => {
  const S = fresh();
  const list = S.buildTargets({
    savedTrunks: [
      { id: 'T1', points: [[18.2, 109.5], [18.21, 109.51]] },
      { id: 'T2', points: [[18.3, 109.6]] }
    ],
    excludeTrunkId: 'T1'
  });
  const ids = list.filter((x) => x.kind === 'trunk-vertex').map((x) => x.label);
  assert.equal(ids.length, 1, 'T1 的两个拐点都应被排除');
  assert.ok(ids[0].indexOf('T2') >= 0);
});

test('③ d 非法素材不炸，也不产生脏点', () => {
  const S = fresh();
  const list = S.buildTargets({
    plotRing: [[999, 109.5], [18.2, 109.5], null, ['x', 'y']],
    valves: [null, {}, 'x'],
    savedTrunks: [null, { id: 'T1' }, { id: 'T2', points: 'nope' }]
  });
  assert.equal(list.length, 1, '只有 [18.2,109.5] 是合法的');
  assert.equal(list[0].kind, 'plot-vertex');
});

test('④ nearest：半径内才吸，半径外返回 null', () => {
  const S = fresh();
  S.setTargets([{ lat: 18.2, lng: 109.5, kind: 'plot-vertex' }]);
  /* 投影是 lng*10000 / lat*10000 ⇒ 0.0001 度 ≈ 1px */
  const hit = S.nearest({ lat: 18.2, lng: 109.5001 });      // 约 1px
  assert.ok(hit, '1px 内应命中');
  assert.equal(hit.kind, 'plot-vertex');
  assert.ok(hit.dist <= 2);

  assert.equal(S.nearest({ lat: 18.21, lng: 109.51 }), null, '远距离不吸');
});

test('⑤ 优先级是主键：更近的低优先级目标也会输给半径内的高优先级目标', () => {
  const S = fresh();
  S.setTargets([
    { lat: 18.2, lng: 109.5, kind: 'valve-node' },     // prio 4，几乎贴脸
    { lat: 18.2, lng: 109.5005, kind: 'plot-vertex' }  // prio 1，约 5px
  ]);
  const hit = S.nearest({ lat: 18.2, lng: 109.5 });
  assert.equal(hit.kind, 'plot-vertex', '同半径内优先级高的胜，即使它更远');
});

test('⑥ 同优先级时按距离取最近', () => {
  const S = fresh();
  S.setTargets([
    { lat: 18.2, lng: 109.5004, kind: 'plot-vertex' },
    { lat: 18.2, lng: 109.5001, kind: 'plot-vertex' }
  ]);
  const hit = S.nearest({ lat: 18.2, lng: 109.5 });
  assert.equal(hit.dist <= 2, true, '应取到那个 1px 的');
  assert.ok(Math.abs(hit.lng - 109.5001) < 1e-9);
});

test('⑦ 关闭开关后一律不吸', () => {
  const S = fresh();
  S.setTargets([{ lat: 18.2, lng: 109.5, kind: 'plot-vertex' }]);
  S.setEnabled(false);
  assert.equal(S.nearest({ lat: 18.2, lng: 109.5 }), null);
  assert.equal(S.isEnabled(), false);
  S.setEnabled(true);
  assert.ok(S.nearest({ lat: 18.2, lng: 109.5 }));
});

test('⑧ 没有 projector / 没有目标时安全返回 null', () => {
  const S = loadSnap();
  assert.equal(S.nearest({ lat: 18.2, lng: 109.5 }), null, '无 projector');
  S.setProjector((p) => ({ x: p.lng, y: p.lat }));
  assert.equal(S.nearest({ lat: 18.2, lng: 109.5 }), null, '无目标');
  assert.equal(S.nearest(null), null);
});

test('⑨ 标记回调：命中 show、落空 hide；关闭开关也 hide', () => {
  const S = fresh();
  const calls = [];
  S.setMarkerApi({ show: (h) => calls.push('show:' + h.kind), hide: () => calls.push('hide') });
  S.setTargets([{ lat: 18.2, lng: 109.5, kind: 'plot-vertex' }]);
  S.nearest({ lat: 18.2, lng: 109.5 });
  S.nearest({ lat: 18.9, lng: 109.9 });
  S.nearest({ lat: 18.2, lng: 109.5 });
  S.setEnabled(false);
  assert.deepEqual(calls, ['show:plot-vertex', 'hide', 'show:plot-vertex', 'hide']);
});

test('⑩ setTargets 会丢掉非法项，stats 给出分类计数', () => {
  const S = fresh();
  const n = S.setTargets([
    { lat: 18.2, lng: 109.5, kind: 'plot-vertex' },
    { lat: NaN, lng: 109.5 },
    { lat: 18.3, lng: 109.6 },              // 缺 kind → 默认 plot-vertex
    { lat: 18.4, lng: 109.7, kind: 'valve-node' }
  ]);
  assert.equal(n, 3);
  const s = S.stats();
  assert.equal(s.total, 3);
  assert.equal(s.byKind['plot-vertex'], 2);
  assert.equal(s.byKind['valve-node'], 1);
  assert.equal(s.snapPx, 14);
  assert.equal(s.mergeM, 0.3);
});

test('⑪ 阈值常量：吸附 14px / 合并 0.3m 必须是两个不同的量', () => {
  const S = loadSnap();
  assert.equal(S.SNAP_PX, 14);
  assert.equal(S.MERGE_M, 0.3);
  assert.notEqual(S.SNAP_PX, S.MERGE_M);
});

/* [v872] 审核修正锁：驳接点优先级缺口（此前 seg-coupler 漏注册落 99 垫底档，
   v870 起驳接点进地块内与阀门共享空间 ⇒ 想吸驳接点被阀门抢走）。
   ① 驳接点压过阀门（即使阀门更近）；② 驳接点仍输给干线拐点（编辑抢点不变）。 */
test('⑫ 驳接点优先级：同半径内压过更近的阀门；仍让位于干线拐点', () => {
  const S = fresh();
  S.setTargets([
    { lat: 18.2, lng: 109.5, kind: 'valve-node' },        // prio 5，几乎贴脸（0px）
    { lat: 18.2, lng: 109.5005, kind: 'seg-coupler' }     // prio 4，约 5px
  ]);
  const hit = S.nearest({ lat: 18.2, lng: 109.5 });
  assert.equal(hit.kind, 'seg-coupler', '同半径内驳接点胜过更近的阀门（设计落点不被抢）');

  const S2 = fresh();
  S2.setTargets([
    { lat: 18.2, lng: 109.5, kind: 'seg-coupler' },       // prio 4，贴脸
    { lat: 18.2, lng: 109.5005, kind: 'trunk-vertex' }    // prio 3，约 5px
  ]);
  const hit2 = S2.nearest({ lat: 18.2, lng: 109.5 });
  assert.equal(hit2.kind, 'trunk-vertex', '编辑已有干线时拐点抢点行为不变');
});

test('⑬ 主管线段垂足：按屏幕像素投影并由宿主反算到地图坐标', () => {
  const S = fresh();
  S.setUnprojector((p) => ({ lat: p.y / 10000, lng: p.x / 10000 }));
  S.setTargets(S.buildTargets({ mainPipeLines: [[[0, 0], [0, 1]]] }));
  const hit = S.nearest({ lat: 0.0003, lng: 0.0005 }); // 3px 垂距，垂足在线段内部
  assert.equal(hit.kind, 'mainpipe-edge');
  assert.ok(Math.abs(hit.lat) < 1e-12);
  assert.ok(Math.abs(hit.lng - 0.0005) < 1e-12);
  assert.equal(hit.dist, 3);
});

test('⑭ 点目标优先于垂足线段；线段端点外投影被限制在线段端点', () => {
  const S = fresh();
  S.setUnprojector((p) => ({ lat: p.y / 10000, lng: p.x / 10000 }));
  S.setTargets(S.buildTargets({
    plotRing: [[0, 0.0005]],
    mainPipeLines: [[[0, 0], [0, 1]]]
  }));
  assert.equal(S.nearest({ lat: 0.0001, lng: 0.0005 }).kind, 'plot-vertex');

  S.setTargets(S.buildTargets({ mainPipeLines: [[[0, 0], [0, 1]]] }));
  const endHit = S.nearest({ lat: 0.0002, lng: -0.0005 });
  assert.equal(endHit.kind, 'mainpipe-edge');
  assert.ok(Math.abs(endHit.lng) < 1e-12, '投影超出线段时应吸到最近端点');
});

test('⑮ 在线地图接线：主管经 geoBridge 反算，地块守卫与 Leaflet 反投影保持闭合', () => {
  const src = fs.readFileSync(MAP_SRC, 'utf8');
  assert.ok(src.includes("if(String(window.currentPlotId||'')!==String(currentMapPlotId||'')) return null;"),
    '分区页与地图当前地块不一致时不得产出捕捉目标');
  /* [v1082] 主管折线源从实时 dd.mainPipes 改为发布快照 route.mains（实体世界坐标），
     经 RunyeGeo.coordPair 统一换算为经纬度后送入线段捕捉——不再在地图端走 geoBridge 反算。 */
  assert.match(src, /route\.mains\.forEach\(function\(line\)[\s\S]*?llLine\.push\(q\)[\s\S]*?mainPipeLines\.push\(llLine\)/,
    '发布快照每条主管折线必须逐点换算后送入线段捕捉');
  assert.match(src, /input\.mainPipeLines\s*=\s*snapExtras\.mainPipeLines/,
    '反算的主管折线必须进入捕捉引擎');
  assert.match(src, /setUnprojector\(function\(cp\)[\s\S]*?map\.containerPointToLatLng\(\[cp\.x,cp\.y\]\)/,
    '屏幕垂足必须通过 Leaflet 反投影成地图坐标');
});
