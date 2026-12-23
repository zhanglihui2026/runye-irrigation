#!/usr/bin/env node
/* v1156-mountain-hydraulics：把工作包 C（管网水力 terrain/mountain-network-hydraulics.js）接进山地页。

   C 是「纯计算、无 DOM、无存储」的模块，它的接口契约（terrain/mountain-network-hydraulics-api.md）
   要求一堆**真实工程输入**：operation.agronomy（种植密度 / 每株滴头数 / 滴头流量，须 confirmed:true）
   与 operation.designLimits（管系列外径 / SDR / Hazen-C / 目标流速 / 最大流速 / 入口压力 /
   水源高程 / 每区高程 / 每段局部损失 / 安全系数）。缺任何一项它只回 missingInputs，绝不宣称已校核。

   本文件锁七件事：
     ① 装载：脚本必须在 hc-core / design-core 之后（复用同一套公式），并进 SW CORE（离线不 404）；
     ② 控件：参数卡新增 C 的十个输入 + 校核按钮 + 结果区，且**不给默认 0**（0 在 C 里有工程含义）；
     ③ 装配：空串=未填(null)、高程只取节点实测（水源=唯一 reservoir、分区=阀门所在节点）、
        逐段局部损失按段展开、confirmed 只能由勾选置、未填的键不写；
     ④ 顺序：先保存输入（抬 revision）再在**新修订**上 analyze，plan 来自 planReadiness；
     ⑤ 诚实：status 四态如实中文、requiredHeadM=null 写「未知」、缺项/错误一字不藏；
     ⑥ 出图：只有「同修订 + hydraulics-verified + designRevision 一致」才交给 D，否则示意图；
     ⑦ 过期：方案修订一变，面板标「已过期」且出图不采用（派生读数，不改结果）。

   另有一条**功能**用例（不靠源码断言）：C 算出 verified 后 D 直接出工程图；
   去掉 confirmed 后降级为 network-valid 且 requiredHeadM=null —— 证明「缺项不宣称」是真的。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* 复用 C 自带测试的八区夹具（同一份样本，避免第二套夹具漂移）——与 v1155 取 D 夹具同一手法 */
function sample() {
  const src = read('tests/mountain_network_hydraulics.test.cjs');
  const at = src.indexOf('function sample()');
  assert.ok(at > 0, '找不到 mountain_network_hydraulics.test.cjs 的 sample');
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return new Function(src.slice(at, j + 1) + '; return sample();')(); }
  }
  throw new Error('sample 不闭合');
}

/* 把 C 的样本补成 D 能出图的完整方案（同 v1155 e2e 的做法：只补方案外壳，不动几何与水力输入） */
function drawablePlan(plan) {
  const next = JSON.parse(JSON.stringify(plan));
  next.schema = 'runye-mountain-plan'; next.version = '0.1';
  next.projectId = 'c-project'; next.plotId = 'c-plot'; next.status = 'geometry-valid';
  next.frame = { id: 'f', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1, 0, 0, 1, 37000000, 2100000], engineeringEligible: true };
  next.basemap = { kind: 'none', sourceId: null, crs: null, calibration: { status: 'calibrated', rmsMeters: 0, maxMeters: 0,
    controlPointPairs: [[0,0],[100,0],[0,100],[100,100]].map(local=>({local,world:[local[0]+37000000,local[1]+2100000],weight:1})) } };
  next.site = { boundary: { outer: [[-40, -10], [310, -10], [310, 210], [-40, 210]], holes: [] }, features: [] };
  next.drawing = { annotations: [], visibleLayers: [] };
  next.zones.forEach((zone) => { zone.status = 'geometry-valid'; });
  return next;
}

