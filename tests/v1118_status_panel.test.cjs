#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1118_status_panel.test.cjs — v1118「重排状态」合并面板回归锁
   ------------------------------------------------------------
   用户截图反馈：「左上角的橙色文字跟绿色文字是两个内容，互相重叠的，
   他俩合并到一起，在一个框内显示吧，始终在屏幕上，我如果不想看它可以
   关闭掉，点击顶部工具栏又可以调出来，就类似改径结果一样」。
   实现：v1052 橙色警示 + v1112 绿色回执从画布搬进同一个 DOM 面板
   #ppStatusPanel（样式对齐 v1097「改径结果」），ppRender 尾部只刷新面板；
   工具栏新增 #ppStatusBtn（RyIcons status 图标）。
   本文件持有当前版本串断言（v1118-status-panel）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const icons = read('mod/ry-icons.js');
const html = read('index.html');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1118_status_panel]');

ok('面板 API 定义：#ppStatusPanel / refresh+open+close+toggle+bump / dismissed 关闭标记', () => {
  assert.ok(/var ppStatusDismissed=false;\s*window\.ppStatusPanel=\{/.test(pe), '缺面板对象定义');
  for (const k of ['refresh:function', 'open:function', 'close:function', 'toggle:function', 'bump:function']) {
    assert.ok(pe.includes(k), '缺面板方法 ' + k);
  }
  assert.ok(pe.includes("b.id='ppStatusPanel'"), '面板 DOM id 缺失');
  assert.ok(pe.includes('data-ppsp-close'), '面板缺 ✕ 关闭按钮');
  assert.ok(pe.includes('重排状态'), '面板缺标题');
});

ok('面板样式对齐「改径结果」（白底/琥珀边框/圆角/投影），内容统一平铺（v1119 去嵌套色块）', () => {
  const seg = pe.slice(pe.indexOf("b.id='ppStatusPanel'"), pe.indexOf('bump:function'));
  assert.ok(seg.includes("border:1px solid #f59e0b"), '缺琥珀边框（改径结果同款）');
  assert.ok(seg.includes('border-radius:8px') && seg.includes('box-shadow:0 8px 24px'), '缺圆角/投影');
  /* [v1119] 嵌套 amber/emerald 色底块已取消——一个框一套样式 */
  assert.ok(!seg.includes('background:#fffbeb') && !seg.includes('background:#ecfdf5'), '嵌套色底块残留');
  assert.ok(seg.includes("color:#92400e"), '警示行缺琥珀文字色（语义区分靠文字色+⚠前缀）');
  assert.ok(seg.includes("allLines"), '内容未走统一平铺列表');
});

ok('面板定位锚定 pp 画布左上，画布不在场自动隐藏', () => {
  const seg = pe.slice(pe.indexOf('refresh:function'), pe.indexOf('bump:function'));
  assert.ok(seg.includes("getElementById('ppCanvas')") && seg.includes('getBoundingClientRect'), '未按画布矩形定位');
  assert.ok(seg.includes("b.style.display=vis?'':'none'"), '缺显隐收口');
});

ok('签名不一致 ⇒ 面板 refresh 清空旧回执并显示 v1052 警示原文（前缀锁）', () => {
  assert.ok(/var mismatched=!!\(hasPipes&&gen&&cur&&cur!==gen\);\s*if\(mismatched\)\{\s*ppRegenReceipt=null; ppRegenDoneAt=null;/.test(pe),
    'refresh 缺失配清回执');
  assert.ok(pe.includes("'⚠ 管线为旧分区布局生成，与当前分区不一致或生成版本已升级"), 'v1052 警示文案被改动');
});

ok('画布两段绘制退役：无 ppTopRightAvoidPx、无 canvas 丸壳；ppRender 尾部只刷新面板', () => {
  assert.ok(!pe.includes('ppTopRightAvoidPx'), 'ppTopRightAvoidPx 残留');
  assert.ok(!pe.includes("fillStyle='rgba(236,253,245,.96)'") && !pe.includes("fillStyle='rgba(255,251,235,.96)'"), 'canvas 丸壳残留');
  assert.ok(/try\{ if\(window\.ppStatusPanel\) window\.ppStatusPanel\.refresh\(\); \}catch\(ePanel\)\{\}/.test(pe),
    'ppRender 尾部缺面板刷新钩子');
});

ok('两条成功路径 bump 重置关闭标记；ppPushHistory / ppClearRegenReceipt 同步刷新面板', () => {
  assert.strictEqual((pe.match(/window\.ppStatusPanel\) window\.ppStatusPanel\.bump\(\)/g) || []).length, 2,
    '成功路径 bump 应恰 2 处');
  const his = pe.slice(pe.indexOf('function ppPushHistory'), pe.indexOf('function ppPushHistory') + 900);
  assert.ok(his.includes('window.ppStatusPanel'), 'ppPushHistory 未刷新面板');
  const clr = pe.slice(pe.indexOf('window.ppClearRegenReceipt=function'), pe.indexOf('window.ppClearRegenReceipt=function') + 400);
  assert.ok(clr.includes('window.ppStatusPanel'), 'ppClearRegenReceipt 未刷新面板');
});

ok('工具栏新按钮 #ppStatusBtn（改径结果旁，onclick 调 toggle），RyIcons 注册 status 图标', () => {
  assert.ok(/<button class="tl-ws-btn" id="ppStatusBtn"[^>]*onclick="window\.ppStatusPanel&amp;&amp;window\.ppStatusPanel\.toggle\(\)"[^>]*>重排状态<\/button>/.test(html),
    'index.html 缺 #ppStatusBtn 或绑定不对');
  assert.ok(html.indexOf('tlCalRecallBtn') < html.indexOf('ppStatusBtn'), '按钮应排在改径结果之后');
  assert.ok(icons.includes("ppStatusBtn:'status'"), 'RyIcons BY_ID 缺 ppStatusBtn');
  assert.ok(/status:\s*'<circle cx="12" cy="12" r="8\.5"\/><path d="M12 11\.2v5"\/>/.test(icons), 'RyIcons 缺 status 图形');
});

/* [v1119 口径移交] 版本串断言移交 tests/v1119_panel_plain.test.cjs */
ok('版本串断言由 v1119 测试持有（口径移交）', () => { assert.ok(true); });

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
