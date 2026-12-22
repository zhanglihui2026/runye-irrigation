/* [v1252] 规划页总管参数面板 + 扬程/管径反推迁入（用户指令：面板、扬程反推、管径反推
   全部搬到规划页左侧面板）。锁四件事：
   ① index.html DOM 迁移口径：#ryCadGrpTrunk 组 + 宿主 + 反推 DOM（id 全不变）+ script 顺序；
   ② mod/pp-trunk-panel.js：写库=v1251 口径（validate + 库 update + revision+1 +
      __runyeImportedTrunk 同步）、绑定守卫互斥（pp 先占 __econBound/__ppProbeBound/
      __headCapBound，map-flow-demo 见标记空跑——模块本身零改动）、宿主标记；
   ③ inline-09 tlTrunkOdHost fallback：位置在 vm 切片内、6 处调用点不再直调
      RyMapHost.setTrunkOd、fallback 三段语义（vm 真跑）；
   ④ 零改动锁：map-flow-demo 守卫行、online-map commitTrunks 修订口径、
      ensureTrunkPanel 早退 + RyMapHost.trunkTargetReady、drawer DEFS 只留图层、CSS scope。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const index = read('index.html');
const pp = read('mod/pp-trunk-panel.js');
const i09 = read('mod/inline-09.js');
const omap = read('mod/online-map.js');
const drawer = read('mod/map-right-drawer.js');
const css = read('mod/online-map.css');
const demo = read('mod/map-flow-demo.js');
const sw = read('sw.js');

/* ---- ① index.html DOM 迁移 ----
   [v1279 口径移交] 合并组 #ryCadGrpTrunk「总管参数 · 管径反推」拆成两个独立折叠区
   （用户指令）：#ryCadGrpTrunk「总管参数」只留宿主；新组 #ryCadGrpProbe「管径反推」
   装扬程上限 + 管径→反推扬程。控件 id 全不变，只改所在组。 */
{
  const grpStart = index.indexOf('<details class="ry-cad-grp" id="ryCadGrpTrunk" open>');
  assert.ok(grpStart >= 0, '#ryCadGrpTrunk 组存在');
  const grp = index.slice(grpStart, index.indexOf('</details>', grpStart));
  assert.ok(grp.includes('<summary>总管参数</summary>'), '[v1279] 总管参数组标题');
  assert.ok(grp.includes('id="ppTrunkPanelHost"'), '宿主在 #ryCadGrpTrunk');
  assert.ok(!grp.includes('mapHeadCap') && !grp.includes('mapOdProbeRun'), '[v1279] 反推两块不得再住 #ryCadGrpTrunk');
  const probeStart = index.indexOf('<details class="ry-cad-grp" id="ryCadGrpProbe" open>');
  assert.ok(probeStart > grpStart, '[v1279] #ryCadGrpProbe 反推组存在且排在总管参数组之后');
  const probe = index.slice(probeStart, index.indexOf('</details>', probeStart));
  assert.ok(probe.includes('<summary>管径反推</summary>'), '[v1279] 管径反推组标题');
  for (const id of ['mapHeadCap', 'mapHeadCapApply', 'mapHeadCapResult',
    'mapOdFront', 'mapOdMain', 'mapOdBranch', 'mapOdProbeRun', 'mapOdProbeApply',
    'mapOdProbeResult', 'mapOdDetailBox']) {
    assert.ok(probe.includes('id="' + id + '"'), '[v1279] ' + id + ' 已迁入 #ryCadGrpProbe（id 不变）');
  }
  const barStart = index.indexOf('<div id="mapDemoBar"');
  const bar = index.slice(barStart, index.indexOf('</div>', index.indexOf('mapDemoChips', barStart)));
  assert.ok(barStart >= 0 && !bar.includes('mapOdProbeRun') && !bar.includes('mapHeadCap'),
    '#mapDemoBar 不再承载反推 DOM');
  const i_pp = index.indexOf('<script src="mod/pp-trunk-panel.js');
  const i_demo = index.indexOf('<script src="mod/map-flow-demo.js');
  assert.ok(i_pp >= 0 && i_demo > i_pp, 'pp-trunk-panel 在 map-flow-demo 之前加载（守卫先占）');
  /* 版本串由 version-hash 工具统一生成（含 ?v=8位内容哈希），校验其存在与哈希形态 */
  assert.match(index.slice(i_pp, index.indexOf('>', i_pp)), /\?v=[0-9a-f]{8}/, 'pp-trunk-panel 版本串由 version-hash 工具生成');
}

