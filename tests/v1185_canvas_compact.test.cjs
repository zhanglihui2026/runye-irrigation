'use strict';
/* tests/v1185_canvas_compact.test.cjs —— 山地页顶部紧凑化 + 工具轨图标化 + 管路折线化
 *
 * 背景（用户 2026-12-16，三条指令合并为一版）：
 *   ① 「制图区那几个字也不要，让制图区的顶部工具栏直接挨着页面顶部导航栏，
 *      地块面积放在制图区顶部工具栏下方 制图区内，左上角，类似② 分区与布管页面的布局方式，
 *      让整体更紧凑一些」—— .t-canvas-head 标题条整条取消；canvasMeta/elevTools 挪进
 *      画布内左上角浮层（id 不变，terrain-ui.js 零改动）。
 *   ② 「制图区顶部工具栏用图标表示，这样更紧凑一些，不要用文字，做法跟② 分区与布管页面一样」
 *      —— 复用主站 mod/ry-icons.js（RyIcons.decorate + BY_ID 精确表），32×32 图标钮、
 *      font-size:0 隐藏文字、完整语义走 title。
 *   ③ 「画总管 画主管 画支管 三种管道都用折线画，不要用这种任意曲线，现实场景水管也是
 *      一段一段的」—— 管路从「按住拖画」改为「逐点点击画折线」（与 v1171 折线分区同款交互：
 *      双击/Enter 提交、Backspace 撤点、Esc 取消、抬起不提交）。
 *   ④ 附带修复 v1184 用户指出的错误：版本号胶囊 margin-left:auto 钉 fn-nav 右上角。
 *   另：mod/ry-icons.js 新增 road/merge/snap/trunk/elev/eye/eng/redo 八个图标 + 山地 BY_ID 段。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
/* [v1332-terrain-merge] 山地并入主页：断言宿主由 terrain/index.html 移交 index.html
   （业务 DOM id/类名原样搬入 #terrainSection，结构断言全部继续成立） */
const htmlRaw = read('index.html');
const html = htmlRaw.replace(/<!--[\s\S]*?-->/g, '');          /* 正文（去 HTML 注释，注释里的历史名不算复活） */
const cssRaw = read('terrain/terrain.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');            /* 正文（去 CSS 注释） */
const ui = read('terrain/terrain-ui.js');
const icons = read('mod/ry-icons.js');

/* ---------- ① 画布紧凑化 ---------- */
test('①a 「制图区」标题条整条取消（.t-canvas-head 不再存在于 HTML/CSS 正文）', () => {
  assert.ok(!html.includes('t-canvas-head'), 'HTML 已删 .t-canvas-head（注释中的历史记录不算）');
  assert.ok(!html.includes('>制图区</b>'), '「制图区」标题字已删');
  assert.ok(!css.includes('.t-canvas-head'), 'CSS 已删 .t-canvas-head 规则');
  assert.ok(!css.includes('.t-navhint'), 'CSS 已删 .t-navhint（滚轮提示随之取消）');
});

test('①b 工具轨成为 t-stage 首个元素（直接挨顶部导航栏）', () => {
  const stageAt = html.indexOf('<section class="t-stage">');
  const toolsAt = html.indexOf('<div class="t-mountain-tools"');
  assert.ok(stageAt >= 0 && toolsAt > stageAt, '工具轨在 t-stage 内');
  const between = html.slice(html.indexOf('>', stageAt) + 1, toolsAt);  /* 跳过 t-stage 开标签本身 */
  assert.ok(!/<(div|section|span|b)\s/.test(between), 't-stage 开标签与工具轨之间无其他可见元素');
});

test('①c 地块面积/高程开关挪进画布内左上角浮层（id 不变，JS 零改动）', () => {
  assert.ok(html.includes('<div class="t-canvas-meta" id="canvasMetaBox">'), '浮层容器在位');
  const wrapAt = html.indexOf('<div class="t-canvas-wrap" id="canvasWrap">');
  const metaAt = html.indexOf('id="canvasMeta"');
  assert.ok(wrapAt >= 0 && metaAt > wrapAt, 'canvasMeta 在 canvasWrap 内（画布左上角浮层）');
  assert.ok(css.includes('.t-canvas-meta{'), '浮层定位样式在位');
  assert.ok(/\.t-canvas-meta\{[^}]*position:absolute[^}]*top:8px[^}]*left:8px/.test(css), '浮层钉画布左上角');
  assert.ok(css.includes('.t-canvas-meta #elevTools[hidden]{display:none}'), 'hidden 切换有显式守卫（防 display:flex 盖过 hidden）');
  /* terrain-ui.js 对 canvasMeta/elevTools 的引用 id 不变 */
  assert.ok(ui.includes("$('canvasMeta')") || ui.includes("meta = $('canvasMeta')"), 'JS 仍按 id 引用 canvasMeta');
});

