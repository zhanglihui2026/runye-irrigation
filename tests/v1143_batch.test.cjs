#!/usr/bin/env node
/* v1143 结构锁（口径移交后由当前版本测试持有；断言只锁结构，不锁版本串）
 * ─────────────────────────────────────────────────────────────────────
 * A. 需求 E：左下管径读数档位区间
 *    1. tlFigParamLines 新增 figOdTxt（od 无改径 → String(designOd)；混合 → min~max）
 *    2. 返回值带 odsTxt；lines[0] 用 odsTxt 拼（ods 数值口径保留给材料清单）
 *    3. inline-24 左下读数消费 pl.odsTxt（不再读 pl.ods）
 * B. 需求③：三级管网参数工具栏取消（保留改管径入口）
 *    4. index.html 无 ryCadGrpTl；ry-cad-toolbar.js HOSTS/GRP_FOR/ALL_GRPS 无该组
 *    5. #tlPlanResHost 无 hidden（v1096 预留恢复路径）；tlCalSel* 三下拉仍在 DOM
 * C. 需求①：更新管路后分区参数变化自动清空手绘主管
 *    6. ppClearManualMainsAll 存在：清 mainPipes/pipeIds.main/manualMeta/hiddenPipes.main，
 *       couplerNodes 过滤 m* 键
 *    7. ppManualZoneSigBase/ppManualZoneSigCur 存在；ppCurrentCutSignature 去 mainRot
 *    8. ppUpdatePipesNow 内签名对比 + 收线处记录基准
 * D. 需求②：节点按钮下拉菜单（三通/弯头/阀门/变径配件节点）
 *    9. tl-nodes.js FITS 含 reducer；addAt 三参 initFits 走 sanitizeFittings
 *   10. online-map.js NODE_FIT_OPTIONS 六项 + nodePlaceFit + addAt 传 initFits
 *   11. inline-09 材料清单 reducer 显式优先（f.reducer>0 分支在派生分支之前）
 *   12. 发布快照 frozen 带 fittings 字段（地图侧提示透传）
 * E. 需求 D：手绘主管按钮样式 + 主管编辑
 *   13. index.html：ppManualMainBtn 带 pp-btn-main-draw 类；#ppMainEditBtn data-mode=editMain
 *   14. plot-editor.js：ppMainEditHitAt/ppMainEditCommit 存在；mousedown/mousemove/mouseup
 *       三分支 + dragMainEdit 阈值排除 + 渲染手柄；Esc 退出
 *   15. style-01.css：pp-btn-main-draw 专属样式
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.log('  ✗ ' + msg); } }
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function has(src, s, msg) { ok(src.indexOf(s) >= 0, msg); }
function hasnt(src, s, msg) { ok(src.indexOf(s) < 0, msg); }

console.log('A. 需求 E 档位区间');
const i27 = read('mod/inline-27.js');
has(i27, 'function figOdTxt(kind, designOd)', 'A1 figOdTxt 存在');
has(i27, "return (vals[0] === vals[vals.length - 1]) ? String(vals[0]) : (vals[0] + '~' + vals[vals.length - 1]);", 'A1 单档 String/多档 min~max');
has(i27, 'var cals = AE.calibersMap() || {}, pids = [], i;', 'A1 calibersMap 读取');
ok(i27.indexOf('window.tlEffectiveCaliberOf(pids[i])') >= 0 && i27.indexOf('cov != null ? cov : designOd') >= 0,
  'A1 有效档=唯一合成器覆盖层（AE逐管||整类档），无覆盖回落设计档（v1342 数据唯一性收敛）');
has(i27, 'var odsTxt = { front: figOdTxt(', 'A2 odsTxt 三类齐全');
has(i27, "return { lines: [l1, l2], ods: ods, odsTxt: odsTxt,", 'A2 返回值带 odsTxt');
ok(/var l1 = '总管 Ø ' \+ odsTxt\.front/.test(i27), 'A2 lines[0] 用 odsTxt');
hasnt(i27, "var l1 = '总管 Ø ' + ods.front", 'A2 lines[0] 不再用加权 ods');
const i24 = read('mod/inline-24.js');
ok(/var odM=pl\?pl\.odsTxt\.main/.test(i24) && /var odB=pl\?pl\.odsTxt\.branch/.test(i24), 'A3 左下读数消费 odsTxt');

console.log('B. 需求③ 三级工具栏取消');
const idxHtml = read('index.html');
hasnt(idxHtml, 'id="ryCadGrpTl"', 'B4 index.html 无 ryCadGrpTl 组');
const rct = read('mod/ry-cad-toolbar.js');
hasnt(rct, "grp:'ryCadGrpTl'", 'B4 HOSTS 无 ryCadGrpTl');
hasnt(rct, "'tlPipePlanSection':'ryCadGrpTl'", 'B4 GRP_FOR 无映射');
ok(/var ALL_GRPS=\['ryCadGrpPipe'\]/.test(rct), 'B4 ALL_GRPS 只剩二级（[v1239] 多地块组已取消）');
ok(/<div id="tlPlanResHost">\s*\n\s*<div class="pp-plan-bar pp-plan-bar-result tl-plan-result" id="tlPlanBar2">/.test(idxHtml), 'B5 tlPlanResHost 已去 hidden（v1096 恢复路径）');
ok(/id="tlCalSelFront"/.test(idxHtml) && /id="tlCalSelMain"/.test(idxHtml) && /id="tlCalSelBranch"/.test(idxHtml), 'B5 三个管径下拉仍在 DOM（改管径入口保留）');

console.log('C. 需求① 分区参数变化清空手绘主管');
const pe = read('mod/plot-editor.js');
has(pe, 'function ppClearManualMainsAll()', 'C6 清空函数存在');
has(pe, 'ppState.couplerNodes=(ppState.couplerNodes||[]).filter(function(nd){', 'C6 节点过滤');
ok(/!\/\^m\[1-9\]\[0-9\]\*\$\/\.test\(String\(nd\.pipeKey\|\|''\)\)/.test(pe), 'C6 只清 m* 节点（支管节点保留）');
has(pe, 'ppState.mainPipes=[];', 'C6 清主管折线');
has(pe, "if(ppState.pipeIds)ppState.pipeIds.main=[];", 'C6 同步清 pipeIds.main');
has(pe, 'ppState.manualMeta={};', 'C6 清注册表');
ok(/if\(ppState\.hiddenPipes&&ppState\.hiddenPipes\.main\)ppState\.hiddenPipes\.main=\{\};/.test(pe), 'C6 清主管遮蔽键');
has(pe, 'var ppManualZoneSigBase=null;', 'C7 基准变量');
has(pe, 'function ppManualZoneSigCur(){', 'C7 签名函数');
ok(/String\(s\)\.replace\(\/\\\|mainRot=\[01\]\$\/,''\)/.test(pe), 'C7 去 mainRot（主管转向不算分区参数变化）');
/* [v1145 口径移交] 清空判定下沉到 ppAutoGeneratePipes（用户实测：改分区面积后手绘主管
   被刚体重锚跟到错位=「乱」——清空时机前移到重排本身，不等点更新管路） */
