#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1123_float_title.test.cjs — v1123 面板标题样式统一回归锁 + 版本串
   ------------------------------------------------------------
   用户要求：「改径重算 重排状态两个面板的标题文字跟灌溉参数面板的
   文字样式 大小统一」。
   #tlCalRecallPanel「改径结果」与 #ppStatusPanel「重排状态」的标题由
   12.5px/#92400e/加粗 → 12px/#334155/不加粗，与「灌溉参数」悬浮面板
   标题（.ry-float-title，mod/ry-panel.css）同规格。
   本文件持有当前版本串断言（v1123-float-title）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const i27 = read('mod/inline-27.js');
const pe = read('mod/plot-editor.js');
const html = read('index.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1123_float_title]');

ok('面板标题与「灌溉参数」(.ry-float-title) 同规格：12px / #334155 / 不加粗（v1301 起改径结果走标准 .ry-float-card 外壳；[v1279 口径移交] 重排状态面板退役）', () => {
  /* v1301：标题不再写 inline 字体样式，统一挂 .ry-float-title（规格由 .ry-float-head .ry-float-title 决定） */
  assert.ok(i27.includes('<b class="ry-float-title">改径结果</b>'), '改径结果标题未挂 .ry-float-title');
  assert.ok(i27.includes("recallBox.className = 'ry-float-card'"), '改径结果面板未并入 .ry-float-card 外壳');
  /* [v1279] 重排状态面板已退役：标题串不得回潮 */
  assert.ok(!pe.includes('<b style="flex:1 1 auto;font-size:12px;color:#334155;font-weight:400">重排状态</b>'), '重排状态标题必须随面板退役（防回潮）');
  /* 旧规格（12.5px/琥珀色）与旧 inline 标题样式不得残留 */
  assert.ok(!i27.includes('font-size:12.5px;color:#92400e">改径结果'), '改径结果旧标题样式残留');
  assert.ok(!i27.includes('<b style="flex:1 1 auto;font-size:12px;color:#334155;font-weight:400">改径结果</b>'), '改径结果 inline 标题样式残留');
  assert.ok(!pe.includes('font-size:12.5px;color:#92400e">重排状态'), '重排状态旧标题样式残留');
  /* 基准锚点：ry-panel.css 的 .ry-float-title 定义在位 */
  const css = read('mod/ry-panel.css');
  assert.ok(css.includes('.ry-float-title{flex:1;color:#334155}'), '.ry-float-title 基准样式被改动');
});

/* [v1124 口径移交] 版本串断言移交 tests/v1124_component_valve.test.cjs */
ok('版本串断言由 v1124 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
