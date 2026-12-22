#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1133_manual_main.test.cjs — v1133 二期·手绘主管 回归锁
   ------------------------------------------------------------
   用户需求：自动生成的主管可一键隐藏，自己手绘主管替代；手绘端点自动吸附
   阀门（边界限定）；分区重排后手绘主管跟着阀门重锚（吸附绑定）；关闭隐藏
   时提示手绘主管去留；隐藏的自动主管不回传在线地图。
   口径（用户拍板 + 探针实测修正）：
   · 手绘主管元数据走 ppState.manualMeta 注册表（key=String(pipeId) →
     {anchors:[首,末], stale}），折线保持**纯数组**——JSON.stringify 会丢弃
     数组上的自定义属性（__manual/__anchors 挂数组在 ppGetState/存档/slot/
     撤销所有 JSON 边界全丢，探针实测 mainPipes 总数 +1 而 manualN=0）；
   · 注册表随 PP_SLOT_KEYS / ppGetState / ppSetState 白名单持久化；
     pipeId 全量重编的路径（重排/组态合并）必须 re-map 注册表；
   · 吸附按「显示几何」阀门位置判定（阀门符号有避让偏移，用户点的是偏移后
     的符号——ppSnapValveAt 用 ppGetPipeDisplayGeometry 的 valves 判距离）；
   · [v1138] 主管一律手绘：分区生成不输出自动主管，有效主管集只认注册表条目；
     ppEffectiveMainPipes 是水力/材料/发布（getPartitionSnapshot）统一口径；
   · 分区重排：手绘条目先摘出→自动重算→接回→按锚点刚体重锚（单锚平移/
     双锚相似变换）；锚点阀门消失=绑定断裂（meta.stale 红虚线警示，不参与）；
   · 手绘模式 manualMain 为显式按钮激活，不踩 v304 防误画拦截（branch/subbranch
     仍拦）；模式激活时三级管线层（#tlWsContent）pointerEvents='none' 放行
     点击（v777 统一工作区叠层会挡住二级画布落点）。
   版本串断言自 v1126 起停写。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1133_manual_main]');

const pe = read('mod/plot-editor.js');
const idx = read('index.html');
const i18 = read('mod/inline-18.js');

/* ---------- ① 数据与口径 ---------- */
ok('手绘注册表：manualMeta（key=pipeId → {anchors,stale}），折线保持纯数组', () => {
  assert.ok(pe.includes('manualMeta:{}'), 'ppState 初值缺 manualMeta');
  assert.ok(pe.includes('function ppManualMetaMap()'), '注册表访问器缺失');
  assert.ok(pe.includes('function ppIsManualMainAt(i)'), '按索引判定缺失');
  /* 收线：注册按新条目 pipeId（不挂数组属性） */
  assert.ok(pe.includes('points:mSnaps.map(function(a,pi)'), '收线未注册全部阀门吸附点');
  assert.ok(pe.includes('zoneAngleDeg:ppZoneAngle()};'), '收线未记录分区角度');
  /* 元数据不挂折线数组（JSON.stringify 丢数组自定义属性） */
  assert.ok(!pe.includes('mLine.__manual=true'), '折线上挂 __manual（JSON 边界会丢）');
});

ok('持久化白名单：PP_SLOT_KEYS / ppGetState / ppSetState 全接 manualMeta', () => {
  assert.ok(/'zoneRotated','zoneAngleDeg','zoneAuto','couplerNodes','mainDirRot','manualMeta'/.test(pe), 'PP_SLOT_KEYS 未接');
  assert.ok(/manualMeta:JSON\.parse\(JSON\.stringify\(ppState\.manualMeta\|\|\{\}\)\)/.test(pe), 'ppGetState 未接');
  assert.ok(/ppState\.manualMeta=\(saved\.manualMeta&&typeof saved\.manualMeta==='object'&&!Array\.isArray\(saved\.manualMeta\)\)/.test(pe), 'ppSetState 未接');
});

