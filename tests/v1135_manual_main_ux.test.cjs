#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1135_manual_main_ux.test.cjs — v1135 手绘主管交互改进 回归锁
   ------------------------------------------------------------
   用户反馈：手绘主管操作不直观，应类似在线地图手绘总管——绘图时显示虚线
   （能看到绘制轨迹）、点击阀门附近有吸附的感觉。
   口径（对齐手绘总管 v852 原则）：
   · 橡皮筋虚线：已落末点 → 光标预览点（更细更淡）；预览终点与真实落点走
     **同一个吸附函数、同一容差**（click 与 mousemove 各写一份迟早漂移）；
   · 吸附高亮：光标靠近阀门（≤2m）画大号白芯蓝环，画在阀门符号**之上**、
     圈在**显示位置**（阀门有避让偏移），画第一个点之前就生效；
   · Esc：有草稿丢草稿、草稿空退出模式；回车收线；右键撤点同步撤吸附记录；
   · 进入模式 tip 操作提示 + crosshair 光标 + 段长/总长提示。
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

console.log('[v1135_manual_main_ux]');

/* [v1154 口径移交] 吸附函数 ppSnapValveAt(…,2) → ppSnapMainAt(…)（总管像素容差 + 四类目标）；
   「mousemove 预览与落点走同一个函数」这条红线不变。 */
ok('吸附预览与落点同函数同容差：mousemove 算 hoverSnap=ppSnapMainAt(…)', () => {
  assert.ok(pe.includes("(ppState.mode==='manualMain'||ppState.mode==='trunk'||ppState.mode==='editMain')?ppSnapMainAt(ppState.mouseWorld):null"), 'mousemove 未走与落点同一个吸附函数');
  assert.ok(pe.includes('hoverSnap:null,   /* [v1135]'), 'ppState 初值缺 hoverSnap');
  assert.ok(/ppState\.hoverCut=null;\s*\n?\s*ppState\.hoverSnap=null;/.test(pe), 'ppSetMode 未清 hoverSnap');
});

ok('橡皮筋虚线：预览终点=吸附阀门位否则约束位，虚线更细更淡', () => {
  const seg = pe.slice(pe.indexOf('[v1135 手绘主管·橡皮筋虚线+吸附高亮]'), pe.indexOf('[v1135 手绘主管·橡皮筋虚线+吸附高亮]') + 1800);
  assert.ok(seg.includes("if(ppState.hoverSnap)__pvEnd={x:ppState.hoverSnap.x,y:ppState.hoverSnap.y};"), '预览终点未优先吸附位');
  assert.ok(seg.includes("else __pvEnd=ppGetConstrainedPoint(ppState.mouseWorld);"), '非吸附预览终点未走约束口径');
  assert.ok(seg.includes("ppDrawLine([__pvLast,__pvEnd],'rgba(24,95,165,.65)',2,[4,7])"), '虚线样式缺失');
});

ok('吸附高亮：白芯蓝环画在阀门符号之上、圈在显示位置、首点前生效', () => {
  const seg = pe.slice(pe.indexOf('[v1135 手绘主管·橡皮筋虚线+吸附高亮]'), pe.indexOf('[v1135 手绘主管·橡皮筋虚线+吸附高亮]') + 1800);
  /* 块必须位于阀门 forEach 之后（画在阀门之上）：块前最近的阀门绘制锚 */
  const valveIdx = pe.lastIndexOf('window.ryValveCanvas(ppCtx,vp.x,vp.y);');
  assert.ok(valveIdx >= 0 && pe.indexOf('[v1135 手绘主管·橡皮筋虚线+吸附高亮]') > valveIdx, '高亮块未画在阀门符号之后（会被阀门盖住）');
  /* [v1154 口径移交] 高亮圈改贴 hoverSnap.dx/dy（ppSnapMainAt 一次算好的显示位）——
     旧断言按 vi 回查 __ppDisplayGeometry.valves 的做法对非阀门目标（节点/端点/支管起点，
     没有 vi）失效，红线「圈画在用户看到的符号上」不变。 */
  assert.ok(seg.includes('ppState.hoverSnap.dx'), '高亮未圈在显示位置的符号上');
  assert.ok(seg.includes('ppState.currentLine.length>0&&__pvEnd'), '橡皮筋未限已落点后');
  assert.ok(seg.includes('arc(__hp.x,__hp.y,11'), '白芯蓝环缺失');
});

ok('键盘交互：Esc 丢草稿/退模式，回车收线，输入框聚焦不抢', () => {
  assert.ok(pe.includes("if(e.code==='Escape'&&ppState.mode==='manualMain'&&(!document.activeElement||document.activeElement.tagName!=='INPUT'))"), 'Esc 分支缺失');
  assert.ok(pe.includes("if(e.code==='Enter'&&ppState.mode==='manualMain'&&ppState.currentLine.length>=2&&(!document.activeElement||document.activeElement.tagName!=='INPUT'))"), '回车收线缺失');
  const esc = pe.slice(pe.indexOf("if(e.code==='Escape'&&ppState.mode==='manualMain'"), pe.indexOf("if(e.code==='Escape'&&ppState.mode==='manualMain'") + 700);
  assert.ok(esc.includes("ppState.currentLine=[];ppState.currentSnap=[];"), 'Esc 未丢草稿');
  assert.ok(esc.includes("ppSetMode('main');"), 'Esc 未退模式');
});

ok('右键撤点同步撤吸附记录（currentSnap 与 currentLine 同长）', () => {
  const seg = pe.slice(pe.indexOf('// Right-click = undo last point'), pe.indexOf('// Right-click = undo last point') + 500);
  assert.ok(seg.includes('ppState.currentLine.pop()'), '撤点缺失');
  assert.ok(seg.includes('ppState.currentSnap.pop()'), '吸附记录未同步撤');
});

ok('进入模式提示 + crosshair 光标 + 段长/总长提示', () => {
  assert.ok(pe.includes("if(mode==='manualMain'&&typeof tip==='function')tip('手绘主管：依次点击画布落点"), '进入模式 tip 缺失');
  /* v1251：cursor 三元链插入了 trunk?'crosshair' 分支（手绘总管同款光标），
     manualMain 的 crosshair 契约不变，只放宽链尾匹配。 */
  assert.ok(/ppState\.mode==='manualMain'\?'crosshair':\(ppState\.mode==='trunk'\?'crosshair':\(ppState\.mode==='editMain'\?'default':'grab'\)\)/.test(pe), 'crosshair 光标缺失');
  assert.ok(/\(ppState\.mode==='main'\|\|ppState\.mode==='branch'\|\|ppState\.mode==='subbranch'\|\|ppState\.mode==='manualMain'\|\|ppState\.mode==='trunk'\)/.test(pe), '长度提示未覆盖 manualMain');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
