#!/usr/bin/env node
'use strict';
/* [v1000-recipe-library 2026-11-06 用户要求]
   灌溉参数库升级为左栏列表（#ppRecipeLib，像在线地图·地块库）：
   点列表项 = 直接套用（免「调用」按钮）；「💾 存当前」按钮 v1005 起已按用户要求取消，
   保存/改名/删除统一在「设置 → 灌溉参数」；
   悬浮窗「选择方案+调用」行（#ppRecipeBar）退役；
   设置弹窗「灌溉参数」页签（#ryRecipe* + window.RyRecipes）管理能力保持。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('  ok - ' + name); }
  else { fail++; console.error('  FAIL - ' + name); }
}
function stripHtmlComments(s) { return s.replace(/<!--[\s\S]*?-->/g, ''); }
function stripJsComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); }

const htmlCode = stripHtmlComments(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const peCode = stripJsComments(fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8'));
const rp = fs.readFileSync(path.join(ROOT, 'mod/ry-panel.css'), 'utf8');
const i28 = fs.readFileSync(path.join(ROOT, 'mod/inline-28.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

console.log('[rail] 左栏方案库结构');
const libIdx = htmlCode.indexOf('id="ppRecipeLib"');
const sideIdx = htmlCode.indexOf('id="ppSide"');
t('#ppRecipeLib 在 #ppSide 内（组内第一项）', libIdx > sideIdx && htmlCode.indexOf('id="ppRecipeList"', libIdx) > libIdx);
/* [v1005 2026-11-06 用户要求] 「💾 存当前」按钮已从库头部取消，方案保存/改名/删除
   统一走「设置 → 灌溉参数」。plot-editor.js 仍留 if(_saveCur) 空守卫，注释里也留了
   一行恢复说明，故这里用剥离注释后的 htmlCode 做反向断言：DOM 里不应再有该按钮。 */
t('头部不再带「💾 存当前」按钮（v1005 取消，恢复线索仍在注释）',
  !htmlCode.includes('id="ppRecipeSaveCur"'));
t('#ppRecipeStatus 自悬浮窗迁来（id 不变）', libIdx > 0 && htmlCode.indexOf('id="ppRecipeStatus"') > libIdx && htmlCode.indexOf('id="ppRecipeStatus"') < htmlCode.indexOf('id="ppPlanBar"'));
t('列表容器 role=listbox（可访问性）', /id="ppRecipeList" role="listbox"/.test(html));

console.log('[float] 悬浮窗配方行退役');
t('#ppRecipeBar/#ppRecipeSelect/#ppRecipeApply 不再出现在 DOM 层',
  !htmlCode.includes('id="ppRecipeBar"') && !htmlCode.includes('id="ppRecipeSelect"') && !htmlCode.includes('id="ppRecipeApply"'));
t('悬浮窗 10 项输入仍在', htmlCode.includes('id="planTapeLaySide"') && htmlCode.includes('id="planTargetV"'));

console.log('[js] ppRecipeFlow 重构');
t('锚点改为列表容器（下拉不在时不再整体早退）', peCode.includes("var listEl=$('ppRecipeList')") && !peCode.includes("if(!selEl||!$('ppRecipeApply'))return;"));
t('列表点击套用（事件委托 data-rid）', peCode.includes("listEl.addEventListener('click'") && peCode.includes("closest('[data-rid]')"));
t('套用即高亮（lastApplied + aria-selected）', peCode.includes('lastApplied=r.id') && peCode.includes("aria-selected"));
t('「💾 存当前」接线（复用 doSave 同名覆盖语义）', peCode.includes("$('ppRecipeSaveCur')") && /ppRecipeSaveCur.*doSave|doSave.*ppRecipeSaveCur/.test(peCode.replace(/\n/g, '')) || peCode.includes("_saveCur.onclick=function(){doSave();}"));
t('applyParams 单一入口重算链未动', peCode.includes('window.RyPlanParams.set(patch)') && peCode.includes('ppRepartitionDesign({aiApply:true})'));
t('window.RyRecipes API 保持（设置弹窗依赖）', peCode.includes('window.RyRecipes={ read:read, save:doSave, rename:doRename, del:doDel, refresh:refreshSelect }'));
t('XSS 防护：列表项名称经 esc() 转义', peCode.includes("function esc(s)") && peCode.includes('esc(r.name)'));

