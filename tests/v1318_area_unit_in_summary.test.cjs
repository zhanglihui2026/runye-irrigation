#!/usr/bin/env node
/* v1318 面积单位切换按钮移到「面积」标题后 + 辅助小注撤销 —— 回归锁。
   用户 2026-12-22 截图指令：多地形规划页「面积」卡，把面积单位切换按钮（㎡/亩）
   从卡体内移到上一级标题「面积」后面；标题后「投影 · 地表 · 有效灌溉（扣除）」
   辅助小注删除腾位。按钮 id 不变，setUnit 逻辑零改动。

   锁三点：
     ① DOM：summary 内嵌 .t-unit（unitSqm/unitMu 在 summary 内），卡体内不再有 .t-unit；
     ② 辅助小注文本从 summary 移除；
     ③ 事件：两按钮 click 补 preventDefault + stopPropagation 防点按钮误折叠卡；
     ④ 版本：sw.js VERSION 抬到 v1318，两页 meta 与之一致。
   墓碑纪律：本文件锁定的字面量不得出现在被测源码注释里。 */
const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* [v1332-terrain-merge] 断言宿主移交 index.html */
const html = read('index.html');
const ui = read('terrain/terrain-ui.js');
const css = read('terrain/terrain.css');
const sw = read('sw.js');

/* 截取「面积」卡：从 data-mtn-step="1" open 的 details 到其 </details> */
function areaCard(src) {
  const at = src.indexOf('<details class="t-card t-fold" data-mtn-step="1" open>');
  assert.ok(at >= 0, '找不到面积卡 details');
  const end = src.indexOf('</details>', at);
  return src.slice(at, end);
}

test('① 单位切换按钮在 summary 内、卡体内不再有 .t-unit', () => {
  const card = areaCard(html);
  const summary = card.slice(card.indexOf('<summary>'), card.indexOf('</summary>'));
  const body = card.slice(card.indexOf('</summary>'));
  assert.match(summary, /<span class="t-unit"[^>]*>/, 'summary 内应有 .t-unit 容器');
  assert.match(summary, /id="unitSqm"/, 'unitSqm 按钮应在 summary 内');
  assert.match(summary, /id="unitMu"/, 'unitMu 按钮应在 summary 内');
  assert.ok(!body.includes('class="t-unit"'), '卡体内不得残留 .t-unit（按钮必须已移出）');
});

test('② 辅助小注从标题移除', () => {
  const card = areaCard(html);
  const summary = card.slice(card.indexOf('<summary>'), card.indexOf('</summary>'));
  assert.ok(!summary.includes('投影 · 地表 · 有效灌溉（扣除）'), 'summary 不得含辅助小注');
  assert.ok(!summary.includes('<small>'), 'summary 不得残留 small 小注元素');
});

test('③ 两按钮 click 补 preventDefault + stopPropagation 防误折叠', () => {
  const a = ui.indexOf("$('unitSqm').addEventListener('click'");
  const b = ui.indexOf("$('unitMu').addEventListener('click'");
  assert.ok(a >= 0 && b >= 0, '两按钮的 click 接线都在');
  for (const [name, at] of [['unitSqm', a], ['unitMu', b]]) {
    const line = ui.slice(at, ui.indexOf('\n', at));
    assert.match(line, /e\.preventDefault\(\)/, name + ' 须 preventDefault');
    assert.match(line, /e\.stopPropagation\(\)/, name + ' 须 stopPropagation');
    assert.match(line, /setUnit\(/, name + ' 仍须调用 setUnit');
  }
});

test('④ CSS：summary 内 .t-unit 去掉下间距', () => {
  assert.match(css, /details\.t-fold\s*>\s*summary\s*\.t-unit\s*\{[^}]*margin-bottom:\s*0/,
    'summary .t-unit 须 margin-bottom:0');
});

test('⑤ 版本：sw.js VERSION 形态合法（不低于 v1318），两页 meta 一致', () => {
  const v = (sw.match(/^const VERSION = '([^']+)';/m) || [])[1];
  assert.ok(v, 'sw.js VERSION 形态');
  assert.match(v, /^v\d{3,4}-[a-z0-9-]+$/, 'VERSION 须为 vNNN-slug 形态');
  /* 只锁「不低于本改动引入时的 v1318」，不锁死具体版本段：后续需求抬版本不应让本测试误报 */
  const num = Number(/^v(\d+)/.exec(v)[1]);
  assert.ok(num >= 1318, 'VERSION 不得低于 v1318（本改动引入版本），实际 ' + v);
  for (const f of ['index.html', 'terrain/index.html']) {
    const m = (read(f).match(/<meta name="ry-app-version" content="([^"]*)"/) || [])[1];
    assert.strictEqual(m, v, f + ' 的 meta 须与 sw.js VERSION 一致');
  }
});
