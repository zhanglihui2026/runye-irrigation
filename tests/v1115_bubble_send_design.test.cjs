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

console.log('[v1115_bubble_send_design]');

ok('气泡按钮文案 = 回传设计工具（历史文案不残留）', () => {
  assert.ok(/id="rymSendDesign"[^>]*>回传设计工具<\/button>/.test(enhance), '气泡按钮未改为「回传设计工具」');
  assert.ok(!/>回传地块绘制<\/button>/.test(enhance) && !/>分区与管路绘制<\/button>/.test(enhance),
    'runye-map-enhance.js 仍残留历史文案');
});
ok('按钮 id 与绑定链不变（只改文案不改功能）', () => {
  assert.ok(enhance.includes('onSendDesign'), 'onSendDesign 回调链缺失');
});
ok('sw.js VERSION = v1115-bubble-send-design-label，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1115-bubble-send-design-label';/.test(sw), 'sw.js VERSION 未抬到 v1115');
  assert.ok(sw.includes('[v1115-bubble-send-design-label]'), 'sw.js 缺 v1115 沿革注释');
});
ok('index.html 26 处版本串抬到 1115 且无 1114 残留', () => {
  assert.strictEqual((html.match(/1115-bubble-send-design-label/g) || []).length, 26,
    'index.html v1115 版本串应为 26 处');
  assert.ok(!html.includes('1114-main-dir-rotate'), 'index.html 仍有 v1114 残留');
});
ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1115-bubble-send-design-label'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1115-bubble-send-design-label'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1115-bubble-send-design-label'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1115-bubble-send-design-label'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
