#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1124_component_valve.test.cjs — v1124 阀门组件化回归锁 + 版本串
   ------------------------------------------------------------
   用户要求：「箭头指向的主管跟支管连接的阀门改为一个组件，这个组件
   可以根据我的需要变换样式，在顶部绘图工具栏放一个组件调出面板，
   将来我可能有各种各样的组件，注意这个组件要进入清单统计」。
   ① RY_COMPONENTS 注册表（valve 4 样式：electric/ball/gate/butterfly），
     RY_COMPONENT_STYLE 当前选择（localStorage runye_component_style 持久化）；
   ② ryValveGlyph 按 ctx 分发 canvas/SVG，electric 分支保持旧像素口径
     （RY_VALVE 单一来源不变，旧图兼容）；
   ③ 工具栏 #ryComponentBtn（components 图标）→ ryComponentPanel 面板
     （改径结果同款外壳，样式预览点选）；
   ④ 材料清单 zoneValve 行名读 ryValveComponentName() 跟随样式（数量/口径不变）。
   本文件持有当前版本串断言（v1124-component-valve）。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const i09 = read('mod/inline-09.js');
const i27 = read('mod/inline-27.js');
const icons = read('mod/ry-icons.js');
const html = read('index.html');
const sw = read('sw.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1124_component_valve]');

/* ① 注册表与当前样式 */
ok('RY_COMPONENTS 注册表：valve 组件 4 种样式（electric/ball/gate/butterfly）', () => {
  assert.ok(i09.includes('window.RY_COMPONENTS = {'), '注册表缺失');
  for (const id of ['electric', 'ball', 'gate', 'butterfly']) {
    assert.ok(i09.includes("id: '" + id + "'"), '样式 ' + id + ' 缺失');
  }
  assert.ok(i09.includes("name: '电动阀'"), '电动阀名缺失');
  assert.ok(i09.includes("name: '球阀'"), '球阀名缺失');
  assert.ok(i09.includes("name: '闸阀'"), '闸阀名缺失');
  assert.ok(i09.includes("name: '蝶阀'"), '蝶阀名缺失');
});

ok('RY_COMPONENT_STYLE 默认 electric（旧图兼容），localStorage 载入有合法性校验', () => {
  assert.ok(i09.includes("window.RY_COMPONENT_STYLE = { valve: 'electric' };"), '默认样式非 electric');
  assert.ok(i09.includes("localStorage.getItem('runye_component_style')"), 'localStorage 载入缺失');
  /* 载入前必须校验样式 id 在注册表内（防脏数据毒化渲染） */
  const loadBlock = i09.slice(i09.indexOf("_savedCs = JSON.parse"), i09.indexOf('window.rySetComponentStyle'));
  assert.ok(loadBlock.includes('.some('), 'localStorage 载入缺样式合法性校验');
});

/* ② 设置与分发 API */
ok('rySetComponentStyle 校验后持久化；非法样式返回 false', () => {
  assert.ok(i09.includes('window.rySetComponentStyle = function (kind, styleId)'), 'rySetComponentStyle 缺失');
  const fnBody = i09.slice(i09.indexOf('window.rySetComponentStyle = function'), i09.indexOf('window.ryValveComponentName'));
  assert.ok(fnBody.includes("localStorage.setItem('runye_component_style'"), '选择未持久化');
  assert.ok(fnBody.includes('.some('), '设置前缺样式校验');
  assert.ok(fnBody.includes('return false'), '缺非法样式拒绝分支');
});

ok('ryValveGlyph 按 ctx 分发 canvas/SVG 两分支；electric 分支保持旧像素口径', () => {
  assert.ok(i09.includes('window.ryValveGlyph = function (ctx, x, y)'), 'ryValveGlyph 缺失');
  const fnBody = i09.slice(i09.indexOf('window.ryValveGlyph = function'), i09.indexOf('window.ryValveSVG'));
  assert.ok(fnBody.includes("styleId === 'ball'"), 'ball 分支缺失');
  assert.ok(fnBody.includes("styleId === 'gate'"), 'gate 分支缺失');
  assert.ok(fnBody.includes("styleId === 'butterfly'"), 'butterfly 分支缺失');
  /* RY_VALVE 单一来源不变（三处共用符号的根基） */
  assert.ok(i09.includes("window.RY_VALVE = { r: 6.5, x: 3.6, xsw: 1.4, ring: 2, c: '#ef4444' };"), 'RY_VALVE 基准被动过');
});

