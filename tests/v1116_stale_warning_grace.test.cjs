#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1116_stale_warning_grace.test.cjs — v1116 橙色警示宽限显示
   ------------------------------------------------------------
   [v1120 2026-12-05 用户拍板] 宽限显示机制整体退役：
   「一直保持这个状态呀，不要过一会自己就切换成另外一个状态了……
   逻辑上会有冲突吗？」——警示行（旧布局，请重排）与回执行（已重排）
   同时常驻自相矛盾，6 秒宽限+期满自动切换改为「面板内容只由当前状态
   决定、永不自动切换」。行为锁移交 tests/v1120_panel_static.test.cjs。
   本文件保留为退役标记 + 退役锁。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1116_stale_warning_grace]');

ok('宽限显示机制已退役（PP_STALE_GRACE_MS/ppRegenDoneAt/ppGraceTimer/ppScheduleGraceRender/inGrace 不复存在）', () => {
  assert.ok(!pe.includes('PP_STALE_GRACE_MS'), 'PP_STALE_GRACE_MS 残留');
  assert.ok(!pe.includes('ppRegenDoneAt'), 'ppRegenDoneAt 残留');
  assert.ok(!pe.includes('ppGraceTimer'), 'ppGraceTimer 残留');
  assert.ok(!pe.includes('ppScheduleGraceRender'), 'ppScheduleGraceRender 残留');
  assert.ok(!pe.includes('inGrace'), 'inGrace 判定残留');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
