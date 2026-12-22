#!/usr/bin/env node
/* v1157-econ-balance：在线地图「轮灌演示」旁加管径经济比选（三档口径 × 扬程/损失 × 钱）。
   用户诉求：「把动画演示里每个分区的扬程/流量在水力校核里再处理，我可能改变总管/主管/支管的
   直径，找到管道经济、扬程损失小的平衡点，用于最终施工。」

   本文件锁七件事（钱与组合的算术由 tests/econ_balance.test.cjs 锁，这里锁接线与纪律）：
     ① 装载：mod/econ-balance.js 必须早于 mod/inline-09.js，并进 SW CORE；
     ② 界面：演示条里有比选入口/应用按钮/结果区，结果区用 pre-line 分行；
     ③ 数据源：逐组走 tlMapGroupHydraulicsOf（=轮灌演示同源路径），不是另写一套估算；
     ④ 钱：组合/管材/年费一律走 RyEconBalance（唯一口径），假设读 runye_tlEconAssum；
     ⑤ 诚实：路径缺失/估算的组合不进榜并点名分区；只试算不写库；
     ⑥ 应用：总管走 RyMapHost.setTrunkOd（带修订校验）、主管/支管走 AE.setCaliber 批量，
        后验各组扬程与总管/主管流速，失败整笔回滚；
     ⑦ 分工：面板文案说明「钱驱动」与「扬程上限反推」的区别，避免两套结论被当成矛盾。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function sliceFrom(src, startMarker, endMarker) {
  const at = src.indexOf(startMarker);
  assert.ok(at > 0, '找不到片段起点：' + startMarker);
  const end = endMarker ? src.indexOf(endMarker, at) : -1;
  return end > at ? src.slice(at, end) : src.slice(at, at + 6000);
}

test('① 装载：经济比选模块早于 inline-09，且进 Service Worker CORE 预缓存', () => {
  const html = read('index.html');
  const ebAt = html.indexOf('<script src="mod/econ-balance.js');
  const inlineAt = html.indexOf('<script src="mod/inline-09.js');
  assert.ok(ebAt > 0, '未引 mod/econ-balance.js');
  assert.ok(inlineAt > ebAt, 'econ-balance 必须先于 inline-09（后者直接用 window.RyEconBalance）');
  assert.ok(html.indexOf('mod/econ-balance.js?v=') > 0, '缺版本串（缓存破不了）');
  assert.ok(read('sw.js').includes('"mod/econ-balance.js"'), '未进 sw.js CORE（离线会 404）');
});

test('② 界面：比选块已被 v1161 整块下线，反推块已迁规划页左栏（[v1252]，[v1279] 拆入独立折叠区）', () => {
  const html = read('index.html');
  /* [v1252 口径移交] 反推 DOM 原来在 #mapDemoBar（地图页演示条），现迁入规划页
     左栏（mod/pp-trunk-panel.js 绑定，id 全部不变）。
     [v1279 口径移交] 「总管参数 · 管径反推」合并组拆成两个独立折叠区：
     #ryCadGrpTrunk「总管参数」+ #ryCadGrpProbe「管径反推」（用户指令）。 */
  const bar = sliceFrom(html, 'id="ryCadGrpTrunk"', '</details>') || '';
  const probeGrp = sliceFrom(html, 'id="ryCadGrpProbe"', '</details>') || '';
  const demoBar = sliceFrom(html, 'id="mapDemoBar"', '</details>') || '';
  /* [v1161 用户 2026-12-12]「经济比选那个功能取消吧，现在看没啥用」：
     入口 / 应用 / 结果区三样必须一起消失 —— 只要剩一个 id，界面就会「复活一半」
     （按钮在但结果区没了、或结果区在但按钮点了没反应），比彻底删掉更让人困惑。 */
  assert.doesNotMatch(bar, /id="mapEconRun"/, '比选按钮必须已下线');
  assert.doesNotMatch(bar, /id="mapEconApply"/, '「应用推荐」必须已下线');
  assert.doesNotMatch(bar, /id="mapEconResult"/, '比选结果区必须已下线');
  /* 注释里允许提历史（追溯用），但不许再有**用户看得见**的「经济比选」字样 */
  assert.doesNotMatch(bar, />\s*经济比选/, '比选标题必须已下线（可见文本）');
  /* [v1252→v1279] 反推那块必须在 #ryCadGrpProbe（独立折叠区）、且不再出现在地图页 #mapDemoBar */
  assert.match(probeGrp, /id="mapOdProbeRun"/, '缺「反推扬程」按钮');
  assert.match(probeGrp, /id="mapOdProbeResult"/, '缺反推结果区');
  assert.match(probeGrp, /id="mapOdDetailBox"/, '缺反推逐组明细容器');
  assert.doesNotMatch(bar, /mapOdProbeRun|mapHeadCap/, '[v1279] 反推/扬程上限 DOM 不许留在总管参数组');
  assert.doesNotMatch(demoBar, /mapOdProbeRun|mapHeadCap|mapOdProbeResult/,
    '[v1252] 反推/扬程上限 DOM 不许留在地图页 #mapDemoBar');
  assert.match(read('mod/map-flow-demo.js'), /#mapOdProbeResult\{[^}]*white-space:pre-line/,
    '反推结果区需要 pre-line 才能分行');
  assert.doesNotMatch(read('mod/map-flow-demo.js'), /getElementById\('mapEconRun'\)/,
    'JS 里不许再引用已下线的比选按钮');
});