test('① 装载：C 在共享水力核心之后、山地 UI 之前，且进 Service Worker CORE 预缓存', () => {
  /* [v1332-terrain-merge] 装载宿主移交主页 index.html，路径改主页根相对形式 */
  const html = read('index.html');
  const hcAt = html.indexOf('<script src="hydraulic-calc/hc-core.js');
  const designAt = html.indexOf('<script src="hydraulic-calc/design-core.js');
  const cAt = html.indexOf('<script src="terrain/mountain-network-hydraulics.js');
  const uiAt = html.indexOf('<script src="terrain/terrain-ui.js');
  assert.ok(hcAt > 0 && designAt > 0, '共享水力核心未装载');
  assert.ok(cAt > designAt, 'C 必须在 design-core 之后加载（它复用 RyHcCore.hazen / RyDesignCore.pipes）');
  assert.ok(uiAt > cAt, 'C 必须在 terrain-ui.js 之前加载（UI 在初始化时取 window.RyMountainNetworkHydraulics）');
  assert.ok(html.indexOf('<script src="terrain/mountain-network-hydraulics.js?v=') > 0, 'C 脚本缺版本串（缓存破不了）');
  const sw = read('sw.js');
  assert.ok(sw.includes('"terrain/mountain-network-hydraulics.js"'), '未进 sw.js CORE 预缓存（离线会 404）');
});

test('② [v1211 接手山地简化批次] C 专家输入面板退役，统一计算入口在位（防回潮）', () => {
  /* [v1332-terrain-merge] 参数卡 DOM 宿主移交主页 index.html */
  const html = read('index.html');
  /* 用户口径「参数一大堆，混到一起，乱」：C 的 12 项专家输入面板从山地页撤下；
     严格校核能力仍完整保留在 mountain-network-hydraulics.js 模块与 terrain-ui.js 处理器
     （处理器带 if($(id)) 守卫，DOM 回流即可整体复活），本断言守住退役不回潮。 */
  ['mtnHydraulicVerify', 'mtnHydraulicSummary', 'mtnPlantDensity', 'mtnEmittersPerPlant',
    'mtnAgronomyConfirm', 'mtnPipeSeries', 'mtnSdr', 'mtnHazenC', 'mtnMaxVelocity', 'mtnSafetyFactor',
    'mtnSourceElevation', 'mtnSegmentLocalLoss'].forEach((id) =>
    assert.ok(!new RegExp('id="' + id + '"').test(html), 'C 面板已退役，控件不得回流：' + id));
  assert.ok(!html.includes('管网水力校核（C）'), 'C 面板标题不得回流');
  assert.ok(!html.includes('泵选型（扬程 → 水泵）'), '泵选型面板已随 v1211 退役，不得回流');
  /* 统一计算入口：两种流量来源共用同一估算管线（[v1212] 按钮改名「水力计算」对齐用户口径） */
  assert.match(html, /id="mtnCalculateNetwork"/, '统一计算按钮在位');
  assert.match(html, /水力计算（管径、水损、流量和扬程）/, '按钮文案在位');
  assert.match(html, /id="mtnCalculationCard" data-mtn-step="4"/, '计算卡挂在第④步');
  assert.match(html, /id="mtnEstimateSummary"/, '计算结果区在位');
  /* C 模块脚本仍装载（能力保留，只是没有 UI 入口） */
  assert.ok(html.indexOf('<script src="terrain/mountain-network-hydraulics.js?v=') > 0, 'C 模块仍装载（能力保留）');
});

