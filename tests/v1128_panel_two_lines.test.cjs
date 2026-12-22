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

ok('[v1279 口径移交] #ppStatusPanel 已退役：面板宽度锁失效，改锁面板串不得回潮', () => {
  assert.ok(!pe.includes("width:min(520px,calc(100vw - 32px))"), '面板样式串必须随面板退役（防回潮）');
});

ok('[v1279 口径移交] 警示行与失配清回执逻辑随面板退役；回执数据链路保留', () => {
  assert.ok(!pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"),
    '警示文案必须随面板退役（防回潮）');
  assert.ok(pe.indexOf('window.ppStatusPanel={') === -1, '面板本体必须已删除');
  /* 回执写入链路（自动/手动成功路径 + 三条清空路径）不受本版影响 */
  assert.ok((pe.match(/ppRegenReceipt=/g) || []).length >= 5, '回执赋值/清空点数量异常');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
