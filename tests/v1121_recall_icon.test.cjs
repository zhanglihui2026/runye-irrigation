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

console.log('[v1121_recall_icon]');

ok('改径结果图标 = result 柱状对比图（基线+三柱），clipboard 图形保留备用', () => {
  assert.match(icons, /result:\s*'<path d="M4\.5 20h15"\/><path d="M7\.5 20v-6\.5"\/><path d="M12 20V8"\/><path d="M16\.5 20v-9\.5"\/>'/,
    '缺 result 柱状对比图 SVG');
  assert.match(icons, /tlCalRecallBtn:'result'/, 'BY_ID 未指向 result');
  assert.match(icons, /clipboard:\s*'<rect[^>]+\/>/, 'clipboard 图形被误删（应保留备用）');
  /* 与「重排状态」status 图标、施工图 sheet 图标互不相同 */
  assert.match(icons, /ppStatusBtn:'status'/, '重排状态映射被误改');
  assert.match(icons, /ppGenerate:'sheet'/, '施工图映射被误改');
});

ok('sw.js VERSION = v1121-recall-icon，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1121-recall-icon';/.test(sw), 'sw.js VERSION 未抬到 v1121');
  assert.ok(sw.includes('[v1121-recall-icon]'), 'sw.js 缺 v1121 沿革注释');
});

ok('index.html 26 处版本串抬到 1121 且无 1120 残留', () => {
  assert.strictEqual((html.match(/1121-recall-icon/g) || []).length, 26,
    'index.html v1121 版本串应为 26 处');
  assert.ok(!html.includes('1120-panel-static'), 'index.html 仍有 v1120 残留');
});

ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1121-recall-icon'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1121-recall-icon'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1121-recall-icon'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1121-recall-icon'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
