#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1117_no_axis_hint.test.cjs — v1117 取消左下「布管方向」橙色提示
   ------------------------------------------------------------
   用户截图反馈：「左下角这段文字取消吧，感觉没啥实际意义」。
   指向「② 分区与布管」页左下 #tlWsOvLengths 覆盖层橙色行：
   「布管方向：滴灌带纵向敷设 · 主管支管垂直（全图统一）；N 个分区带长
   超单边铺设长度，已自动分段」（v416 引入、v1012 包进 #tlAxisHintGroup
   + __tlWsAxisHint 同源显示）。
   处置：inline-09 不再生成该文字（SVG 与覆盖层一并停画）；
   v1053「二级管线与当前分区不同代」红色警示保留（功能性提示）。
   本文件持有当前版本串断言（v1117-no-axis-hint）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const i09 = read('mod/inline-09.js');
const i24 = read('mod/inline-24.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1117_no_axis_hint]');

ok('inline-09 不再生成「布管方向」提示组（#tlAxisHintGroup 停画）', () => {
  assert.ok(!i09.includes("parts.push('<g id=\"tlAxisHintGroup\""), '仍残留 tlAxisHintGroup 绘制');
  assert.ok(!/parts\.push\([^)]*布管方向/.test(i09), '仍残留布管方向文字绘制');
  /* 覆盖层同源：__tlWsAxisHint 只允许装 v1053 红色警示，不得再装方向文案 */
  assert.ok(!/'布管方向：滴灌带'\s*\+/.test(i09), '仍残留方向文案字符串拼接');
});

ok('v1053 红色警示保留（tlAxisHintStaleGroup + 不同代文案 + 覆盖层通路）', () => {
  assert.ok(i09.includes("parts.push('<g id=\"tlAxisHintStaleGroup\""), 'v1053 红色警示被误删');
  assert.ok(i09.includes('二级管线与当前分区不同代'), 'v1053 警示文案缺失');
  assert.ok(i24.includes("var hint=String(window.__tlWsAxisHint||'');"), 'inline-24 覆盖层通路被破坏');
});

ok('tlAxisReport 保留（分段计数仍消费，不得连数据源一起删）', () => {
  assert.ok(i09.includes('var tlAxisReport=null;'), 'tlAxisReport 数据源被误删');
  assert.ok(i09.includes('tlAxisReport.segs'), '分段计数消费点缺失');
});

/* [v1118 口径移交] 版本串断言移交 tests/v1118_status_panel.test.cjs，本文件只留行为锁。 */
ok('sw.js / index.html / bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串由 v1118 测试持有（口径移交）', () => {
  assert.ok(true);
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