/* ---- ② pp-trunk-panel：写库口径 + 守卫 + 宿主标记 ---- */
{
  assert.ok(pp.includes('root.__ppTrunkPanelOwnsPanel = true'), '宿主标记（地图页 ensureTrunkPanel 早退依据）');
  assert.ok(pp.includes('root.RyPpTrunkOdWrite = { setTrunkOd: setTrunkOd }'), '写入宿主导出（inline-09 fallback 用）');
  assert.ok(pp.includes('probeRun.__econBound = true; probeRun.__ppProbeBound = true;'),
    '反推按钮双标记：__econBound 让 map-flow-demo 空跑、__ppProbeBound 自标识');
  assert.ok(pp.includes('input.__headCapBound = true'), '扬程上限守卫占用');
  assert.ok(pp.includes("S.validate(out)") && pp.includes('out.revision = (Number(plot.trunk && plot.trunk.revision) || 0) + 1'),
    '写库 validate + revision 库内+1（v1251 口径，不经地图 commitTrunks）');
  assert.ok(pp.includes('store.replace(nextPlots, snapshot.revision)') && pp.includes('copy.trunk = empty ? null : out'),
    '地块库 update 写 plot.trunk（空总管落 null）');
  assert.ok(pp.includes('root.__runyeImportedTrunk =') && pp.includes('m ? { x: m.x, y: -m.y } : null'),
    '写库成功同步 __runyeImportedTrunk（图面口径 y 向南）');
  assert.ok(pp.includes('root.tlResolveGroups') && pp.includes('root.tlManualGroups'),
    '轮灌组：自动分组优先、手动成组兜底');
  assert.ok(pp.includes("root.tlEconBalanceAdvice(groups, opts)") && pp.includes("orderBy: 'head'"),
    '管径反推走 tlEconBalanceAdvice orderBy=head（设计侧引擎，零地图耦合）');
  assert.ok(pp.includes('root.tlHeadCapAdvice(Number(input.value), groups)'), '扬程上限走 tlHeadCapAdvice');
  assert.ok(pp.includes("data-od-apply=") && pp.includes("closest('[data-od-apply]')"),
    '明细表行「用」= 事件委托（表整块重建，逐行绑必漏）');
  assert.ok(pp.includes("'v1252-pp-trunkpanel'"), '探针版本号');
}

/* ---- ③ inline-09：tlTrunkOdHost 位置 + 调用点 + fallback 语义 ---- */
{
  const defAt = i09.indexOf('function tlTrunkOdHost() {');
  const sliceStart = i09.indexOf('window.tlHeadCapAdvice = function');
  const sliceEnd = i09.indexOf('/* [v945] 总管口径反推');
  assert.ok(defAt > sliceStart && defAt < sliceEnd,
    'tlTrunkOdHost 必须在 head_cap_hierarchy 的 vm 切片内（切片真跑应用函数）');
  assert.ok(i09.includes('window.tlResolveGroups = tlResolveGroups;'), 'tlResolveGroups 挂 window（规划页取组用）');
  assert.ok(!/window\.RyMapHost\.setTrunkOd\(/.test(i09), '应用函数不再直调 RyMapHost.setTrunkOd（全部走 tlTrunkOdHost）');
  const calls = (i09.match(/tlTrunkOdHost\(\)/g) || []).length;
  assert.equal(calls, 7, '调用点 = 2 前置检查 + 2 写入 + 2 回滚 + 定义声明本身 1 次');
}

/* fallback 三段语义（vm 真跑 tlTrunkOdHost 函数体） */
function extractFunc(src, anchor) {
  const start = src.indexOf(anchor);
  assert.ok(start >= 0, anchor + ' 缺失');
  const begin = src.indexOf('{', start);
  let depth = 1, i = begin + 1;
  while (depth && i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const q = c;
      for (i++; i < src.length; i++) { if (src[i] === '\\') i++; else if (src[i] === q) { i++; break; } }
    } else if (src.slice(i, i + 2) === '/*') i = src.indexOf('*/', i + 2) + 2;
    else if (src.slice(i, i + 2) === '//') i = src.indexOf('\n', i + 2) + 1;
    else { if (c === '{') depth++; if (c === '}') depth--; i++; }
  }
  assert.equal(depth, 0, '抽取失败: ' + anchor);
  return src.slice(start, i + 1);
}
{
  const fnSrc = extractFunc(i09, 'function tlTrunkOdHost() {');
  const run = win => vm.runInNewContext(fnSrc + '; tlTrunkOdHost();', { window: win });
  const mapHit = { setTrunkOd() {}, hit: 'map' };
  const ppHit = { setTrunkOd() {}, hit: 'pp' };
  /* 地图 mock 无 trunkTargetReady（既有单测形态）→ 照旧命中 mock，零破坏 */
  assert.equal(run({ RyMapHost: Object.assign({ setTrunkOd() {} }, mapHit) }).hit, 'map');
  /* 地图 ready → 命中地图（在线地图页原路径） */
  assert.equal(run({ RyMapHost: Object.assign({ setTrunkOd() {}, trunkTargetReady: () => true }, mapHit) }).hit, 'map');
  /* 地图未 ready + 规划页宿主在 → 命中规划页（v1252 新路径） */
  assert.equal(run({ RyMapHost: Object.assign({ setTrunkOd() {}, trunkTargetReady: () => false }, mapHit),
    RyPpTrunkOdWrite: ppHit }).hit, 'pp');
  /* 都没有 → undefined（调用点前置检查拦下） */
  assert.equal(run({}), undefined);
}

