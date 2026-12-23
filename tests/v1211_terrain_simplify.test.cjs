'use strict';
/* v1211-terrain-simplify：接手山地简化批次（agent terrain-wip-round3 stash）的收尾验证。
   ① estimate() 双流量来源：zones（按分区滴灌参数）内部转换为临时末端需求后与 outlets 共用同一估算管线，
      副本上转换绝不写回；分组语义保持（已命名组同工况、未分组单区独行）；
   ② 分区所需压头：zoneParams.requiredInletPressureM 优先，未单设按默认并计入假设；
   ③ 前端接线：#mtnCalculateNetwork 统一计算按钮绑定 mountainQuickEstimate；步骤改名（滴灌参数/连接管网/计算结果）；
   ④ 需求错误透传成中文提示。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const Routes = require('../terrain/mountain-network-draft.js');
const Flow = require('../terrain/mountain-network-flow.js');
const Loss = require('../terrain/mountain-head-loss.js');
const Demand = require('../terrain/mountain-flow-demand.js');

const R = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(R, p), 'utf8'); }

/* zones 模式最小草稿：总管→主管→两条支管，两个分区各接一条支管末端（叶节点）。 */
function zonesDraft(options) {
  options = options || {};
  let draft = { projectId: 'zones-test', revision: 1,
    site: { id: 'site', boundary: { outer: [[-20,-10],[60,-10],[60,40],[-20,40]], holes: [] }, features: [] },
    zones: [
      { id: 'z1', name: '分区1', polygon: { outer: [[10,10],[30,10],[30,30],[10,30]], holes: [] }, status: 'geometry-valid', locked: false, valveId: null, targetAreaM2: null },
      { id: 'z2', name: '分区2', polygon: { outer: [[30,10],[50,10],[50,30],[30,30]], holes: [] }, status: 'geometry-valid', locked: false, valveId: null, targetAreaM2: null }
    ],
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { flowMode: 'zones', groups: options.groups || [],
      agronomy: options.agronomy !== undefined ? options.agronomy : { tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 10 },
      zoneParams: options.zoneParams || {} },
    drawing: { annotations: [], visibleLayers: [] },
    frame: { id: 'metres', units: 'm', sourceCrs: 'EPSG:4525', localToSource: [1,0,0,1,37400000,2100000], engineeringEligible: true },
    basemap: { kind: 'none', calibration: { status: 'calibrated', rmsMeters: 0 } } };
  for (const [kind, id, vertices] of [ ['trunk','t',[[-10,0],[0,0]]], ['main','m',[[0,0],[50,0]]],
    ['branch','b1',[[20,0],[20,20]]], ['branch','b2',[[40,0],[40,20]]] ]) {
    const route = Routes.addRoute(draft.network, kind, vertices, { id, snapToleranceM: 0.1 });
    assert.equal(route.ok, true); draft.network = route.network;
  }
  const source = draft.network.segments.find(s => s.id === 't').fromNodeId;
  draft = Routes.markSource(draft, source).draft;
  for (const zid of ['z1', 'z2']) {
    const seg = draft.network.segments.find(s => s.id === (zid === 'z1' ? 'b1' : 'b2'));
    const linked = Routes.linkZoneInlet(draft, zid, seg.id, seg.toNodeId);
    assert.equal(linked.ok, true, JSON.stringify(linked));
    draft = linked.draft;
  }
  const flows = Flow.calculate(draft);
  if (!options.skipFlowCheck) assert.equal(flows.ok, true, JSON.stringify(flows));
  return draft;
}

