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
ok('签名一致但处于宽限期 ⇒ 面板警示行与回执行并列（inGrace 判定，v1118 面板口径）', () => {
  /* [v1118 口径移交] 宽限判定搬进 window.ppStatusPanel.refresh：inGrace = 有回执 && 未超期；
     失配清回执也在 refresh 内（if(mismatched){ ppRegenReceipt=null; ... }）。 */
  assert.ok(/var inGrace=\(ppRegenReceipt&&ppRegenDoneAt!=null&&\(performance\.now\(\)-ppRegenDoneAt\)<PP_STALE_GRACE_MS\);/.test(pe),
    '宽限期判定（inGrace）缺失');
  /* 失配必须落在面板 refresh 的回执清空（不能只算不画——实测曾因此整轮空白） */
  assert.ok(/var mismatched=!!\(hasPipes&&gen&&cur&&cur!==gen\);\s*if\(mismatched\)\{\s*ppRegenReceipt=null; ppRegenDoneAt=null;/.test(pe),
    '面板 refresh 缺失配清回执分流');
});
ok('宽限期警示与回执同框并列（统一平铺，不再互相覆盖）', () => {
  /* 警示行与回执行在同一个 refresh 里先后产出（warn 行 + 回执行，[v1119] 统一平铺） */
  const seg = pe.slice(pe.indexOf('var warn=(mismatched||inGrace)'), pe.indexOf('if(body&&body.innerHTML!==h)'));
  assert.ok(seg.includes('allLines'), '宽限期警示与回执未走同一平铺列表');
  assert.ok(!seg.includes('background:#fffbeb') && !seg.includes('background:#ecfdf5'), '嵌套色底块残留');
});
ok('宽限期满由定时器刷新面板（ppScheduleGraceRender → ppStatusPanel.refresh）', () => {
  const seg = pe.slice(pe.indexOf('function ppScheduleGraceRender(){'), pe.indexOf('function ppScheduleGraceRender(){') + 400);
  assert.ok(seg.includes('window.ppStatusPanel') && seg.includes('PP_STALE_GRACE_MS+150'), '期满定时未指向面板刷新');
});
ok('两条成功路径都记宽限起点并安排定时重绘', () => {
  const n = (pe.match(/ppRegenDoneAt=performance\.now\(\); ppScheduleGraceRender\(\);/g) || []).length;
  assert.strictEqual(n, 2, '自动链与手动路径应各记一次，实际 ' + n);
});
ok('发布成功清回执时同步清宽限期与定时器并刷新面板（避免发布后警示重现）', () => {
  assert.ok(/window\.ppClearRegenReceipt=function\(\)\{[\s\S]{0,300}?ppRegenReceipt=null; ppRegenDoneAt=null;[\s\S]{0,300}?ppStatusPanel\) window\.ppStatusPanel\.refresh\(\);/.test(pe),
    'ppClearRegenReceipt 未清宽限期或未刷新面板');
});
ok('v1052 警示文案前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});
ok('sw.js / index.html / bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串由 v1117 测试持有（口径移交）', () => {
  /* 行为锁：版本串本身不再在此断言（v1117 起由 tests/v1117_no_axis_hint.test.cjs 持有） */
  assert.ok(true);
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
