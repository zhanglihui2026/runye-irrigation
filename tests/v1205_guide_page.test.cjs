/* tests/v1205_guide_page.test.cjs —— [v1205-guide-gate] 用户指令「操作流程单独做一个页面，
   让使用者每次都先读这个页面，知道怎么操作之后再实际操作」。
   ①独立页 操作指南.html：五步流程 + ③自动进入说明 + 常见问题（自包含样式，无外部资源引用）。
   ②index.html #guideGate 必读闸门：sessionStorage 粒度（新会话首开必读、点「开始使用」进入、
     同会话刷新不重复），不做永久跳过项。
   ③runye-nav.js「使用指南」显式入口（win:1 新窗口、feat:'' 免费）。
   ④sw.js CORE 收编指南页（离线可读）+ VERSION 抬号。 */
const fs = require('node:fs'), path = require('node:path');
const test = require('node:test');
const assert = require('node:assert');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('guide page describes one plot with field or mountain workflow, without a new grouping step', () => {
  const g = read('操作指南.html');
  ['第①步', '第②步', '第③步', '山地', '绘制扣除区域'].forEach(s =>
    assert.ok(g.includes(s), '指南页应有 ' + s));
  assert.ok(!g.includes('<b>④ 多地块</b>'), '不再引导新建多地块联合规划');
  assert.ok(g.includes('<h3>顶栏为什么没有「管线编辑」？</h3>'), 'FAQ：管线编辑不在导航栏的说明');
  assert.ok(g.includes('自动跳到第③步'), '② 生成后自动进入③');
  assert.ok(g.includes('生成施工图'), '③ 定稿动作');
  assert.ok(g.includes('href="index.html"'), '指回主工具入口');
  assert.ok(!/src=|<link/.test(g), '自包含样式，无外部资源引用（离线可读）');
});

test('index.html gate markup and session logic', () => {
  const h = read('index.html');
  assert.ok(h.includes('id="guideGate"'), '必读闸门节点');
  assert.ok(h.includes('id="guideGateStart"'), '开始使用按钮');
  assert.ok(h.includes("sessionStorage.getItem('runye_guide_read')"), '会话已读键读取');
  assert.ok(h.includes("sessionStorage.setItem('runye_guide_read','1')"), '关闭时写会话标记');
  assert.ok(h.includes('操作指南.html'), '闸门链接完整指南页');
  assert.ok(h.includes('我已了解，开始使用'), '闸门主按钮文案');
});

test('nav registers guide entry, free and new-window', () => {
  const n = read('runye-nav.js');
  assert.ok(n.includes("id: 'guide-page'"), 'guide-page 导航项');
  assert.ok(/guide-page.*href: '操作指南\.html'/.test(n), '指向指南页');
  assert.ok(/guide-page.*win: 1/.test(n), '新窗口打开（不丢工作区状态）');
  assert.ok(/guide-page.*feat: ''/.test(n), '完全免费不参与门控');
});

test('sw CORE includes guide page and version bumped', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes('"操作指南.html"'), 'CORE 收编指南页（离线可用）');
  assert.ok(/const VERSION = 'v1218-single-plot';/.test(sw), 'VERSION 抬号');
});

test('version-hash contract covers the new page', () => {
  const vh = read('scripts/version-hash.cjs');
  assert.ok(vh.includes("'操作指南.html'"), 'version-hash PAGES 同入契约');
});

test('step bars explain the step-3 handoff', () => {
  const h = read('index.html');
  assert.ok(h.includes('管线生成后自动进入第③步「管线编辑」（导航栏无此入口，由②自动带入）'), '② 条断链文案');
  assert.ok(h.includes('由第②步管线生成后自动进入（导航栏无此入口）'), '③ 条来源文案');
});
