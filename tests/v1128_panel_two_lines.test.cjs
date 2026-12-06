#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1128_panel_two_lines.test.cjs — 重排状态面板回执结构锁（v1129 口径）
   ------------------------------------------------------------
   演进史：v1128 用户要求「面板文字两行显示、面板加宽」→ 拆成三行；
   v1129 用户反馈「不是去掉第三行提示，是把前面两行改为一行」→ 最终口径：
   回执共两行 =「标题+条数」单行（'支管）：主管 …' 拼接）+「发布提示」行；
   面板宽度 min(430px → min(520px，保证第一行不再硬折行出「阀门\n8」孤字。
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

ok('自动路径回执两行：第一行=标题+条数单行，第二行=发布提示', () => {
  /* [v1129] 恢复「支管）：主管 …」单行拼接，数组两项 */
  assert.ok(/ppRegenReceipt=\['✓ 管线已按新分区自动重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）：主管 '\+nm2[\s\S]*?'确认无误后点顶部「生成施工图」发布到在线地图'\];/.test(pe),
    '自动路径回执应为两行（标题+条数单行 + 发布提示）');
});

ok('手动路径回执两行：同款', () => {
  /* [v1143 口径移交] 手动路径回执改三元（__clearedManual>0 清空口径 / : 常规口径），常规分支仍是同款两行 */
  assert.ok(/ppRegenReceipt=\(__clearedManual>0\)[\s\S]{0,500}?:\['✓ 管路已按当前分区角度 '\+ppZoneAngle\(\)\+'° 重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）：主管 '\+nm[\s\S]*?'确认无误后点顶部「生成施工图」同步到在线地图'\];/.test(pe),
    '手动路径回执应为两行');
});

ok('v1128 的三行拆分格式不再残留（条数不能独占一项）', () => {
  assert.ok(!/ppRegenReceipt=\['✓ 管线已按新分区自动重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）',\s*'主管 '/.test(pe),
    '自动路径仍是三行拆分（标题/条数各自一项）');
  assert.ok(!/ppRegenReceipt=\['✓ 管路已按当前分区角度 '\+ppZoneAngle\(\)\+'° 重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）',\s*'主管 '/.test(pe),
    '手动路径仍是三行拆分');
});

ok('#ppStatusPanel 面板加宽：430px → 520px（长行不折行的前提）', () => {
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
