'use strict';
/* [v1188] 山地③汇聚结构画图引导 + ④扬程→泵选型闭环 —— 文本契约测试（本地资产，不入库）。
   运行：node tests/v1188_guide_pump.test.cjs */
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ui = read('terrain/terrain-ui.js');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const html = read('index.html');
const sw = read('sw.js');

test('③-a 拓扑审查纯函数存在且口径完整', () => {
  assert.ok(/function mountainTopologyReview\(/.test(ui), 'mountainTopologyReview 定义在位');
  assert.ok(ui.includes('未标记水源：请在总管起点节点点「标记水源」'), '未标水源 err 文案');
  assert.ok(ui.includes('未连通到水源（悬空段，水力计算会拒绝）'), '悬空段 err 文案');
  assert.ok(ui.includes('还没有接支管（点「连接分区支管」后点该分区）'), '分区未接支管 err 文案');
  assert.ok(ui.includes('跳级接入（应经主管；完整路径检查未通过时不能水力校核）'), '跳级提示不得承诺忽略正式门槛');
  assert.ok(ui.includes('级联颠倒，建议重画'), '级联颠倒 warn 文案');
});

test('③-b 第③步摘要升级为汇聚审查（连通摘要 + 逐条问题着色）', () => {
  assert.ok(/v1188 ③\] 升级为汇聚结构审查/.test(ui), 'step3 摘要升级注释');
  assert.ok(ui.includes('汇聚结构完整（总管→主管→支管→分区）'), '全绿引导文案');
  assert.ok(/p\.level === 'err' \? '#a31515' : '#8a6d00'/.test(ui), 'err 红 / warn 黄着色');
  assert.ok(/mountainTopologyReview\(draft\)/.test(ui), '摘要内调用审查');
  /* v1188 起不再把 design-inputs-missing 误报为「水路未连通」——流量检查未过改为附加提示行 */
  assert.ok(ui.includes('△ 拓扑已完整，但流量检查未过'), '流量检查未过附加行（不再误导为水路未连通）');
  assert.ok(ui.includes('多为分区流量参数未填/轮灌组未配——去第②步补齐后即可水力校核'), '指向第②步的修复指引');
});

test('③-c 第③步卡引导文案按汇聚树顺序', () => {
  assert.ok(html.includes('按汇聚树顺序画'), '引导语在位');
  assert.ok(html.includes('<b>总管</b>（从水源出发）→ <b>主管</b>（接入总管）→ <b>支管</b>（接入主管）'), '汇聚顺序');
  assert.ok(html.includes('画完看下方<b>汇聚检查</b>，逐条修红'), '检查引导');
});

test('④-a [v1211 接手山地简化批次] 泵选型 UI 三件套已随专家面板退役（防回潮）', () => {
  /* v1188 泵选型面板属于 C 专家面板；v1211 面板整体撤下。
     选泵逻辑（mountainPumpSelect / mountainSavePumpSettings）与绑定守卫仍在 ui（④-b/④-c），
     将来需要时 DOM 回流即可整体复活；估算扬程仍由第④步统一计算给出。 */
  assert.ok(!html.includes('id="mtnPumpEff"'), '泵组总效率输入已退役，不得回流');
  assert.ok(!html.includes('id="mtnPumpBtn"'), '选泵按钮已退役，不得回流');
  assert.ok(!html.includes('id="mtnPumpSummary"'), '选泵结果行已退役，不得回流');
  assert.ok(!html.includes('泵选型（扬程 → 水泵）'), '分组标题不得回流');
});

test('④-b 选泵逻辑：控制组口径 + 主页同式 + 电机档 + 如实兜底', () => {
  assert.ok(/function mountainPumpSelect\(/.test(ui), 'mountainPumpSelect 定义');
  assert.ok(ui.includes("cached.result.designRevision !== plan.revision"), '修订过期检查');
  assert.ok(ui.includes("cached.result.status !== 'hydraulics-verified'"), '未校核不选泵');
  assert.ok(ui.includes('2.725e-3 * q * h / eff'), '轴功率与主页 runye-hydraulics-core 同式');
  assert.ok(ui.includes('RyDesignCore.motor'), '电机档复用 design-core（与主页同口径）');
  assert.ok(ui.includes('泵性能曲线需覆盖上述每组实际 Q/H 工作点'), '控制组口径说明');
  assert.ok(ui.includes('暂无可用校核结果：先点「水力校核」'), '未校核如实提示');
  assert.ok(ui.includes('不能选泵；请检查轮灌组与分区流量输入'), 'Q/H 非有限兜底');
  assert.ok(ui.includes('电机按最大轴功率选档'), '选泵口径提示');
  assert.ok(/if \(eff === null \|\| !\(eff > 0 && eff <= 1\)\) eff = 0\.6;/, '效率非法回退 0.6（与主页 pumpEff 默认一致）');
});

test('④-c 绑定与联动：按钮点击 + 校核后自动刷新', () => {
  assert.ok(/if \(\$\('mtnPumpBtn'\)\) \$\('mtnPumpBtn'\)\.addEventListener\('click', mountainSavePumpSettings\)/.test(ui), 'mtnPumpBtn 绑定');
  assert.ok(/v1188 ④\] 校核结果一变，泵选型摘要同步失效重读/.test(ui), '校核完成联动刷新');
});

test('版本串一致性：山地页引用均为内容哈希（[H09] 不再绑定 sw VERSION）', () => {
  const { auditPageRefs, refSha8 } = require('./_verhash_lib.cjs');
  assert.ok(/VERSION = 'v\d{3,}-/.test(sw), 'sw.js 仍有 VERSION 发布标识');
  /* [v1332-terrain-merge] 山地引用宿主移交主页 index.html（terrain/ 前缀路径） */
  assert.deepEqual(auditPageRefs('index.html', html).filter((r) => r.got !== r.want), [],
    '主页存在与内容哈希不符的引用');
  assert.ok(html.includes('terrain/terrain-ui.js?v=' + refSha8(path.join(ROOT, 'terrain', 'terrain-ui.js'))),
    'terrain-ui 引用等于内容哈希');
});
