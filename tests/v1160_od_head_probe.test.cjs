#!/usr/bin/env node
/* v1160 —— 「管径 → 反推扬程」（用户 2026-12-12 拍板的主线）。
   用户原话：「比选最好是分几档……经济比选虽然重要，但是受材料价格影响（PE 管 PVC 管
   得到的结果可能都不一样），所以意义不大；我实际想要的就是通过管道数值反推扬程。
   现在我们的逻辑是限定扬程之后可以反推管道直径，但是想反推完之后，我还可以通过进一步
   改变管道的直径来再次测算扬程，比如支管我可能选 110/125/140 或者 90 做实际对比。」

   锁五件事：
     ① 档位由用户点名（不再机械 ±N），组合仍强制 支 ≤ 主 ≤ 总；
     ② 榜单按**扬程**升序，不按钱、不按流速剔除（超速是事实，标出来就够）；
     ③ 反推模式不扩档（用户点名的档就是他要对比的那几档）；
     ④ 全系统扬程仍来自 tlMapGroupHydraulicsOf（同源，不另算第二套）；
     ⑤ 返回值字段齐全 ⇒ 直接复用 tlApplyEconCombo（含后验与整笔回滚）。
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EB = require(path.join(ROOT, 'mod/econ-balance.js'));
const CAL_SERIES = [50, 63, 75, 90, 110, 125, 140, 160, 180, 200, 220, 225, 250, 280, 315, 355, 400, 450, 500];

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function sliceFrom(text, start, end) {
  const i = text.indexOf(start);
  assert.ok(i >= 0, '找不到切片起点：' + start);
  const j = end ? text.indexOf(end, i) : -1;
  return text.slice(i, j > i ? j : undefined);
}

test('① 显式档位：用户点名哪几档就算哪几档（升序去重、越界剔除、不丢档）', () => {
  assert.deepEqual(EB.explicitTiers([160, 90, 110, 90, 'abc'], {}), [90, 110, 160], '要不重复、升序、剔非数');
  assert.deepEqual(EB.explicitTiers([160, 200], { maxOd: 180 }), [160], 'maxOd 是硬边界');
  const design = { front: 160, main: 140, branch: 110 };
  const list = EB.combos(design, CAL_SERIES, { tiers: { front: [160, 200], main: [140, 160], branch: [90, 110, 125, 140] } });
  assert.ok(list.length > 0);
  /* 支 ≤ 主 ≤ 总 一条都不许破 */
  list.forEach((c) => {
    assert.ok(c.branch <= c.main && c.main <= c.front, '层级被破：' + JSON.stringify(c));
    assert.ok([160, 200].includes(c.front) && [140, 160].includes(c.main) && [90, 110, 125, 140].includes(c.branch));
  });
  /* 用户点名的支管 4 档都要能出现（不能因为机械窗口把 140 剔掉） */
  const branches = Array.from(new Set(list.map((c) => c.branch))).sort((a, b) => a - b);
  assert.deepEqual(branches, [90, 110, 125, 140], '点名的支管档必须全部参与');
  /* 「主 160 + 支 140」这对也在（支 ≤ 主 成立） */
  assert.ok(list.some((c) => c.main === 160 && c.branch === 140), '150/140 这类组合被误剔');
  /* 不传 tiers 时行为与 v1157 完全一致（默认 ±3/±2） */
  assert.deepEqual(EB.combos(design, CAL_SERIES), EB.combos(design, CAL_SERIES, {}));
});

