#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1115_bubble_send_design.test.cjs — v1115 气泡按钮「回传设计工具」回归锁
   ------------------------------------------------------------
   用户截图箭头指向地图气泡绿色按钮（v1113 改为「分区与管路绘制」），再次要求
   改为「回传设计工具」。落点仍只有 runye-map-enhance.js #rymSendDesign 一处
   用户可见文案，id/绑定链不变；mod/online-map.js 注释锚点保持原样。
   本文件持有当前版本串断言（v1115-bubble-send-design-label）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const enhance = read('runye-map-enhance.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1115_bubble_send_design]');

ok('气泡按钮文案 = 回传设计工具（历史文案不残留）', () => {
  assert.ok(/id="rymSendDesign"[^>]*>回传设计工具<\/button>/.test(enhance), '气泡按钮未改为「回传设计工具」');
  assert.ok(!/>回传地块绘制<\/button>/.test(enhance) && !/>分区与管路绘制<\/button>/.test(enhance),
    'runye-map-enhance.js 仍残留历史文案');
});
ok('按钮 id 与绑定链不变（只改文案不改功能）', () => {
  assert.ok(enhance.includes('onSendDesign'), 'onSendDesign 回调链缺失');
});
/* ---------- 版本串 ----------
   [2026-12-05 v1116 起改口径] 版本串断言只由**当前版本**的测试持有（现为
   tests/v1116_stale_warning_grace.test.cjs）；本测试只锁按钮文案与绑定链。 */

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