console.log('[settings] 设置弹窗管理不受影响');
t('#ryRecipe* 页签仍在 inline-28', i28.includes('id="ryRecipeName"') && i28.includes('id="ryRecipeSelect"'));

console.log('[css] 库皮肤（v609 同族作用域）');
const S = ':is(#pipePlanSection,#ryCadSide [data-pp="pipePlanSection"]) .pp-side ';
t('.pp-recipe-lib 一族规则齐全',
  rp.includes(S + '.pp-recipe-lib{') &&
  rp.includes(S + '.pp-recipe-lib-item{') &&
  rp.includes(S + '.pp-recipe-lib-item.selected{') &&
  rp.includes(S + '.pp-recipe-lib-empty{'));
t('选中态 = 淡绿底 + 品牌绿左条', /pp-recipe-lib-item\.selected\{[^}]*#e8f3ec[^}]*#16a34a/.test(rp));
/* [v1001] 文字大小统一：button 字号必须带 !important 压回 typography 全局 13px */
t('列表项/存当前按钮字号带 !important（11px/10px 压回）',
  /pp-recipe-lib-item\{[^}]*font-size:11px !important/.test(rp) &&
  /pp-recipe-lib-save\{[^}]*font-size:10px !important/.test(rp));
/* [v1183 契约演进] 库标题字号收编进 style-01「pp 左侧工具栏字号单源块」（10.5px，栏头同基准）；
   ry-panel.css 本体只留 600 字重（原 11px 声明已删）。本断言锁新契约：本体无字号 + 单源块供给 10.5px。 */
const style01 = fs.readFileSync(path.join(__dirname, '..', 'mod', 'style-01.css'), 'utf8').replace(/\r\n/g, '\n');
const singleSrc = style01.slice(style01.indexOf('pp 左侧工具栏字号单源块'), style01.indexOf('font-size:10.5px;', style01.indexOf('pp 左侧工具栏字号单源块')));
t('库标题字重 600 在位，字号由 style-01 单源块供给（v1183，10.5px）',
  /pp-recipe-lib-title\{[^}]*font-weight:600/.test(rp) &&
  !/pp-recipe-lib-title\{[^}]*font-size/.test(rp) &&
  singleSrc.includes('pp-recipe-lib-title') && singleSrc.length > 200);
t('index.html 内联 style 无 .pp-recipe-lib 新选择器（⑥b）', (() => {
  const blocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1].replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
  return !blocks.includes('.pp-recipe-lib');
})());

/* [v1003] 设置弹窗下拉同步：render() 重建 #ryRecipeSelect 后必须当场 RyRecipes.refresh() 重填，
   否则下拉停留在陈旧快照（用户反馈「设置里的已存方案跟左栏灌溉参数库不同步」的根因） */
t('设置弹窗渲染灌溉页签后当场重填下拉（RyRecipes.refresh）',
  /tab === 'irrig' && window\.RyRecipes && typeof window\.RyRecipes\.refresh === 'function'/.test(i28) &&
  /if \(tab === 'irrig'[^]*?window\.RyRecipes\.refresh\(\);/.test(i28));

console.log('[version] 同抬闸门（动态口径）');
const ver = (sw.match(/const VERSION = '([^']+)'/) || [])[1];
t('sw VERSION 形如 vNNN-xxx', /^v\d+-[a-z0-9-]+$/.test(ver || ''));
const { countHashRefs } = require('./_verhash_lib.cjs');
const vref = countHashRefs(html);
t('index.html ？v= 均为内容哈希（H09 契约，>=24 处）', vref >= 24);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
