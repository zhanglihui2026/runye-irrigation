#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1113_zone_draw_label.test.cjs — 地图气泡「回传」按钮文案回归锁
   ------------------------------------------------------------
   v1113：「回传地块绘制」→「分区与管路绘制」；v1115 又按用户要求改为
   「回传设计工具」。本文件只锁「按钮文案与 runye-map-enhance.js 同步、
   功能绑定链不变、注释锚点不动」；版本串由当前版本测试持有。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const enhance = read('runye-map-enhance.js');
const mapjs = read('mod/online-map.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1113_zone_draw_label]');

ok('气泡按钮 #rymSendDesign 文案与 runye-map-enhance.js 同步（当前应为「回传设计工具」，v1115 口径）', () => {
  assert.ok(/id="rymSendDesign"[^>]*>回传设计工具<\/button>/.test(enhance), '气泡按钮文案不是「回传设计工具」');
  assert.ok(!/>回传地块绘制<\/button>/.test(enhance) && !/>分区与管路绘制<\/button>/.test(enhance),
    'runye-map-enhance.js 仍残留历史文案');
});
ok('按钮 id 与绑定链不变（只改文案不改功能）', () => {
  assert.ok(enhance.includes('onSendDesign'), 'onSendDesign 回调链缺失');
});
ok('mod/online-map.js 注释锚点「// 回传地块绘制」保持原样（历史测试 indexOf 依赖）', () => {
  assert.ok(mapjs.includes('// 回传地块绘制'), '注释锚点被改动会打断 plot_merge.smoke / plot_transfer 测试');
});
/* ---------- 版本串 ----------
   [2026-12-04 v1114 起改口径] 版本串断言只由**当前版本**的测试持有（现为
   tests/v1114_main_dir_rotate.test.cjs）；本测试只锁更名行为与注释锚点。 */

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