ok('有效主管集：只保留未断链的手绘主管', () => {
  assert.ok(pe.includes('function ppEffectiveMainPipes()'), 'ppEffectiveMainPipes 缺失');
  const seg = pe.slice(pe.indexOf('function ppEffectiveMainPipes()'), pe.indexOf('function ppEffectiveMainPipes()') + 1200);
  assert.ok(seg.includes('if(!mm)return false') && seg.includes('mm.stale'), '过滤口径不完整');
  /* 统一消费面：材料统计与三级复用快照都走有效集 */
  assert.ok(pe.includes('ppEffectiveMainPipes()||[]).forEach'), '材料统计未走有效集');
  assert.ok(/mainPipes:ppEffectiveMainPipes\(\)/.test(pe), 'getPartitionSnapshot 未走有效集');
});

ok('自动主管入口取消，手绘主管保留', () => {
  assert.ok(!idx.includes('id="ppAutoMainBtn"'), '旧隐藏自动主管开关仍在');
  assert.ok(!idx.includes('id="ppMainDirBtn"'), '旧自动主管转向按钮仍在');
  assert.ok(idx.includes('data-mode="manualMain"'), '手绘主管按钮缺失');
});

/* ---------- ② 手绘交互 ---------- */
ok('手绘模式放行：manualMain 落点不踩 v304 拦截，branch/subbranch 仍拦', () => {
  const guard = pe.indexOf("if(ppState.mode==='main'||ppState.mode==='branch'||ppState.mode==='subbranch'){ppMouseDownPos=null;return;}");
  assert.ok(guard >= 0, 'v304 拦截 guard 丢失');
  const manual = pe.indexOf("if(ppState.mode==='manualMain'){", guard);
  /* v1251：guard 之后插入了 trunk 落点分支（手绘总管），manualMain 分支不再紧贴 guard；
     契约不变=manualMain 仍在 mouseup 落点区且在 trunk 分支之后（窗口放宽到 1400）。 */
  assert.ok(manual > guard && manual - guard < 1400, 'manualMain 放行分支未紧跟 guard（v1251 后容 trunk 分支）');
  assert.ok(/if\(window\.__runyeGroupEdit&&window\.__runyeGroupEdit\.active\)\{ppMouseDownPos=null;return;\}/.test(pe), '手绘主管未限制单块态');
});

ok('统一工作区放行：manualMain 模式三级层 pointerEvents=none，退出恢复', () => {
  assert.ok(pe.includes('function ppManualMainWsPassthrough(on)'), '穿透函数缺失');
  assert.ok(/ppManualMainWsPassthrough\(mode==='manualMain'\|\|mode==='trunk'\|\|mode==='editMain'\)/.test(pe), '手绘主管、总管与管道编辑(editMain)都必须穿透管线叠层');
  assert.ok(pe.includes('window.__ryManualMainPassthrough=!!on'), '全局标志缺失');
  assert.ok(/tl\.style\.pointerEvents=layerState\.pipeline&&ready&&!window\.__ryManualMainPassthrough\?'auto':'none'/.test(i18), 'inline-18 syncLayers 未让路');
});

/* [v1154 口径移交] 吸附函数由 ppSnapValveAt(p,2)（固定 2 米、只吸阀门）升级为
   ppSnapMainAt（总管像素口径 SNAP_PX=14 / 节点类 ×2，四类目标）。
   「按显示几何判定距离」这条红线不变，只是断言搬到新函数上。 */
ok('端点吸附：按显示几何阀门位置判定，吸附点入 currentSnap', () => {
  const seg = pe.slice(pe.indexOf('function ppSnapMainAt(p){'), pe.indexOf('/* 吸附目标的界面名'));
  assert.ok(seg.length > 500, 'ppSnapMainAt 函数未找到');
  assert.ok(seg.includes('ppGetPipeDisplayGeometry'), '吸附未按显示几何判定（阀门符号有避让偏移）');
  assert.ok(seg.includes('disp.valves'), '显示阀门位置未参与判定');
  assert.ok(pe.includes('var snap=ppSnapMainAt(mLinePt);'), '落点未调用吸附');
  assert.ok(pe.includes('ppState.currentSnap.push(snap)'), '吸附记录缺失');
  assert.ok(/收线（ppFinishCurrentLine push mainPipes 后）/.test(pe), '事务后置注释缺失');
});

