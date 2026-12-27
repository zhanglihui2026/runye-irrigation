#!/usr/bin/env node
/* [v1387-toolbar-c-skin] 方案C阶段一：高密度图标轨皮肤与缺陷修复契约。
   范围：mod/style-01.css 视图层（零新增强声明、零圆角、零节点/JS 状态机改动）。
   锁十件事：
     ① #ppTrunkFinish[hidden] 守卫（P0-1，压过 .pp-btn 的 display:inline-flex）
     ② #ryCanvasBgBtn 色块边框 #C3CFC8（P0-2，方角）
     ③ 2px 笔画仅顶部工具栏作用域，全局 .ry-ico 仍 1.7
     ④ #ppDrawMenuBtn.on 深绿实心白图标 + hover :not(.on) + 强声明骨架不增
     ⑤ 未新增 .ry-is-current 第二套状态类
     ⑥ 纯开关 aria-pressed 状态点用 ::after，不覆盖 ::before 字形通道
     ⑦ 新版本段强声明计数 0、非 50% 圆角计数 0
     ⑧ #ppToolbar / #tlWsToolbar 组根透明护栏（v826）不回流
     ⑨ #ryPaletteBtn .ry-ico 20×20（v1282）
     ⑩ plot-editor.js 画管 .on 同步链（classList.toggle('on') + MutationObserver）仍在 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const css = read('mod/style-01.css');
const plotEditor = read('mod/plot-editor.js');
const SEC_START = '/* ===== [v1387-toolbar-c-skin]';
const iSec = css.indexOf(SEC_START);
const iEnd = css.indexOf('/* ===== [v1380]', iSec);
assert.ok(iSec > 0 && iEnd > iSec, '找不到 [v1387-toolbar-c-skin] 独立版本段');
const section = css.slice(iSec, iEnd);

test('① P0-1：#ppTrunkFinish[hidden] 有 display:none 守卫', () => {
  assert.match(css, /#pipePlanSection\s+#ppTrunkFinish\[hidden\]\s*\{\s*display\s*:\s*none\s*;/,
    'hidden 守卫必须存在（.pp-btn display:inline-flex 会盖过 UA hidden）');
  assert.ok(!/\[hidden\]\s*\{[^}]*display\s*:\s*none\s*!important/.test(section),
    '守卫不得用全局强声明');
});

test('② P0-2：#ryCanvasBgBtn 色块边框 #C3CFC8 且方角', () => {
  const idx = section.indexOf('#ryCanvasBgBtn .ry-canvas-bg-swatch');
  assert.ok(idx > 0, '新段内应有色块边框规则');
  const rule = section.slice(idx, section.indexOf('}', idx) + 1);
  assert.match(rule, /border\s*:\s*1px\s+solid\s+#C3CFC8/i, '边框须加深到 #C3CFC8');
  assert.ok(!/border-radius/.test(rule), '色块保持方角 0');
});

test('③ 工具栏作用域 .ry-ico 描边 2px，全局仍 1.7', () => {
  assert.match(css, /\.ry-ico\s*\{[^}]*stroke-width\s*:\s*1\.7/, '全局 .ry-ico 仍 1.7（其他页零误伤）');
  const idx = section.indexOf('#ryDrawingHost .ry-drawing-toolbar .ry-ico{stroke-width:2}');
  assert.ok(idx > 0, '工具栏作用域须有 2px 笔画规则');
  assert.ok(!/^\.ry-ico\{[^}]*stroke-width\s*:\s*2/m.test(css), '不得全局改 2px');
});

test('④ 画管 .on 深绿实心白图标 + hover :not(.on) + 强声明骨架不增', () => {
  const idx = css.indexOf('#pipePlanSection #ryDrawingHost #ppToolbar #ppDrawMenuBtn.on{');
  assert.ok(idx > 0, '保留 v1260 锁定的 .on 选择器起点');
  const rule = css.slice(idx, css.indexOf('}', idx) + 1);
  assert.match(rule, /#166534/i, '当前工具底色深绿 #166534');
  assert.match(rule, /#ffffff|#fff/i, '当前工具图标白色');
  assert.equal((rule.match(/!important/g) || []).length, 3, '.on 仍为原 3 个强声明，不增不减');
  assert.match(css, /#ppDrawMenuBtn\[data-ry-icon\]:hover:not\(\.on\)/,
    'hover 规则须排除 .on，防止实心态被覆盖回浅灰');
});

test('⑤ 未新增 .ry-is-current 等第二套状态类', () => {
  assert.ok(!/\.ry-is-current/.test(css), 'CSS 不得新增第二套当前工具类');
  assert.ok(!/ry-is-current/.test(plotEditor), 'JS 不得新增第二套当前工具类');
});

test('⑥ 纯开关状态点 ::after + border-radius:50%，不覆盖 ::before 字形通道', () => {
  assert.match(section, /\[data-ry-layer-toggle\]\[aria-pressed="true"\]::after/, '直属图层开关状态点');
  assert.match(section, /#ppSatToggle\.active::after/, '卫星开关状态点（状态源 .active，pp-satbase v1250）');
  assert.match(section, /#tlWsMultiBtn\[aria-pressed="true"\]::after/, '多选开关状态点');
  assert.match(section, /::after\{[^}]*border-radius\s*:\s*50%/, '状态点为 50% 圆点');
  assert.match(css, /#ryDrawingHost \.ry-drawing-toolbar button\[data-ry-ico-svg\]::before[^}]*content\s*:\s*none\s*!important/,
    '旧 ::before 字形通道保持原样');
  assert.ok(!/::before\{[^}]*border-radius\s*:\s*50%/.test(section), '状态点不占 ::before');
});

test('⑦ 新版本段零强声明、无非 50% 圆角', () => {
  assert.equal((section.match(/!important/g) || []).length, 0, '新段不得新增强声明（css-budget 不抬基线）');
  const radii = section.match(/border-radius\s*:\s*([^;}]+)/g) || [];
  assert.ok(radii.every(r => /50%/.test(r)), '圆角仅状态点 50% 豁免: ' + radii.join(','));
  assert.equal(radii.length, 1, '新段仅一处状态点圆角');
});

test('⑧ v826 组根透明护栏未回流', () => {
  const i = css.indexOf('#ryDrawingHost #ppToolbar,#ryDrawingHost #tlWsToolbar{');
  assert.ok(i > 0, '组容器透明护栏规则须在');
  const rule = css.slice(i, css.indexOf('}', i) + 1);
  assert.match(rule, /background\s*:\s*transparent/, '组根保持透明');
  assert.match(rule, /border\s*:\s*0\s*!important/, '组根无边框');
  assert.match(rule, /box-shadow\s*:\s*none\s*!important/, '组根无阴影');
  assert.ok(!/#(ppToolbar|tlWsToolbar)\{[^}]*(background|border|box-shadow)/.test(section),
    '新段不得给组根本体上底色/边框/阴影');
});

test('⑨ v1282 调色盘图标仍 20×20', () => {
  assert.match(css, /#ryDrawingHost \.ry-drawing-toolbar #ryPaletteBtn \.ry-ico\{width:20px;height:20px;flex:0 0 20px\}/,
    '调色盘 20×20 锁不能回归');
});

test('⑩ 画管 .on 同步链路（syncTrigger + MutationObserver）仍在', () => {
  assert.match(plotEditor, /classList\.toggle\('on'/, 'syncTrigger 仍维护 .on');
  assert.match(plotEditor, /new MutationObserver\(syncTrigger\)/, 'MutationObserver 仍在');
});