test('① zones 模式估算：分区滴灌参数 → 流量/管径/扬程，一次成功且不写回', () => {
  const draft = zonesDraft({ groups: [{ id: 'g1', zoneIds: ['z1', 'z2'] }] });
  draft.operation.designLimits = {};
  const before = JSON.stringify(draft);
  const r = Loss.estimate(draft, { outletPressureHeadM: 10, unmeasuredElevationRiseM: 5 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.status, 'preliminary-estimate'); assert.equal(r.headVerified, false);
  /* 命名组 g1 两区同工况：设计流量 = 4+4 = 8 m³/h */
  assert.equal(r.designFlowM3h, 8);
  assert.ok(r.requiredHeadM > 0);
  assert.ok(r.sizing.pipePicks.filter(p => p.status !== 'no-demand').every(p => p.outerDiameterMm > 0));
  /* 分组语义：两条工况路径都挂在同一命名组下 */
  assert.ok(r.paths.length === 2 && r.paths.every(p => p.groupId === 'g1'), JSON.stringify(r.paths.map(p => p.groupId)));
  /* 假设如实：按分区滴灌参数估算 + 未确认压力/高程 */
  assert.ok(r.assumptions.some(s => s.includes('按分区滴灌参数估算流量')), JSON.stringify(r.assumptions));
  assert.ok(r.assumptions.some(s => s.includes('未确认压力')));
  /* 副本转换绝不写回：zones 草稿无 outletDemands、flowMode 仍是 zones */
  assert.equal(JSON.stringify(draft), before, 'estimate must never mutate the zones draft');
  assert.equal(draft.operation.flowMode, 'zones');
  assert.equal(draft.network.outletDemands, undefined);
});

test('①-b zones 未分组：单区独行语义保持（不并成同时运行）', () => {
  const draft = zonesDraft({});   /* groups 空 → 每区 single:zoneId 独行 */
  draft.operation.designLimits = {};
  const r = Loss.estimate(draft, {});
  assert.equal(r.ok, true, JSON.stringify(r));
  /* 每区各 4 m³/h 独立工况 → 设计流量 4，不是 8 */
  assert.equal(r.designFlowM3h, 4);
  assert.ok(r.paths.length === 2 && r.paths.every(p => /^single:z\d$/.test(p.groupId)), JSON.stringify(r.paths.map(p => p.groupId)));
});

test('② 分区所需压头：zoneParams 已设值不冒充假设，未设走默认并计入假设', () => {
  const draft = zonesDraft({ groups: [{ id: 'g1', zoneIds: ['z1', 'z2'] }],
    zoneParams: { z1: { mode: 'drip', tapeSpacingM: 1, emitterSpacingM: 1, emitterFlowLh: 10, requiredInletPressureM: 15 } } });
  draft.operation.designLimits = {};
  const r = Loss.estimate(draft, { outletPressureHeadM: 10, unmeasuredElevationRiseM: 0 });
  assert.equal(r.ok, true, JSON.stringify(r));
  /* z1 已设 15 m（不冒充假设），z2 未设按默认 10 m → 假设里只有 1 个「未确认压力」 */
  const pressureAssumed = r.assumptions.filter(s => s.includes('未确认压力'));
  assert.ok(pressureAssumed.length === 1 && pressureAssumed[0].includes('1个'), JSON.stringify(r.assumptions));
  assert.ok(r.assumptions.some(s => s.includes('未单设')), 'zones 转换须声明「未单设按默认」口径');
  assert.ok(r.paths.length === 2 && r.paths.every(p => p.groupId === 'g1'));
});

test('②-b zones 缺参数：错误如实透传（不猜不编）', () => {
  const draft = zonesDraft({ agronomy: {}, zoneParams: {}, skipFlowCheck: true });
  draft.operation.designLimits = {};
  const r = Loss.estimate(draft, {});
  assert.equal(r.ok, false);
  assert.equal(r.error, 'design-inputs-missing');
  const noZones = zonesDraft({ skipFlowCheck: true }); noZones.zones = [];
  assert.equal(Loss.estimate(noZones, {}).error, 'zones-missing');
});

test('①-c outlets 模式回归：老路径行为不变（mode gate 不再一刀切）', () => {
  const draft = zonesDraft({ groups: [{ id: 'g1', zoneIds: ['z1', 'z2'] }] });
  /* 正规切换：switchFlowMode 先清分区阀占用，再逐末端填流量（与 UI 的切换口径一致） */
  let d = JSON.parse(JSON.stringify(draft));
  const switched = Routes.switchFlowMode(d, 'outlets');
  assert.equal(switched.ok, true, JSON.stringify(switched));
  d = switched.draft;
  for (const [segId, flow] of [['b1', 4], ['b2', 4]]) {
    const seg = d.network.segments.find(s => s.id === segId);
    const updated = Routes.setOutletDemand(d, segId, seg.toNodeId,
      { flowM3h: flow, requiredInletPressureM: 0, groupId: 'together', pressureAssumedForEstimate: true });
    assert.equal(updated.ok, true, JSON.stringify(updated));
    d = updated.draft;
  }
  d.operation.designLimits = {};
  const r = Loss.estimate(d, {});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.designFlowM3h, 8);
  assert.ok(r.paths.every(p => p.groupId === 'group:together'));
});