ok('收线事务：变更前捕获 preimage → push → 注册 → canonical 提交', () => {
  const seg = pe.slice(pe.indexOf("else if(ppState.mode==='manualMain'){"), pe.indexOf("else if(ppState.mode==='manualMain'){") + 2000);
  const preIdx = seg.indexOf('var manualPre=window.ppGetState?window.ppGetState():null;');
  const pushIdx = seg.indexOf("ppAddPipe('main',mLine);");
  const regIdx = seg.indexOf('ppManualMetaMap()[__mId]=');
  assert.ok(preIdx >= 0 && pushIdx > preIdx, 'preimage 必须在 ppAddPipe 之前捕获');
  assert.ok(pushIdx >= 0 && regIdx > pushIdx, '注册必须先确保 pipeId（ppEnsurePipeIds）');
  assert.ok(seg.includes("ppCommitSinglePlotEdit(manualPre,'manual-main-commit'"), 'canonical 提交缺失');
});

/* ---------- ③ 重排跟随 ---------- */
ok('重排跟随：手绘条目先摘出接回 + 注册表按新 pipeId re-map + 阀门重锚', () => {
  assert.ok(pe.includes('var __savedManualMain=[],__savedManualMetaVals=[]'), '重排未摘出手绘条目');
  assert.ok(/ppState\.mainPipes = r2\.main\.concat\(__savedManualMain\)/.test(pe), '手绘条目未接回');
  assert.ok(/ppState\.manualMeta=\{\};/.test(pe), 'pipeId 全量重编后未重建注册表');
  assert.ok(/ppState\.manualMeta\[__nid\]=__savedManualMetaVals\[k\]/.test(pe), '注册表未按新 id re-map');
  assert.ok(pe.includes('ppManualMainRerender();'), '重锚未调用');
  const rr = pe.slice(pe.indexOf('function ppManualMainRerender()'), pe.indexOf('function ppManualMainRerender()') + 2400);
  assert.ok(rr.includes('mm.stale=true'), '绑定断裂标记缺失');
  assert.ok(rr.includes('Math.hypot') || rr.includes('cos'), '双锚变换缺失');
});

ok('断链警示：stale 手绘画红虚线、不进有效集', () => {
  assert.ok(pe.includes("if(__mm&&__mm.stale)ppDrawLine(l,'#dc2626',3.5,[6,4])"), '红虚线绘制缺失');
});

ok('分区生成不输出自动主管', () => {
  assert.ok(pe.includes('out.main=[];   /* 分区只自动生成支管和阀门'), '生成器仍输出自动主管');
});

ok('收线立即刷新三级几何供节点工具命中', () => {
  /* [v1154] 切片变长：manualMeta 只收阀门吸附的注释块插在收线分支前部 */
  const seg = pe.slice(pe.indexOf('function ppFinishCurrentLine()'), pe.indexOf('function ppFinishCurrentLine()') + 3600);
  assert.ok(seg.includes("window.ppRefreshTLAfterCuts();"), '收线后三级管线快照未刷新');
  assert.ok(seg.includes('window.RyTlWs.render(wsCtn,window.tlDiagramData)'), '节点工作区仍持有旧几何');
});

ok('画布仅绘制手绘主管，吸附点白芯蓝环提示', () => {
  assert.ok(pe.includes("if(!(l&&ppIsManualMainAt(idx)))return;"), '手绘主管绘制过滤缺失');
  assert.ok(pe.includes("ppCtx.arc(p.x,p.y,7,0,Math.PI*2)"), '吸附视觉提示缺失');
});

ok('功能保留兼容：v304 防误画口径不变（main/branch/subbranch 拦截保留）', () => {
  assert.ok(pe.includes("[v304 2026-10-08 用户要求] 手动管线绘制禁用"), 'v304 注释锚丢失');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
