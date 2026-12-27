#!/usr/bin/env node
/* [v1392] 多地形规划左栏滚动条改到最短（0，隐藏原生条、保留滚动）契约。
   用户 2026-12-27 截图反馈「左侧工具栏的滚动条太长了，改到最短」。
   Chromium 原生垂直 thumb 长度 = clientHeight/scrollHeight 比例，CSS 不可压短；
   故只在 #terrainSection .t-side 上收为 0，不动全站 4px 滚动条与大田左栏。 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const tCss = fs.readFileSync(path.join(ROOT, 'terrain/terrain.css'), 'utf8');
const theme = fs.readFileSync(path.join(ROOT, 'runye-theme.css'), 'utf8');
const panel = fs.readFileSync(path.join(ROOT, 'mod/ry-panel.css'), 'utf8');
const SEC = '/* [v1392 用户指令';
const i = tCss.indexOf(SEC);
assert.ok(i > 0, '找不到 [v1392] 滚动条收口段');
const section = tCss.slice(i, tCss.indexOf('.t-grip', i));

test('① #terrainSection .t-side 原生滚动条收为最短（0）：标准属性 + webkit 双通道', () => {
  assert.match(section, /#terrainSection \.t-side\{scrollbar-width:none;-ms-overflow-style:none\}/,
    '标准/IEDoc 通道隐藏原生滚动条');
  assert.match(section, /#terrainSection \.t-side::-webkit-scrollbar\{display:none\}/,
    'webkit 通道隐藏原生滚动条');
  assert.equal((section.match(/!important/g) || []).length, 0, '零强声明');
});

test('② 滚动能力保留：overflow-y:auto 与 overscroll-behavior 未动', () => {
  const rule = tCss.slice(tCss.indexOf('.t-side{'), tCss.indexOf('.t-side>*'));
  assert.match(rule, /overflow-y\s*:\s*auto/, '左栏仍可滚动');
  assert.match(rule, /overscroll-behavior\s*:\s*contain/, '滚动边界未动');
});

test('③ 作用域隔离：全站 4px 细条与大田左栏滚动条均未受影响', () => {
  assert.match(theme, /\*::-webkit-scrollbar\{width:var\(--ry-scroll-w\)/, '全站 4px 细滚动条令牌仍在');
  assert.match(panel, /\.pp-side::-webkit-scrollbar\{width:5px;height:5px\}/, '大田 .pp-side 滚动条未动');
  assert.ok(!/#ryCadSide[\s\S]{0,80}scrollbar-width\s*:\s*none/.test(panel), '大田 #ryCadSide 未被隐藏');
});
