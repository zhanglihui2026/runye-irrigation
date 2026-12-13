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
t('keydown 监听 Escape 且调用 mountainCancelDrawing',
  /if \(e\.key === 'Escape' && \(mountainPolygon \|\| mountainCut \|\| mountainRoad \|\| mountainPipe \|\| mountainVertexDrag\)\)/.test(ui));

/* ② Backspace/Delete 撤销上一点，撤空自动取消 */
/* [v1171 口径移交] 撤点统一用 drawingPts（多边形/折线共用），polygon/折线各自撤空文案。 */
t('Backspace 撤点：pop + 撤空取消', /e\.key === 'Backspace' \|\| e\.key === 'Delete'/.test(ui)
  && /var drawingPts = mountainPolygon \? mountainPolygon\.points : mountainCut\.points/.test(ui)
  && /drawingPts\.pop\(\)/.test(ui) && /已撤完全部点，多边形分区取消/.test(ui));

/* ③ 实时面积预览 + 出界警示（渲染层） */
t('渲染层光标出界判定用 pointInPolygon',
  /pgBad = !!\(mountainPolygon\.cursor && pgZone && MountainG && typeof MountainG\.pointInPolygon === 'function'/.test(ui)
  && /!MountainG\.pointInPolygon\(\[mountainPolygon\.cursor\.x, mountainPolygon\.cursor\.y\], pgZone\.polygon\)/.test(ui));
t('实时面积预览：areaM2(points+cursor) → ≈X.XX 亩文字',
  /t-mountain-area-tip/.test(ui) && /MountainG\.areaM2\(pgPts\.map/.test(ui) && /亩' \+ \(pgBad \? ' · 出界'/.test(ui));
t('多边形橡皮筋绿/红 class 切换', /t-mountain-cut-ok/.test(ui) && /t-mountain-cut-bad/.test(ui));

/* ④ 起点闭合圈随缩放自适应（原 r=3 世界坐标硬编码） */
t('起点圈半径随 canvasView 自适应', /pgR = Math\.max\(3, \(canvasView \? canvasView\.w : 100\) \* 0\.008\)/.test(ui));

/* ⑤ 状态栏实时进度（pointermove polygon 分支） */
t('状态栏实时进度：点数/面积/操作提示/出界警告',
  /当前围出 ≈'/.test(ui) && /Backspace 撤销上一点 · Esc 取消/.test(ui) && /（光标在分区外，会被拒绝）/.test(ui));

/* ⑥ 模式入口提示讲清楚规则（[v1172 口径移交] 先点目标再逐点画，提示同步换成新文案） */
t('折线模式提示讲明「先点目标 + 逐点点击 + 两端穿边界闭环 + Enter/双击提交」',
  ui.includes('折线分区：先点一下要切分的分区作为目标（这一下不落点），再逐点点击；首末点可落在分区外形成交叉闭环；双击/Enter 提交，Backspace 撤点，Esc 取消'));
t('多边形模式提示含 Backspace/Esc',
  ui.includes('Backspace 撤销上一点，Esc 取消；贴边线会自动吸附'));

/* ⑦ CSS：绿合法/红出界 + 面积文字白描边（浅深背景都可读），无 border-radius */
t('CSS 有 t-mountain-cut-ok(绿)/t-mountain-cut-bad(红)/t-mountain-area-tip',
  /\.t-mountain-cut-ok\{stroke:#047857\}/.test(css) && /\.t-mountain-cut-bad\{stroke:#dc2626\}/.test(css)
  && /\.t-mountain-area-tip\{/.test(css) && !/t-mountain-area-tip[^}]*border-radius/.test(css));
t('面积文字带白描边（paint-order:stroke）', /paint-order:stroke/.test(css));

/* ⑧ 语法门 */
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

/* ⑧b 步骤导航按钮去掉圈号前缀（用户指令：圈1~圈4 没什么用又不好看；data-mtn-goto 编号保留） */
const idx = fs.readFileSync(path.join(R, 'terrain/index.html'), 'utf8');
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
