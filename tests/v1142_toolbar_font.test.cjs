'use strict';
/* tests/v1142_toolbar_font.test.cjs —— 左侧工具栏字号层级锁（v1142）
 *
 * 背景（用户 2026-12-06）：「左侧工具栏的文字大小不能大于导航栏，现在工具栏的文字
 * 分为几级？」实测（computed，playwright）：导航栏 .fn-link=13px/500；工具栏内
 * 5 级文字 13（面板头）/12（分组标题）/11（正文主力）/10.5（提示）/10（空状态），
 * 15px 仅「«」图标。唯一超层漏网：.pp-plan-bar 主区口径 13px 漏进工具栏
 * （「面积成组」行，经 ry-cad-toolbar 搬进 #ryCadGrpDemo，不在 .pp-side 里），
 * 与导航栏持平且比周围 11px 正文大两级 ⇒ 压回 11px。
 *
 * 钉住契约：
 *   ① 工具栏内 .pp-plan-bar / .pp-plan-item 压 11px（#ryCadSide 全作用域）。
 *   ② 分组标题 summary 12px、面板头 #ryCadSideGrip ≤13px（与导航栏持平，不大于）。
 *   ③ 主区（#tlPipePlanSection 等）.pp-plan-bar 13px 口径不受影响（只压工具栏作用域）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const panel = read('mod/ry-panel.css');
const style01 = read('mod/style-01.css');

test('① 工具栏内 pp-plan-bar/pp-plan-item 压回 11px（#ryCadSide 全作用域，含搬进轮灌演示组的行）', () => {
  assert.ok(panel.includes('#ryCadSide .pp-plan-bar{ font-size:11px; }'), '.pp-plan-bar 11px 压制缺失');
  assert.ok(panel.includes('#ryCadSide .pp-plan-item{ font-size:11px; }'), '.pp-plan-item 11px 压制缺失');
  assert.ok(panel.includes('[v1142]'), '修复注释在位');
  /* 新压制规则必须排在既有 .pp-side 作用域规则之后（后者压不到 #ryCadDemoBody），
     且特异性 #id 类选择器保证全工具栏生效 */
  const atBar = panel.indexOf('#ryCadSide .pp-plan-bar{ font-size:11px; }');
  const atItem = panel.indexOf('#ryCadSide .pp-plan-item{ font-size:11px; }');
  assert.ok(atBar > 0 && atItem > atBar, '压制规则位于文件后部（覆盖既有规则）');
});

/* [v1183 契约演进] 分组标题/面板头字号收编进 style-01 末尾「pp 左侧工具栏字号单源块」
   （一律 10.5px，不得大于栏头）；ry-panel.css 本体不再声明 font-size。
   本用例锁新契约：本体无字号声明 + 单源块含对应选择器与 10.5px 终值。 */
const style01Lf = style01.replace(/\r\n/g, '\n');
const singleSrcStart = style01Lf.indexOf('pp 左侧工具栏字号单源块');
const singleSrc = singleSrcStart >= 0
  ? style01Lf.slice(singleSrcStart, style01Lf.indexOf('font-size:10.5px;', singleSrcStart))
  : '';

test('② 分组标题/面板头：本体无字号，单源块供给 10.5px（不大于栏头）', () => {
  const summary = panel.match(/#ryCadSide \.ry-cad-grp>summary\{[^}]*\}/);
  assert.ok(summary, '分组标题 summary 规则存在');
  assert.ok(!/font-size/.test(summary[0]), 'ry-panel.css summary 不再自带 font-size（v1183 收编单源块）');
  const grip = panel.match(/#ryCadSideGrip\{[^}]*\}/);
  assert.ok(grip, '#ryCadSideGrip 规则存在');
  const m = grip[0].match(/font-size:\s*([\d.]+)px/);
  assert.ok(!m || parseFloat(m[1]) <= 13, '面板头若自带字号须 ≤13px；v1183 起应交给单源块');
  assert.ok(singleSrc.length > 200, 'style-01 单源块在位');
  assert.ok(/\.ry-cad-grp>summary/.test(singleSrc), '单源块含分组标题选择器');
  assert.ok(singleSrc.includes('#ryCadSideGrip'), '单源块含面板头选择器');
});

test('③ 主区 .pp-plan-bar 13px 口径不受影响（只压工具栏作用域；EOL 容忍）', () => {
  assert.ok(style01Lf.includes('.pp-plan-bar{\n  display:flex;align-items:center;gap:12px;flex-wrap:wrap;\n  padding:10px 14px;margin-bottom:12px;font-size:13px;\n}'),
    'style-01.css 主区 .pp-plan-bar 13px 原样保留');
  assert.ok(!style01Lf.includes('#ryCadSide .pp-plan-bar'), '压制规则只进 ry-panel.css，不混主区样式');
});
