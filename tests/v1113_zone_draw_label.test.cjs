#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1113_zone_draw_label.test.cjs — v1113 地图气泡按钮更名回归锁
   ------------------------------------------------------------
   用户截图箭头指向地图气泡里「回传地块绘制」按钮，要求改为「分区与管路绘制」。
   落点：runye-map-enhance.js popupHtml 的 #rymSendDesign 按钮（唯一用户可见处）。
   注意：mod/online-map.js 里 `// 回传地块绘制` 是 plot_merge.smoke / plot_transfer
   两个测试的 indexOf 注释锚点，**不得改动**；本文件同时锁住这一点。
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

ok('气泡按钮 #rymSendDesign 文案 = 分区与管路绘制', () => {
  assert.ok(/id="rymSendDesign"[^>]*>分区与管路绘制<\/button>/.test(enhance), '气泡按钮未更名');
  assert.ok(!/>回传地块绘制<\/button>/.test(enhance), 'runye-map-enhance.js 仍残留旧按钮文案');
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