test('③ 装配口径：空=未填、高程只取节点实测、逐段展开、confirmed 只由勾选', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.ok(ui.includes('var MountainH = window.RyMountainNetworkHydraulics;'), '未取用 C 模块');
  assert.match(ui, /function mountainInputNumber\(id\)[\s\S]{0,400}?if \(!raw\) return null;/,
    '空串必须读成 null，不能读成 0');
  assert.match(ui, /var nodeZ = mountainNodeElevation\(valveNode\);/,
    '分区高程必须取该区阀门所在节点的实测高程（与 head-loss withElevation 同口径）');
  assert.match(ui, /zoneElev\[zone\.id\] = valveNode && valveNode\.elevationNeedsReview === true \? null : nodeZ !== null \? nodeZ : authoredZ;/,
    '移动后的节点不得回退旧分区高程；其余情况节点实测优先，两者皆无为 null');
  assert.match(ui, /sourceElevationM: sourceNode && sourceNode\.elevationNeedsReview === true \? null : nodeSourceZ !== null \? nodeSourceZ : authoredNumber\(evidence\.sourceElevationM\)/,
    '移动后的水源不得回退旧高程；其余情况节点实测优先');
  assert.match(ui, /index\.reservoirs\.length === 1 \? index\.nodeById\[index\.reservoirs\[0\]\.nodeId\] : null/,
    '水源高程必须取唯一 reservoir 设备的节点');
  assert.match(ui, /segLossMap\[segment\.id\] = read\.segmentLocalLossM;/,
    '局部损失必须逐段显式给出（C 按段报缺项）');
  assert.match(ui, /agronomy\.confirmed = confirmed;/,
    'confirmed 只能由人工勾选置 true');
  assert.match(ui, /if \(density !== null\) agronomy\.plantingDensityPerM2 = density;/,
    '未填的键不能写入（否则 C 看不到缺项）');
  assert.match(ui, /if \(series && series\.error\) return \{ ok: false, error: series\.error \};/,
    '外径系列格式错必须中止，不猜');
  /* [v1180] 平地模式接入后，高程表改为经 flatMode 分支组装：
     平地开 = 显式 0 m（用户显式选择，非系统偷顶替）；平地关 = 原样透传 elevations。 */
  assert.match(ui, /var sourceZ, zoneElevById;/, 'v1180 平地模式分支声明');
  assert.match(ui, /if \(flatMode\) \{[\s\S]{0,400}?zoneElevById\[id\] = sourceZ;/, '平地模式必须显式按 0 m 组装高程表');
  assert.match(ui, /zoneElevationMById: zoneElevById,/, '提交组装后的高程表');
  assert.match(ui, /flatMode: flatMode,/, 'flatMode 标记必须随 designLimits 存档');
  assert.match(ui, /limits\.flatMode === true/, '回显：老方案（无标记）默认勾选平地模式');
  assert.match(ui, /localLossMBySegmentId: segLossMap/);
});

test('④ 顺序：先存输入再在新修订上算，方案来自 planReadiness', () => {
  const ui = read('terrain/terrain-ui.js');
  const saveAt = ui.indexOf("mountainSaveMutation('水力校核输入已保存'");
  const analyzeAt = ui.indexOf('MountainH.analyze(prepared.plan,', saveAt);
  assert.ok(saveAt > 0, '输入未落进草稿（否则结果无输入证据）');
  assert.ok(analyzeAt > saveAt, '必须先保存（抬 revision）再算，否则结果与方案修订对不上');
  assert.match(ui, /var prepared = mountainHydraulicsPlan\(\);\s*\n\s*if \(!prepared\.ok\)/);
  assert.match(ui, /planReadiness\(state\.mountain, plotId\)/, 'analyze 的 plan 必须走 planReadiness 组装');
  assert.match(ui, /MountainH\.analyze\(prepared\.plan, \{ currentRevision: prepared\.plan\.revision, fittings: MountainFT \}\)/,
    '必须把当前修订传给 C，让 stale 由模块自己判');
});