test('③ 数据源与钱：逐组走演示同源路径，组合与年费走 RyEconBalance', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /tlMapGroupHydraulicsOf\(list\[gi\]/, '必须逐组用轮灌演示同源路径引擎');
  assert.match(body, /baseResult: r, sharedPick: sharedPick/, '必须吃同一份设计结果（避免第二套几何）');
  assert.match(body, /EB\.combos\(design, CAL_SERIES/, '组合必须走 RyEconBalance.combos（口径唯一）');
  assert.match(body, /EB\.materialCost\(tierLen, combo, priceOf\)/, '管材费必须走 RyEconBalance.materialCost');
  assert.match(body, /EB\.annualCost\(money\.materialCost, kw, \{ years: assum\.years, hours: assum\.hours, elecPrice: assum\.price \}\)/,
    '年均必须走 RyEconBalance.annualCost（管材÷折旧 + 电费）');
  /* [v1157 口径移交] 排序对象从「全部组合」收窄为「可行组合」（流速超限先出榜）：
     原断言 `EB.rank(rows, ...)` 会让「推荐一个应用就被回滚的组合」这个坑悄悄回来。
     [v1160 口径移交] 多了「反推扬程」模式（orderBy='head'）：那一档**不**按流速剔榜
     —— 用户要的是「这套口径实际吃多少米水头」的事实，超速的组也要列出来（行上带流速）。
     所以断言要说清两条分支：比选=只在可行组里排，反推=全量按扬程排。 */
  assert.match(body, /EB\.rank\(byHead \? rows : \(feasibleRows\.length \? feasibleRows : rows\)/,
    '推荐必须走 RyEconBalance.rank：比选只在流速可行的组合里排序');
  assert.match(body, /orderBy: byHead \? 'head' : 'annual'/,
    '反推扬程必须按扬程排（比选仍按年均成本排）');
  assert.match(body, /RyEconomicSettingsStore\.readAssumptions\(\)/, '经济假设必须与三级页共用 runye_tlEconAssum');
  assert.match(body, /tlPipePriceByOd\(od\)/, '管材单价必须取价目表（带覆盖层）');
  assert.match(body, /window\.RyHcCore\.power\(ev\.maxFlow, ev\.head, eff\)/, '功率必须用共享核心公式');
  assert.match(body, /r\.efficiency/, '效率必须用设计侧那一个（不另立默认）');
  /* 「扬程损失小」必须有数：lossM 取自同一次组级计算的 totalLoss（最不利组），不另算 */
  assert.match(body, /var loss = Number\(x\.totalLoss\)/, '管损必须吃组结果的 totalLoss（同一套引擎）');
  assert.match(body, /lossM: ev\.loss/, '行里要带管损字段供界面并排展示');
  /* [v1161] 比选推荐行随 UI 下线；反推结果行仍必须并排写出「扬程（管损 X m）」 */
  assert.match(read('mod/map-flow-demo.js'), /（管损 ' \+ b\.lossM\.toFixed\(1\)/, '结果行要并排写出「扬程（管损 X m）」，损失小才看得见');
});

test('④ 诚实：路径缺失的组合不进榜并点名分区；试算阶段绝不写库', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /if \(!x \|\| x\.estimated \|\| !Array\.isArray\(x\.zones\)/, '估算口径不得参与评钱');
  assert.match(body, /badZones/, '必须收集缺失分区');
  assert.match(body, /broken\.push/, '缺失组合要记录');
  assert.match(body, /所有组合的分区路径都缺失或为估算口径/, '全缺失要给可归因的报错');
  assert.doesNotMatch(body, /setTrunkOd|setCaliber\(|localStorage\.setItem/, '试算函数不得写库/写图面');
  /* 扬程来自逐组计算，不得用设计侧 pumpHead 冒充（那会与演示卡片分叉） */
  assert.doesNotMatch(body, /head: r\.pumpHead/, '不得用设计侧 pumpHead 冒充组扬程');
});

test('⑤ 应用：总管带修订校验、主管支管批量写、后验流速、失败整笔回滚、成功刷新演示', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlApplyEconCombo = function', '/* [v945] 总管口径反推');
  assert.match(body, /AE\.geometryKey\(data\) !== advice\.geometryKey/, '缺几何一致性校验（防陈旧建议）');
  assert.match(body, /JSON\.stringify\(computeThreeLevel\(\)\.zoneAreas\) !== advice\.areasKey/, '缺分区面积校验');
  assert.match(body, /tlTrunkOdHost\(\)\.setTrunkOd\(trunkChange\.to\)/,
    '总管必须走 tlTrunkOdHost 写入（[v1252] 地图 ready→地图宿主；否则规划页 RyPpTrunkOdWrite）');
  assert.match(body, /trunkBefore\.revision !== advice\.trunkRevision/, '总管必须带修订校验');
  assert.match(body, /AE\.setCaliber\(c\.pid, c\.to, data, 'econ-balance'\)/, '主管/支管必须写图面口径');
  assert.match(body, /AE\.beginBatch\(\)/, '批量写必须开批次（一次重渲染）');
  assert.match(body, /v <= 2\.001/, '后验必须卡总管/主管流速上限');
  assert.match(body, /已全部回滚/, '校验失败必须整笔回滚');
  assert.match(body, /AE\.clearCaliber\(c\.pid, 'econ-balance-rollback'\)/, '未改过的口径回滚时清掉，不能留脏值');
  assert.match(body, /tlTrunkOdHost\(\)\.setTrunkOd\(trunkBefore\.dnById, true\)/,
    '总管回滚必须按原 dnById 逐段恢复（[v1252] 经 tlTrunkOdHost）');
  assert.match(body, /RyMapFlowDemo\.refresh/, '成功后要刷新轮灌演示');
});

test('⑥ 界面接线：反推与应用走同一份 groups，应用结果要报改了几处', () => {
  const demo = read('mod/map-flow-demo.js');
  assert.match(demo, /function demoGroups\(d\)/, '分组口径必须抽成共用函数');
  assert.match(demo, /function setupEcon\(\)/, '缺反推面板初始化');
  assert.match(demo, /window\.tlEconBalanceAdvice\(demoGroups\(d\), opts\)/, '反推必须用同一份 groups');
  assert.match(demo, /window\.tlApplyEconCombo\(advice, target\)/, '应用必须走引擎侧函数');
  assert.match(demo, /setupEcon\(\);\s*\n\s*var onMap/, 'refresh 里必须初始化反推面板');
  assert.match(demo, /（改了 ' \+ res\.changes\.length \+ ' 处口径）/, '应用回执要报变更处数');
  /* [v1161] 比选下线：它的两句「参评/未参评」文案必须一起消失（下线要覆盖生成/渲染/文案） */
  assert.doesNotMatch(demo, /缺路径未参评/, '比选文案必须已下线');
  assert.doesNotMatch(demo, /超 ' \+ cap \+ ' 未参评/, '比选文案必须已下线');
});

test('⑦ 可行性：流速超限先出榜、全不可行才扩上档、口径层级违规要点名', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  /* 判废门槛必须与应用侧同一条线（2.0 m/s）：一个「应用就被回滚」的推荐不算推荐 */
  assert.match(body, /maxFrontMainV/, '行必须带「总管/主管最大流速」字段供筛选用');
  assert.match(body, /var velCap = Number\(opt\.maxVelocity\) > 0 \? Number\(opt\.maxVelocity\) : 2\.0;/,
    '流速上限要有单一出处（默认 2.0，与应用后验同值）');
  assert.match(body, /Number\(row\.maxFrontMainV\) > velCap \+ 1e-3/, '筛选条件必须与后验同一个不等式');
  assert.match(body, /noFeasible: !feasibleRows\.length/, '一组都不可行时要如实标记（不能假装有推荐）');
  /* 扩档：只在「一组都不可行」时扩，且只扩上沿，不悄悄放宽下沿（省钱方向不乱扩） */
  assert.match(body, /var anyFeasible = rows\.some/, '扩档前必须先判有没有可行组');
  assert.match(body, /if \(anyFeasible \|\| !rows\.length\) return;/, '有可行组就不许扩档（保持 ±2/3 档口径）');
  assert.match(body, /above: limitAbove/, '扩档只能抬上沿');
  assert.match(body, /widened = true;/, '扩过档要留痕，界面才能说明');
  /* 层级违规：当前口径 主>总 时它压根不在候选集里，必须点名而不是静默无比较 */
  assert.match(body, /designOrderViolation/, '必须标记当前口径违反「支≤主≤总」');
  /* [v1161] 比选那两句文案随 UI 一起下线；反推侧用「不在本次档位内（或违反 支≤主≤总）」点名 */
  const demo = read('mod/map-flow-demo.js');
  assert.match(demo, /不在本次档位内（或违反 支≤主≤总）/, '界面要点名层级违规');
  assert.doesNotMatch(demo, /已把上档扩到 6 档重算/, '比选文案必须已下线（反推不扩档）');
});

