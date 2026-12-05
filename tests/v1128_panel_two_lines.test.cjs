#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1128_panel_two_lines.test.cjs — v1128 重排状态面板两行显示+加宽 结构回归锁
   ------------------------------------------------------------
   用户要求：「这个面板显示的文字改下，两行显示，现在这个面板加宽一些，
   这样就可以把文字两行都显示出来了」。
   ① 两条成功路径的回执由「标题+条数挤一行」拆为 标题行 / 条数行 / 提示行 三行
     （条数行独立，不再硬折行出「阀门\n8」孤字）；
   ② #ppStatusPanel 面板宽度 min(430px → min(520px。
   版本串断言自 v1126 起停写（并发山地会话共用工作区版本串），本文件只锁结构。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1128_panel_two_lines]');

ok('自动路径回执拆行：标题行 / 条数行 / 提示行 三行', () => {
  assert.ok(/ppRegenReceipt=\['✓ 管线已按新分区自动重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）',\s*'主管 '\+nm2/.test(pe),
    '自动路径回执未拆行（标题行后应直接换条数行）');
  assert.ok(pe.includes("'主管 '+nm2+' / 支管 '+nb2+' / 三级 '+ns2+' / 阀门 '+nv2,"), '自动路径条数行缺失');
});

ok('手动路径回执拆行：同款三行', () => {
  assert.ok(/ppRegenReceipt=\['✓ 管路已按当前分区角度 '\+ppZoneAngle\(\)\+'° 重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）',\s*'主管 '\+nm/.test(pe),
    '手动路径回执未拆行');
  assert.ok(pe.includes("'主管 '+nm+' / 支管 '+nb+' / 三级 '+ns+' / 阀门 '+nv,"), '手动路径条数行缺失');
});

ok('旧拼接格式（：主管 … 挤一行）不再出现在回执赋值里（toast 串不受影响）', () => {
  assert.ok(!/ppRegenReceipt=\[[^\]]*支管）：主管/.test(pe), '回执赋值里残留旧拼接');
});

ok('#ppStatusPanel 面板加宽：430px → 520px', () => {
  assert.ok(pe.includes("width:min(520px,calc(100vw - 32px))"), '面板宽度未加宽到 520px');
  assert.ok(!pe.includes("width:min(430px,calc(100vw - 32px))"), '旧 430px 宽度残留');
});

ok('警示行前缀与清空逻辑不受影响（v1052/v1118 口径）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级 — 请点「更新管路」重排（再点「生成施工图」发布到地图）'"),
    '警示文案被动过（前 16 字是 v1052 锁）');
  const seg = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('window.ppStatusPanel={') + 1600);
  assert.ok(seg.includes('ppRegenReceipt=null;'), '失配清回执逻辑丢失');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
