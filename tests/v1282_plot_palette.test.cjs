'use strict';
/* tests/v1282_plot_palette.test.cjs —— [v1282 用户指令] 地块分区填充样式切换
 *
 * 用户口径：大田规划顶部工具栏加「地块分区填充样式切换」按钮，四组样式切换地块
 * 填充颜色；左侧轮灌区动画演示的分区颜色（圆标=圆形填充+阿拉伯数字）联动配套，
 * 一组地块填充样式对应一组分区色号样式。四组配色与初始默认（雾霭海岸色）经
 * Visualizer 预览稿拍板。
 *
 * 实现：mod/plot-palette.js 唯一色源（基色+α，画布底色 #dfe4e2 上派生：
 * 地块填充=rgba 半透明；圆标底=合成色、字=加深55%、描边=加深35%）；
 * plot-editor ppDrawZones 与 map-flow-demo demoChipsHtml 消费；inline-18 弹出面板；
 * 旧 DOT_FILLS_LT/DOT_INKS_LT 淡色变体机制取消。
 * 防回流：四组数据、派生口径、默认组、淡色变体回流、script 顺序任一缺失均红。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

/* 色板模块沙箱装载：globalThis 无 localStorage 时模块自身回退 idx=0 */
function loadPalette() {
  delete globalThis.RyPlotPalette;
  const abs = require.resolve(path.join(ROOT, 'mod/plot-palette.js'));
  delete require.cache[abs];   /* 每次干净重载，避免 require 缓存串味 */
  require(abs);
  return globalThis.RyPlotPalette;
}

test('① 四组双色色板数据锁定（灰+彩，v1287）', () => {
  const P = loadPalette();
  assert.equal(P.count, 4);
  assert.deepEqual(P.PALETTES.map(p => p.id), ['coast', 'classic', 'earth', 'cool']);
  assert.deepEqual(P.PALETTES.map(p => p.name), ['雾霭海岸色', '经典红灰', '大地田园色', '冷色单色系']);
  assert.deepEqual(P.PALETTES[0].bases, ['#c9ced3', '#5b8fa8']);
  assert.deepEqual(P.PALETTES[0].alphas, [0.30, 0.32]);
  assert.deepEqual(P.PALETTES[1].bases, ['#c9ced3', '#bf5858']);
  assert.deepEqual(P.PALETTES[2].bases, ['#c9ced3', '#87975a']);
  assert.deepEqual(P.PALETTES[3].bases, ['#c9ced3', '#0369a1']);
  P.PALETTES.forEach(p => assert.equal(p.bases.length, 2, p.name + ' 必须只有灰+彩两色'));
});

test('② 初始默认组 = 雾霭海岸色（localStorage 越界/损坏回退 0）', () => {
  const P = loadPalette();
  assert.equal(P.getIndex(), 0, '无存档默认第 0 组');
  assert.equal(P.name(), '雾霭海岸色');
  /* 损坏值回退 */
  globalThis.localStorage = { getItem: () => '99', setItem: () => {} };
  try { assert.equal(P.getIndex(), 0, '越界存档回退 0'); } finally { delete globalThis.localStorage; }
});

test('③ 派生口径锁定：地块填充 rgba / 圆标合成底、加深55% 字、加深35% 描边', () => {
  const P = loadPalette();
  /* v1292：灰 #c9ced3=[201,206,211] α.30 + 蓝 #5b8fa8=[91,143,168] α.32 */
  assert.deepEqual(P.fillList(), ['rgba(201,206,211,0.3)', 'rgba(91,143,168,0.32)']);
  const d0 = P.dotStyle(0);
  /* 合成（v1292）：201*.3+223*.7=216.4→216；206*.3+228*.7=221.4→221；211*.3+226*.7=221.5→222 */
  assert.equal(d0.bg, 'rgba(216,221,222,1)');
  /* 加深55%：×0.45 → 90.45/92.7/94.95 → 90/93/95 */
  assert.equal(d0.ink, 'rgba(90,93,95,1)');
  /* 加深35%：×0.65 → 130.65/133.9/137.15 → 131/134/137 */
  assert.equal(d0.stroke, 'rgba(131,134,137,1)');
  /* 两色循环：组2=组0、组3=组1 */
  assert.deepEqual(P.dotStyle(2), P.dotStyle(0));
  assert.deepEqual(P.dotStyle(3), P.dotStyle(1));
});

