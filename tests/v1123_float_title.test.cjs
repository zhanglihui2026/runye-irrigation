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
const sw = read('sw.js');
const html = read('index.html');
const bootstrap = read('core/bootstrap.js');
const terrain = read('terrain/index.html');
const assembly = read('管路接驳拼装.html');
const driptape = read('耐特菲姆滴灌带长度查询器.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1123_float_title]');

const TITLE = 'flex:1 1 auto;font-size:12px;color:#334155;font-weight:400';

ok('两个面板标题与「灌溉参数」(.ry-float-title) 同规格：12px / #334155 / 不加粗', () => {
  assert.ok(i27.includes('<b style="' + TITLE + '">改径结果</b>'), '改径结果标题未统一');
  assert.ok(pe.includes('<b style="' + TITLE + '">重排状态</b>'), '重排状态标题未统一');
  /* 旧规格（12.5px/琥珀色）不得残留 */
  assert.ok(!i27.includes('font-size:12.5px;color:#92400e">改径结果'), '改径结果旧标题样式残留');
  assert.ok(!pe.includes('font-size:12.5px;color:#92400e">重排状态'), '重排状态旧标题样式残留');
  /* 基准锚点：ry-panel.css 的 .ry-float-title 定义在位 */
  const css = read('mod/ry-panel.css');
  assert.ok(css.includes('.ry-float-title{flex:1;color:#334155}'), '.ry-float-title 基准样式被改动');
});

ok('sw.js VERSION = v1123-float-title，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1123-float-title';/.test(sw), 'sw.js VERSION 未抬到 v1123');
  assert.ok(sw.includes('[v1123-float-title]'), 'sw.js 缺 v1123 沿革注释');
});

ok('index.html 26 处版本串抬到 1123 且无 1121 残留（山地方案 v1122 行不受影响）', () => {
  assert.strictEqual((html.match(/1123-float-title/g) || []).length, 26,
    'index.html v1123 版本串应为 26 处');
  assert.ok(!html.includes('1121-recall-icon'), 'index.html 仍有 v1121 残留');
});

ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1123-float-title'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1123-float-title'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1123-float-title'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1123-float-title'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
