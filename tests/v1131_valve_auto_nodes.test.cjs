#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1131_valve_auto_nodes.test.cjs — v1131 一期·阀门自动挂节点 回归锁
   ------------------------------------------------------------
   用户需求：每个分区支管的阀门增加「可连接节点」功能 —— 阀门自动持有 N-xx
   节点（复用 RyTlNodes 体系），节点随既有发布链路传在线地图，地图绘总管时
   可直接连接阀门节点（M14 连接判定），最终形成闭环。
   口径（用户拍板）：
   · 方案A：阀门自动挂 N-xx 节点，fittings 恒空 → 材料零重复计；
   · 设计侧（工作区红点/简图节点层）跳过 autoValve 不画、不可点选；
   · 地图侧阀门节点画特殊阀门标记（蓝底白闪电圆徽），不用普通紫色圆点。
   版本串断言自 v1126 起停写（并发山地会话共用工作区版本串）。
   功能测试直接 require tl-nodes.js（Node 下挂 globalThis）做幂等行为锁。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1131_valve_auto_nodes]');

/* ---------- 功能锁：tl-nodes.js 幂等 upsert ---------- */
const tlNodesPath = path.join(ROOT, 'tl-workspace/tl-nodes.js');
delete require.cache[tlNodesPath];
require(tlNodesPath);
const RyTlNodes = globalThis.RyTlNodes;
assert.ok(RyTlNodes && typeof RyTlNodes.upsertAutoValveNodes === 'function', 'RyTlNodes.upsertAutoValveNodes 未导出');
RyTlNodes.reset();

ok('upsert 新增：autoValve 节点带 valveKey，沿用 N-xx 序号，fittings 恒空', () => {
  const out = RyTlNodes.upsertAutoValveNodes([
    { valveKey: 'valve-main-0', pid: 'main-0', atM: 12.34 },
    { valveKey: 'valve-main-1', pid: 'main-1', atM: 8.7 },
  ]);
  assert.strictEqual(out.length, 2, '应新增 2 个阀门节点');
  assert.deepStrictEqual(out.map(n => n.id), ['N-01', 'N-02'], '应沿用现有 N-xx 序号');
  out.forEach(n => {
    assert.strictEqual(n.autoValve, true, 'autoValve 标记缺失');
    assert.ok(/^valve-main-\d+$/.test(n.valveKey), 'valveKey 缺失');
    assert.deepStrictEqual(n.fittings, {}, 'fittings 必须恒空（材料零重复计）');
  });
  assert.strictEqual(out[0].atM, 12.3, 'atM 应按 0.1m 取整');
});

ok('幂等：同参数重复 upsert 不新增不变更', () => {
  const before = RyTlNodes.list().length;
  const out = RyTlNodes.upsertAutoValveNodes([
    { valveKey: 'valve-main-0', pid: 'main-0', atM: 12.34 },
    { valveKey: 'valve-main-1', pid: 'main-1', atM: 8.7 },
  ]);
  assert.strictEqual(RyTlNodes.list().length, before, '节点总数不得增长');
  assert.strictEqual(out[0].id, 'N-01', '复用同一节点 id');
});

ok('重排跟随：同 valveKey 换 pid/atM 只更新坐标，id 不变', () => {
  const out = RyTlNodes.upsertAutoValveNodes([
    { valveKey: 'valve-main-0', pid: 'main-2', atM: 30.05 },
    { valveKey: 'valve-main-1', pid: 'main-1', atM: 9.9 },
  ]);
  assert.strictEqual(out[0].id, 'N-01', '阀门挪到别的主管也应复用同一节点');
  assert.strictEqual(out[0].pid, 'main-2');
  assert.strictEqual(out[0].atM, 30.1);
  assert.strictEqual(out[1].atM, 9.9);
});