/* ---- ④ 零改动锁 ---- */
{
  /* map-flow-demo 守卫行原样：pp 占 __econBound 后这里自动空跑 */
  assert.ok(demo.includes('if (!probeRun || probeRun.__econBound) return;'), 'setupEcon 守卫未动');
  assert.ok(demo.includes('if (!input || !output || !button || input.__headCapBound) return;'), 'setupHeadCap 守卫未动');
  assert.ok(!demo.includes('__ppProbeBound'), 'map-flow-demo 不感知 pp 专有标记（互斥协议单向）');
  /* online-map：面板早退 + 写入目标判定导出；commitTrunks 修订口径原样 */
  assert.ok(omap.includes('if(window.__ppTrunkPanelOwnsPanel) return null;'), 'ensureTrunkPanel 早退');
  assert.ok(omap.includes('trunkTargetReady:function(){return !!(trunkTargetPlotId||currentMapPlotId);}'),
    'RyMapHost.trunkTargetReady 导出（fallback 判定源）');
  assert.ok(omap.includes('var plotId=String(trunkTargetPlotId||currentMapPlotId||\'\');'),
    'resolveTrunkTarget 目标口径未动');
  assert.ok(omap.includes('out.revision=(Number(ctx.plot.trunk&&ctx.plot.trunk.revision)||0)+1;') &&
    omap.includes('window.RyPlotLibraryStore.replace(nextPlots,ctx.snapshot.revision);'),
    'commitTrunks revision=库内+1 + 快照冲突检查口径未动');
  /* drawer：右缘只留图层卡，trunk/econ 特判代码保留为死分支 */
  assert.ok(/\{ key: 'layer'[\s\S]*?\}/.test(drawer), '图层卡在');
  assert.ok(!/DEFS\s*=\s*\[[\s\S]*?key:\s*'trunk'[\s\S]*?key:\s*'econ'/.test(drawer.slice(0, drawer.indexOf('];', drawer.indexOf('var DEFS')))),
    'DEFS 不再登记 trunk/econ 两卡');
  assert.ok(drawer.includes("def.key === 'trunk' || def.key === 'econ'"), '特判代码保留（回迁可复用）');
  /* CSS：内容样式 scope，规划页静态流式覆盖
     [v1264 口径移交] :is 扩入 #ryCadSide——左栏宿主 #ppTrunkPanelHost 在 #ryCadSide
     （不在 #pipePlanSection 子树内），不扩容则整套面板规则在左栏是死规则；
     静态流式规则同批改 :is(#pipePlanSection,#ryCadSide) 双容器。 */
  assert.ok(css.includes(':is(#onlineMapSection,#pipePlanSection,#ryCadSide) .ry-trunk-panel'), '面板内容样式 scope（v1264 扩入左栏）');
  assert.ok(css.includes(':is(#pipePlanSection,#ryCadSide) .ry-trunk-panel{\n  position:static;'), '规划页/左栏静态流式（不吸右下）');
  assert.ok(css.includes('#onlineMapSection .ry-trunk-panel{\n  position:absolute;right:12px;bottom:30px'),
    '地图页悬浮定位原样保留');
  /* [v1286 用户截图指令] 规划页左栏只留外层「总管参数」一个标题：
     内层 .tp-head 隐藏、内容强制展开，折叠统一由 #ryCadGrpTrunk 承担。 */
  assert.ok(css.includes('#ryCadSide #ryCadGrpTrunk .ry-trunk-panel .tp-head{display:none!important}'),
    '规划页左栏隐藏内层「总管参数设置」标题（v1286）');
  assert.ok(css.includes('#ryCadSide #ryCadGrpTrunk .ry-trunk-panel.is-folded .tp-body'),
    '内层折叠态强制展开、内容保留');
  /* sw.js：VERSION + CORE 清单 */
  assert.ok(/const VERSION = 'v\d+-/.test(sw), 'SW VERSION 有发布身份');
  assert.ok(sw.includes('"mod/pp-trunk-panel.js",'), '新模块入 CORE 离线清单');
  assert.ok(sw.includes('v1252-pp-trunkpanel（'), '沿革条目在');
}
console.log('v1252 pp trunkpanel: ok');
