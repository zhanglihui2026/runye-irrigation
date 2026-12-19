#!/usr/bin/env node
/* v1168-zone-first：主线口径「初始只是地块，先画曲线分区出面积，再按面积定灌溉方式」。
   ① 喷灌布置叠加（spOverlay）已随 v1211 山地简化整体退役（防回潮断言）；
   ② 第②步分区参数表每区行显示面积（t-zp-area，MountainG.areaM2 同源）；
   ③ 第②步提示文案对齐主线；④ 面积徽标样式。 */
'use strict';
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('ok - ' + name); }
  else { fail++; console.log('FAIL - ' + name); }
}

/* ① [v1211 接手山地简化批次] 喷灌独立估算与布置叠加已整体退役（agent 批次拍板「Legacy standalone
   sprinkler workflow is retired from this page」）：spOverlay 与 sprinklerLayout 叠加绘制撤出山地页。
   防回潮：旧喷灌入口不再出现在分区参数表，只保留滴灌。 */
const idx = fs.readFileSync(path.join(R, 'terrain/index.html'), 'utf8');
t('spOverlay 输入框已退役（不得回流）', !idx.includes('id="spOverlay"'));
t('spLegend 图例已退役（不得回流）', !idx.includes('id="spLegend"'));
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');
t('sprinklerLayout 叠加绘制已随退役删除（防止复活）',
  !/if \(\$\('spOverlay'\) && \$\('spOverlay'\)\.checked\) \{/.test(ui) && !ui.includes('D.sprinklerLayout(polys, spRead())'));

/* ② 第②步参数表每区行显示面积 */
t('mountainRenderZoneParams 行内加面积徽标 t-zp-area',
  /data-zp-zone[\s\S]{0,400}t-zp-area/.test(ui) || /t-zp-area/.test(ui) && /areaMu/.test(ui));
t('面积与地图标注同源：MountainG.areaM2(z.polygon)',
  ui.includes('var area = MountainG && MountainG.irrigationArea(z.polygon, state.mountain.site)'));
t('面积按亩显示（/666.67 + toFixed）',
  ui.includes("(area / 666.67).toFixed(2) + ' 亩</span>'"));
t('逐区喷灌模式与重复压力输入已取消', !ui.includes('data-zp-mode') && !ui.includes('data-zp-headflow') && !ui.includes('data-zp-pressure'));

/* ③ 第②步提示文案对齐主线口径（[v1212] 提示改为滴灌参数保存口径） */
t('第②步提示：填滴灌参数并保存计算分区流量',
  ui.includes("第②步：填滴灌参数（三项默认 + 逐区可改），保存并计算分区流量"));

/* ④ 面积徽标样式 */
const css = fs.readFileSync(path.join(R, 'terrain/terrain.css'), 'utf8');
t('terrain.css 有 .t-zp-area 样式（无 border-radius）',
  /\.t-zone-param-row \.t-zp-head \.t-zp-area\{/.test(css) && !/t-zp-area[^}]*border-radius/.test(css));

/* ⑤ terrain-ui.js 必须能过 node 语法检查（v1168 开发中曾把拼接处截断出语法错误） */
const { execFileSync } = require('child_process');
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
