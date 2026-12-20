#!/usr/bin/env node
/* v1161 —— 两条用户实测反馈收口：
     ①「管径反推面板打开之后 选择一个管径之后点击应用，动画演示面板应该切换，现在不切换」
       根因：点的那行恰好等于当前图面口径 ⇒ tlApplyEconCombo 在「没有一处需要改」时
       直接 return「与当前管径相同，无需应用」，水泵与演示一个都没重算。
       口径没变 ≠ 什么都不用做：必须按当前口径重算一次并刷新演示卡。
     ②「经济比选那个功能取消吧，现在看没啥用」⇒ 整块 UI 下线（引擎侧纯计算保留）。

   这个文件锁的是「下线后不许半活」与「口径相同也必须刷新」两件事。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function sliceFrom(text, start, end) {
  const i = text.indexOf(start);
  assert.ok(i >= 0, '找不到切片起点：' + start);
  const j = end ? text.indexOf(end, i) : -1;
  return text.slice(i, j > i ? j : undefined);
}

test('① 口径相同也要重算：不许再 return 失败把水泵与演示一起跳过', () => {
  const ui = read('mod/inline-09.js');
  const app = sliceFrom(ui, 'window.tlApplyEconCombo = function', '/* [v945] 总管口径反推');
  assert.doesNotMatch(app, /reason: '这一组与当前管径相同，无需应用'/,
    '「无需应用」的提前退出必须删掉（点了没反应就是这么来的）');
  const block = sliceFrom(app, 'if (!changes.length) {', 'var trunkChange');
  assert.match(block, /tlPumpUpdateRun\(\)/, '口径没变也要重算水泵扬程');
  assert.match(block, /RyMapFlowDemo\.refresh/, '口径没变也要刷新演示卡');
  assert.match(block, /ok: true, unchanged: true, changes: \[\]/, '回执要如实标记「没改口径」而不是报失败');
});

test('② 演示卡读取同版发布结果：修改后失效，重新生成才生效', () => {
  const demo = read('mod/map-flow-demo.js');
  /* 演示卡每次显示都重新调 tlMapGroupHydraulicsOf（吃当前口径）——这是「切换」能成立的
     前提；锁住它，防止将来改成缓存 activeHydraulics 后又不随口径变。 */
  const upd = sliceFrom(demo, 'function buildGroupCard(d,g){', 'var lines=');
  assert.match(upd, /if\(d.flowPresentation\)loss=d.flowPresentation.results\[g\]/, '两页读取同一发布版本；旧格式才走兼容计算');
  assert.match(demo, /if \(active != null\) updateGroupInfo\(d, active\);/,
    'refresh 时若正在演示某组，必须重画这张卡');
  /* 回执要区分「改了口径」与「没改口径但已重算」，否则用户以为按钮失效 */
  assert.match(demo, /res\.unchanged/, '界面要识别 unchanged 回执');
  assert.match(demo, /口径无需改动；水泵扬程与演示已按它重算/, '没改口径时要说清「已重算」');
});

test('③ 经济比选彻底下线：入口 / 结果区 / 文案 / JS 引用四处都不许残留', () => {
  const html = read('index.html');
  const demo = read('mod/map-flow-demo.js');
  ['mapEconRun', 'mapEconApply', 'mapEconResult'].forEach((id) => {
    assert.ok(!html.includes('id="' + id + '"'), 'index.html 还在：' + id);
    assert.ok(!demo.includes("getElementById('" + id + "')"), 'JS 还在引用：' + id);
  });
  /* 可见文本里的「经济比选」不许再出现（注释里留历史说明是允许的） */
  assert.doesNotMatch(html, />\s*经济比选/, '界面还有「经济比选」字样');
  /* 比选专属文案与函数：pct/money/lineOf/render 全部随 UI 一起走 */
  assert.doesNotMatch(demo, /function lineOf\(row\)/, 'lineOf 只服务比选，必须删掉');
  assert.doesNotMatch(demo, /比选未完成/, '比选失败文案必须删掉');
  assert.doesNotMatch(demo, /按年均总成本/, '比选口径说明必须删掉');
  /* 但**引擎能力**要保留：反推仍用同一份 advise 与同一条应用链路 */
  const ui = read('mod/inline-09.js');
  assert.match(ui, /window\.tlEconBalanceAdvice = function/, '引擎侧 advise 必须保留（反推在用）');
  assert.match(ui, /window\.tlApplyEconCombo = function/, '应用链路必须保留（每行「用」还在用）');
  assert.ok(fs.existsSync(path.join(ROOT, 'mod/econ-balance.js')), 'combos/rank 仍被反推依赖，模块不许删');
});

test('④ [v1252] 管径反推标签已随面板迁规划页，右缘抽屉不再登记', () => {
  const drawer = read('mod/map-right-drawer.js');
  /* [v1252 口径移交] 原来锁「右缘标签名必须是『管径反推』」；该卡已整体迁入
     大田规划页左栏（#ryCadGrpTrunk + mod/pp-trunk-panel.js），DEFS 只留图层。 */
  assert.doesNotMatch(drawer, /label: '管径反推'|label: '比选明细'/,
    '右缘抽屉不许再登记管径反推/比选明细标签（已迁规划页）');
  const pp = read('mod/pp-trunk-panel.js');
  const html = read('index.html');
  assert.match(html, /id="mapOdDetailBox"/, '规划页缺反推明细容器');
  assert.match(pp, /renderDetail/, '规划页要有明细渲染（原右缘第三张卡的职责承接）');
  const demo = read('mod/map-flow-demo.js');
  /* 面板标题只有「管径反推 · N 组」与空态「管径反推」两种 */
  assert.doesNotMatch(demo, /逐区明细 · /, '逐区表已下线，标题不许再出现');
  assert.match(demo, /'管径反推 · '/, '组合表标题');
});
