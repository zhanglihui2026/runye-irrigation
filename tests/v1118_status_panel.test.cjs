#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1118_status_panel.test.cjs — [v1279 口径移交] 退役防回潮锁
   ------------------------------------------------------------
   演进史：v1118 用户拍板把 v1052 橙色警示 + v1112 绿色回执从画布合并进
   同一个 DOM 面板 #ppStatusPanel（工具栏 #ppStatusBtn 开关）。
   [v1279 2026-12-21 用户指令] 「现在的逻辑不一样了，因此重排状态这个卡片
   没什么意义了，取消吧，工具栏的按钮一并取消吧」——面板与按钮整体退役：
   window.ppStatusPanel 删除、refresh/bump 调用点摘除、RyIcons 映射摘除。
   本文件从「面板必须存在」改锁「面板必须退役」（防回潮）；签名比对与
   异代清空由 ppRender 尾部 v1054 自动重算段承担（数据唯一性语义不回退，
   见 tests/v1052_restore_cut_sig.test.cjs）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const icons = read('mod/ry-icons.js');
const html = read('index.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1118_status_panel]（v1279 口径移交：退役防回潮锁）');

ok('面板 API 已整体退役：window.ppStatusPanel / ppStatusDismissed / data-ppsp-* 不得回潮', () => {
  assert.ok(pe.indexOf('window.ppStatusPanel={') === -1, '面板对象定义必须已删除');
  assert.ok(!/var ppStatusDismissed/.test(pe), 'ppStatusDismissed 关闭标记残留');
  assert.ok(!pe.includes("b.id='ppStatusPanel'"), '面板 DOM 创建代码残留');
  assert.ok(!pe.includes('data-ppsp-close'), '面板 ✕ 关闭按钮残留');
});

ok('面板调用点清干净：ppRender 尾部 / ppPushHistory / ppClearRegenReceipt / 成功路径 bump', () => {
  assert.ok(!/if\(window\.ppStatusPanel\)/.test(pe), '面板 refresh/bump 调用钩子残留（注释提及不算）');
  const n = (pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length;
  assert.strictEqual(n, 0, '成功路径 bump 调用必须清零');
});

ok('工具栏按钮 #ppStatusBtn 已删（index.html），RyIcons BY_ID 映射同步摘除', () => {
  assert.ok(!/id="ppStatusBtn"/.test(html), 'index.html 不得再挂 #ppStatusBtn 按钮');
  assert.ok(!icons.includes("ppStatusBtn:'status'"), 'RyIcons BY_ID 不得再登记 ppStatusBtn');
});

ok('画布两段绘制退役不回退：无 ppTopRightAvoidPx、无 canvas 丸壳（v1118 既有口径保留）', () => {
  assert.ok(!pe.includes('ppTopRightAvoidPx'), 'ppTopRightAvoidPx 残留');
  assert.ok(!pe.includes("fillStyle='rgba(236,253,245,.96)'") && !pe.includes("fillStyle='rgba(255,251,235,.96)'"), 'canvas 丸壳残留');
});

ok('数据唯一性语义不回退：签名比对与异代清空仍由 ppRender 尾部自动重算段承担', () => {
  assert.ok(pe.includes('ppCurrentCutSignature()'), '签名现算出口必须在位');
  assert.ok(pe.includes('ppRegenReceipt=null;'), '失败清空分支仍须清回执');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
