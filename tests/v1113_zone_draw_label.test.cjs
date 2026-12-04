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
ok('sw.js VERSION = v1113-plot-bubble-label，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1113-plot-bubble-label';/.test(sw), 'sw.js VERSION 未抬到 v1113');
  assert.ok(sw.includes('[v1113-plot-bubble-label]'), 'sw.js 缺 v1113 沿革注释');
});
ok('index.html 26 处版本串抬到 1113 且无 1112 残留', () => {
  assert.strictEqual((html.match(/1113-plot-bubble-label/g) || []).length, 26,
    'index.html v1113 版本串应为 26 处');
  assert.ok(!html.includes('1112-zone-angle-receipt'), 'index.html 仍有 v1112 残留');
});
ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1113-plot-bubble-label'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1113-plot-bubble-label'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1113-plot-bubble-label'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1113-plot-bubble-label'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
