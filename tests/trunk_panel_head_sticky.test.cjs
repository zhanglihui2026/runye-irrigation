'use strict';
/* tests/trunk_panel_head_sticky.test.cjs —— 「总管参数设置」面板滚动时标题锁顶（v958）
 *
 * 用户 2026-11-04：「总管参数设置滚动时 标题锁定不能跟着滚动。」
 *
 * 关键取舍（写在这里防止以后有人"优化"掉）：
 *   ✔ 用 `position:sticky` —— **滚动容器仍是面板本身**，所有子元素宽度与改前逐像素相同。
 *   ✘ 不要把面板拆成「flex 三段 + .tp-body 自己滚」：body 一旦有自己的滚动条，
 *     值列立刻窄 8~15px（Chrome classic scrollbar），而 v956 刚量过
 *     「510.4 m · 地图实测 · 5.35 m」正好塞满 150px，一窄就重新折行。
 *
 * 钉四件事：sticky+top:0 / 有 z-index（不然滚过去的字会叠在标题上）/
 *           滚动容器没换（sticky 在 overflow:visible 的父级里不生效）/ 不许用 absolute/fixed 顶替。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'mod', 'online-map.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/* [v1252] 面板内容样式 scope 从 #onlineMapSection 扩为 :is(#onlineMapSection,#pipePlanSection)
   （同一份 .tp-* 规则同时服务地图页悬浮与规划页左栏），选择器前缀统一走这里。
   [v1264 口径移交] 再扩入 #ryCadSide —— 左栏宿主 #ppTrunkPanelHost 在 #ryCadSide
   （不在 #pipePlanSection 子树内），不扩容则整套面板规则在左栏是死规则。 */
const SCOPE = ':is(#onlineMapSection,#pipePlanSection,#ryCadSide) .ry-trunk-panel';

function ruleOf(sel, from) {
  const i = css.indexOf(sel, from || 0);
  assert.ok(i >= 0, '缺少规则 ' + sel);
  return css.slice(i, css.indexOf('}', i));
}

test('① 标题栏 sticky 到顶部（滚动时不动；[v1264] 三容器 scope 同规则）', () => {
  const head = ruleOf(SCOPE + ' .tp-head{');
  assert.ok(/position:\s*sticky/.test(head), '标题栏必须 position:sticky（否则跟着内容一起滚走）');
  assert.ok(/top:\s*0(px)?[;}]/.test(head), '缺 top:0（sticky 没有 top 就不粘）');
});

test('② sticky 元素必须有 z-index，否则滚过去的正文压在标题上', () => {
  const head = ruleOf(SCOPE + ' .tp-head{');
  const m = /z-index:\s*(-?\d+)/.exec(head);
  assert.ok(m, '缺 z-index');
  assert.ok(Number(m[1]) >= 1, 'z-index 必须 ≥1，实际 ' + m[1]);
});

test('③ 滚动容器仍然是面板本身（sticky 只在真滚动容器里生效；[v1252] 地图页面板保留）', () => {
  const panel = ruleOf('#onlineMapSection .ry-trunk-panel{');
  assert.ok(/overflow-y:\s*auto/.test(panel), '地图页面板必须保留 overflow-y:auto —— 换成 hidden 就没有滚动容器，sticky 不生效');
  assert.equal(/\.tp-body\{[^}]*overflow-y:\s*auto/.test(css), false,
    '不许给 .tp-body 自己加 overflow-y:auto（会多一条 8~15px 滚动条，值列变窄 ⇒ 损失拆分行重新折行）');
});

test('④ 不许用 absolute / fixed 顶替（会脱离文档流，折叠与拖动都会错位）', () => {
  const head = ruleOf(SCOPE + ' .tp-head{');
  assert.equal(/position:\s*(absolute|fixed)/.test(head), false, '标题栏不许 absolute/fixed，只能 sticky');
  /* [v1252→v1264] 规划页/左栏面板是静态流式（无内部滚动），.tp-head 用 relative 覆盖 sticky ——
     这是有意例外，钉住防止有人误删或改成 absolute。 */
  const ppHead = ruleOf(':is(#pipePlanSection,#ryCadSide) .ry-trunk-panel .tp-head{');
  assert.ok(/position:\s*relative/.test(ppHead), '规划页/左栏 .tp-head 覆盖必须是 relative（静态流式无滚动容器，sticky 无意义）');
});
