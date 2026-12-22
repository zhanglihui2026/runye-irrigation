#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1119_panel_plain.test.cjs — v1119 面板内容统一平铺回归锁 + 版本串
   ------------------------------------------------------------
   用户反馈：「就用一个面板显示好了，不要一个面板又套两个显示内容，
   这样看起来样式太多，太乱了」。
   实现：#ppStatusPanel 内嵌套的 amber/emerald 色底块取消，警示行（琥珀
   文字色）与回执行（正文色）统一平铺一框；语义靠 ⚠/✓ 前缀+文字色区分。
   本文件持有当前版本串断言（v1119-panel-plain）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const html = read('index.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1119_panel_plain]');

ok('[v1279 口径移交] 面板已退役：平铺样式锁随之失效，改锁面板不得回潮', () => {
  assert.ok(pe.indexOf('window.ppStatusPanel={') === -1, '面板本体必须已删除（防回潮）');
  /* 改径结果面板（inline-27）不受影响，仍是单源标题样式 */
  assert.ok(html.includes('tlCalRecallBtn'), '改径结果按钮不得受本版影响');
});

/* [v1120 口径移交] 版本串断言移交 tests/v1120_panel_static.test.cjs */
ok('版本串断言由 v1120 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
