'use strict';
/* tests/dock_align.test.cjs —— [v1257] 地图左栏「分组组合 · 轮灌演示」dock 卡整体下线
 * （用户拍板：规划页演示已够用，在线地图左栏红框内容不再保留）。
 *
 * 历史（v861~v953）：在线地图激活时 map-flow-demo.js 把 #tlPlanBar（联合灌溉/面积成组）
 * 与 #mapDemoBar（轮灌演示条）搬进动态创建的 #mapDemoDockCard（地图左栏末尾），
 * 离开按 memo 搬回；dock_align 曾锁 dock 内 #tlPlanBar 的内距清零规则。
 *
 * v1257 起搬移机制删除，本文件改为防回潮锁：
 *   ① 搬移函数与 dock 创建不得复活；
 *   ② dock 内距清零死规则不得回流；
 *   ③ #tlPlanBar / #mapDemoBar 元素保留（refresh 经 bar 接线规划页「反推扬程」等输入）；
 *   ④ 地图激活分支里 mapDemoBar 恒隐藏。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const demo = read('mod/map-flow-demo.js');
const css = read('mod/online-map.css').replace(/\/\*[\s\S]*?\*\//g, '');

test('① dock 搬移机制已删除（不得复活）', () => {
  ['ensureDock', 'dockDockIn', 'dockDockBack', 'dockMemo', 'mapDemoDockCard']
    .forEach(fn => assert.ok(!demo.includes(fn), 'dock 机制不得复活：' + fn));
  assert.ok(!css.includes('#mapDemoDock'), 'online-map.css 不得残留 dock 选择器');
});

test('② dock 内距清零死规则不得回流', () => {
  assert.ok(!css.includes('#mapDemoDock #tlPlanBar'), '#mapDemoDock #tlPlanBar 规则已随 dock 下线删除');
  /* 全局扒平仍不许（v953 ②的口径保留：规划页 .pp-plan-bar 靠 14px 内距与卡片对齐） */
  const globalFlat = /(^|[}\n;])\s*\.pp-plan-bar\{[^}]*padding:\s*0/.test(css);
  assert.equal(globalFlat, false, '不许把 .pp-plan-bar 的内距全局清零');
});

test('③ #tlPlanBar / #mapDemoBar 元素保留（接线锚点）', () => {
  const html = read('index.html');
  assert.ok(html.includes('id="tlPlanBar"'), '#tlPlanBar 保留（联合灌溉/面积成组在规划页原位）');
  assert.ok(html.includes('id="mapDemoBar"'), '#mapDemoBar 保留（refresh 的接线锚点）');
  assert.ok(html.includes('id="mapDemoChips"'), '#mapDemoChips 保留');
});

test('④ 地图激活分支 mapDemoBar 恒隐藏', () => {
  const refreshStart = demo.indexOf('  function refresh() {');
  assert.ok(refreshStart >= 0, '找不到 refresh()');
  const refreshEnd = demo.indexOf('\n  function ', refreshStart + 10);
  const body = demo.slice(refreshStart, refreshEnd);
  const hiddenCount = (body.match(/bar\.style\.display = 'none';/g) || []).length;
  assert.ok(hiddenCount >= 3, 'refresh() 三个分支都要隐藏 mapDemoBar（实际 ' + hiddenCount + ' 处）');
  assert.ok(!/bar\.style\.display = ''/.test(body), 'refresh() 不得再把 mapDemoBar 显示出来');
});