test('② 按扬程排：orderBy=head 时不看钱、不筛 annual、不给节省额', () => {
  const rows = [
    { front: 160, main: 160, branch: 90, head: 32.4, kw: 2.1, annual: null },
    { front: 200, main: 160, branch: 90, head: 31.9, kw: 2.0, annual: 15000 },
    { front: 160, main: 140, branch: 90, head: 33.8, kw: 2.2, annual: 14000 }
  ];
  const r = EB.rank(rows, { orderBy: 'head' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.rows.map((x) => x.head), [31.9, 32.4, 33.8], '必须按扬程升序');
  assert.equal(r.best.front, 200);
  assert.equal(r.saving, null, '没有共同的钱口径就不许编一个节省额');
  assert.equal(r.savingPct, null);
  /* 并列扬程取功率更小的那组 */
  const tie = EB.rank([
    { front: 160, main: 160, branch: 110, head: 33, kw: 2.4 },
    { front: 160, main: 160, branch: 125, head: 33, kw: 2.3 }
  ], { orderBy: 'head' });
  assert.equal(tie.best.branch, 125, '并列扬程应取功率更小的一组');
  /* 默认（orderBy 不给）仍是按年均成本排 —— v1157 口径不许被悄悄改掉 */
  const byMoney = EB.rank(rows.filter((x) => x.annual != null), {});
  assert.deepEqual(byMoney.rows.map((x) => x.annual), [14000, 15000]);
});

test('③ 引擎两个开关：默认行为不变（不给 tiers/orderBy 时＝v1157 的比选）', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /var byHead = opt\.orderBy === 'head';/, '反推模式必须由 orderBy 显式开启');
  assert.match(body, /var tiers = \(opt\.tiers && /, '档位覆盖只在显式给出时生效');
  assert.match(body, /below: opt\.below == null \? 3 : opt\.below, above: opt\.above == null \? 2 : opt\.above, tiers: tiers/,
    '默认仍是 ±3/±2（v1157 口径不变）');
  /* 用户点名的档不许按「离设计最近」截断 */
  assert.match(body, /\(tiers \? 1000 : 240\)/, '显式档位不参与「离设计最近」截断');
});

test('④ 反推模式：不扩档、不按流速剔榜（超速是事实，标出来就够）', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /if \(byHead\) return;\s*\n\s*var limitAbove/, '反推时不许扩上档（会污染用户点名的对比）');
  assert.match(body, /EB\.rank\(byHead \? rows : \(feasibleRows\.length \? feasibleRows : rows\)/,
    '反推用全量、比选只用可行组');
  /* 行上仍要带流速，界面才能标橙 */
  assert.match(body, /maxFrontMainV: \(function \(\)/, '超速标记不能因为「不剔榜」就丢掉');
});

test('⑤ 返回字段齐全 ⇒ 直接复用 tlApplyEconCombo（后验与回滚都在它里面）', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /orderBy: byHead \? 'head' : 'annual'/, '返回值要带 orderBy（界面据此选表）');
  assert.match(body, /systemHead: ranked\.best \? ranked\.best\.head : null/,
    '要给出全系统所需扬程（= 各组最不利 head，含提升/压力/余量/安全系数）');
  assert.match(body, /tierLists: \{/, '要把实际参与的三档回填给界面');
  /* 应用侧依赖的七件（缺一件 tlApplyEconCombo 就报「数据不完整」） */
  ['design: design', 'rows: ranked.rows', 'pids: pids', 'baseCalibers: base',
    'geometryKey: AE.geometryKey(data)', 'areasKey: JSON.stringify(r.zoneAreas)',
    'frontFromMapTrunk: !!(mapTrunk && mapTrunk.od)'].forEach((k) => {
    assert.ok(body.includes(k), '缺字段（应用会直接拒绝）：' + k);
  });
  const app = sliceFrom(ui, 'window.tlApplyEconCombo = function', '/* [v945] 总管口径反推');
  assert.match(app, /if \(typeof window\.tlPumpUpdateRun === 'function'\) window\.tlPumpUpdateRun\(\);/,
    '应用后必须重算水泵扬程（用户要的是「反推完回写水泵」）');
});

