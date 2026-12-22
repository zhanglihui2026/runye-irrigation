'use strict';
/* tests/v1320_ui_standard_migration.test.cjs —— 三页 UI 落地标准迁移收口（v1320）
 *
 * 用户指令链（2026-12-22）：
 *   ① 「折叠箭头 有的在文字左侧有的在文字右侧，都改为文字右侧吧，
 *      这样文字就可以左侧对齐了」→ #ryCadSide 分组 summary 箭头 ::before 左置改
 *      ::after + margin-left:auto 行尾右置（多地形 terrain.css 同口径）；
 *   ② 在线地图左栏容器 13px→11px/16px（style-01.css v807 单源块容器级）；
 *   ③ 大田左栏 10.5px→11px（v1183 单源块 + .pp-side 容器兜底 + v1264 总管面板）；
 *   ④ 大田顶部工具栏 34px 条 + 28px 钮（.ry-hbar、pp-quick、tool-mode、
 *      tl-ws-btn、ppTrunkFinish/ppMainEditBtn）。
 * 本文件只锁「声明仍在位」，字号具体值的迁移细节见各文件行内 [v1320] 注释。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const panel = read('mod/ry-panel.css');
const s01 = read('mod/style-01.css');

test('① 折叠箭头右置：#ryCadSide 分组 summary 用 ::after + margin-left:auto，::before 已删', () => {
  assert.ok(!panel.includes('#ryCadSide .ry-cad-grp>summary::before'),
    '左置 ::before 箭头不得回流（用户要求箭头在文字右侧）');
  assert.match(panel, /#ryCadSide \.ry-cad-grp>summary::after\{content:'▸';margin-left:auto;font-size:10px;color:#7d8f86\}/,
    '收起态 ▸ 行尾右置');
  assert.match(panel, /#ryCadSide \.ry-cad-grp\[open\]>summary::after\{content:'▾'\}/,
    '展开态 ▾ 行尾右置');
  assert.match(panel, /#ryCadGrpPipe>summary::after\{margin-left:0\}/,
    '「设置」钮组例外：箭头紧跟钮后，不与 margin-left:auto 抢自由空间');
});

test('② 在线地图左栏容器 11px/16px（v807 单源块）', () => {
  assert.match(s01, /#onlineMapSection \.side\{gap:0;padding:0;background:#fff;font-size:11px;line-height:16px\}/,
    '.side 容器字号/行高兜底缺失');
  assert.match(s01, /#onlineMapSection \.side \.hint\{font-size:11px;line-height:16px;color:#888780\}/,
    '.hint 行高 1.5(=16.5px) 必须保持 16px');
});

test('③ 大田左栏 11px：v1183 单源块 + .pp-side 容器兜底', () => {
  assert.ok(!s01.includes('font-size:10.5px;\n  }\n  /* [v254'), 'v1183 块不得残留 10.5px');
  assert.match(s01, /#pipePlanSection \.pp-side,\s*\n\s*#ryCadSide \[data-pp="pipePlanSection"\] \.pp-side,\s*\n\s*#tlPipePlanSection \.pp-side,\s*\n\s*#ryCadSide \[data-pp="tlPipePlanSection"\] \.pp-side\{\s*\n\s*font-size:11px;line-height:16px;\s*\n\s*\}/,
    '.pp-side 容器 11px/16px 兜底缺失（两宿主 + 三级）');
  assert.match(s01, /#ryCadSide #ryCadGrpTrunk \.ry-trunk-panel \.tp-btn\{color:#33604f;font-size:11px!important/,
    'v1264 tp-btn 11px');
  const js = read('mod/pp-trunk-panel.js');
  assert.ok(!js.includes('font-size:10.5px'), 'pp-trunk-panel.js 内联 10.5px 必须归 11px');
});

test('④ 大田顶部工具栏 34px 条 + 28px 钮', () => {
  assert.match(panel, /\.ry-hbar\{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:3px 7px/,
    '.ry-hbar 条 padding 3px 7px（34px 条）');
  assert.match(panel, /\.ry-hbar \.ry-hbar-btn\{\s*\n\s*height:28px;/, '.ry-hbar-btn 28px');
  assert.match(s01, /#ryDrawingHost #ppQuickBar\{[\s\S]*?min-height:34px;[\s\S]*?padding:3px 8px/,
    '#ppQuickBar 浮条 34px（28px 钮 + 3px×2）');
  assert.match(s01, /#pipePlanSection \.pp-canvas-wrap>\.pp-quick>#ppRotateZones\{height:28px/, 'pp-quick 钮 28px');
  assert.match(s01, /#pipePlanSection \.pp-canvas-wrap>\.pp-quick>#ppGenerate\{height:28px/, 'pp-quick 钮 28px');
  assert.match(s01, /flex:0 0 28px;width:28px;height:28px;padding:0;border:1px solid #c7d7ce/,
    '.ry-drawing-tool-mode 28×28（原 32×32）');
  assert.match(s01, /#ryDrawingHost #tlWsToolbar \.tl-ws-btn\{width:auto;min-width:28px/,
    'tl-ws-btn min-width 28px（原 32px，会顶宽 28px 图标钮）');
  assert.match(s01, /#pipePlanSection #ppTrunkFinish\{[\s\S]*?height:28px/, '完成绘制钮 28px');
  assert.match(s01, /#pipePlanSection #ppMainEditBtn\{[\s\S]*?height:28px/, '管道编辑钮 28px');
});
