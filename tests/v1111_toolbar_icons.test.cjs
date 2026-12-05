'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('v1111 改径结果按钮：专用线性 SVG + BY_ID 精确映射，不再退回字形兜底', () => {
  const icons = read('mod/ry-icons.js');
  /* [v1121 口径移交] 图标由 clipboard（v1111 剪贴板）换为 result（柱状对比图），
     本测试只锁「BY_ID 登记到真实 SVG、不退回字形兜底」；图形断言由 v1121 持有。 */
  assert.match(icons, /tlCalRecallBtn:'result'/, 'BY_ID 未登记 tlCalRecallBtn → result');
  assert.ok(!/tlCalRecallBtn\s*:\s*['"](?:↔|🔧)['"]/.test(icons), '改径结果仍只登记旧字形图标');
  /* 与「生成施工图」的 sheet 区分，避免两个按钮同图标 */
  assert.match(icons, /ppGenerate:'sheet'/, '施工图按钮映射被误改');
});

test('v1111 改径结果按钮：HTML 不依赖 emoji，aria-label 保留可访问名称', () => {
  const html = read('index.html');
  const m = html.match(/<button[^>]*id="tlCalRecallBtn"[\s\S]*?<\/button>/);
  assert.ok(m, '未找到 tlCalRecallBtn 按钮');
  assert.ok(!m[0].includes('📋'), '改径结果按钮仍依赖 emoji 文案');
  assert.match(m[0], /aria-label="改径结果"/, '按钮缺少 aria-label');
  assert.match(m[0], />改径结果<\/button>/, '按钮可见文案应为改径结果');
});

test('v1111 图标装饰顺序：RyIcons.decorate 必须先于旧字形兜底', () => {
  const inline = read('mod/inline-18.js');
  const decorateAt = inline.indexOf('if(window.RyIcons)window.RyIcons.decorate(root);');
  const fallbackAt = inline.indexOf('var rules=[[/阀门/');
  assert.ok(decorateAt > 0 && fallbackAt > decorateAt, '装饰顺序被改回字形优先，SVG 可能被兜底覆盖');
});
