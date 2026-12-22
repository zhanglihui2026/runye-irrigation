#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1121_recall_icon.test.cjs — v1121「改径结果」换图标回归锁 + 版本串
   ------------------------------------------------------------
   用户要求：「顶部工具栏 改径结果 换个图标」。
   #tlCalRecallBtn 由 clipboard（v1111 剪贴板）换为 result（柱状对比图：
   基线 + 三根柱，语义 = 改径面板的每段口径/长度/损失前后对比 ↑↓）。
   clipboard 图形保留在 ICONS 备用。
   本文件持有当前版本串断言（v1121-recall-icon）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const icons = read('mod/ry-icons.js');
const html = read('index.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1121_recall_icon]');

ok('改径结果图标 = result 柱状对比图（基线+三柱），clipboard 图形保留备用', () => {
  assert.match(icons, /result:\s*'<path d="M4\.5 20h15"\/><path d="M7\.5 20v-6\.5"\/><path d="M12 20V8"\/><path d="M16\.5 20v-9\.5"\/>'/,
    '缺 result 柱状对比图 SVG');
  assert.match(icons, /tlCalRecallBtn:'result'/, 'BY_ID 未指向 result');
  assert.match(icons, /clipboard:\s*'<rect[^>]+\/>/, 'clipboard 图形被误删（应保留备用）');
  /* 与施工图 sheet 图标互不相同；[v1279 口径移交] 重排状态卡片退役，
     ppStatusBtn 映射已摘除，改锁防回潮；status 图标本体保留在 ICONS 备用 */
  assert.ok(!icons.includes("ppStatusBtn:'status'"), '重排状态映射必须已退役（防回潮）');
  assert.match(icons, /ppGenerate:'sheet'/, '施工图映射被误改');
});

/* [v1123 口径移交] 版本串断言移交 tests/v1123_float_title.test.cjs */
ok('版本串断言由 v1123 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