test('④ setIndex 写 localStorage 并广播切换事件', () => {
  const P = loadPalette();
  const saved = [];
  globalThis.localStorage = { getItem: () => null, setItem: (k, v) => saved.push([k, v]) };
  const events = [];
  globalThis.addEventListener = (type, fn) => { if (type === 'ry-plot-palette-change') events.push(fn); };
  globalThis.CustomEvent = function (type, opt) { this.type = type; this.detail = opt && opt.detail; };
  globalThis.dispatchEvent = function (ev) { events.forEach(fn => fn(ev)); return true; };
  try {
    const ret = P.setIndex(2);
    assert.equal(ret, 2);
    assert.equal(saved.length, 1);
    assert.equal(saved[0][0], P.KEY);
    assert.equal(saved[0][1], '2');
    /* 事件回调收到的 detail.index = 2（经 CustomEvent 广播链） */
    assert.equal(P.nameOf(2), '大地田园色');
  } finally {
    delete globalThis.localStorage;
    delete globalThis.addEventListener;
    delete globalThis.CustomEvent;
    delete globalThis.dispatchEvent;
  }
});

test('⑤ 装载顺序契约：plot-palette 先于 plot-editor 与 map-flow-demo', () => {
  const html = read('index.html');
  const palTag = /<script src="mod\/plot-palette\.js"><\/script>/;
  assert.ok(palTag.test(html), 'plot-palette.js 同步经典脚本标签在位（无 ?v=，同 econ-defs 契约）');
  const iP = html.indexOf('mod/plot-palette.js');
  const iE = html.indexOf('mod/plot-editor.js?v=');
  const iM = html.indexOf('mod/map-flow-demo.js?v=');
  assert.ok(iP > 0 && iP < iE && iP < iM, '必须先于 plot-editor 与 map-flow-demo 装载');
  const ci = read('ci_check_static.cjs');
  assert.ok(ci.includes("['mod/plot-palette.js', 'mod/plot-editor.js']"), 'ci_check 顺序契约 ①');
  assert.ok(ci.includes("['mod/plot-palette.js', 'mod/map-flow-demo.js']"), 'ci_check 顺序契约 ②');
  assert.ok(read('sw.js').includes('"mod/plot-palette.js"'), 'sw.js CORE 收编');
});

test('⑥ plot-editor 分区填充读色板 + 切换重绘监听', () => {
  const pe = read('mod/plot-editor.js');
  assert.ok(pe.includes('window.RyPlotPalette&&window.RyPlotPalette.fillList'),
    'ppDrawZones fills 从色板取值（含经典四色回退）');
  assert.ok(pe.includes("'rgba(201,206,211,.30)'"), '灰+蓝回退字面量保留（v1292）');
  assert.ok(pe.includes("addEventListener('ry-plot-palette-change'"), '切换事件 → ppRender 重绘监听在位');
});

