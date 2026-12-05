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

ok('面板内容统一平铺：allLines 单列表，无嵌套 amber/emerald 色底块', () => {
  const seg = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('bump:function'));
  assert.ok(seg.includes('var allLines=[]'), '缺统一平铺列表');
  assert.ok(seg.includes("color:#92400e"), '警示行缺琥珀文字色');
  assert.ok(!seg.includes('background:#fffbeb') && !seg.includes('background:#ecfdf5'), '嵌套色底块残留');
  assert.ok(!seg.includes('rgba(217,119,6,.5)') && !seg.includes('rgba(22,163,74,.5)'), '嵌套色块描边残留');
});

/* [v1120 口径移交] 版本串断言移交 tests/v1120_panel_static.test.cjs */
ok('版本串断言由 v1120 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