test('⑤ 诚实展示：四态中文、requiredHeadM=null 写未知、缺项与错误上屏', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.match(ui, /'hydraulics-verified': '水力已校核'/);
  assert.match(ui, /'network-valid': '拓扑连通 · 水力未校核'/);
  assert.match(ui, /'unverified': '未完成校核'/);
  assert.match(ui, /'stale': '结果与当前方案修订不一致'/);
  assert.match(ui, /'未知（缺输入或存在错误，不能以 0 计）'/, 'requiredHeadM 为 null 必须写未知，不得写 0');
  assert.match(ui, /未知'/, '分区/组行未算出需压头时逐个写「未知」');
  assert.match(ui, /mountainShortList\(missing, 6\)/, '缺项必须上屏');
  assert.match(ui, /errors\.map\(function \(e\)/, '错误必须上屏（不是只写条数）');
  /* 非 verified 分支绝不许出现「已校核」字样 */
  const elseAt = ui.indexOf('mountainStatus(\'水力未校核（\'');
  assert.ok(elseAt > 0, '未校核分支必须有明确文案');
  assert.doesNotMatch(ui.slice(elseAt, elseAt + 400), /已校核/, '未校核分支不得出现「已校核」');
});

test('⑥ 出图：只有同修订 + hydraulics-verified 才交给 D，否则一律示意图', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.match(ui, /function mountainHydraulicsForDrawing\(plan\)[\s\S]{0,600}?status !== 'hydraulics-verified'\) return null;/,
    '出图门槛必须校验 status');
  assert.match(ui, /mountainHydraulicsResult\.revision !== plan\.revision\) return null;/, '必须校验同修订');
  assert.match(ui, /result\.designRevision !== plan\.revision\) return null;/, '必须校验 C 自报的 designRevision');
  assert.match(ui, /var hydraulics = mountainHydraulicsForDrawing\(ready\.plan\);/, '出图未取用已校核结果');
  assert.match(ui, /MountainD\.build\(ready\.plan, hydraulics,/, 'build 必须把水力结果传下去');
  assert.match(ui, /已有水力结果但修订或状态不符，本次未采用/, '出图摘要要说明为何仍是示意图');
});

test('⑦ 过期：方案修订一变即标已过期，且不被出图采用', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.match(ui, /mountainHydraulicsResult\.revision !== current/, '面板必须比对修订号');
  assert.match(ui, /水力结果已过期：方案修订已从/, '过期要有明确文案');
  assert.match(ui, /过期结果不会被出图采用/);
  assert.match(ui, /mountainHydraulicSummaryRefresh\(\);\s*\n\s*if \(!input\) return;/, 
    '刷新必须挂在同步入口上（右键/撤销/保存都会过这里）');
});

test('⑧ 功能：C 算出 verified ⇒ D 出工程图；缺 confirmed ⇒ 只 network-valid 且需压头为空', () => {
  const M = require(path.join(ROOT, 'terrain/mountain-network-hydraulics.js'));
  const D = require(path.join(ROOT, 'terrain/mountain-drawing.js'));
  const plan = drawablePlan(sample());
  const out = M.analyze(plan, { currentRevision: plan.revision });
  assert.equal(out.status, 'hydraulics-verified', '完整输入应能校核：' + JSON.stringify(out.missingInputs.concat(out.errors)));
  assert.ok(out.requiredHeadM > 0, '已校核必须有最不利需压头');
  const engineering = D.build(plan, out, { paper: 'A3' });
  assert.equal(engineering.ok, true, JSON.stringify(engineering.errors));
  assert.equal(engineering.status, 'engineering-network', '已校核结果应出工程图，不是示意图');
  assert.doesNotMatch(D.renderSvg(engineering), /水力未校核/, '工程图不应带未校核标注');
  /* 同一方案、无水力 ⇒ 仍是示意图（这条是 v1155 的红线，接线后不能破） */
  assert.equal(D.build(plan, null, { paper: 'A3' }).status, 'schematic-unverified');
  /* 修订挪一位 ⇒ D 拒绝当作工程图（防旧结果冒充新方案） */
  const shifted = D.build(Object.assign({}, plan, { revision: plan.revision + 1 }), out, { paper: 'A3' });
  assert.notEqual(shifted.status, 'engineering-network', '修订不一致不得出工程图');
  /* 去掉人工核实 ⇒ C 只给拓扑结果，需压头为 null，缺项点名 confirmed */
  const weak = drawablePlan(sample());
  delete weak.operation.agronomy.confirmed;
  const partial = M.analyze(weak, { currentRevision: weak.revision });
  assert.notEqual(partial.status, 'hydraulics-verified', '缺人工核实不得宣称已校核');
  assert.equal(partial.requiredHeadM, null, '需压头未知时必须是 null，不能是 0');
  assert.ok(partial.missingInputs.includes('operation.agronomy.confirmed'), '缺项须点名 confirmed');
  assert.equal(D.build(weak, partial, { paper: 'A3' }).status, 'schematic-unverified', '非 verified 结果不得出工程图');
});