ok('ryValveSVG / ryValveCanvas 统一走 ryValveGlyph 分发（三处渲染单一来源）', () => {
  assert.ok(i09.includes('return window.ryValveGlyph(null, cx, cy);'), 'ryValveSVG 未走分发');
  assert.ok(i09.includes('window.ryValveGlyph(ctx, x, y);'), 'ryValveCanvas 未走分发');
  assert.ok(!/ryValveSVG = function[\s\S]{0,400}?lineCap/.test(i09), 'ryValveSVG 内残留旧绘制实现');
});

/* ③ 清单行名跟随 */
ok('材料清单 zoneValve 行名读 ryValveComponentName 跟随样式（数量/口径结构不变）', () => {
  assert.ok(i09.includes("autoFitRows('zoneValve','分区'+((window.RY_COMPONENTS&&window.ryValveComponentName)?window.ryValveComponentName('valve'):'电动阀')"),
    '清单行名未跟随组件样式');
});

/* ④ 工具栏按钮 + 图标 + 面板 */
ok('工具栏 #ryComponentBtn 按钮（调出组件面板）', () => {
  assert.ok(html.includes('id="ryComponentBtn"'), '按钮缺失');
  assert.ok(html.includes('window.ryComponentPanel&amp;&amp;window.ryComponentPanel.toggle()'), 'onclick 未接 ryComponentPanel.toggle');
});

ok('ry-icons：components 图形 + ryComponentBtn 映射', () => {
  assert.ok(icons.includes("components: '<rect x=\"3.5\" y=\"12.5\" width=\"8\" height=\"8\"/><rect x=\"12.5\" y=\"3.5\" width=\"8\" height=\"8\"/>'"), 'components 图形缺失');
  assert.ok(icons.includes("ryComponentBtn:'components'"), 'BY_ID 映射缺失');
});

ok('ryComponentPanel：改径结果同款外壳（fixed/290px/标题+✕），点选样式回写+三处重绘', () => {
  assert.ok(i27.includes('window.ryComponentPanel = {'), '面板 API 缺失');
  const panelBody = i27.slice(i27.indexOf('var compBox = null;'), i27.indexOf('function apply(view, pid, od)'));
  assert.ok(panelBody.includes("compBox.id = 'ryComponentPanel'"), '面板 DOM id 缺失');
  assert.ok(panelBody.includes('position:fixed;top:64px;right:16px'), '面板定位与改径结果家族不一致');
  assert.ok(panelBody.includes('data-rycomp-close'), '✕ 关闭缺失');
  /* 点选后：rySetComponentStyle → 刷新面板 + 二级画布 + 三级/地图跟随 */
  const apiBody = i27.slice(i27.indexOf('window.ryComponentPanel = {'));
  assert.ok(apiBody.includes('rySetComponentStyle'), '点选未回写样式');
  assert.ok(apiBody.includes('ppRender'), '点选后未重绘二级画布');
  assert.ok(apiBody.includes('rerenderKeepView'), '点选后未重绘地图/工作区');
});

/* ⑤ 版本串（本测试持有，v1125 起移交） */
ok('版本串 v1124-component-valve：index.html 26 处 + sw.js VERSION + 4 个关联文件', () => {
  const count = (html.match(/1124-component-valve/g) || []).length;
  assert.strictEqual(count, 26, 'index.html 版本串应为 26 处，实际 ' + count);
  assert.ok(sw.includes("const VERSION = 'v1124-component-valve';"), 'sw.js VERSION 未抬到 v1124');
  for (const p of ['core/bootstrap.js', 'terrain/index.html', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
    assert.ok(read(p).includes('1124-component-valve'), p + ' 版本串未同步');
  }
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