ok(/__manualSigStale=ppManualCount\(\)>0&&ppManualZoneSigBase&&__manualSigCur&&__manualSigCur!==ppManualZoneSigBase/.test(pe), 'C8 重排入口签名对比（去 mainRot）');
ok(/if\(__manualSigStale\)\{\s*\n\s*var __nCleared=ppClearManualMainsAll\(\);/.test(pe), 'C8 变化即清（重排时）');
ok(/window\.__ppManualClearedByRegen=__nCleared;/.test(pe), 'C8 清空标志供回执消费');
ok(/var __clearedManual=Number\(window\.__ppManualClearedByRegen\)\|\|0;/.test(pe), 'C8 ppUpdatePipesNow 消费标志');
ok(/ppManualZoneSigBase=ppManualZoneSigCur\(\);/.test(pe), 'C8 收线处记录基准');
has(pe, "ppRegenReceipt=(__clearedManual>0)", 'C8 清空回执换口径');
has(pe, "var __clrNote=(__clearedManual>0)?('分区参数已变化：原 '+__clearedManual+' 条手绘主管已自动清空", 'C8 toast 提示');

console.log('D. 需求② 节点下拉菜单');
const tn = read('tl-workspace/tl-nodes.js');
has(tn, "{ k: 'reducer', label: '变径' }", 'D9 FITS 含变径');
ok(/function addAt\(pid, atM, initFits\)/.test(tn), 'D9 addAt 三参');
ok(/fittings: initFits \? sanitizeFittings\(initFits\) : \{\}/.test(tn), 'D9 initFits 经 sanitizeFittings');
const om = read('mod/online-map.js');
ok(/var NODE_FIT_OPTIONS=\[/.test(om), 'D10 下拉选项表');
['null,     label:', "k:'tee'", "k:'elbow90'", "k:'elbow45'", "k:'valve'", "k:'reducer'"].forEach(function (s) {
  has(om, s, 'D10 选项含 ' + s.split(',')[0]);
});
has(om, 'var nodePlaceFit=null;', 'D10 nodePlaceFit 状态');
has(om, 'function setNodePlaceMode(on, fit){', 'D10 setNodePlaceMode 扩展 fit 参');
ok(/nodePlaceFit=nodePlaceMode\?\(fit\|\|null\):null;/.test(om), 'D10 退出时复位 fit');
ok(/var __initFits=null;\s*\n\s*if\(nodePlaceFit\)\{__initFits=\{\};__initFits\[nodePlaceFit\]=1;\}/.test(om), 'D10 placeSharedNodeAt 传配件');
has(om, 'var node=N.addAt(best.pid,best.atM,__initFits);', 'D10 addAt 消费 initFits');
has(om, 'function buildNodeFitMenu()', 'D10 下拉菜单构建');
has(om, 'function showNodeFitMenu()', 'D10 菜单显示');
has(om, 'function hideNodeFitMenu()', 'D10 菜单隐藏');
ok(/if\(nodeFitMenu&&nodeFitMenu\.style\.display!=='none'\)\{hideNodeFitMenu\(\);e\.preventDefault\(\);return;\}/.test(om), 'D10 Esc 只收菜单');
const i09 = read('mod/inline-09.js');
const rdx = i09.indexOf('if ((f.reducer || 0) > 0) {');
const dvx = i09.indexOf("else if (role === 'main' && Math.abs(Number(nd.atM)||0)<0.01");
ok(rdx >= 0 && dvx > rdx, 'D11 显式变径分支在派生兜底之前');
has(i09, "ndBump('reducer', '变径（节点）', 'Ø ' + hostOd + ' mm', f.reducer);", 'D11 显式变径计数');
has(i09, 'fittings:(node.fittings&&typeof node.fittings===\'object\'&&!Array.isArray(node.fittings))?JSON.parse(JSON.stringify(node.fittings)):null', 'D12 发布快照透传 fittings');
/* [v1163 口径移交] FITS_ORDER 增四通，位置与 tl-nodes FITS 一致（三通之后）。 */
has(om, "FITS_ORDER=[['tee','三通'],['cross','四通'],['valve','阀门'],['elbow45','45°弯头'],['elbow90','90°弯头'],['reducer','变径']", 'D12 地图提示配件摘要');

console.log('E. 需求 D 主管编辑');
ok(/class="pp-btn pp-btn-main-draw" data-mode="manualMain"/.test(idxHtml), 'E13 手绘主管按钮专属类');
ok(/<button class="pp-btn" data-mode="editMain" id="ppMainEditBtn"/.test(idxHtml), 'E13 主管编辑按钮');
has(pe, 'function ppMainEditHitAt(world){', 'E14 命中函数');
has(pe, 'function ppMainEditCommit(idx,vi,snap){', 'E14 提交函数');
/* [v1154 口径移交] 落定值由 snap 收窄为 __snapV（只有阀门吸附进注册表，节点/端点/支管起点
   只改坐标不写 vi，否则重锚查不到 valves[vi] 会整条判 stale）。 */
ok(/pts\[vi\]=__snapV\?\{pi:vi,vi:__snapV\.vi,x:__snapV\.x,y:__snapV\.y\}:null;/.test(pe), 'E14 points 对位更新');
ok(/meta\.anchors=\[pts\[0\]\|\|null,pts\[L\.length-1\]\|\|null\];/.test(pe), 'E14 anchors 首末同步');
has(pe, "ppCommitCutDragSnapshots(__pre,__single,'main-edit')", 'E14 事务同口径');
ok(/if\(ppState\.mode==='editMain'\)\{\s*\n\s*var __meh=ppMainEditHitAt/.test(pe), 'E14 mousedown 分支');
ok(/if\(ppState\.dragMainEdit\)\{\s*\n\s*var __mw=ppToMeters/.test(pe), 'E14 mousemove 分支');
ok(/if\(ppState\.dragMainEdit\)\{\s*\n\s*var __de=ppState\.dragMainEdit;/.test(pe), 'E14 mouseup 分支');
ok(/!ppState\.dragCut&&!ppState\.dragCoupler&&!ppState\.dragMainEdit\)\{/.test(pe), 'E14 平移阈值排除拖拽');
ok(pe.indexOf("editMain'&&!(__mm&&__mm.stale))") >= 0 || pe.indexOf("editMain'&&!__tlHidMain") >= 0, 'E14 渲染手柄');
ok(/for\(var __evi=0;__evi<l\.length;__evi\+\+\)/.test(pe), 'E14 渲染手柄循环');
ok(/if\(e\.code==='Escape'&&ppState\.mode==='editMain'/.test(pe), 'E14 Esc 退出');
const s1 = read('mod/style-01.css');
has(s1, '#pipePlanSection #ppToolbar>.pp-btn-main-draw{', 'E15 专属样式');

console.log('');
console.log('v1143 结构锁：' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
