#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1112_zone_angle_receipt.test.cjs — v1112 右上「重排回执」回归锁
   ------------------------------------------------------------
   用户反馈：「分区与管路页面中，点击分区角度之后，右上角显示的文字怎么一闪而过，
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

console.log('[v1112_zone_angle_receipt]');

/* ---------- ① 回执状态与清空 API ---------- */
ok('回执变量 ppRegenReceipt 只放 IIFE 内存（不进 ppState，存档不带旧回执）', () => {
  assert.ok(/var ppRegenReceipt=null;\n\s*window\.ppClearRegenReceipt=function\(\)\{ ppRegenReceipt=null; \};/.test(pe),
    '缺「var ppRegenReceipt=null; + window.ppClearRegenReceipt」声明对');
  assert.ok(!/ppState\.ppRegenReceipt/.test(pe), '回执不得写进 ppState（会随存档持久化误导恢复链）');
});
ok('回执为模块私有 + window 仅暴露清空口，外部不可随意画回执', () => {
  const setters = pe.match(/ppRegenReceipt=/g) || [];
  assert.ok(setters.length >= 6, '设置/清空点数量异常：' + setters.length);
});

/* ---------- ② 两条成功路径设置回执 ---------- */
ok('自动重算成功后设置常驻回执（主管/支管/三级/阀门条数 + 发布提示）', () => {
  assert.ok(/ppRegenReceipt=\['✓ 管线已按新分区自动重排：主管 '\+nm2\+' \/ 支管 '\+nb2\+' \/ 三级 '\+ns2\+' \/ 阀门 '\+nv2,/.test(pe),
    '自动重算成功路径缺回执文案（✓ 管线已按新分区自动重排…）');
  assert.ok(pe.includes("'确认无误后点顶部「生成施工图」发布到在线地图']"), '缺第二行发布提示');
});
ok('手动「更新管路」成功后同样画常驻回执（含当前角度）', () => {
  assert.ok(/ppRegenReceipt=\['✓ 管路已按当前分区角度 '\+ppZoneAngle\(\)\+'° 重排：主管 '/.test(pe),
    'ppUpdatePipesNow 成功路径缺回执');
  /* 设置回执后必须补一次渲染，否则回执要等下一次无关 render 才出现 */
  const seg = pe.slice(pe.indexOf('function ppUpdatePipesNow'), pe.indexOf('function ppUpdatePipesNow') + 3000);
  assert.ok(/ppRegenReceipt=\[[\s\S]*?\];\s*ppRender\(\);/.test(seg), '手动路径设回执后未立即 ppRender()');
});

/* ---------- ③ 四条清空路径 ---------- */
ok('分区再变 ⇒ 警示接管，旧回执立即清空', () => {
  const seg = pe.slice(pe.indexOf('v1052 2026-11-13 数据唯一性'), pe.indexOf('v1112] 重排回执（右上常驻）'));
  assert.ok(seg.includes('ppRegenReceipt=null;'), 'v1052 警示分支未清空回执');
});
ok('自动重算失败清空管线 ⇒ 回执一并清掉（不得残留「已重排」假象）', () => {
  assert.ok(pe.includes('ppRegenReceipt=null;              /* [v1112] 管线已清空，旧回执不得残留 */'),
    '失败清空分支缺回执清理');
});
ok('历史快照（ppPushHistory）⇒ 回执作废清空', () => {
  const seg = pe.slice(pe.indexOf('function ppPushHistory'), pe.indexOf('function ppPushHistory') + 900);
  assert.ok(seg.includes('ppRegenReceipt=null;'), 'ppPushHistory 未清回执（撤销后旧回执不再代表图面）');
});
ok('发布成功（inline-09 tlGenerateDiagramToMap）⇒ 调 window.ppClearRegenReceipt 清空', () => {
  assert.ok(i09.includes("if(typeof window.ppClearRegenReceipt==='function') window.ppClearRegenReceipt();"),
    'tlGenerateDiagramToMap 成功路径缺回执清理');
});

/* ---------- ④ 画布右上绘制与面板避让 ---------- */
ok('右上避让函数 ppTopRightAvoidPx：按 #ppParamFloat 实际矩形计算，面板不在场时为 0', () => {
  assert.ok(/function ppTopRightAvoidPx\(\)\{/.test(pe), '缺 ppTopRightAvoidPx 定义');
  assert.ok(pe.includes("document.getElementById('ppParamFloat')"), '避让未读取参数面板');
  assert.ok(pe.includes('(ppCanvas.width/cr.width)'), '未按 canvas 缓冲/CSS 宽度比折算内部坐标');
});
ok('v1052 警示与 v1112 回执同用避让（右上文字不得被参数面板盖住右半截）', () => {
  const uses = pe.match(/ppCanvas\.width-w-14-ppTopRightAvoidPx\(\)/g) || [];
  assert.strictEqual(uses.length, 2, '避让应恰好用于警示+回执两处，实际 ' + uses.length);
});
ok('回执绘制块：绿色丸壳 + 逐行文字，且位于警示块之后（警示优先）', () => {
  assert.ok(/ppCtx\.fillStyle='rgba\(236,253,245,\.96\)';/.test(pe), '缺回执绿底');
  assert.ok(pe.indexOf("fillStyle='rgba(255,251,235,.96)'") < pe.indexOf("fillStyle='rgba(236,253,245,.96)'"),
    '回执绘制块应在 v1052 警示块之后');
});

/* ---------- ⑤ 警示文案锁（v1052/v1083 前 16 字不得改动） ---------- */
ok('v1052 警示前缀保持不变（历史测试锁依赖）', () => {
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});

/* ---------- ⑥ 版本串 ---------- */
ok('sw.js VERSION = v1112-zone-angle-receipt，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1112-zone-angle-receipt';/.test(sw), 'sw.js VERSION 未抬到 v1112');
  assert.ok(sw.includes('[v1112-zone-angle-receipt]'), 'sw.js 缺 v1112 沿革注释');
});
ok('index.html 26 处版本串全部抬到 1112，且无 1111 残留', () => {
  const n1112 = (html.match(/1112-zone-angle-receipt/g) || []).length;
  const n1111 = (html.match(/1111-toolbar-icons/g) || []).length;
  assert.strictEqual(n1112, 26, 'index.html v1112 版本串应为 26 处，实际 ' + n1112);
  assert.strictEqual(n1111, 0, 'index.html 仍有 ' + n1111 + ' 处 v1111 残留');
});
ok('bootstrap / terrain / 管路接驳拼装 / 滴灌带查询器 版本串同步', () => {
  assert.ok(bootstrap.includes('1112-zone-angle-receipt'), 'core/bootstrap.js 未同步');
  assert.ok(terrain.includes('1112-zone-angle-receipt'), 'terrain/index.html 未同步');
  assert.ok(assembly.includes('1112-zone-angle-receipt'), '管路接驳拼装.html 未同步');
  assert.ok(driptape.includes('1112-zone-angle-receipt'), '耐特菲姆滴灌带长度查询器.html 未同步');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