ok('阀门消失：valveKey 不在清单里的 autoValve 节点自动移除，手动节点不受影响', () => {
  RyTlNodes.addAt('main-0', 5);
  const manualBefore = RyTlNodes.list().filter(n => !n.autoValve).length;
  const out = RyTlNodes.upsertAutoValveNodes([{ valveKey: 'valve-main-0', pid: 'main-2', atM: 30.1 }]);
  assert.strictEqual(out.length, 1, '只保留清单内的阀门节点');
  assert.strictEqual(out[0].valveKey, 'valve-main-0');
  const manual = RyTlNodes.list().filter(n => !n.autoValve);
  assert.strictEqual(manual.length, manualBefore, '手动节点数量不变');
  assert.strictEqual(manual[0].pid, 'main-0', '手动节点不被误删');
});

ok('非法条目忽略：坏 pid / 非有限 atM / 缺 valveKey 不产生节点', () => {
  RyTlNodes.reset();
  RyTlNodes.upsertAutoValveNodes([
    { valveKey: 'valve-bad-1', pid: 'front-x', atM: 1 },
    { valveKey: 'valve-bad-2', pid: 'main-0', atM: NaN },
    { pid: 'main-0', atM: 1 },
    null,
  ]);
  const av = RyTlNodes.list().filter(n => n.autoValve);
  assert.strictEqual(av.length, 0, '非法条目不得入库');
  assert.strictEqual(RyTlNodes.list().length, 0, '非法条目应零新增');
});

ok('材料零重复计：阀门节点 fittings 恒空 → bom() 不受影响', () => {
  RyTlNodes.reset();
  RyTlNodes.upsertAutoValveNodes([
    { valveKey: 'valve-main-0', pid: 'main-0', atM: 3 },
    { valveKey: 'valve-main-1', pid: 'main-1', atM: 4 },
  ]);
  const b = RyTlNodes.bom();
  assert.deepStrictEqual(b, { tee: 0, valve: 0, elbow45: 0, elbow90: 0, reducer: 0 }, '阀门节点不得贡献配件工程量'); /* [v1143 口径移交] FITS 增 reducer */
  RyTlNodes.setFittings(RyTlNodes.list().find(n => !n.autoValve) ? RyTlNodes.list().find(n => !n.autoValve).id : 'N-99', {});
  assert.deepStrictEqual(RyTlNodes.bom(), { tee: 0, valve: 0, elbow45: 0, elbow90: 0, reducer: 0 }); /* [v1143 口径移交] */
});

RyTlNodes.reset();

/* ---------- 结构锁：挂接点 / 发布透传 / 设计侧跳过 / 地图特殊标记 ---------- */
const i09 = read('mod/inline-09.js');
const ws = read('tl-workspace/tl-workspace.js');
const om = read('mod/online-map.js');
const mfd = read('mod/map-flow-demo.js');
const tn = read('tl-workspace/tl-nodes.js');

ok('inline-09：管线生成/重算后按阀门锚点投影主管并幂等 upsert', () => {
  assert.ok(i09.includes("window.RyTlNodes.upsertAutoValveNodes(valveNodeItems)"), 'upsert 调用缺失');
  assert.ok(i09.includes("function tlValveArcAt("), '锚点弧长投影函数缺失');
  /* [v1133b 口径移交] valveKey 必须用阀门序号（valve-v<vi>）做身份——旧 key='valve-'+pid
     在同一条主管上有多个阀门时（手绘主管场景）key 冲突，upsert 幂等合并只剩最后一个
     节点（探针实测 5 阀门仅剩 1）。负锁：不允许再按 pid 生成 valveKey。 */
  assert.ok(i09.includes("valveKey: 'valve-v' + vi"), 'valveKey 生成缺失（须按阀门序号）');
  assert.ok(!i09.includes("valveKey: 'valve-' + pid"), 'valveKey 不得按 pid 生成（同主管多阀门 key 冲突）');
  assert.ok(/v1131 一期·阀门自动挂节点/.test(i09), '挂接点注释缺失');
  /* 挂接点必须在 tlDiagramData 组装并校验之后（dd 就绪才能投影） */
  const hookIdx = i09.indexOf('阀门自动挂节点');
  const ddIdx = i09.indexOf("throw new Error('当前施工图数据不完整，未发布到在线地图');");
  assert.ok(hookIdx > ddIdx && hookIdx - ddIdx < 3000, '挂接点未在 dd 校验之后');
  assert.ok(i09.includes("console.warn('[tlAutoGenerate] 阀门自动挂节点失败"), '宽容失败告警缺失');
});