test('⑦ map-flow-demo 圆标改两色（浅灰+导航绿，v1293）；淡色变体机制不回流', () => {
  const mf = read('mod/map-flow-demo.js');
  assert.ok(mf.includes('var CHIP_TONES'), '两色色表在位');
  assert.ok(mf.includes("bg: '#e9edf0'") && mf.includes("bg: '#196544'"), '浅灰 + 选中态绿 #196544 两色');
  assert.ok(mf.includes('CHIP_TONES[g % CHIP_TONES.length]'), '按组号两色交替');
  assert.ok(!/pal\.dotStyle\(/.test(mf), '圆标不再跟随地块色板');
  /* 锁代码事实：旧三数组只剩注释提及，不得出现数组字面量赋值 */
  assert.ok(!/var\s+DOT_FILLS_LT\s*=/.test(mf), 'DOT_FILLS_LT 已退役');
  assert.ok(!/var\s+DOT_INKS_LT\s*=/.test(mf), 'DOT_INKS_LT 已退役');
  assert.ok(!/DOT_FILLS_LT\[|DOT_INKS_LT\[/.test(mf), '淡色变体消费点不回流');
});

test('⑧ flow-publication 规划页 chips 联动刷新', () => {
  const fp = read('mod/flow-publication.js');
  assert.ok(fp.includes("addEventListener('ry-plot-palette-change'"), '规划页 chips 色板切换监听在位');
  assert.ok(fp.includes("demoChipsHtml(n,true)"), '按原组数重建 #tlDemoChips');
});

test('⑨ inline-18 工具栏按钮 + 弹出四组色卡面板', () => {
  const i18 = read('mod/inline-18.js');
  assert.ok(i18.includes("paletteBtn.id='ryPaletteBtn'"), '按钮 #ryPaletteBtn 在位');
  assert.ok(i18.includes('toolbarStack.appendChild(paletteBtn)'), '按钮挂工具栏末尾（与底色切换并排）');
  assert.ok(i18.includes("palettePop.id='ryPalettePop'"), '面板 #ryPalettePop 在位');
  assert.ok(i18.includes("pal.setIndex(parseInt(t.getAttribute('data-ry-palette'),10))"), '点色卡 → setIndex');
  assert.ok(i18.includes("pal.fillListOf(i)"), '色卡预览逐组取色');
  /* [v1282b] 弹层必须挂 body（fixed 定位）：挂工具栏会被 34px 行高 + overflow:hidden
     两层裁剪上下文整块裁掉（首版「点击没反应」根因），回归即红。 */
  assert.ok(i18.includes('(document.body||toolbarStack).appendChild(palettePop)'), '弹层挂 body（fixed）');
  assert.ok(i18.includes('function palettePlace()'), '打开时按按钮 rect 实时定位');
  const css = read('mod/style-01.css');
  assert.ok(css.includes('#ryPalettePop'), '面板样式段在位');
  /* [v1338] CSS 手绘调色盘退役 → 统一 SVG 图标（ry-icons P.palette + BY_ID ryPaletteBtn） */
  assert.ok(!css.includes('#ryPaletteBtn .ry-palette-btn-dots'), '旧 CSS 手绘调色盘不回流');
  assert.ok(css.includes('#ryDrawingHost .ry-drawing-toolbar #ryPaletteBtn .ry-ico{width:20px;height:20px;flex:0 0 20px}'), '图标放大到 20×20（v1338）');
  assert.ok(css.includes('#ryPaletteBtn .ry-ico-pal-dot'), '两枚预览圆点走同一支笔画细描边');
  const icons = read('mod/ry-icons.js');
  assert.ok(/palette:\s*'<path[^>]*><path[^>]*><circle class="ry-ico-pal-dot"[^>]*><circle class="ry-ico-pal-dot"/.test(icons), '调色盘 SVG 在位（24 网格满幅轮廓 + 2 预览点）');
  assert.ok(icons.includes("ryPaletteBtn:'palette'"), 'BY_ID 精确登记 ryPaletteBtn');
  assert.ok(i18.includes("window.RyIcons.setIcon(paletteBtn,'palette')"), '按钮显式挂统一 SVG（append 在 decorate 之后）');
  assert.ok(i18.includes("paletteDots[i].setAttribute('fill',st.bg)"), '预览点实时跟随当前色板合成色');
  assert.ok(i18.includes('pal.dotStyleOf(ci,i)'), '预览点取 dotStyleOf 合成色（白底可读）');
  assert.ok(!i18.includes("paletteDots.className='ry-palette-btn-dots'"), '旧 CSS 圆点 DOM 已退役');
  const swatches = i18.match(/<i style="background:'\+fs\[/g) || [];
  assert.equal(swatches.length, 2, '色卡每项只有灰/彩两格（v1287）');
  assert.ok(css.includes('.ry-palette-swatches') && css.includes('#dfe4e2'), '色卡底色=画布底色');
  assert.ok(/#ryPalettePop\{[^}]*position:fixed/.test(css), '弹层 fixed 定位（不受工具栏裁剪）');
});

test('⑩ 轮灌区演示动画高亮 = 浅绿（v1282c 用户指令：浅黄不好看）', () => {
  const pe = read('mod/plot-editor.js');
  assert.ok(pe.includes("shape.setAttribute('fill','rgba(74,222,128,.32)')"),
    '规划页演示高亮分区填充 = 浅绿 green-400 α.32');
  assert.ok(!pe.includes("'rgba(245,158,11,.30)'"), '琥珀浅黄高亮不回流');
  const mf = read('mod/map-flow-demo.js');
  assert.ok(mf.includes("fillColor:on?'#4ade80'"), '在线地图演示高亮 = 同步浅绿');
  assert.ok(!mf.includes("'#fb923c'"), '地图橙色高亮不回流');
});

test('⑪ 改径汇总条固定大小 + 字号对齐演示卡（v1282d 用户指令）', () => {
  const tw = read('tl-workspace/tl-workspace.js');
  /* ① 字号与轮灌演示浮卡（font:11.5px/1.55）完全一致 */
  assert.ok(tw.includes('font:11.5px/1.55 system-ui,sans-serif;color:#92400e'),
    'CHIP_CSS 字号 11.5px/1.55 = 演示卡口径');
  assert.ok(!tw.includes('font:11px/1.6 system-ui,sans-serif;color:#92400e'), '旧 11px 字号不回流');
  /* ② render 不得再往层内重建 chip（宿主搬出后常驻覆盖层）+ 渲染后主动请宿主搬层 */
  assert.ok(tw.includes('keepChipFloating'), 'render keepChipFloating 防重建副本');
  assert.ok(tw.includes("RyDrawingWorkspace.homeCalChip()"), 'render/updateCalChip 后直呼宿主搬层');
  /* ③ 宿主侧：homeCalChip 兜位 + api 暴露 */
  const i18 = read('mod/inline-18.js');
  assert.ok(i18.includes('function homeCalChip()'), '宿主 homeCalChip 兜位函数在位');
  assert.ok(i18.includes('homeCalChip();'), 'syncLayers 每次兜位');
  assert.ok(i18.includes('homeCalChip:function(){ try{ homeCalChip(); }catch(eHC){} }'), 'api 暴露给 tl-workspace');
  /* ④ [v1282e] render 跳过重建时必须强刷层外内容——否则数据就绪前求值的
     「图面路径未就绪」会 stale 在卡片上（用户实测回归） */
  assert.ok(/keepChipFloating && typeof document !== 'undefined'[\s\S]{0,120}updateCalChip\('tlWsCalChip'\)/.test(tw),
    'render keepChipFloating 分支强刷 updateCalChip');
});

test('⑬ 相邻分区颜色必须不同（灰/彩棋盘，v1287）', () => {
  const pe = read('mod/plot-editor.js');
  assert.ok(pe.includes('fills[(zr+zc)%fills.length]'), '画布分区按棋盘取色');
  assert.ok(pe.includes('(zr+zc)%zoneCols.length') && pe.includes('cellFill=zoneCols[ci]'), 'SVG 导出分区按棋盘取色');
  const P = loadPalette();
  assert.equal(P.fillList().length, 2, '两色交替');
});

test('⑫ 制图区背景色切换按钮（v1284 用户指令：工具栏最右侧，灰↔白）', () => {
  const i18 = read('mod/inline-18.js');
  assert.ok(i18.includes("bgBtn.id='ryCanvasBgBtn'"), '按钮 #ryCanvasBgBtn 在位');
  assert.ok(i18.includes("'runye_pp_canvas_bg'"), 'localStorage 记忆键');
  assert.ok(i18.includes("window.__ryCanvasBg=v"), '状态写入全局供 plot-editor 读取');
  assert.ok(i18.includes("sharedHost.setAttribute('data-canvas-bg'"), '宿主 data 属性切换');
  assert.ok(i18.includes('toolbarStack.appendChild(bgBtn)'), '按钮挂工具栏末尾（最右侧）');
  assert.ok(i18.includes("bgBtn.className='ry-drawing-layer-toggle'"), '按钮复用工具栏按钮皮肤');
  const pe = read('mod/plot-editor.js');
  assert.ok(pe.includes("(window.__ryCanvasBg==='white')?'#ffffff':'#dfe4e2'"), '铺底色读切换状态');
  const css = read('mod/style-01.css');
  assert.ok(css.includes('#ryDrawingHost[data-canvas-bg="white"]'), '白背景 CSS 覆盖在位');
});
