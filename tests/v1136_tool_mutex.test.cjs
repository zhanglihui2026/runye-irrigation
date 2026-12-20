#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1136_tool_mutex.test.cjs — v1136 统一工具互斥 回归锁
   ------------------------------------------------------------
   用户反馈：点节点按钮手绘主管应自动停止，切换不同按钮直接到不同
   功能；此前 manualMain 激活时三级层 pointerEvents='none'（v1135
   穿透），点「节点」后点击仍穿透到二级画布被手绘落点吞掉——节点
   插不上手绘主管；反向（工具态点手绘主管按钮）也没反应。
   统一口径（用户拍板语义）：**切到任何一侧，另一侧自动退出**。
   · ppSetMode 切二级模式 → ppExitTlToolModes() 退出三级工具态
     （RyTlWs.setFitMode(null)/setLineMode(null)），并退出接驳放置态；
   · document capture click 锁管路工具组五按钮（阀门/三通/弯头/
     节点/划线）→ manualMain 则 ppSetMode('main')（清草稿/关穿透）；
   · mouseup manualMain 分支兜底：接驳放置态激活时不落手绘点。
   版本串断言自 v1126 起停写。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1136_tool_mutex]');

ok('ppExitTlToolModes：退出三级工具态走 RyTlWs.setFitMode(null)/setLineMode(null)', () => {
  assert.ok(pe.includes('function ppExitTlToolModes(){'), 'ppExitTlToolModes 未定义');
  const seg = pe.slice(pe.indexOf('function ppExitTlToolModes(){'), pe.indexOf('function ppExitTlToolModes(){') + 500);
  assert.ok(seg.includes("W.setFitMode(null)"), '未调 setFitMode(null)');
  assert.ok(seg.includes("W.setLineMode(null)"), '未调 setLineMode(null)');
});

ok('ppSetMode 接线：切二级模式自动退出三级工具态与接驳放置态', () => {
  const seg = pe.slice(pe.indexOf('function ppSetMode(mode){'), pe.indexOf('function ppSetMode(mode){') + 1500);
  assert.ok(seg.includes('if(ppCouplerPlacing)ppCouplerSetPlacing(false);'), 'ppSetMode 未退出接驳放置态');
  assert.ok(seg.includes('ppExitTlToolModes();'), 'ppSetMode 未调 ppExitTlToolModes');
});

ok('capture click 锁管路工具组四按钮：手绘中点工具按钮则手绘自动停止', () => {
  const seg = pe.slice(pe.indexOf("[v1136 统一工具互斥]"), pe.indexOf("[v1136 统一工具互斥]") + 2200);
  /* [v1205 用户拍板移除「划线」按钮] 工具组由五按钮减为四（#tlLineBtn 入口已删，
     tl-workspace 内部 lineMode 能力保留未删）。 */
  assert.ok(seg.includes("#tlWsFitValve,#tlWsFitTee,#tlWsFitElbow,#tlWsFitNode"), 'capture click 未锁全部四个工具按钮');
  assert.ok(!seg.includes('#tlLineBtn'), '划线按钮入口已移除，不得回潮');
  assert.ok(seg.includes("ppSetMode('main');"), '手绘中点工具按钮未自动停止');
  assert.ok(seg.includes("},true);"), '监听未用 capture（须先于工具轨自身绑定执行）');
  assert.ok(seg.includes('if(ppCouplerPlacing)ppCouplerSetPlacing(false);'), '点击工具按钮未退出接驳放置态');
});

ok('mouseup manualMain 分支兜底：接驳放置态激活时不落手绘点', () => {
  const idx = pe.indexOf("if(ppState.mode==='manualMain'", pe.indexOf('addEventListener(\'mouseup\'') >= 0 ? pe.indexOf("addEventListener('mouseup'") : 0);
  assert.ok(idx >= 0, 'mouseup 无 manualMain 分支');
  const seg = pe.slice(idx, idx + 600);
  assert.ok(seg.includes('if(ppCouplerPlacing){ppMouseDownPos=null;return;}'), 'mouseup manualMain 缺接驳放置态兜底');
});

ok('穿透恢复口径不变：退出 manualMain 仍恢复三级层 pointerEvents', () => {
  const seg = pe.slice(pe.indexOf('function ppManualMainWsPassthrough(on){'), pe.indexOf('function ppManualMainWsPassthrough(on){') + 600);
  assert.ok(seg.includes("tl.style.pointerEvents='none';"), '穿透开启缺 pointerEvents=none');
  assert.ok(seg.includes("tl.style.pointerEvents=__manualMainWsRestore;"), '穿透退出未恢复原值');
});

ok('既有回归不破：manualMain 吸附/橡皮筋/收线等 v1133-v1135 关键口径仍在', () => {
  assert.ok(pe.includes("(ppState.mode==='manualMain'||ppState.mode==='trunk'||ppState.mode==='editMain')?ppSnapMainAt(ppState.mouseWorld):null"), 'v1135 吸附预览口径丢失'); /* [v1143 口径移交] hoverSnap 扩展 editMain；[v1154] 函数换 ppSnapMainAt */
  assert.ok(pe.includes("[v1135 手绘主管·橡皮筋虚线+吸附高亮]"), 'v1135 橡皮筋块丢失');
  assert.ok(pe.includes('window.__ryManualMainPassthrough=!!on;'), 'v1133 穿透全局标志丢失');
  assert.ok(pe.includes("'manualMeta'"), 'v1133 manualMeta 白名单丢失');
});

console.log(passed + '/6 passed');