test('⑧ [v1252] 明细卡已迁规划页 #mapOdDetailBox，右缘抽屉只留图层', () => {
  const drawer = read('mod/map-right-drawer.js');
  const demo = read('mod/map-flow-demo.js');
  const html = read('index.html');
  /* [v1252 口径移交] 原来锁「econ 卡登记在 trunk 卡之后」（右缘标签顺序）；
     总管参数/管径反推两卡整体迁入规划页左栏（#ryCadGrpTrunk + mod/pp-trunk-panel.js），
     DEFS 不再登记，明细容器由规划页 #mapOdDetailBox 承接（renderDetail 事件委托）。 */
  assert.doesNotMatch(drawer, /key: 'trunk'|key: 'econ'/, 'DEFS 不许再登记 trunk/econ（已迁规划页）');
  assert.match(html, /id="mapOdDetailBox"/, '规划页缺明细容器 #mapOdDetailBox');
  assert.match(read('mod/pp-trunk-panel.js'), /data-od-apply=/, '规划页明细表要有「用」按钮（事件委托）');
  /* [v1159 用户实测「怎么这个面板无法打开」] 未比选时**必须能打开**——
     空态是一张稳定的提示卡（写着去哪点 + 一个「去点『比选』」按钮），不是拒绝展开。
     拦下只会让用户看到「点了没反应」：比选明细的空态不会像 trunk 那样被宿主立刻 hide，
     所以这里不需要 trunk 那道守卫。 */
  assert.doesNotMatch(drawer, /def\.key === 'econ' && panel\.getAttribute\('data-ry-has-data'\) !== '1'/,
    '未比选时不许拦下标签（否则用户点开没反应，只会看到闪一下）');
  /* 标签的弱化态由 data-ry-has-data 驱动，用户能一眼看出「还没算」 */
  assert.match(drawer, /tab\.classList\.toggle\('is-empty', panel\.getAttribute\('data-ry-has-data'\) !== '1'\)/,
    '空数据时标签要有 is-empty 弱化态');
  /* observer 只盯 hidden 的话，比选完成后标签表现不会跟着变 */
  assert.match(drawer, /attributeFilter: \['hidden', 'data-ry-has-data', 'data-ry-has-trunk'\]/,
    'MutationObserver 还要盯 data-ry-has-data（比选完成后标签要脱离弱化态）');
  assert.match(drawer, /reanchor: function \(key\) \{[\s\S]{0,220}?sync\(d\);/,
    'reanchor 收起态也要 sync（否则标签弱化态停在旧值）');
  /* 面板内容会变高变矮 ⇒ 展开态重锚（收起态不许动位置，免得下次展开前先闪一帧） */
  assert.match(drawer, /if \(!p\.hidden\) anchor\(p, d\);/, '只在展开态重锚位置');

  /* 宿主：面板默认收起、挂在 .map-wrap、空提示 + 有数据才置 1 */
  assert.match(demo, /function ensureDetail\(\)/, '缺明细面板的创建函数');
  assert.match(demo, /el\.className = 'ry-econ-panel'/, '面板样式类必须与 CSS 同名');
  assert.match(demo, /el\.hidden = true;/, '面板必须默认收起（与图层/总管参数一致）');
  assert.match(demo, /setAttribute\('data-ry-has-data', '0'\)/, '初始必须标记「没有数据」');
  assert.match(demo, /setAttribute\('data-ry-has-data', '1'\)/, '算出推荐后要标记「有数据」');
  /* [v1161] 比选下线：空态只剩「去点『反推扬程』」这一条指引 */
  assert.match(demo, /先点左栏「反推扬程」/, '空面板要给可执行的提示（说清去哪点）');
  /* 空态不是死胡同：卡里直接给一个能点的入口，点了把左栏主按钮滚进视野并高亮 */
  assert.match(demo, /id="mapEconJump"/, '空态卡要给「去点『反推扬程』」入口按钮');
  assert.match(demo, /scrollIntoView\(\{ block: 'center', behavior: 'smooth' \}\)/, '入口按钮要滚到左栏反推按钮');
  assert.match(demo, /classList\.add\('is-flash'\)/, '入口按钮要闪一下主按钮，让人知道点哪');
  /* 表格列：逐区流量/扬程/三段损失 —— 左栏放不下才挪到抽屉，列不许缩水 */
  /* [v1161] 表从「逐区」换成「逐组（一行一个口径）」：列也换，但一格不许少 ——
     扬程与总损必须并排（总损 ≠ 扬程，两个数混成一个就是误导）。 */
  ['<th>口径</th>', '<th>扬程</th>', '<th>总损</th>', '<th>总/主流速</th>', '<th>kW</th>']
    .forEach((th) => assert.ok(demo.includes(th), '明细表缺列：' + th));
  assert.match(demo, /class="is-fast"/, '超 2 m/s 的组合要标出来');
  assert.match(demo, /class="is-design"/, '当前图面口径那一行要标出来');
  assert.match(demo, /renderDetail\(result\);/, '比选成功后必须刷新明细');
  assert.match(demo, /renderDetail\(null\);/, '比选失败/首次进入要把明细清成提示态');
  assert.match(demo, /querySelector\('\.ep-close'\)/, '缺关闭按钮接线');

  /* CSS：收起要真的消失；面板贴右缘不压标签条 */
  assert.match(demo, /\.ry-econ-panel\[hidden\]\{display:none!important\}/, '收起态必须彻底隐藏');
  assert.match(demo, /\.ry-econ-panel\{position:absolute;right:36px/, '面板要贴右缘标签左侧（right:36）');
  assert.doesNotMatch(demo, /\.ry-econ-panel\{[^}]*border-radius/, '全站方角兜底：不许写 border-radius');
});
