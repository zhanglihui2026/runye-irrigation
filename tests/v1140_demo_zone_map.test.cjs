'use strict';
/* tests/v1140_demo_zone_map.test.cjs —— 轮灌演示几何化重映射（v1140）
 *
 * 背景（用户 2026-12-06 实测）：主管全面手绘化后「主管 i ↔ 分区 i」索引对位失效——
 * 8 分区画 4 根主管，旧引擎 zi≥4 全部「没有主管管段」被跳过（只演示 4 个分区），
 * 分区高亮/阀门开闭跟着错乱。修法：发布侧阀门带 zi（分区号），演示侧建
 * mainOfZone[zi]=分区→主管下标（几何就近归属），所有索引消费点改走 zi/mainOfZone。
 *
 * 钉住契约：
 *   ① valveZiOf：zi 优先、旧快照（无 zi）回退 mi、非法 -1（纯函数）。
 *   ② buildMainOfZone：分区阀门锚点就近归属主管；无阀门回退支管首端；
 *      无主管/无参照点记 null（纯函数）。
 *   ③ validateConnection 逐组判定按分区走：mainOfZone 提供时断组按映射取主管，
 *      brokenMains 报主管下标；缺席时回退旧口径（分区 i 视作主管 i），行为不变。
 *   ④ 源码结构锁：collect 分区总数=支管数；buildFlowRoutes/render/entrancesOf/
 *      valveOnOwnMain 的 zi 消费点；发布侧 inline-09 阀门带 zi。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'mod', 'map-flow-demo.js');
function load() {
  const win = { L: undefined };
  new Function('window', fs.readFileSync(SRC, 'utf8'))(win);
  return win.RyMapFlowDemo;
}
const M = load();
/* 米制平面距离（测试用，替代 haversine） */
const dist = (a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng);
const P = (x, y) => ({ lat: x, lng: y });   /* 用平面值冒充经纬度 */

test('① valveZiOf：zi 优先、旧快照回退 mi、非法 -1', () => {
  assert.equal(M.valveZiOf({ zi: 5, mi: 0 }), 5, 'zi 存在 ⇒ 用 zi（mi 只表示接哪根主管）');
  assert.equal(M.valveZiOf({ mi: 3 }), 3, '旧快照无 zi ⇒ 回退 mi（旧世界 mi 即分区号）');
  assert.equal(M.valveZiOf({ zi: null, mi: 2 }), 2, 'zi=null 同旧快照');
  assert.equal(M.valveZiOf({ zi: '7', mi: 0 }), 7, '字符串数字 zi 可转');
  assert.equal(M.valveZiOf({ zi: -1, mi: 2 }), 2, 'zi 非法（负数）⇒ 回退 mi');
  assert.equal(M.valveZiOf({}), -1);
  assert.equal(M.valveZiOf(null), -1);
});

test('② buildMainOfZone：阀门锚点就近归属；无阀门回退支管首端；无主管记 null', () => {
  /* 两根「竖直」主管：main0 沿 lng=0、main1 沿 lng=1（fake 度空间，cos≈1） */
  const mains = [[P(0, 0), P(2, 0)], [P(0, 1), P(2, 1)]];
  const valves = [
    { zi: 0, mi: 0, ll: P(1, 0.01), anchorLL: P(1, 0.02) },
    { zi: 1, mi: 0, ll: P(1, 0.03), anchorLL: P(1, 0.04) },
    { zi: 2, mi: 1, ll: P(1, 0.96), anchorLL: P(1, 0.97) },
  ];
  const branches = [[P(0, 0.05), P(2, 0.05)], [P(0, 0.1), P(2, 0.1)],
    [P(0, 0.95), P(2, 0.95)], [P(0, 0.6), P(2, 0.6)]];
  const moz = M.buildMainOfZone(mains, branches, valves, 4);
  assert.deepEqual(moz, [0, 0, 1, 1],
    'zi0/1 阀门贴 main0、zi2 阀门贴 main1；zi3 无阀门 ⇒ 回退支管首端 (0,0.6) 贴 main1');
  /* 无阀门且无支管 ⇒ null（上层当「没有主管管段」诊断） */
  const moz2 = M.buildMainOfZone(mains, [], [], 2);
  assert.deepEqual(moz2, [null, null], '参照点缺失 ⇒ null');
  /* 无主管 ⇒ 全 null */
  const moz3 = M.buildMainOfZone([], branches, valves, 4);
  assert.deepEqual(moz3, [null, null, null, null]);
  /* 旧快照阀门无 zi：valveZiOf 回退 mi 当分区号 */
  const moz4 = M.buildMainOfZone(mains, branches, [{ mi: 1, ll: P(1, 0.96) }], 2);
  assert.deepEqual(moz4, [0, 1], '旧快照回退：zi0 无参照回退支管首端贴 main0，zi1 阀门贴 main1');
  /* 简并主管线（<2 点）不参与归属，也不改变其余下标 */
  const moz5 = M.buildMainOfZone([[], mains[1]], branches, [{ zi: 0, mi: 0, ll: P(1, 0.5) }], 1);
  assert.deepEqual(moz5, [1], '退化线被跳过，唯一有效主管下标保持原位');
});

