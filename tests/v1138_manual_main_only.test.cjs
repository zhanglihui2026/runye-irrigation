#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1138_manual_main_only.test.cjs — v1138 主管全面手绘化 回归锁
   ------------------------------------------------------------
   接手另一会话未完成的「取消自动主管」改版收尾：
   · 分区生成不输出自动主管（out.main=[]），画布只画手绘主管；
   · 「隐藏自动主管」机制整体退役（按钮/开关/退灰口径/死代码全清）；
   · 收线注册全部吸附点（points）+ 分区角度快照（zoneAngleDeg），
     重排按角度差旋转重锚、吸附顶点贴回阀门；
   · ★收线事务修复（本版核心）：旧码把单地块 preimage（无 .slot）传
     ppCommitGroupMemberEdit 恒 return false → 收线提前 return，
     refreshTL/RyTlWs.render 从未执行——节点插不上手绘主管的真根因，
     v1133 起被 dd 常驻自动主管几何掩盖。改组态取 ppGroupMemberPreimage()；
   · ★inline-09 完整性守卫放宽：画手绘主管之前 dd.mainPipes=[] 合法，
     不得判「数据不完整」阻断三级同步。
   版本串断言自 v1126 起停写。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8');
const i09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1138_manual_main_only]');

ok('分区生成不输出自动主管，画布只画手绘主管', () => {
  assert.ok(pe.includes('out.main=[];'), '生成器仍输出自动主管');
  assert.ok(pe.includes('if(!(l&&ppIsManualMainAt(idx)))return;'), '画布未过滤只画手绘主管');
  assert.ok(!idx.includes('id="ppAutoMainBtn"'), '旧「隐藏自动主管」按钮仍在');
  assert.ok(!idx.includes('id="ppMainDirBtn"'), '旧「主管转向」按钮仍在');
});

ok('旧 __auto_all 机制死代码清退', () => {
  assert.ok(!pe.includes('function ppAutoMainAllHidden()'), 'ppAutoMainAllHidden 未删');
  assert.ok(!pe.includes('function ppMainPipeDimmed'), 'ppMainPipeDimmed 未删');
  assert.ok(!pe.includes("ppState.hiddenPipes.main.__auto_all=true"), '__auto_all 开启路径残留');
  assert.ok(!pe.includes('id="ppAutoMainBtn"'), '开关 IIFE 残留（按钮判空挡不住注释与死代码）');
});

ok('收线注册全部吸附点 + 分区角度快照（旋转重锚地基）', () => {
  assert.ok(pe.includes('points:mSnaps.map(function(a,pi)'), '收线未注册全部阀门吸附点');
  assert.ok(pe.includes('zoneAngleDeg:ppZoneAngle()};'), '收线未记录分区角度');
  assert.ok(pe.includes('Array.isArray(mm.points)?mm.points:(mm.anchors||[])'), '重锚未兼容 points/旧 anchors');
  assert.ok(pe.includes('ppZoneAngle()-Number(mm.zoneAngleDeg||0)'), '单锚重锚未按角度差旋转');
});

ok('★收线事务修复：组态走 ppGroupMemberPreimage，单地块 preimage 不再误传', () => {
  /* [v1154] 切片变长：manualMeta 只收阀门吸附的注释块插在收线分支前部 */
  const seg = pe.slice(pe.indexOf('function ppFinishCurrentLine()'), pe.indexOf('function ppFinishCurrentLine()') + 3600);
  assert.ok(seg.includes('var __manualGroupPre=ppGroupMemberPreimage();'), '收线未取组 preimage');
  assert.ok(seg.includes('if(__manualGroupPre)manualOK=ppCommitGroupMemberEdit(__manualGroupPre);'), '组提交未按组态守卫');
  assert.ok(seg.includes("ppCommitSinglePlotEdit(manualPre,'manual-main-commit',true,true)"), '单地块提交缺失');
  assert.ok(!seg.includes('ppCommitGroupMemberEdit(manualPre)'), '单地块 preimage 仍误传组提交（恒 false 提前 return）');
  assert.ok(seg.includes('window.ppRefreshTLAfterCuts();'), '收线后三级管线快照未刷新');
  assert.ok(seg.includes('window.RyTlWs.render(wsCtn,window.tlDiagramData)'), '节点工作区仍持有旧几何');
});

ok('★inline-09 完整性守卫放宽：dd.mainPipes=[] 不再判「数据不完整」', () => {
  assert.ok(!i09.includes('!window.tlDiagramData.mainPipes||!window.tlDiagramData.mainPipes.length||'),
    '守卫仍要求 mainPipes.length>0（画主管前三级同步必抛错）');
  assert.ok(i09.includes("!window.tlDiagramData.mainPipes||") && i09.includes("!window.tlDiagramData.branchPipes||!window.tlDiagramData.branchPipes.length"),
    '守卫缺主/支管存在性判据');
});

ok('有效主管集只认注册表，旧存档遗留自动主管不进下游', () => {
  const seg = pe.slice(pe.indexOf('function ppEffectiveMainPipes()'), pe.indexOf('function ppEffectiveMainPipes()') + 700);
  assert.ok(seg.includes('if(!mm)return false'), '有效集未按注册表过滤');
  assert.ok(seg.includes('mm.stale'), '断链条目未排除');
  assert.ok(/mainPipes:ppEffectiveMainPipes\(\)/.test(pe), 'getPartitionSnapshot 未走有效集');
});

console.log(passed + '/6 passed');
