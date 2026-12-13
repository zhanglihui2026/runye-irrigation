#!/usr/bin/env node
/* v1168-zone-first：主线口径「初始只是地块，先画曲线分区出面积，再按面积定灌溉方式」。
   ① 喷灌布置叠加（spOverlay）默认不勾选——地块一进来不再自动铺满喷头/支管/干管；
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

/* ① spOverlay 默认不勾选 */
const idx = fs.readFileSync(path.join(R, 'terrain/index.html'), 'utf8');
const mSp = idx.match(/<input type="checkbox" id="spOverlay"[^>]*>/);
t('spOverlay 输入框存在', !!mSp);
t('spOverlay 无默认 checked（初始不自动布置喷淋）', !!mSp && !/checked/.test(mSp[0]));

/* 喷灌布置叠加的绘制入口仍在（功能保留，只是默认关）：勾选时才走 sprinklerLayout */
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');
t('sprinklerLayout 叠加绘制仍由 spOverlay.checked 门控（功能未退役）',
  /if \(\$\('spOverlay'\) && \$\('spOverlay'\)\.checked\) \{/.test(ui) && ui.includes('D.sprinklerLayout(polys, spRead())'));

/* ② 第②步参数表每区行显示面积 */
t('mountainRenderZoneParams 行内加面积徽标 t-zp-area',
  /data-zp-zone[\s\S]{0,400}t-zp-area/.test(ui) || /t-zp-area/.test(ui) && /areaMu/.test(ui));
t('面积与地图标注同源：MountainG.areaM2(z.polygon)',
  ui.includes('MountainG.areaM2(z.polygon)') && /areaMu\s*=\s*\(typeof MountainG !== 'undefined'/.test(ui));
t('面积按亩显示（/666.67 + toFixed）',
  /areaMu != null && isFinite\(areaMu\) \? '<span class="t-zp-area">' \+ areaMu\.toFixed\(2\) \+ ' 亩/.test(ui));

/* ③ 第②步提示文案对齐主线口径 */
t('第②步提示：先看分区面积，再定灌溉方式',
  ui.includes("第②步：先看各分区面积，再逐区定灌溉方式（滴灌/喷灌）并填参数"));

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
