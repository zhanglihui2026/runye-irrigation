#!/usr/bin/env node
/* v1169-draw-ease：画分区好用性——Esc 取消 / Backspace 撤点 / 实时面积预览 /
   光标出界红警示 / 起点闭合圈自适应 / 状态栏实时进度 / 模式提示讲清楚规则。 */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const R = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('ok - ' + name); }
  else { fail++; console.log('FAIL - ' + name); }
}
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(R, 'terrain/terrain.css'), 'utf8');

/* ① Esc 取消任何绘制状态 */
/* [v1175 契约演进] 「画多边形分区」整条功能取消，Esc 监听条件不再含 mountainPolygon。 */
t('keydown 监听 Escape 且调用 mountainCancelDrawing（不含已取消的 polygon）',
  /if \(e\.key === 'Escape' && \(mountainCut \|\| mountainRoad \|\| mountainPipe \|\| mountainVertexDrag \|\| mountainPipeNodeDrag\)\)/.test(ui)
    && !/var mountainPolygon|function mountainFinishPolygon\(/.test(ui));

/* ② Backspace/Delete 撤销上一点，撤空自动取消（[v1185] 与逐点管路共用 drawing 撤点链路） */
t('Backspace 撤点：pop + 撤空取消', /e\.key === 'Backspace' \|\| e\.key === 'Delete'/.test(ui)
  && /var drawing = mountainCut \|\| mountainPipe \|\| mountainRoad;/.test(ui) && /drawing\.points\.pop\(\)/.test(ui)
  && /已撤完全部点，折线分区取消/.test(ui) && /已撤完全部点，管路绘制取消/.test(ui));

/* ③ 实时面积预览 + 出界警示（渲染层） */
/* [v1175] 这些都是 polygon 专属渲染块，随功能取消删除——断言改为「不得复活」。 */
t('多边形专属渲染块已随功能取消，不得复活',
  !/t-mountain-area-tip/.test(ui) && !/pgBad/.test(ui) && !/pgR = Math\.max/.test(ui));
t('折线预览类仍在（t-mountain-cut-rubber / t-mountain-cut-pt）',
  /t-mountain-cut-rubber/.test(ui) && /t-mountain-cut-pt/.test(ui));

/* ⑥ 模式入口提示（[v1172 口径] + [v1175] 多边形入口已取消） */
t('折线模式提示讲明「先点目标 + 逐点点击 + 两端穿边界闭环 + Enter/双击提交」',
  ui.includes('先点目标分区') && ui.includes('结束画线并预览') && ui.includes('两端到边界或外侧') && ui.includes('确认分区并结束'));
t('多边形模式提示不得复活',
  !ui.includes('贴边线会自动吸附') && !ui.includes('画多边形分区：'));

/* ⑦ CSS：折线预览样式保留；polygon 专属红警示/面积文字已删 */
t('CSS 折线样式在、polygon 专属样式已删',
  /\.t-mountain-cut-ok\{stroke:#047857\}/.test(css) && !/\.t-mountain-cut-bad\{/.test(css)
  && !/\.t-mountain-area-tip\{/.test(css) && !/t-mountain-area-tip[^}]*border-radius/.test(css));
t('画布文字白描边（paint-order:stroke）仍覆盖分区标签', /paint-order:stroke/.test(css));

/* ⑧ 语法门 */
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

/* ⑧b 步骤导航按钮去掉圈号前缀（用户指令：圈1~圈4 没什么用又不好看；data-mtn-goto 编号保留）
   [v1332-terrain-merge] 断言宿主移交主页 index.html */
const idx = fs.readFileSync(path.join(R, 'index.html'), 'utf8');
const navBtns = idx.match(/<button type="button" data-mtn-goto="[1-4]"[^>]*>[^<]*<\/button>/g) || [];
t('步骤导航 4 个按钮存在', navBtns.length === 4);
t('步骤导航按钮文本无 ①②③④ 圈号', navBtns.every(function (s) { return !/[①②③④]/.test(s); }));

/* ⑨ 几何行为锁：areaM2 接受裸环 / pointInPolygon 洞语义 */
const G = require(path.join(R, 'terrain/mountain-zone-geometry.js'));
const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
t('geometry.areaM2 接受裸环数组（100×100 → 10000）', Math.abs(G.areaM2(sq) - 10000) < 1e-6);
t('geometry.pointInPolygon：界内 true / 界外 false / 洞内 false',
  G.pointInPolygon([50, 50], { outer: sq, holes: [] }) === true
  && G.pointInPolygon([200, 200], { outer: sq, holes: [] }) === false
  && G.pointInPolygon([50, 50], { outer: sq, holes: [[[10, 10], [20, 10], [20, 20], [10, 20]]] }) === true
  && G.pointInPolygon([15, 15], { outer: sq, holes: [[[10, 10], [20, 10], [20, 20], [10, 20]]] }) === false);

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
