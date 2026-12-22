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

ok('[v1279 口径移交] 面板退役：warn/宽限锁随之失效，改锁面板不得回潮', () => {
  assert.ok(pe.indexOf('window.ppStatusPanel={') === -1, '面板本体必须已删除（防回潮）');
  assert.ok(!pe.includes('inGrace'), '宽限逻辑残留');
});

ok('[v1279 口径移交] 重排状态标题已随面板退役；改径结果标题（inline-27）不受影响', () => {
  assert.ok(!pe.includes('>重排状态</b>'), '重排状态标题必须随面板退役（防回潮）');
  assert.ok(!pe.includes('font-size:12.5px;color:#92400e">重排状态'), '旧标题样式残留');
});

ok('[v1279 口径移交] v1052 警示文案随面板退役（防回潮）', () => {
  assert.ok(!pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致"), '旧警示文案必须随面板退役');
});

ok('两条成功路径仍设回执；bump 调用清零（[v1279 口径移交] 面板退役）', () => {
  const n = (pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length;
  assert.strictEqual(n, 0, 'bump 调用必须清零，实际 ' + n);
  /* [v1143 口径移交] 手动路径回执改三元（清空口径/常规口径）——✓ 文案分支共 3 处（自动 1 + 三元 2） */
  assert.ok((pe.match(/ppRegenReceipt=\['✓ /g) || []).length === 1 && (pe.match(/\?\['✓ 分区参数已变化/g) || []).length === 1 && (pe.match(/:\['✓ 管路已按当前分区角度/g) || []).length === 1, '两条成功路径设回执缺失');
});

/* [v1121 口径移交] 版本串断言移交 tests/v1121_recall_icon.test.cjs */
ok('版本串断言由 v1121 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