/* ---------- ② 工具轨图标化 ---------- */
test('②a 山地按钮全部登记进 ry-icons BY_ID 精确表（17 个）', () => {
  const ids = ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnRename','mtnLock','mtnSnap',
    'mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode',
    'mtnElevationMode','mtnUndo','mtnRedo','mtnDrawingPreview','mtnDrawingDxf'];
  const missing = ids.filter((id) => !new RegExp("\\b" + id + ":'[a-z0-9]+'").test(icons));
  assert.deepEqual(missing, [], 'BY_ID 山地段缺：' + missing.join(','));
  /* [v1245] 用户指令：预览/工程模式切换恢复文字钮——两钮不得再登记进图标表 */
  assert.ok(!/modePreview:'[a-z0-9]+'/.test(icons), 'modePreview 必须保持文字按钮（不得图标化）');
  assert.ok(!/modeEng:'[a-z0-9]+'/.test(icons), 'modeEng 必须保持文字按钮（不得图标化）');
});

test('②b ry-icons.js 新图标在位（road/merge/snap/trunk/elev/eye/eng/redo）', () => {
  ['road','merge','snap','trunk','elev','eye','eng','redo'].forEach((name) => {
    assert.ok(new RegExp("\\b" + name + ":\\s*'<").test(icons), '图标缺失：' + name);
  });
});

