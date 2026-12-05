#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1120_panel_static.test.cjs — v1120 面板内容静态化 + 正文不加粗
   ------------------------------------------------------------
   用户反馈：「一直保持这个状态呀，不要过一会自己就切换成另外一个状态
   了……始终保持第一张图片那种状态有问题吗？逻辑上会有冲突吗？另外，
   里面的文字不要加粗」。
   处置：①v1116 宽限显示退役（警示「请重排」与回执「已重排」同时常驻
   自相矛盾）——面板内容只由当前状态决定、永不自动切换；②面板正文
   font-weight 回归 normal（标题仍加粗，与改径结果一致）。
   本文件持有当前版本串断言（v1120-panel-static）。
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

console.log('[v1120_panel_static]');

ok('面板内容只由状态决定：warn 仅在签名不一致时出现（无宽限/定时切换）', () => {
  const seg = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('bump:function'));
  assert.ok(/var warn=mismatched\?'⚠ 管线为旧分区布局生成/.test(seg), 'warn 未收敛为失配专用');
  assert.ok(!seg.includes('inGrace') && !seg.includes('performance.now()'), '面板 refresh 仍含宽限/计时逻辑');
  assert.ok(seg.includes('setTimeout') === false, '面板 refresh 不应有定时器');
});

ok('面板正文不加粗（font-weight 回归 normal，标题保持加粗与改径结果一致）', () => {
  const seg = pe.slice(pe.indexOf('var allLines=[]'), pe.indexOf('if(!hasContent)'));
  assert.ok(!seg.includes('font-weight:600'), '正文仍加粗');
  assert.ok(pe.includes('<b style="flex:1 1 auto;font-size:12.5px;color:#92400e">重排状态</b>'), '标题行缺失（应保持加粗）');
});

ok('v1052 警示文案前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});

ok('两条成功路径仍设回执并调 bump（无宽限记账）', () => {
  const n = (pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length;
  assert.strictEqual(n, 2, 'bump 应恰 2 处，实际 ' + n);
  assert.ok((pe.match(/ppRegenReceipt=\['✓ /g) || []).length === 2, '两条成功路径设回执缺失');
});

ok('sw.js VERSION = v1120-panel-static，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1120-panel-static';/.test(sw), 'sw.js VERSION 未抬到 v1120');
  assert.ok(sw.includes('[v1120-panel-static]'), 'sw.js 缺 v1120 沿革注释');
});

ok('index.html 26 处版本串抬到 1120 且无 1119 残留', () => {
  assert.strictEqual((html.match(/1120-panel-static/g) || []).length, 26,
    'index.html v1120 版本串应为 26 处');
  assert.ok(!html.includes('1119-panel-plain'), 'index.html 仍有 v1119 残留');
});

ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1120-panel-static'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1120-panel-static'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1120-panel-static'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1120-panel-static'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