test('⑥ 扬程口径单一出处：吃 tlMapGroupHydraulicsOf 的 head，不另算第二套', () => {
  const ui = read('mod/inline-09.js');
  const body = sliceFrom(ui, 'window.tlEconBalanceAdvice = function', '/* 应用某一组口径');
  assert.match(body, /var x = window\.tlMapGroupHydraulicsOf\(/, '必须逐组走演示同源路径');
  assert.match(body, /if \(x\.head > worst\) worst = x\.head;/, '组扬程取最不利组');
  assert.doesNotMatch(body, /hazenWilliams\(/, '禁止在比选/反推里另写一遍沿程损失');
  /* 全系统扬程 = 组扬程最大值（含提升高度、滴灌带压力、过滤、余量、安全系数），
     不许退回「只算管网损失」当作水泵扬程 */
  assert.doesNotMatch(body, /systemHead: .*totalLoss/, 'systemHead 不能拿管网损失顶替扬程');
});

test('⑦ 界面：三档输入 + 反推 + 应用 + 组合表（一行一个口径）', () => {
  const demo = read('mod/map-flow-demo.js');
  const page = read('index.html');
  ['mapOdFront', 'mapOdMain', 'mapOdBranch'].forEach((id) => {
    assert.ok(page.includes('id="' + id + '"'), '缺档位输入：' + id);
  });
  assert.ok(page.includes('id="mapOdProbeRun"'), '缺「反推扬程」按钮');
  assert.ok(page.includes('id="mapOdProbeApply"'), '缺「应用这组」按钮');
  assert.match(page, /管径 → 反推扬程/, '块标题要写清是「口径定扬程」');
  /* [v1161 用户 2026-12-12]「经济比选那个功能取消吧，现在看没啥用」——整块下线 */
  assert.doesNotMatch(page, /id="mapEconRun"/, '比选入口必须已下线');
  assert.doesNotMatch(page, />\s*经济比选/, '比选标题必须已下线（可见文本）');

  assert.match(demo, /function setupOdProbe|probeRun\.addEventListener/, '缺反推按钮接线');
  assert.match(demo, /window\.tlEconBalanceAdvice\(demoGroups\(d\), opts\)/, '反推必须走同一份 groups');
  assert.match(demo, /opts = \{ orderBy: 'head', tiers: tiers \}/, '反推必须以 orderBy=head 调用');
  assert.match(demo, /if \(!tiers\) \{ opts\.below = 1; opts\.above = 1; \}/,
    '留空时默认每层 3 档（6 档上百组，左栏与明细表都装不下）');
  assert.match(demo, /inFront\.value = \(result\.tierLists\.front \|\| \[\]\)\.join\(','\)/,
    '留空算完要把实际档位回填，用户才能在真值上改');
  assert.match(demo, /function parseTiers\(text\)/, '档位输入要能吃中英文逗号/空格');
  /* 组合表：口径 / 扬程 / 总损 / 流速 / kW + 每行「用」 */
  assert.match(demo, /var byHead = !!\(result && result\.ok && result\.orderBy === 'head'\);/,
    '明细卡要按 orderBy 分支（组合表 vs 逐区表）');
  ['<th>口径</th>', '<th>扬程</th>', '<th>总损</th>', '<th>总/主流速</th>', '<th>kW</th>']
    .forEach((th) => assert.ok(demo.includes(th), '组合表缺列：' + th));
  assert.match(demo, /data-od-apply="/, '每行要给「用」按钮（应用这一组口径）');
  assert.match(demo, /ev\.target\.closest\('\[data-od-apply\]'\)/, '「用」必须走事件委托（表整块重建）');
  assert.doesNotMatch(demo, /\.map-od-probe[^']*border-radius/, '全站方角兜底：不许写 border-radius');
});

test('⑧ 「分几档」不设天花板：档位想填几档填几档，但组合必须过层级筛', () => {
  const design = { front: 160, main: 140, branch: 110 };
  const wide = EB.combos(design, CAL_SERIES, {
    tiers: { front: [140, 160, 180, 200], main: [90, 110, 125, 140, 160], branch: [63, 75, 90, 110, 125, 140] }
  });
  /* 4×5×6=120 的笛卡尔积，层级过滤后必须变少，且每一组都合规 */
  assert.ok(wide.length > 0 && wide.length < 120, '层级过滤没生效：' + wide.length);
  wide.forEach((c) => assert.ok(c.branch <= c.main && c.main <= c.front));
  /* 极端：三档全填同一档也能算（用户就想看「全 110」这一组） */
  const same = EB.combos(design, CAL_SERIES, { tiers: { front: [110], main: [110], branch: [110] } });
  assert.deepEqual(same, [{ front: 110, main: 110, branch: 110 }]);
  /* 层级全违 ⇒ 空数组（界面据此报「没有满足支≤主≤总 的组合」，而不是静默无结果） */
  assert.deepEqual(EB.combos(design, CAL_SERIES, { tiers: { front: [90], main: [140], branch: [110] } }), []);
});
