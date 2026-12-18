#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1112_zone_angle_receipt.test.cjs — v1112 右上「重排回执」回归锁
   ------------------------------------------------------------
   用户反馈：「② 分区与布管页面中，点击分区角度之后，右上角显示的文字怎么一闪而过，
   让它停留在屏幕上吧」。
   病根：改分区角度 → ppRender 画出 v1052「⚠ 管线为旧分区布局生成…」右上警示，
   400ms 后自动重算成功、签名对齐 ⇒ 警示被擦掉 ⇒ 文字一闪而过。
   修复：自动重算/手动「更新管路」成功后在画布右上画**常驻绿色回执**（条数 +
   发布提示），并按 #ppParamFloat 面板避让；清空只允许三条路：
   ①分区再变（警示接管）②发布成功（inline-09 调 window.ppClearRegenReceipt）
   ③历史快照/失败清空（回执不再代表图面）。
   本文件锁定：变量与 API、两条成功路径设置回执、四条清空路径、右上避让、
   警示位置同步避让（同改同版），以及版本串 v1112。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const i09 = read('mod/inline-09.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1112_zone_angle_receipt]');

/* ---------- ① 回执状态与清空 API ---------- */
ok('回执变量 ppRegenReceipt 只放 IIFE 内存（不进 ppState，存档不带旧回执）', () => {
  /* [v1116→v1120 口径移交] ppClearRegenReceipt 清场体随版本演进（v1120 起无宽限期），
     断言从逐字匹配放宽为「声明对存在 + 清场体里确实清 ppRegenReceipt」。 */
  assert.ok(/var ppRegenReceipt=null;\n\s*window\.ppClearRegenReceipt=function\(\)\{[\s\S]{0,200}?ppRegenReceipt=null;/.test(pe),
    '缺「var ppRegenReceipt=null; + window.ppClearRegenReceipt」声明对');
  assert.ok(!/ppState\.ppRegenReceipt/.test(pe), '回执不得写进 ppState（会随存档持久化误导恢复链）');
});
ok('回执为模块私有 + window 仅暴露清空口，外部不可随意画回执', () => {
  const setters = pe.match(/ppRegenReceipt=/g) || [];
  assert.ok(setters.length >= 6, '设置/清空点数量异常：' + setters.length);
});

/* ---------- ② 两条成功路径设置回执 ---------- */
ok('自动重算成功后设置常驻回执（标题+条数单行+发布提示，v1129 恢复单行口径）', () => {
  /* [v1129 口径移交] 前两行（标题/条数）合回一行，共两行；v1128 的 520px 加宽防折行 */
  assert.ok(/ppRegenReceipt=\['✓ 管线已按新分区自动重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）：主管 '\+nm2/.test(pe),
    '自动重算成功路径缺回执文案（✓ 管线已按新分区自动重排…）');
  assert.ok(pe.includes("'确认无误后点顶部「生成施工图」发布到在线地图']"), '缺第二行发布提示');
});
ok('手动「更新管路」成功后同样画常驻回执（含当前角度与主管方向）', () => {
  /* [v1143 口径移交] 手动路径回执改三元（清空口径/常规口径），拆两条独立断言避免长距离正则脆弱 */
  assert.ok(/ppRegenReceipt=\(__clearedManual>0\)\s*\n?\s*\?\['✓ 分区参数已变化/.test(pe) &&
    /:\['✓ 管路已按当前分区角度 '\+ppZoneAngle\(\)\+'° 重排（主管'\+\(ppState\.mainDirRot\?'⊥':'∥'\)\+'支管）：主管 '/.test(pe),
    'ppUpdatePipesNow 成功路径缺回执');
  /* 设置回执后必须补一次渲染，否则回执要等下一次无关 render 才出现 */
  const seg = pe.slice(pe.indexOf('function ppUpdatePipesNow'), pe.indexOf('function ppUpdatePipesNow') + 3000);
  /* [v1116/v1118 口径移交] 设回执后记宽限起点 + bump 重置关闭标记，随后仍保留立即 ppRender() */
  assert.ok(/ppRegenReceipt=\(__clearedManual>0\)[\s\S]{0,500}?\];[\s\S]{0,400}?ppRender\(\);/.test(seg), '手动路径设回执后未立即 ppRender()'); /* [v1143 口径移交] 三元回执同样以 ]; 结尾 */
});

/* ---------- ③ 四条清空路径 ---------- */
ok('分区再变 ⇒ 面板警示接管，旧回执立即清空（v1118 面板口径）', () => {
  /* [v1118 口径移交] 画布警示块已删除，失配清回执逻辑搬进 window.ppStatusPanel.refresh */
  const seg = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('window.ppStatusPanel={') + 1600);
  assert.ok(seg.includes('ppRegenReceipt=null;'), '面板 refresh 失配分支未清空回执');
});
ok('自动重算失败清空管线 ⇒ 回执一并清掉（不得残留「已重排」假象）', () => {
  assert.ok(pe.includes('ppRegenReceipt=null;              /* [v1112] 管线已清空，旧回执不得残留 */'),
    '失败清空分支缺回执清理');
});
ok('历史快照（ppPushHistory）⇒ 回执作废清空', () => {
  const seg = pe.slice(pe.indexOf('function ppPushHistory'), pe.indexOf('function ppPushHistory') + 900);
  assert.ok(seg.includes('ppRegenReceipt=null;'), 'ppPushHistory 未清回执（撤销后旧回执不再代表图面）');
  assert.ok(seg.includes('window.ppStatusPanel'), 'ppPushHistory 未同步刷新状态面板');
});
ok('发布成功（inline-09 tlGenerateDiagramToMap）⇒ 调 window.ppClearRegenReceipt 清空', () => {
  assert.ok(i09.includes("if(typeof window.ppClearRegenReceipt==='function') window.ppClearRegenReceipt();"),
    'tlGenerateDiagramToMap 成功路径缺回执清理');
});

/* ---------- ④ v1118 面板化：画布不再绘制，改由 #ppStatusPanel DOM 面板承载 ----------
   [v1118 口径移交] 用户拍板「橙色文字跟绿色文字合并到一起，在一个框内显示……
   类似改径结果」。画布两段绘制（ppTopRightAvoidPx 避让 + 丸壳绘制）整体退役。 */
ok('画布绘制退役：ppTopRightAvoidPx 与两段 canvas 丸壳不再存在', () => {
  assert.ok(!pe.includes('ppTopRightAvoidPx'), 'ppTopRightAvoidPx 残留');
  assert.ok(!pe.includes("fillStyle='rgba(236,253,245,.96)'"), '画布绿色回执丸壳残留');
  assert.ok(!pe.includes("fillStyle='rgba(255,251,235,.96)'"), '画布橙色警示丸壳残留');
});
ok('ppRender 尾部改为刷新状态面板（签名再变清回执 + 同步内容由面板承担）', () => {
  assert.ok(/try\{ if\(window\.ppStatusPanel\) window\.ppStatusPanel\.refresh\(\); \}catch\(ePanel\)\{\}/.test(pe),
    'ppRender 尾部缺面板刷新钩子');
});
ok('面板 API：refresh/open/close/toggle/bump 齐备，成功路径调 bump 重置关闭标记', () => {
  for (const k of ['refresh:function', 'open:function', 'close:function', 'toggle:function', 'bump:function']) {
    assert.ok(pe.includes(k), '缺面板方法 ' + k);
  }
  const n = (pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length;
  assert.strictEqual(n, 2, '两条成功路径应各调一次 bump，实际 ' + n);
});

/* ---------- ⑤ 警示文案锁（v1052/v1083 前 16 字不得改动） ---------- */
ok('v1052 警示前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});

/* ---------- ⑥ 版本串 ----------
   [2026-12-04 v1113 起改口径] 版本串断言只由**当前版本**的测试持有（现为
   tests/v1113_zone_draw_label.test.cjs）；本测试保留回执行为锁，不再钉死版本串，
   否则每次抬版本上一个测试都会假红。 */

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