ok('inline-09：发布冻结块透传 autoValve/valveKey 到 publishedNodes 与 routeGeometry.nodes', () => {
  assert.ok(/var frozen=\{id:String\(node\.id\|\|''\),pid:String\(node\.pid\),atM:Number\(node\.atM\)\|\|0,lat:ll\[0\],lng:ll\[1\],displayLat:displayLL\[0\],displayLng:displayLL\[1\],autoValve:!!node\.autoValve,valveKey:node\.valveKey\?String\(node\.valveKey\):null,[\s\S]{0,220}?fittings:/.test(i09), 'frozen 未透传 autoValve/valveKey'); /* [v1143 口径移交] frozen 尾部增 fittings 透传 */
  assert.ok(/displayLL:\[displayLL\[0\],displayLL\[1\]\],autoValve:!!node\.autoValve\}\);/.test(i09), 'routeGeometry.nodes 未透传 autoValve');
});

ok('设计侧：简图节点层与工作区红点/命中均跳过 autoValve', () => {
  const ndIdx = i09.indexOf('var ndListAll =');
  const seg = i09.slice(ndIdx, ndIdx + 400);
  assert.ok(seg.includes('nd.autoValve') && seg.includes('return'), '简图节点层未跳过 autoValve');
  const renderIdx = ws.indexOf('window.RyTlNodes.list().forEach(function (nd) {');
  assert.ok(ws.slice(renderIdx, renderIdx + 200).includes('nd.autoValve'), '工作区红点渲染未跳过 autoValve');
  const pickIdx = ws.indexOf('function pickNode(p, tolM) {');
  assert.ok(ws.slice(pickIdx, pickIdx + 500).includes('nd.autoValve'), 'pickNode 未跳过 autoValve（设计侧不可点选）');
});

ok('地图侧：publishedCouplersForPlot 透传标记 + renderCouplerMarkers 画阀门特殊标记', () => {
  assert.ok(om.includes("autoValve:!!n.autoValve,valveKey:n.valveKey?String(n.valveKey):null"), 'publishedCouplersForPlot 未透传标记');
  assert.ok(om.includes("(n.autoValve?'阀门节点 ':'施工节点 ')"), 'label 未区分阀门节点');
  assert.ok(om.includes("className:'ry-valve-node-icon'"), '阀门特殊标记 divIcon 缺失');
  assert.ok(om.includes('ry-valve-node-mark'), '阀门标记外壳缺失');
  assert.ok(/v1131 一期·阀门自动挂节点/.test(om), '阀门标记注释缺失');
});

ok('演示层：nodesLL 透传 autoValve，普通橙点跳过阀门节点（防重叠）', () => {
  assert.ok(mfd.includes("source:'published-node',autoValve:!!n.autoValve"), 'nodesLL 未透传 autoValve');
  const dotIdx = mfd.indexOf("/* [v916] 接驳节点标记（常驻）");
  const seg = mfd.slice(dotIdx, dotIdx + 500);
  assert.ok(seg.includes('n.autoValve') && seg.includes('return'), '演示层橙点未跳过阀门节点');
});

ok('tl-nodes：数据模型与导出完整（autoValve/valveKey 进模型注释与 API 表）', () => {
  assert.ok(tn.includes('autoValve?,valveKey?'), '模型注释未更新');
  assert.ok(tn.includes('upsertAutoValveNodes: upsertAutoValveNodes'), '导出缺失');
  assert.ok(tn.includes("[v1131 一期·阀门自动挂节点]"), '幂等说明注释缺失');
  assert.ok(tn.includes("notify({ action: 'upsertAutoValve'"), '变更通知缺失');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
