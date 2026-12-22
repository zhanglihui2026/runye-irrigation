/* ============================================================
   mod/plot-palette.js —— [v1282] 地块分区填充色板唯一出处（零依赖经典脚本）
   ------------------------------------------------------------
   四组样式（顶部工具栏「填充样式」按钮切换，localStorage 记忆，初始默认 = 雾霭海岸色）。
   [v1287 用户指令] 每组只保留两色：中性灰 + 该组彩色，交替使用——
   分区按 (行+列)%2 取色（灰 / 彩 / 灰 / 彩…），保证上下左右相邻分区颜色必不同。

     ① 雾霭海岸色  灰 #c9ced3 / 蓝 #5b8fa8（α .30/.32）
     ② 经典红灰    灰 #c9ced3 / 红 #bf5858（α 全 .30）
     ③ 大地田园色  灰 #c9ced3 / 橄榄 #87975a（α 全 .30）
     ④ 冷色单色系  灰 #c9ced3 / 蓝 #0369a1（α 全 .30）

   统一派生口径（与用户预览稿一致，画布底色 #dfe4e2=[223,228,226]）：
     · 地块填充 = rgba(基色, α)                —— 半透明叠画布底色
     · 圆标底色 = 基色按 α 叠画布底色的合成色   —— 与地块视觉同源
     · 圆标数字 = 基色加深 55%（通道 ×0.45）
     · 圆标描边 = 基色加深 35%（通道 ×0.65）

   消费方：mod/plot-editor.js（ppDrawZones 地块填充）、mod/map-flow-demo.js
   （demoChipsHtml 轮灌区圆标）、mod/inline-18.js（工具栏切换按钮弹出面板）。
   旧 map-flow-demo 的 DOT_FILLS_LT / DOT_INKS_LT 淡色变体机制随本模块
   引入一并取消：轮灌组超过 2 组时直接循环基色，不再出淡色复用。
   切换后广播 window 'ry-plot-palette-change' 事件，消费方各自重绘。
   ============================================================ */
(function (root) {
  'use strict';

  var STORE_KEY = 'runye_plot_palette_v1';
  /* 画布底色 #dfe4e2 —— 地块填充与圆标合成色的叠加基准 */
  var CANVAS_BG = [223, 228, 226];

  /* v1287：四组共用同一个中性灰作为「灰」位，另一位是各组彩色；
     顺序固定 [灰, 彩]，plot-editor 棋盘取 (zr+zc)%2 ⇒ 相邻必异色。
     [v1291] 中性灰整体提亮一档：#9aa0a6 → #b7bdc3；
     [v1292 用户指令] 再提亮一档：#b7bdc3 → #c9ced3（用户「灰色再浅一些」）。 */
  var GRAY = '#c9ced3';
  var PALETTES = [
    { id: 'coast',   name: '雾霭海岸色', bases: [GRAY, '#5b8fa8'], alphas: [0.30, 0.32] },
    { id: 'classic', name: '经典红灰',   bases: [GRAY, '#bf5858'], alphas: [0.30, 0.30] },
    { id: 'earth',   name: '大地田园色', bases: [GRAY, '#87975a'], alphas: [0.30, 0.30] },
    { id: 'cool',    name: '冷色单色系', bases: [GRAY, '#0369a1'], alphas: [0.30, 0.30] }
  ];

  function h2r(h) {
    var s = String(h || '').replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (s.length !== 6) return [0, 0, 0];
    var n = parseInt(s, 16);
    if (isNaN(n)) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  /* 基色按系数加深（f<1）或提亮（f>1），逐通道取整 */
  function shade(rgb, f) {
    return rgb.map(function (c) { return Math.max(0, Math.min(255, Math.round(c * f))); });
  }
  /* 基色按 α 叠画布底色后的合成色（与 canvas 半透明填充的视觉一致） */
  function mix(rgb, a) {
    var bg = CANVAS_BG;
    return [
      Math.round(rgb[0] * a + bg[0] * (1 - a)),
      Math.round(rgb[1] * a + bg[1] * (1 - a)),
      Math.round(rgb[2] * a + bg[2] * (1 - a))
    ];
  }
  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }

  function palAt(i) {
    var n = parseInt(i, 10);
    if (!(n >= 0)) n = 0;
    n = ((n % PALETTES.length) + PALETTES.length) % PALETTES.length;
    return PALETTES[n];
  }

  /* 当前组序号：localStorage 记忆，越界/损坏回退 0（雾霭海岸色） */
  function idx() {
    var n = NaN;
    try { n = parseInt(root.localStorage && root.localStorage.getItem(STORE_KEY), 10); } catch (e) { n = NaN; }
    if (!(n >= 0 && n < PALETTES.length)) n = 0;
    return n;
  }
  function fire(n) {
    try { root.dispatchEvent(new root.CustomEvent('ry-plot-palette-change', { detail: { index: n } })); }
    catch (e) { /* 环境不支持 CustomEvent 时静默：消费方下次自绘时取当前组 */ }
  }
  function setIndex(n) {
    var v = parseInt(n, 10);
    if (!(v >= 0 && v < PALETTES.length)) v = 0;
    try { if (root.localStorage) root.localStorage.setItem(STORE_KEY, String(v)); } catch (e) { /* 私有模式等：仅本次生效 */ }
    fire(v);
    return v;
  }

  function cur() { return palAt(idx()); }
  function curIdx() { return idx(); }

  /* 当前组的 2 条地块填充 css（灰 / 彩，rgba 半透明，画布上直接用） */
  function fillList() {
    var p = cur();
    return p.bases.map(function (h, k) { return rgba(h2r(h), p.alphas[k]); });
  }
  /* 任意组的 2 条地块填充 css（工具栏弹出面板预览用） */
  function fillListOf(pi) {
    var p = palAt(pi);
    return p.bases.map(function (h, k) { return rgba(h2r(h), p.alphas[k]); });
  }
  /* 轮灌组 g（可超 2，内部取模）的圆标三件套：底=合成色 / 字=加深55% / 描边=加深35% */
  function dotStyleOf(pi, g) {
    var p = palAt(pi);
    var k = ((parseInt(g, 10) || 0) % p.bases.length + p.bases.length) % p.bases.length;
    var rgb = h2r(p.bases[k]);
    var a = p.alphas[k];
    return { bg: rgba(mix(rgb, a), 1), ink: rgba(shade(rgb, 0.45), 1), stroke: rgba(shade(rgb, 0.65), 1) };
  }
  function dotStyle(g) { return dotStyleOf(idx(), g); }
  function nameOf(pi) { return palAt(pi).name; }
  function name() { return cur().name; }

  root.RyPlotPalette = {
    VERSION: 'v1292',
    KEY: STORE_KEY,
    PALETTES: PALETTES,
    count: PALETTES.length,
    getIndex: curIdx,
    setIndex: setIndex,
    name: name,
    nameOf: nameOf,
    fillList: fillList,
    fillListOf: fillListOf,
    dotStyle: dotStyle,
    dotStyleOf: dotStyleOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
