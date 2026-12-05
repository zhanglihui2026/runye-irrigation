#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1126_electric_bolt.test.cjs — v1126 电动阀符号改闪电 结构回归锁
   ------------------------------------------------------------
   用户选定方案A：「电动阀现状默认哪个 不好，换个样式表示」。
   ① electric 分支符号红⊗ → 红圈内白色闪电（canvas fill + SVG polygon 双分支）；
   ② 原红⊗保留为新增样式「通用阀」（cross），符号与 v1124 电动阀逐字节一致；
   ③ 材料清单 zoneValve 行规格去掉过时的「· 电动」后缀（行名已跟随样式）。
   注：并发山地会话占用共享工作区版本串（v1125-mountain-toolbar），自本版起
   版本串断言不再写入测试文件（版本沿革由提交信息与项目记忆记录）；
   本文件只锁 mod/inline-09.js 结构。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const i09 = read('mod/inline-09.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1126_electric_bolt]');

ok('注册表 5 样式：新增「通用阀」cross，electric 描述改为闪电', () => {
  for (const id of ['electric', 'ball', 'gate', 'butterfly', 'cross']) {
    assert.ok(i09.includes("id: '" + id + "'"), '样式 ' + id + ' 缺失');
  }
  assert.ok(i09.includes("name: '通用阀'"), '通用阀缺失');
  assert.ok(i09.includes("desc: '红圈白色闪电（电驱动）'"), 'electric 描述未改为闪电');
});

ok('默认样式仍为 electric，localStorage 载入校验不变', () => {
  assert.ok(i09.includes("window.RY_COMPONENT_STYLE = { valve: 'electric' };"), '默认样式被动过');
  assert.ok(i09.includes("localStorage.getItem('runye_component_style')"), 'localStorage 载入缺失');
});

ok('SVG electric 分支输出白色闪电多边形', () => {
  const svgBody = i09.slice(i09.indexOf('window.ryValveGlyph = function'), i09.indexOf('window.ryValveSVG'));
  assert.ok(svgBody.includes("'<polygon points=\"' + n(x + 0.9) + ',' + n(y - 3.4)"), 'SVG 闪电多边形缺失');
  assert.ok(svgBody.includes('fill="#fff" stroke="none"'), '闪电未用白色填充');
});

ok('canvas electric 分支绘制闪电（fill 后恢复红底色）', () => {
  const cvsBody = i09.slice(i09.indexOf('if (ctx) {'), i09.indexOf('window.ryValveSVG'));
  assert.ok(cvsBody.includes('ctx.moveTo(x + 0.9, y - 3.4)'), 'canvas 闪电路径缺失');
  assert.ok(cvsBody.includes('ctx.closePath(); ctx.fill();'), '闪电未闭合填充');
  assert.ok(cvsBody.includes('ctx.fillStyle = V.c;'), 'fill 后未恢复红底色');
});

ok('cross「通用阀」双分支保持 v1124 电动阀旧符号（红⊗）逐字节口径', () => {
  const svgBody = i09.slice(i09.indexOf('window.ryValveGlyph = function'), i09.indexOf('window.ryValveSVG'));
  const cvsBody = i09.slice(i09.indexOf('if (ctx) {'), i09.indexOf('window.ryValveSVG'));
  assert.ok(svgBody.includes("} else if (styleId === 'cross') {"), 'SVG cross 分支缺失');
  assert.ok(cvsBody.includes("else if (styleId === 'cross') {"), 'canvas cross 分支缺失');
  assert.ok(svgBody.includes('} else if (styleId === \'cross\') {\n    s += \'<line x1="\' + n(x - V.x)'), 'SVG cross 未保持旧两线输出');
  assert.ok(cvsBody.includes("ctx.moveTo(x - V.x, y - V.x); ctx.lineTo(x + V.x, y + V.x);\n      ctx.moveTo(x + V.x, y - V.x); ctx.lineTo(x - V.x, y + V.x); ctx.stroke();"), 'canvas cross 未保持旧交叉线');
});

ok('材料清单 zoneValve 行规格去掉过时「· 电动」后缀', () => {
  assert.ok(i09.includes(",'Ø '+specBranchOd+' mm',zoneValveN)"), 'zoneValve 规格未清理');
  assert.ok(!i09.includes("'Ø '+specBranchOd+' mm · 电动'"), '「· 电动」后缀残留');
});

ok('其余样式分支（ball/gate/butterfly）与 RY_VALVE 单一来源不受影响', () => {
  const fnBody = i09.slice(i09.indexOf('window.ryValveGlyph = function'), i09.indexOf('window.ryValveSVG'));
  for (const id of ['ball', 'gate', 'butterfly']) {
    assert.ok(fnBody.includes("styleId === '" + id + "'"), id + ' 分支缺失');
  }
  assert.ok(i09.includes("window.RY_VALVE = { r: 6.5, x: 3.6, xsw: 1.4, ring: 2, c: '#ef4444' };"), 'RY_VALVE 基准被动过');
});

ok('ryValveGlyph 支持样式覆盖参数；面板预览按本行样式渲染（v1124 缺陷修复）', () => {
  assert.ok(i09.includes('window.ryValveGlyph = function (ctx, x, y, styleOverride)'), '缺 styleOverride 参数');
  assert.ok(i09.includes('styleId = styleOverride || window.RY_COMPONENT_STYLE.valve'), '覆盖优先级不对');
  const i27 = read('mod/inline-27.js');
  assert.ok(i27.includes('window.ryValveGlyph(null, 0, 0, st.id)'), '面板预览未传本行样式');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
