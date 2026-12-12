#!/usr/bin/env node
/* v1165 —— 「主管编辑」按钮换专属图标（用户 2026-12-12「主管编辑的按钮图标换下」）
   病根：工具轨「手绘主管」与「主管编辑」两钮并排，原先都按 BY_LABEL /主管/
   落到 main（直管+箭头）——并排两个同图标等于没有图标。
   修法：P 新增 mainedit（折线 + 顶点小圆，即编辑态顶点手柄的样子），
   ppMainEditBtn 走 BY_ID 精确表拿 mainedit；「手绘主管」仍走标签规则拿 main。 */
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

test('② ppMainEditBtn 走 BY_ID 精确表拿到 mainedit', () => {
  assert.equal(I.nameFor('ppMainEditBtn', '主管编辑'), 'mainedit',
    '主管编辑按钮没走 BY_ID 精确表');
  /* 源码锁：BY_ID 里必须显式登记，防止将来表重排后回落到 /主管/ → main */
  assert.match(iconSrc, /ppMainEditBtn:'mainedit'/, 'BY_ID 缺 ppMainEditBtn 登记');
});

test('③ 「手绘主管」不受影响：仍拿 main，且 index.html 里两钮 id/文案未动', () => {
  assert.equal(I.nameFor('ppManualMainBtn', '手绘主管'), 'main', '手绘主管图标被误改');
  const html = read('index.html');
  assert.match(html, /data-mode="manualMain" id="ppManualMainBtn"[^>]*>手绘主管</, '手绘主管按钮结构');
  assert.match(html, /data-mode="editMain" id="ppMainEditBtn"/, '主管编辑按钮结构');
});
