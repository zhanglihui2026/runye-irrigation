#!/usr/bin/env node
/* v1168-zone-first：主线口径「初始只是地块，先画曲线分区出面积，再按面积定灌溉方式」。
   ① 喷灌布置叠加（spOverlay）已随 v1211 山地简化整体退役（防回潮断言）；
   ② [v1255] 灌溉参数「彻底精简」：逐区参数行/面积徽标/批量复制整批取消，
      只留全局三项（滴带距/滴头距/滴头流量）——本文件原锁的 t-zp-area 徽标
      与逐区渲染随之退役，改为防回潮断言。 */
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('ok - ' + name); }
  else { fail++; console.log('FAIL - ' + name); }
}

/* ① [v1211 接手山地简化批次] 喷灌独立估算与布置叠加已整体退役（agent 批次拍板「Legacy standalone
   sprinkler workflow is retired from this page」）：spOverlay 与 sprinklerLayout 叠加绘制撤出山地页。 */
const idx = fs.readFileSync(path.join(R, 'terrain/index.html'), 'utf8');
t('spOverlay 输入框已退役（不得回流）', !idx.includes('id="spOverlay"'));
t('spLegend 图例已退役（不得回流）', !idx.includes('id="spLegend"'));
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');
t('sprinklerLayout 叠加绘制已随退役删除（防止复活）',
  !/if \(\$\('spOverlay'\) && \$\('spOverlay'\)\.checked\) \{/.test(ui) && !ui.includes('D.sprinklerLayout(polys, spRead())'));

/* ② [v1255] 逐区参数行整批退役（用户拍板「彻底精简」：一般用不到每区独立参数） */
t('逐区参数渲染/默认值/批量复制函数已删除（不得复活）',
  !ui.includes('mountainRenderZoneParams') && !ui.includes('mountainZoneParamDefaults') &&
  !ui.includes('mountainBatchZoneParams') && !ui.includes('mountainZoneParamsSig'));
t('逐区参数行 DOM 挂点与批量按钮已删除（不得回流）',
  !ui.includes('data-zp-') && !ui.includes('mtnZoneParamList') &&
  !idx.includes('mtnZoneParamList') && !idx.includes('mtnBatchAll') && !idx.includes('mtnBatchApply'));
t('保存链路清空逐区覆盖：zoneParams 恒为空对象',
  ui.includes('return { ok: true, agronomy: globals, zoneParams: {}, flow: check };'));

/* ③ 第②步提示文案对齐主线口径（[v1255] 全局三项口径） */
t('第②步提示：填滴灌参数并保存计算分区流量（无逐区可改）',
  ui.includes("第②步：填滴灌参数（三项全局），保存并计算分区流量") && !ui.includes('逐区可改'));

/* ④ 逐区行样式已整块删除（防回潮） */
const css = fs.readFileSync(path.join(R, 'terrain/terrain.css'), 'utf8');
t('terrain.css 无 .t-zone-param-row/.t-zp-* 规则（v1255 删除后不得回流）',
  !css.includes('.t-zone-param-row') && !css.includes('.t-zp-'));

/* ⑤ terrain-ui.js 必须能过 node 语法检查（v1168 开发中曾把拼接处截断出语法错误） */
const { execFileSync } = require('child_process');
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
