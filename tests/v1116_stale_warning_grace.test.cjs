#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1116_stale_warning_grace.test.cjs — v1116 橙色警示宽限显示回归锁
   ------------------------------------------------------------
   用户反馈：「先转分区角度之后，有一段橙色文字一闪而过，那个要显示出来」。
   橙色文字 = v1052 右上警示原文。v1112 绿色回执虽常驻但替换太快。
   实现：重算成功后 6 秒宽限期（PP_STALE_GRACE_MS/ppRegenDoneAt/ppScheduleGraceRender）
   内继续画警示原文，期满定时换绿色回执；发布/分区再变正常清场。
   本文件持有当前版本串断言（v1116-stale-warning-grace）。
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

/* [v1117 口径移交] 版本串断言已移交 tests/v1117_no_axis_hint.test.cjs，
   本文件只保留行为锁。 */
console.log('[v1116_stale_warning_grace]');

ok('宽限期常量与状态：PP_STALE_GRACE_MS=6000 / ppRegenDoneAt / ppScheduleGraceRender', () => {
  assert.ok(pe.includes('var PP_STALE_GRACE_MS=6000, ppRegenDoneAt=null, ppGraceTimer=null;'), '宽限期声明缺失');
  assert.ok(pe.includes('function ppScheduleGraceRender(){'), '缺定时重排函数');
});
ok('签名一致但处于宽限期 ⇒ 继续画橙色警示原文（ppStaleGraceShow=true）', () => {
  /* 宽限判定：inGrace = 签名一致 && 有回执 && 未超 PP_STALE_GRACE_MS */
  assert.ok(/var inGrace=\(!mismatched&&ppRegenReceipt&&ppRegenDoneAt!=null&&\(performance\.now\(\)-ppRegenDoneAt\)<PP_STALE_GRACE_MS\);/.test(pe),
    '宽限期判定（inGrace）缺失');
  /* 宽限期内必须落到警示绘制（不能只设标记就 return——实测曾因此整轮空白） */
  assert.ok(/if\(!mismatched\)\{\s*ppStaleGraceShow=true;[\s\S]{0,120}?else\{[\s\S]{0,160}?ppRegenReceipt=null;/.test(pe),
    '宽限/失配分流缺失（上方正则已同时锁定：清回执只发生在 else 失配分支）');
});
ok('宽限期内绿色回执让位（期满由定时重绘接管）', () => {
  assert.ok(pe.includes('if(!ppRegenReceipt||ppStaleGraceShow)return;'), '回执块未让位');
});
ok('两条成功路径都记宽限起点并安排定时重绘', () => {
  const n = (pe.match(/ppRegenDoneAt=performance\.now\(\); ppScheduleGraceRender\(\);/g) || []).length;
  assert.strictEqual(n, 2, '自动链与手动路径应各记一次，实际 ' + n);
});
ok('发布成功清回执时同步清宽限期与定时器（避免发布后警示重现）', () => {
  assert.ok(pe.includes('window.ppClearRegenReceipt=function(){ ppRegenReceipt=null; ppRegenDoneAt=null; if(ppGraceTimer){clearTimeout(ppGraceTimer);ppGraceTimer=null;} };'),
    'ppClearRegenReceipt 未清宽限期');
});
ok('v1052 警示文案前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});
ok('sw.js / index.html / bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串由 v1117 测试持有（口径移交）', () => {
  /* 行为锁：版本串本身不再在此断言（v1117 起由 tests/v1117_no_axis_hint.test.cjs 持有） */
  assert.ok(true);
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