test('③ 前端接线：统一计算按钮绑定 + 步骤改名 + 流量来源文案', () => {
  /* [v1332-terrain-merge] 断言宿主移交 index.html */
  const html = read('index.html');
  const ui = read('terrain/terrain-ui.js');
  /* 统一计算按钮与结果区在第④步计算卡 */
  assert.match(html, /id="mtnCalculationCard" data-mtn-step="4"[\s\S]{0,600}id="mtnCalculateNetwork"/, '计算卡内含统一计算按钮');
  assert.match(html, /id="mtnCalculateNetwork"[\s\S]{0,200}id="mtnEstimateSummary"/, '按钮后紧跟结果区');
  /* 接线：mtnCalculateNetwork → mountainQuickEstimate（不保存输入直接算） */
  assert.match(ui, /if \(\$\('mtnCalculateNetwork'\)\) \$\('mtnCalculateNetwork'\)\.addEventListener\('click', mountainQuickEstimate\);/,
    '统一计算按钮绑定 mountainQuickEstimate');
  assert.match(ui, /v1211 接手山地简化批次\] 步骤④统一计算入口/, '接线注释带批次溯源');
  /* [v1212 用户拍板] 步骤名「灌溉参数」；末端流量/压头/高差并入第②步灌溉参数面板 */
  assert.match(html, /data-mtn-goto="2">灌溉参数</, '第②步改名灌溉参数');
  assert.match(html, /data-mtn-goto="3">连接管网</, '第③步改名连接管网');
  assert.match(html, /data-mtn-goto="4">计算结果</, '第④步改名计算结果');
  assert.ok(!html.includes('data-mtn-goto="2">滴灌参数'), '旧名「滴灌参数」不得回流（用户口径：灌溉参数）');
  assert.ok(!html.includes('data-mtn-goto="3">画管路'), '旧名「画管路」不得回流');
  /* 流量来源选项文案 */
  assert.match(html, /<option value="zones">按分区灌溉参数<\/option>/, 'zones 选项文案按分区灌溉参数');
  /* [v1212] 末端压头/高差输入在第②步包裹层（第④步不再重复） */
  assert.match(html, /<div[^>]*data-mtn-step="2"[^>]*>[\s\S]{0,400}id="mtnEstimatePressure"[\s\S]{0,300}id="mtnEstimateRise"/, '压头/高差输入在第②步');
  assert.ok(!/id="mtnCalculationCard"[\s\S]{0,400}id="mtnEstimatePressure"/.test(html), '第④步不得重复出现压头输入');
  /* [v1212] 支管末端流量卡移入第②步；保存并计算后跳第④步看结果 */
  assert.match(html, /id="mtnEstimateCard" data-mtn-step="2"/, '末端流量卡挂第②步');
  assert.match(html, /id="mtnQuickEstimate" type="button">保存支管流量并计算</, '保存按钮文案更新');
  assert.match(ui, /mountainQuickEstimate\(\);\s*\n\s*mountainGotoStep\(4\);/, '保存并计算后跳第④步看结果');
  assert.match(ui, /outletsMode \? card\.id === 'mtnEstimateCard' : card\.id === 'mtnZoneParamsCard'/, '第②步按流量来源分栏显隐');
  /* [v1212] 步骤标题栏固定（用户要求：下滚时四步标题栏不动） */
  assert.match(read('terrain/terrain.css'), /\.t-stepnav\{[\s\S]{0,120}position:sticky;top:0;z-index:10/, '步骤标题栏 sticky');
  /* 第②步全局滴灌默认值三件套在位（id 复用，位置上移出折叠） */
  ['mtnTapeSpacing', 'mtnEmitterSpacing', 'mtnEmitterFlow'].forEach((id) =>
    assert.match(html, new RegExp('id="' + id + '"'), '缺滴灌默认输入 ' + id));
  /* 双模式文案：dirty 提示与完成提示按模式区分 */
  assert.match(ui, /zonesMode \? '先保存分区滴灌参数，再进行计算' : '先保存支管末端流量，再进行初估'/, 'dirty 提示分模式');
  assert.match(ui, /计算完成（按分区滴灌参数）/, '完成提示分模式');
  /* 错误映射覆盖 zones 需求模块错误 */
  ["'design-inputs-missing':'请先在第②步填写滴灌参数（滴带距、滴头距、滴头流量）'", "'zones-missing':'请先在第①步划定分区'",
   "'inlets-missing':'请先在第③步为分区接入管网（分区入口）'"].forEach(s => assert.ok(ui.includes(s), '缺错误映射 ' + s));
});

