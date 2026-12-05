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
   · 「隐藏自动主管」= hiddenPipes.main.__auto_all 特殊键；有效主管集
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
  assert.ok(/if\(__mId!=null\)ppManualMetaMap\(\)\[__mId\]=\{anchors:\[mSnaps\[0\]\|\|null,mSnaps\[mSnaps\.length-1\]\|\|null\],stale:false\}/.test(pe), '收线未注册 anchors');
  /* 元数据不挂折线数组（JSON.stringify 丢数组自定义属性） */
  assert.ok(!pe.includes('mLine.__manual=true'), '折线上挂 __manual（JSON 边界会丢）');
});

ok('持久化白名单：PP_SLOT_KEYS / ppGetState / ppSetState 全接 manualMeta', () => {
  assert.ok(/'zoneRotated','zoneAngleDeg','zoneAuto','couplerNodes','mainDirRot','manualMeta'/.test(pe), 'PP_SLOT_KEYS 未接');
  assert.ok(/manualMeta:JSON\.parse\(JSON\.stringify\(ppState\.manualMeta\|\|\{\}\)\)/.test(pe), 'ppGetState 未接');
  assert.ok(/ppState\.manualMeta=\(saved\.manualMeta&&typeof saved\.manualMeta==='object'&&!Array\.isArray\(saved\.manualMeta\)\)/.test(pe), 'ppSetState 未接');
});

ok('有效主管集：ppEffectiveMainPipes 排除 __auto_all 自动主管与 stale 断链手绘', () => {
  assert.ok(pe.includes('function ppEffectiveMainPipes()'), 'ppEffectiveMainPipes 缺失');
  const seg = pe.slice(pe.indexOf('function ppEffectiveMainPipes()'), pe.indexOf('function ppEffectiveMainPipes()') + 1200);
  assert.ok(seg.includes('mm.stale') && seg.includes('ppAutoMainAllHidden()'), '过滤口径不完整');
  /* 统一消费面：材料统计与三级复用快照都走有效集 */
  assert.ok(pe.includes('ppEffectiveMainPipes()||[]).forEach'), '材料统计未走有效集');
  assert.ok(/mainPipes:ppEffectiveMainPipes\(\)/.test(pe), 'getPartitionSnapshot 未走有效集');
});

ok('隐藏自动主管：hiddenPipes.main.__auto_all 特殊键 + 开关按钮', () => {
  assert.ok(pe.includes('__auto_all=true'), '开启路径缺失');
  assert.ok(pe.includes('delete ppState.hiddenPipes.main.__auto_all'), '关闭路径缺失');
  assert.ok(pe.includes('function ppAutoMainAllHidden()'), '状态读取缺失');
  assert.ok(idx.includes('id="ppAutoMainBtn"'), '开关按钮缺失');
  assert.ok(idx.includes('data-mode="manualMain"'), '手绘主管按钮缺失');
});

/* ---------- ② 手绘交互 ---------- */
ok('手绘模式放行：manualMain 落点不踩 v304 拦截，branch/subbranch 仍拦', () => {
  const guard = pe.indexOf("if(ppState.mode==='main'||ppState.mode==='branch'||ppState.mode==='subbranch'){ppMouseDownPos=null;return;}");
  assert.ok(guard >= 0, 'v304 拦截 guard 丢失');
  const manual = pe.indexOf("if(ppState.mode==='manualMain'){", guard);
  assert.ok(manual > guard && manual - guard < 600, 'manualMain 放行分支未紧跟 guard');
  assert.ok(/if\(window\.__runyeGroupEdit&&window\.__runyeGroupEdit\.active\)\{ppMouseDownPos=null;return;\}/.test(pe), '手绘主管未限制单块态');
});

ok('统一工作区放行：manualMain 模式三级层 pointerEvents=none，退出恢复', () => {
  assert.ok(pe.includes('function ppManualMainWsPassthrough(on)'), '穿透函数缺失');
  assert.ok(/ppManualMainWsPassthrough\(mode==='manualMain'\)/.test(pe), 'ppSetMode 未接穿透');
  assert.ok(pe.includes('window.__ryManualMainPassthrough=!!on'), '全局标志缺失');
  assert.ok(/tl\.style\.pointerEvents=layerState\.pipeline&&ready&&!window\.__ryManualMainPassthrough\?'auto':'none'/.test(i18), 'inline-18 syncLayers 未让路');
});

ok('端点吸附：按显示几何阀门位置判定 ≤2m，吸附点入 currentSnap', () => {
  const seg = pe.slice(pe.indexOf('function ppSnapValveAt(p,tolM)'), pe.indexOf('function ppSnapValveAt(p,tolM)') + 900);
  assert.ok(seg.includes('ppGetPipeDisplayGeometry'), '吸附未按显示几何判定（阀门符号有避让偏移）');
  assert.ok(seg.includes('__disp.valves[vi]'), '显示阀门位置未参与判定');
  assert.ok(pe.includes('var snap=ppSnapValveAt(mLinePt,2)'), '落点未调用吸附');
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

ok('隐藏态跨重排保留：重排清空 hiddenPipes 时保留 __auto_all', () => {
  assert.ok(/ppState\.hiddenPipes = \{ main: ppAutoMainAllHidden\(\)\?\{__auto_all:true\}:\{\}/.test(pe), '重排未保留 __auto_all');
});

ok('关闭提示：有手绘主管时两步确认（删除优先/共存其次），删除同步清注册表', () => {
  const seg = pe.slice(pe.indexOf("[v1133 二期·手绘主管]「隐藏自动主管」开关"), pe.indexOf("[v1133 二期·手绘主管]「隐藏自动主管」开关") + 3200);
  assert.ok(seg.includes('删除全部手绘主管并关闭隐藏'), '删除确认缺失');
  assert.ok(seg.includes('保留手绘主管（与自动主管共存'), '共存确认缺失');
  assert.ok(seg.includes('ppIsManualMainAt(i)'), '删除循环未按注册表过滤');
  assert.ok(seg.includes('delete ppManualMetaMap()[__delId]'), '删除未清注册表');
});

ok('画布分层：手绘主管第二遍画（盖在自动主管上），吸附点白芯蓝环提示', () => {
  assert.ok(/if\(l&&ppIsManualMainAt\(idx\)\)return;   \/\* 手绘条目在第二遍画 \*\//.test(pe), '首遍未跳过手绘条目');
  assert.ok(pe.includes("ppCtx.arc(p.x,p.y,7,0,Math.PI*2)"), '吸附视觉提示缺失');
});

ok('功能保留兼容：v304 防误画口径不变（main/branch/subbranch 拦截保留）', () => {
  assert.ok(pe.includes("[v304 2026-10-08 用户要求] 手动管线绘制禁用"), 'v304 注释锚丢失');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