test('②c terrain 页加载 ry-icons.js 并调用 decorate（幂等、失败兜底显示文字）', () => {
  /* [v1332-terrain-merge] ry-icons 由主页装载（主页根相对路径），decorate 目标为
     #terrainSection 内的山地工具轨（行内脚本自 terrain 页搬入） */
  assert.ok(/<script src="mod\/ry-icons\.js\?v=/.test(html), 'ry-icons.js 已引入');
  assert.ok(html.includes('window.RyIcons.decorate(mtnRoot)'), 'decorate 调用在位');
  assert.ok(html.includes('.t-mountain-tools'), '装饰目标为山地工具轨');
});

test('②d 图标钮 CSS：28×28、font-size:0、18px SVG；文字 11px 仅作加载失败兜底', () => {
  /* [v1185 首轮实测修正] 图标钮选择器必须带 .t-btn.ghost 才能在特异性上
     压过兜底 ghost 规则 (0,4,1) 的 11px（否则文字叠在图标上）。
     [v1245] 模式钮图标化分支删除（用户指令恢复文字钮），断言同步。
     [2026-12-21] 工具栏 40→34，图标钮 32→28，断言同步。 */
  assert.ok(/#terrainSection \.t-mountain-tools button\.t-btn\.ghost\[data-ry-icon\][\s\S]{0,40}?\{[^}]*28px[^}]*font-size:0/.test(css), '图标钮 28×28/font-size:0（ghost 前缀压特异性）');
  assert.ok(!/button\.t-modebtn\[data-ry-icon\]/.test(css), '模式钮不得有图标化规则（保持文字按钮）');
  assert.ok(/#terrainSection \.t-mountain-tools \.ry-ico\{[^}]*stroke-width:1\.7/.test(css), '.ry-ico 基础描边自带（本页不加载 style-01.css）');
  assert.ok(/#terrainSection \.t-mountain-tools \.t-btn\.ghost\{[^}]*font-size:11px(?! !important)/.test(css), '兜底文字 11px 无 !important（v1179 架构）');
  assert.ok(!/font-size:11px !important/.test(css.match(/#terrainSection \.t-mountain-tools \.t-btn\.ghost\{[^}]*\}/)[0]), '旧 11px!important 已撤');
});

test('②e 每个工具按钮带 title（图标化后唯一语义载体）', () => {
  const ids = ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnRename','mtnLock','mtnSnap',
    'mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode',
    'mtnElevationMode','mtnUndo','mtnRedo'];
  const missing = ids.filter((id) => !new RegExp('id="' + id + '"[^>]*title="').test(html));
  assert.deepEqual(missing, [], '缺 title：' + missing.join(','));
});

/* ---------- ③ 管路折线化 ---------- */
test('③a 进模式提示＝逐点点击画折线（旧「按住左键拖画」语义已移除）', () => {
  assert.ok(ui.includes('逐点点击画折线，点击上方“完成绘制”保存，也可双击末点或按 Enter'), '可见完成按钮提示在位');
  assert.ok(!ui.includes('按住左键拖画'), '旧拖画提示已删');
});

test('③b pointerdown 管路逐点落点（首点开线 + pendingDbl 防双击误判）', () => {
  assert.ok(/mountainPipe = \{ kind: mountainMode, points: \[\], cursor: null, pendingDbl: false \}/.test(ui), '首点开线');
  assert.ok(ui.includes('mountainAddDrawingPoint(mountainPipe, pipeLocal, e)'), '落点与双击由共用屏幕容差判定；行为见 mountain_draw_to_head_chain');
  assert.ok(ui.includes('if (pipeDone && mountainPipe.points.length >= 2) mountainFinishPipe();'), '原地第二下确认，快速异地点击继续绘制');
});

test('③c pointermove 管路只更新橡皮筋，不再连续采点（svg + document fallback 双路）', () => {
  assert.ok(ui.includes('mountainPipe.cursor = { x: local[0], y: local[1] };'), 'svg 侧橡皮筋');
  assert.ok(ui.includes('mountainPipe.cursor = { x: local[0], y: local[1] }') === true, '');
  /* fallback 侧用同一 local 变量 */
  const fallback = ui.slice(ui.indexOf("document.addEventListener('pointermove'"), ui.indexOf("document.addEventListener('pointerup'"));
  assert.ok(fallback.includes('mountainPipe.cursor'), 'fallback 橡皮筋在位');
  assert.ok(!/mountainPipe[^;]*points\.push/.test(fallback), 'fallback 不采点');
  const svgMove = ui.slice(ui.indexOf("svg.addEventListener('pointermove'"), ui.indexOf("svg.addEventListener('pointerup'"));
  assert.ok(!/mountainPipe[^;]*points\.push/.test(svgMove), 'svg 侧不采点');
});

test('③d 抬起不提交管路（svg pointerup 与 document pointerup 都提前 return）', () => {
  const svgUp = ui.slice(ui.indexOf("svg.addEventListener('pointerup'"), ui.indexOf("svg.addEventListener('pointercancel'"));
  assert.ok(/if \(mountainCut\) return;[\s\S]*?if \(mountainPipe \|\| mountainRoad\) return;/.test(svgUp), 'svg 侧抬起不提交');
  const docUp = ui.slice(ui.indexOf("document.addEventListener('pointerup'"), ui.indexOf("window.addEventListener('blur'"));
  assert.ok(/if \(mountainCut\) return;[\s\S]*?if \(mountainPipe \|\| mountainRoad\) return;/.test(docUp), 'fallback 抬起不提交');
  assert.ok(!/mountainRoad\) mountainFinishRoad\(\); else if \(mountainPipe\) mountainFinishPipe\(\)/.test(ui), '抬起链路不再含管路提交');
});

test('③e dblclick 只在原地重复落点（pendingDbl）时提交管路；Enter 始终可提交', () => {
  assert.ok(ui.includes('if (mountainPipe.pendingDbl) { e.stopPropagation(); mountainFinishPipe(); }'), 'dblclick 原地才提交');
  assert.ok(/if \(e\.key === 'Enter'\) \{[\s\S]*?if \(mountainPipe\) \{ e\.preventDefault\(\); mountainFinishPipe\(\); return; \}/.test(ui), 'Enter 提交管路');
});

test('③f Backspace 对管路撤点；撤完全部点即取消', () => {
  assert.ok(ui.includes('var drawing = mountainCut || mountainPipe || mountainRoad;'), '三种折线共用撤点');
  assert.ok(ui.includes('mountainPipe = null; mountainRoad = null; drawCanvas();'), '撤空即取消管路或道路');
  assert.ok(ui.includes('drawing.pendingDbl = false; drawing.lastClick = null;'), '撤点后清双击状态');
});

test('③g finishPipe 单点不成管：不吞绘制、提示继续（≥2 点才提交）', () => {
  const fn = ui.slice(ui.indexOf('function mountainFinishPipe()'), ui.indexOf('mountainSaveMutation((drawing.kind === \'trunk\''));
  assert.ok(/drawing\.points\.length < 2/.test(fn), '单点守卫在位');
  assert.ok(/管路至少需要两个点/.test(fn), '提示文案在位');
});

test('③h 预览渲染：橡皮筋 + 顶点圆点（与折线分区同款）', () => {
  assert.ok(/mountainPipe && mountainPipe\.points\.length\)/.test(ui), '预览分支在位');
  assert.ok(ui.includes("t-mountain-cut-rubber\""), '橡皮筋类复用在位');
  assert.ok(/class="t-mountain-cut-pt"/.test(ui), '顶点圆点类复用在位');
});

/* ---------- ④ 版本号右上角（v1184 纠错） ---------- */
test('④ 版本号胶囊紧随 fn-nav 设置按钮右侧（v1280 设置入口回归导航栏）', () => {
  assert.ok(/id="fnSettings"[^>]*margin-left:auto/.test(html), '设置按钮吸走剩余空白，钉右侧（主页同款）');
  assert.ok(/id="ryNavVersion"[^>]*margin-left:8px/.test(html), '版本号改用 8px 间距紧随设置右侧');
  assert.ok(!/id="ryNavVersion"[^>]*margin-left:auto/.test(html), '版本号不再自己吸走空白（否则与设置钮两者争抢）');
});

/* ---------- 拖画类不受影响：道路仍是拖画（用户未要求改道路） ---------- */
test('⑤ 道路与管路统一逐点绘制，由完成按钮或双击确认', () => {
  const svgUp = ui.slice(ui.indexOf("svg.addEventListener('pointerup'"), ui.indexOf("svg.addEventListener('pointercancel'"));
  assert.ok(svgUp.includes('if (mountainPipe || mountainRoad) return;'), '抬起不提交道路');
  assert.ok(ui.includes('mountainAddDrawingPoint(mountainRoad, roadStart, e)'), '道路逐点落点');
  assert.ok(ui.includes('if (roadDone && mountainRoad.points.length >= 2) mountainFinishRoad();'), '双击确认道路');
});
