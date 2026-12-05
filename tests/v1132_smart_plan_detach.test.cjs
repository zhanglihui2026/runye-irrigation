#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1132_smart_plan_detach.test.cjs — v1132 智能规划剥离主程序 回归锁
   ------------------------------------------------------------
   用户指令：「智能规划先从主程序剥离吧，但是这个功能保留，后面我需要再增加。」
   （截图箭头指顶部导航「智能规划」标签）
   口径：入口摘除、业务全保留（v385/v805「入口摘除、业务保留」惯例）——
   · runye-nav.js ITEMS 注释掉 ai-plan-legacy 条目（主程序 AI 面板本就 display:none，
     导航条目是唯一入口）；
   · plugins.json 摘除 ai-plan 壳插件注册（否则壳插件会自行重建导航入口）；
   · runye-ai-plan.js / plugins/ai-plan/ 业务零改动，?smart=1 独立窗口照常可用；
   · 恢复方法写在 runye-nav.js 注释里（解开注释 + plugins.json 加回一行）。
   版本串断言自 v1126 起停写。注意：本测试读工作区文件，工作区可能含并发
   山地会话条目（如「山地规划」），本测试不锁其存在性。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function stripBlockComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, ''); }

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1132_smart_plan_detach]');

const nav = read('runye-nav.js');
const pluginsJson = JSON.parse(read('plugins.json'));

ok('导航条目剥离：代码区（剥注释后）无 ai-plan-legacy 条目', () => {
  assert.ok(!stripBlockComments(nav).includes("ai-plan-legacy"), 'ai-plan-legacy 条目仍活着（未剥离或注释未闭合）');
});

ok('剥离注释在位：含恢复方法与用户指令记录', () => {
  assert.ok(/v1132 2026-12-05 用户指令\] 智能规划从主程序剥离/.test(nav), '剥离注释缺失');
  assert.ok(nav.includes('② plugins.json 加回 { "id": "ai-plan", "path": "plugins/ai-plan/" }'), '恢复方法说明缺失');
  assert.ok(nav.includes("{ id: 'ai-plan-legacy', label: '智能规划'"), '被注释的原条目未保留（恢复模板丢失）');
});

ok('插件注册摘除：plugins.json 无 ai-plan，其余插件完好', () => {
  assert.ok(!pluginsJson.plugins.some(p => p.id === 'ai-plan'), 'ai-plan 仍注册在 plugins.json');
  ['archive', 'bom', 'case-lib', 'hydraulics', 'filter-system', 'material-list', 'sys-view', 'contour-dxf']
    .forEach(id => assert.ok(pluginsJson.plugins.some(p => p.id === id), '插件 ' + id + ' 不应被误删'));
});

ok('功能保留：壳插件 manifest 与 AI 业务代码原样在库', () => {
  const manifest = JSON.parse(read('plugins/ai-plan/manifest.json'));
  assert.strictEqual(manifest.id, 'ai-plan', 'manifest.json 应保留（功能保留口径）');
  const ai = read('runye-ai-plan.js');
  assert.ok(ai.includes('/[?&]smart=1(?:&|$)/'), '?smart=1 独立窗口入口逻辑应保留');
  assert.ok(ai.includes("if (!smartEntry) { panel.style.display = 'none'; return; }"), '主程序 AI 面板隐藏逻辑应保留');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
