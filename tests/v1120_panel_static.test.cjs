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
const html = read('index.html');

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
  /* [v1123 口径移交] 标题样式与灌溉参数面板统一（12px/#334155/不加粗） */
  assert.ok(pe.includes('<b style="flex:1 1 auto;font-size:12px;color:#334155;font-weight:400">重排状态</b>'), '标题行缺失');
});

ok('v1052 警示文案前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});

ok('两条成功路径仍设回执并调 bump（无宽限记账）', () => {
  const n = (pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length;
  assert.strictEqual(n, 2, 'bump 应恰 2 处，实际 ' + n);
  /* [v1143 口径移交] 手动路径回执改三元（清空口径/常规口径）——✓ 文案分支共 3 处（自动 1 + 三元 2） */
  assert.ok((pe.match(/ppRegenReceipt=\['✓ /g) || []).length === 1 && (pe.match(/\?\['✓ 分区参数已变化/g) || []).length === 1 && (pe.match(/:\['✓ 管路已按当前分区角度/g) || []).length === 1, '两条成功路径设回执缺失');
});

/* [v1121 口径移交] 版本串断言移交 tests/v1121_recall_icon.test.cjs */
ok('版本串断言由 v1121 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
