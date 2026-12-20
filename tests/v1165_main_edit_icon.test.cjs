#!/usr/bin/env node
/* v1165 —— 「主管编辑」按钮换专属图标（用户 2026-12-12「主管编辑的按钮图标换下」）
   ……
   [v1267 口径移交] 用户指令改为文字钮「管道编辑」（主管+总管都编辑）⇒ BY_ID 映射撤下，
   ry-icons/inline-18 两处循环加文字钮例外；ICON 库的 mainedit 笔画本身保留（可能他处复用）。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const iconSrc = read('mod/ry-icons.js');

/* --- 最小 window/document 桩，真实加载 UMD --- */
globalThis.window = globalThis;
globalThis.document = {
  querySelectorAll: () => [],
  createElement: () => ({ style: {} }),
  addEventListener() {}
};
require('../mod/ry-icons.js');
const I = globalThis.RyIcons;

test('① 图标库新增 mainedit，且与 main 是两个不同图标', () => {
  assert.ok(I.names.includes('mainedit'), 'P 里没有 mainedit');
  assert.notEqual(I.svgFor('mainedit'), I.svgFor('main'), 'mainedit 不能和 main 同一笔画');
  const svg = I.svgFor('mainedit');
  assert.match(svg, /<svg class="ry-ico" viewBox="0 0 24 24"/, '未按统一 24×24 网格渲染');
  assert.equal((svg.match(/<circle /g) || []).length, 4, '顶点手柄小圆必须是 4 个');
  assert.match(svg, /<path d="M4 18.6h7.4V5.4H20"/, '折线主体缺失');
});

test('② ppMainEditBtn 已撤图标走文字钮「管道编辑」（v1267 口径移交）', () => {
  assert.equal(iconSrc.includes("ppMainEditBtn:'mainedit'"), false, 'BY_ID 映射应已撤下');
  assert.match(iconSrc, /if\(button\.id === 'ppMainEditBtn'\) return;/, 'ry-icons 文字钮例外缺失');
  assert.match(read('mod/inline-18.js'), /if\(button\.id==='ppMainEditBtn'\)return;/, 'inline-18 文字钮例外缺失');
  const html = read('index.html');
  assert.match(html, /data-mode="editMain" id="ppMainEditBtn"[\s\S]{0,220}>管道编辑<\/button>/, '文案应改为管道编辑');
  assert.match(read('mod/style-01.css'), /#pipePlanSection #ppMainEditBtn\{/, '文字钮样式缺失');
});

test('③ 「手绘主管」不受影响：仍拿 main，且 index.html 里两钮 id/文案未动', () => {
  assert.equal(I.nameFor('ppManualMainBtn', '手绘主管'), 'main', '手绘主管图标被误改');
  const html = read('index.html');
  assert.match(html, /data-mode="manualMain" id="ppManualMainBtn"[^>]*>手绘主管</, '手绘主管按钮结构');
  assert.match(html, /data-mode="editMain" id="ppMainEditBtn"/, '主管编辑按钮结构');
});
