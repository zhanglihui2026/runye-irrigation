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

console.log('[v1119_panel_plain]');

ok('面板内容统一平铺：allLines 单列表，无嵌套 amber/emerald 色底块', () => {
  const seg = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('bump:function'));
  assert.ok(seg.includes('var allLines=[]'), '缺统一平铺列表');
  assert.ok(seg.includes("color:#92400e"), '警示行缺琥珀文字色');
  assert.ok(!seg.includes('background:#fffbeb') && !seg.includes('background:#ecfdf5'), '嵌套色底块残留');
  assert.ok(!seg.includes('rgba(217,119,6,.5)') && !seg.includes('rgba(22,163,74,.5)'), '嵌套色块描边残留');
});

ok('sw.js VERSION = v1119-panel-plain，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1119-panel-plain';/.test(sw), 'sw.js VERSION 未抬到 v1119');
  assert.ok(sw.includes('[v1119-panel-plain]'), 'sw.js 缺 v1119 沿革注释');
});

ok('index.html 26 处版本串抬到 1119 且无 1118 残留', () => {
  assert.strictEqual((html.match(/1119-panel-plain/g) || []).length, 26,
    'index.html v1119 版本串应为 26 处');
  assert.ok(!html.includes('1118-status-panel'), 'index.html 仍有 v1118 残留');
});

ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1119-panel-plain'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1119-panel-plain'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1119-panel-plain'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1119-panel-plain'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