test('③-b estimate 模块支撑：需求校验与原生工况身份在位', () => {
  const loss = read('terrain/mountain-head-loss.js');
  assert.match(loss, /require\('\.\/mountain-flow-demand\.js'\)/, 'factory 须引入需求模块');
  assert.match(loss, /flowMode !== 'outlets' && flowMode !== 'zones'/, '模式门放行两种来源');
  assert.match(loss, /保留工况身份，不转换或重复汇流/, '需求不应经历第二次分组');
  assert.match(loss, /按分区滴灌参数估算流量/, '假设文案在位');
  assert.match(loss, /p.requiredInletPressureM == null/, '分区已设压头不冒充假设');
});

test('两种流量来源按同一管网得到相同选径、沿程局损与水泵工作点', () => {
  const zone = zonesDraft({ groups: [{ id:'both', zoneIds:['z1','z2'] }] });
  zone.operation.designLimits = {};
  const direct = Routes.switchFlowMode(zone, 'outlets').draft;
  for (const id of ['b1','b2']) {
    const seg=direct.network.segments.find(s=>s.id===id);
    Object.assign(direct,Routes.setOutletDemand(direct,id,seg.toNodeId,{flowM3h:4,requiredInletPressureM:10,groupId:'both'}).draft);
  }
  const a=Loss.estimate(zone,{outletPressureHeadM:10,unmeasuredElevationRiseM:5});
  const b=Loss.estimate(direct,{outletPressureHeadM:10,unmeasuredElevationRiseM:5});
  assert.equal(a.ok,true); assert.equal(b.ok,true);
  assert.deepEqual(a.sizing.pipePicks,b.sizing.pipePicks);
  assert.equal(a.designFlowM3h,b.designFlowM3h);assert.equal(a.requiredHeadM,b.requiredHeadM);
  assert.deepEqual(a.paths.map(p=>[p.frictionLossM,p.localLossM,p.requiredHeadM]),b.paths.map(p=>[p.frictionLossM,p.localLossM,p.requiredHeadM]));
  assert.deepEqual(a.flow,Flow.calculate(zone),'计算与图面必须保持相同工况、管段流量和分组身份');
});

test('旧喷灌方案可保留但不能在滴灌统一计算中静默使用；重复分区接入拒绝', () => {
  const d=zonesDraft();d.operation.zoneParams.z1={mode:'sprinkler',headCount:10,headFlowM3h:1};
  const before=JSON.stringify(d);assert.equal(Loss.estimate(d).error,'drip-parameters-required');assert.equal(JSON.stringify(d),before);
  delete d.operation.zoneParams.z1;
  d.network.zoneInlets.push({...d.network.zoneInlets[0]});
  assert.equal(Loss.estimate(d).error,'invalid-inlet');
});