test('③ validateConnection：mainOfZone 提供时逐组按分区判定，断组报主管下标', () => {
  /* 2 根主管、4 分区：mainOfZone=[0,0,1,1]（4 分区 2 主管——用户场景的最小模型）。
     总管只贴 main0 ⇒ 分区 0/1 可达、分区 2/3 断。 */
  const mains = [[P(0, 0), P(100, 0)], [P(0, 500), P(100, 500)]];
  const trunkNear = [P(-3, 0), P(-50, 20)];
  const r = M.validateConnection({
    hasTrunk: true, trunkLL: trunkNear, mainsLL: mains, tolM: 5, dist,
    groupOfZi: (zi) => Math.floor(zi / 2), groups: 2,
    mainOfZone: [0, 0, 1, 1],
  });
  assert.equal(r.ok, false, 'g1（分区 2/3）的主管没接总管 ⇒ partial');
  assert.equal(r.code, 'partial');
  assert.deepEqual(r.brokenGroups, [1]);
  assert.deepEqual(r.brokenMains, [1], '画红的是主管 1（下标），不是分区');
  /* 旧口径回退：无 mainOfZone ⇒ 分区 i 视作主管 i（与 v1139 前一致，2 分区 2 主管） */
  const rOld = M.validateConnection({
    hasTrunk: true, trunkLL: trunkNear, mainsLL: mains, tolM: 5, dist,
    groupOfZi: (zi) => zi, groups: 2,
  });
  assert.equal(rOld.code, 'partial');
  assert.deepEqual(rOld.brokenGroups, [1]);
  assert.deepEqual(rOld.brokenMains, [1]);
});

test('④ 结构锁：collect 分区总数=支管数，演示引擎消费点全部走 zi/mainOfZone', () => {
  const src = fs.readFileSync(SRC, 'utf8');
  /* collect：分区总数改取支管数（主管手绘化后主管数≠分区数），主管数量校验单独走 */
  assert.match(src, /var total = branchLL\.length;/,
    'collect 分区总数=支管数（旧码取主管数，8 分区 4 主管被砍半）');
  assert.match(src, /var mainOfZone = buildMainOfZone\(mainsLL, branchLL, valves, total\);/,
    'collect 构建分区→主管映射');
  assert.match(src, /mainOfZone: mainOfZone,/, 'collect 返回值带 mainOfZone');
  /* 两个阀门收集器透传 zi */
  assert.match(src, /zi:\(v\.zi!=null&&isFinite\(Number\(v\.zi\)\)\)\?Number\(v\.zi\):null,tier/,
    'collect 阀门收集器透传 zi');
  assert.match(src, /zi: \(v\.zi != null && isFinite\(Number\(v\.zi\)\)\) \? Number\(v\.zi\) : null \}\);/,
    'placementDataFromNetwork 阀门收集器透传 zi');
  /* buildFlowRoutes：本区主管按 mainOfZone 取（null=真没有主管，不回退 byMain[i]） */
  assert.match(src, /if\(d\.mainOfZone\)\{main=\(d\.mainOfZone\[i\]>=0\)\?byMain\[d\.mainOfZone\[i\]\]:null;\}/,
    'buildFlowRoutes 主区主管按映射取');
  assert.match(src, /valveZiOf\(v\)===i&&v\.ll/, 'buildFlowRoutes 分区阀门按 valveZiOf 找');
  assert.match(src, /valveOnOwnMain\[valveZiOf\(v\)\]=1/,
    'valveOnOwnMain 记键改分区号（消费处键都是分区下标）');
  /* entrancesOf：节点归属按「主管服务的分区组」 */
  assert.match(src, /if \(moz\) \{[\s\S]*?moz\[zi\] === n\.mi && gof\(zi\) === g[\s\S]*?return false;/,
    'entrancesOf 反查 mainOfZone');
  /* render：阀门开闭/显示位按 valveZiOf */
  assert.match(src, /var vz = valveZiOf\(v\);/, 'render 阀门分区号走 valveZiOf');
  assert.match(src, /shiftToBranchDisplay\(d,vz,v\.ll\)/,
    'render 阀门显示位支管索引=分区号（旧码传 v.mi）');
  /* validateConnection：签名含 mainOfZone 与阀门 zi；调用传映射 */
  assert.match(src, /v\.mi \+ ':' \+ \(v\.zi == null \? '-' : v\.zi\) \+ ':' \+ p2\(v\.ll\)/,
    'validationSignature 阀门带 zi');
  assert.match(src, /mainOfZone: d\.mainOfZone \|\| null/, 'ensureValidation 传映射');
  /* 纯函数出口（单测锁用） */
  assert.match(src, /valveZiOf: valveZiOf, buildMainOfZone: buildMainOfZone,/,
    'RyMapFlowDemo 暴露纯函数');
});

test('⑤ 发布侧结构锁：inline-09 阀门快照带 zi=分区号', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'mod', 'inline-09.js'), 'utf8');
  assert.match(src, /routeGeometry\.valves\.push\(\{ll:ll,anchorLL:anchor,mi:__vMiOut,zi:i,tier:'zone'\}\);/,
    '分区阀门发布带 zi（分区号=生成序），mi 只表示接哪根主管');
  assert.match(src, /\[v1140 zi=分区号\]/, 'zi 字段口径注释在位');
});
