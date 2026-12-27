#!/usr/bin/env node
/* [v1388-toolbar-c-group] 方案C阶段二路线 A：物理边界轻分组契约。
   2026-12-27 用户拍板：路线 A（不移动按钮、不拆两个组根）+ F 三个口径
     ① 圆角：方角 0；
     ② 组框底色：不画框，用 8px 间距 + 1px 细线；
     ③ 组名与条高：组名默认隐藏，hover / 聚焦 / 长按 / Alt 显示，条高保持 34px。
   锁八件事：
     ① 新段零强声明、零圆角，条带 34px / grid 首行 34px / v1225 把手 34px 不动
     ② 8px 组间留白唯一出处仍在，v788 旧分隔线隐藏与 v826 组根透明护栏不回流
     ③ .ry-c-sep 为 1px 绝对定位细线、默认 display:none（JS 按边界定位）
     ④ .ry-c-group-label 默认 opacity:0 + visibility:hidden，四种触发态有对应显示规则
     ⑤ inline-18.js 创建 3 个中文组名浮签 + 3 条细线，均 aria-hidden
     ⑥ data-ry-c-grouped 幂等防重复创建，不纳入 rememberNode
     ⑦ hover / focusin / pointerdown 380ms / Alt 四种触发与 hide 均在位
     ⑧ restoreStageHomes 解绑 window 监听（__ryCCleanup），setupCGroupHints 不挪业务按钮 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const css = read('mod/style-01.css');
const js = read('mod/inline-18.js');
const SEC_START = '/* ===== [v1388-toolbar-c-group]';
const iSec = css.indexOf(SEC_START);
const iEnd = css.indexOf('/* ===== [v1380]', iSec);
assert.ok(iSec > 0 && iEnd > iSec, '找不到 [v1388-toolbar-c-group] 独立版本段');
const section = css.slice(iSec, iEnd);
const rules = section.replace(/\/\*[\s\S]*?\*\//g, '');
const iSetup = js.indexOf('function setupCGroupHints(bar,host){');
const iEnsure = js.indexOf('function ensureSharedHost(){', iSetup);
assert.ok(iSetup > 0 && iEnsure > iSetup, '找不到 setupCGroupHints 定义');
const setup = js.slice(iSetup, iEnsure);

test('① 方角 0 + 零强声明，34px 条高 / grid 首行 / 把手联动不动', () => {
  assert.equal((section.match(/!important/g) || []).length, 0, '新段不得新增强声明（css-budget 不抬基线）');
  assert.equal((section.match(/border-radius/g) || []).length, 0, '方角 0，新段无圆角声明');
  assert.match(css, /grid-template-rows\s*:\s*34px\s+minmax\(0,1fr\)/, '宿主 grid 首行仍 34px');
  assert.match(css, /#ryDrawingHost>\.ry-drawing-toolbar\{[^}]*min-height\s*:\s*34px/,
    '条带仍 34px');
  assert.match(read('tests/v1225_grip_unify.test.cjs'), /top\s*:\s*34px/, 'v1225 把手 top:34px 未改');
});

test('② 不画框：8px 组间留白唯一出处 + v788/v826 护栏不回流', () => {
  assert.match(css, /#ryDrawingHost>\.ry-drawing-toolbar\{[^}]*gap\s*:\s*8px/,
    '阶段一 8px 组间留白唯一出处仍在');
  assert.match(css, /\.pp-sep,\s*\n#ryDrawingHost>\.ry-drawing-toolbar \.tl-ws-sep,\s*\n#ryDrawingHost>\.ry-drawing-toolbar \.ry-drawing-tsep\{display:none!important\}/,
    'v788 旧分隔线仍隐藏');
  const i = css.indexOf('#ryDrawingHost #ppToolbar,#ryDrawingHost #tlWsToolbar{');
  assert.ok(i > 0, 'v826 组容器透明护栏须在');
  const rule = css.slice(i, css.indexOf('}', i) + 1);
  assert.match(rule, /background\s*:\s*transparent/);
  assert.match(rule, /border\s*:\s*0\s*!important/);
  assert.match(rule, /box-shadow\s*:\s*none\s*!important/);
  assert.ok(!/#(ppToolbar|tlWsToolbar)\b/.test(rules), '新段规则不碰两个组根本体');
  assert.match(section, /8px 组间留白/, '注释标明连线与留白的口径来源');
});

test('③ .ry-c-sep 是 1px 绝对定位细线，默认 display:none 由 JS 按物理边界定位', () => {
  const idx = section.indexOf('#ryDrawingHost>.ry-drawing-toolbar>.ry-c-sep{');
  assert.ok(idx > 0, '.ry-c-sep 规则须在');
  const rule = section.slice(idx, section.indexOf('}', idx) + 1);
  assert.match(rule, /position\s*:\s*absolute/);
  assert.match(rule, /width\s*:\s*1px/);
  assert.match(rule, /display\s*:\s*none/);
  assert.match(rule, /background\s*:\s*#d4dfd8/);
  assert.match(rule, /pointer-events\s*:\s*none/);
  assert.match(setup, /s\.className='ry-c-sep'/, 'JS 创建 .ry-c-sep');
  assert.match(setup, /s\.style\.left=Math\.round\(mid-br\.left\+bar\.scrollLeft\)\+'px'/,
    '细线 left 由相邻控件边界中点算出');
});

test('④ .ry-c-group-label 默认隐藏，四种触发态可显示', () => {
  const idx = section.indexOf('#ryDrawingHost>.ry-c-group-label{');
  assert.ok(idx > 0, '浮签规则须在');
  const rule = section.slice(idx, section.indexOf('}', idx) + 1);
  assert.match(rule, /position\s*:\s*absolute/);
  assert.match(rule, /top\s*:\s*36px/, '浮在 34px 条带下方，不撑条高');
  assert.match(rule, /opacity\s*:\s*0/);
  assert.match(rule, /visibility\s*:\s*hidden/);
  assert.match(rule, /pointer-events\s*:\s*none/);
  assert.match(section, /\[data-ry-c-show="view"\]>\.ry-c-group-label\[data-ry-c-group="view"\]/);
  assert.match(section, /\[data-ry-c-show="draw"\]>\.ry-c-group-label\[data-ry-c-group="draw"\]/);
  assert.match(section, /\[data-ry-c-show="pipe"\]>\.ry-c-group-label\[data-ry-c-group="pipe"\]/);
  assert.match(section, /\[data-ry-c-show="all"\]>\.ry-c-group-label\{opacity:1;visibility:visible;\}/);
  assert.match(section, /不画框/, '注释标明口径②');
});

test('⑤ 三个中文组名 + 三条细线，均 aria-hidden，浮签挂 host 避免条带裁剪', () => {
  assert.match(setup, /var SEGS=\[\['view','视图'\],\['draw','分区与绘制'\],\['pipe','管路与输出'\]\]/,
    '三组文案与任务书路线 A 一致');
  assert.match(setup, /l\.className='ry-drawing-toolbar-label ry-c-group-label'/,
    '复用已预留 .ry-drawing-toolbar-label');
  assert.match(setup, /\[\['view','draw'\],\['draw','pipe'\],\['pipe','view'\]\]/,
    '三处物理边界对应三条细线');
  assert.equal((setup.match(/setAttribute\('aria-hidden','true'\)/g) || []).length, 2,
    'label 与 sep 均 aria-hidden，避免重复读屏');
  assert.match(setup, /host\.appendChild\(l\)/, '浮签挂 sharedHost（条带 overflow-y:hidden 会裁掉）');
  assert.match(setup, /bar\.appendChild\(s\)/, '细线挂 toolbarStack（以条带为定位上下文）');
});

test('⑥ data-ry-c-grouped 幂等防重复创建，不纳入 rememberNode', () => {
  assert.match(setup, /bar\.setAttribute\('data-ry-c-grouped','1'\)/, '幂等标记写入 bar');
  assert.match(js, /if\(!toolbarStack\.querySelector\('\[data-ry-c-grouped\]'\)\)setupCGroupHints\(toolbarStack,sharedHost\);/,
    '创建点有幂等守卫');
  assert.match(js, /不纳入 rememberNode/, '注释明示非业务节点不归位');
  assert.ok(!/rememberNode\((l|s|labels|seps)\)/.test(setup), '不把新建节点纳入 rememberNode');
});

test('⑦ hover / 聚焦 / 长按 380ms / Alt 四种触发与 hide 在位', () => {
  assert.match(setup, /bar\.addEventListener\('pointerover'/, 'hover 显示当前段');
  assert.match(setup, /bar\.addEventListener\('focusin'/, '键盘聚焦显示当前段');
  assert.match(setup, /bar\.addEventListener\('pointerdown'[\s\S]*setTimeout\(function\(\)\{show\(s\);\},380\)/,
    '长按 380ms 显示');
  assert.match(setup, /e\.key==='Alt'&&!host\.hasAttribute\('data-ry-c-alt'\)/, '按住 Alt 显示全部');
  assert.match(setup, /function hide\(\)\{host\.removeAttribute\('data-ry-c-show'\);\}/, '统一隐藏入口');
  assert.match(setup, /bar\.addEventListener\('scroll',function\(\)\{if\(host\.hasAttribute\('data-ry-c-show'\)\)show\(host\.getAttribute\('data-ry-c-show'\)\)/,
    '滚动时按 host 状态重定位浮签');
});

test('⑧ restoreStageHomes 解绑 window 监听；setupCGroupHints 不移动业务按钮', () => {
  assert.match(js, /if\(toolbarStack&&typeof toolbarStack\.__ryCCleanup==='function'\)toolbarStack\.__ryCCleanup\(\);/,
    '卸载时解绑 window 监听');
  assert.match(setup, /bar\.__ryCCleanup=function\(\)\{[\s\S]*window\.removeEventListener\('keydown',onKeyDown\)[\s\S]*window\.removeEventListener\('resize',placement\)/,
    'cleanup 覆盖全部 window 监听');
  const appendCalls = setup.match(/\.appendChild\(/g) || [];
  assert.equal(appendCalls.length, 2, '仅 appendChild 浮签与细线，不搬任何业务按钮');
});
