/* v1250 大田规划卫星底图：影像垫层按当前地块经纬度自动对齐，画布平移/缩放时跟随。
 *
 * 与多地形规划页（terrain/mountain-flow-demo 之后的 v1248 卫星底图）同模式，但有三处不同：
 *   ① 大田页画布是 2D canvas 且每帧 clearRect（透明）⇒ 影像垫层放在 canvas **之下**即可透出，
 *      交互全部留给画布——不需要 terrain 那套「取水源时把事件让给影像层」的模式交接，
 *      标水源/画线/拖网格等既有工具直接在影像上照常落点（零工具干扰）。
 *   ② 对齐基准：地块库 plot.geo（在线地图画框的 GCJ-02 基准，setCurrent 已同步进
 *      __runyeGeoBase）。y 方向歧义（地图口径北=+y / 画布口径北=−y，见 mod/trunk-geo.js
 *      文件头）不硬编码——用 RyTrunkGeo.autoSign 拿地块库 polyLatLng（权威 GCJ-02）当标尺
 *      实测选符号，对不上就拒绝显示（宁可无图，不要错位图）。
 *   ③ 视图换算：world 米 ← canvas 像素走 plot-editor 的 ppCanvasToWorld（ppMapToCanvas 的逆，
 *      含 planScaleX/Y 与 pan）；再经 RyTrunkGeo.m2ll(base,sign) 到经纬度，按米/像素反算
 *      Leaflet zoom。影像 div 与画布同尺寸（inset:0），canvas 缓冲 = wrap.clientWidth（1:1 CSS px）。
 *
 * 本模块只读：不改方案/不改地块库/不碰水力。模块化理由同 trunk-geo.js——判定逻辑留宿主
 * 就只能靠浏览器探针验；这里把「能否对齐」的判定收敛在 align() 纯读函数里，CDP 可直接探。
 */
(function () {
  'use strict';

  var TILE_URL = 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}';
  var st = { map: null, on: false, sign: 0, alignMemo: null, alignSig: '', barTimer: null };

  function $(id) { return document.getElementById(id); }
  function wrap() { return $('ppCanvasWrap'); }
  function div() { return $('ppSatMap'); }
  function canvas() { return $('ppCanvas'); }
  function geoOk(b) { return !!b && isFinite(b.refLat) && isFinite(b.refLng); }

  function currentPlot() {
    var store = window.RyPlotLibraryStore && window.RyPlotLibraryStore.read ? window.RyPlotLibraryStore.read() : null;
    if (!store || !store.ok || !Array.isArray(store.plots) || !window.currentPlotId) return null;
    return store.plots.filter(function (p) { return p && String(p.id) === String(window.currentPlotId); })[0] || null;
  }

  /* 对齐基准：setCurrent 已把带 geo 地块的基准同步进 __runyeGeoBase；兜底直读地块库。 */
  function baseOf(plot) {
    if (geoOk(window.__runyeGeoBase)) return window.__runyeGeoBase;
    if (plot && geoOk(plot.geo)) return plot.geo;
    return null;
  }

  /* 能否对齐：地块环（画布米，含 v219 可能的 y 翻转）对地块库 polyLatLng（权威 GCJ-02）
     逐点 RMS 实测 ±y 符号。失败原因透传给 UI，绝不猜。 */
  function align(plot, base) {
    var G = window.RyTrunkGeo, poly = window.ppGetPolyPts ? window.ppGetPolyPts() : null;
    if (!G || !G.autoSign) return { ok: false, why: 'no-geo-module' };
    if (!base) return { ok: false, why: 'no-geo-base' };
    if (!plot || !Array.isArray(plot.polyLatLng) || plot.polyLatLng.length < 3) return { ok: false, why: 'no-plot-ll' };
    if (!poly || poly.length < 3) return { ok: false, why: 'no-plot' };
    if (poly.length !== plot.polyLatLng.length) return { ok: false, why: 'ring-mismatch' };
    var sig = JSON.stringify([window.currentPlotId, poly, plot.polyLatLng, base]);
    if (st.alignMemo && st.alignSig === sig) return st.alignMemo;
    var r = G.autoSign(poly, plot.polyLatLng, base);
    st.alignSig = sig;
    st.alignMemo = r.ok ? { ok: true, sign: r.sign, rms: r.rms } : { ok: false, why: r.why || 'not-aligned' };
    return st.alignMemo;
  }

  function ensureMap() {
    var d = div();
    if (!d) return null;
    if (st.map) return st.map;
    if (!window.L) return null;
    st.map = L.map(d, {
      zoomControl: false, attributionControl: false, dragging: false,
      scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
      keyboard: false, touchZoom: false, zoomSnap: 0
    });
    /* [v1306b 对齐修复] 同 terrain：maxNativeZoom=18 + maxZoom 放开，超原生层级放大渲染，比例跟随矢量不偏移 */
    L.tileLayer(TILE_URL, { subdomains: ['1', '2', '3', '4'], minZoom: 2, maxZoom: 22, minNativeZoom: 3, maxNativeZoom: 18 }).addTo(st.map);
    return st.map;
  }

  function say(text) {
    var bar = $('ppSatBar');
    if (!bar) return;
    bar.textContent = text;
    bar.hidden = false;
    if (st.barTimer) clearTimeout(st.barTimer);
    st.barTimer = setTimeout(function () { bar.hidden = true; }, 5000);
  }

  /* 每次画布重绘后调用：开态下把影像对到当前视口；任何前置不满足就隐藏影像层。 */
  function sync() {
    var d = div(), c = canvas();
    if (!d || !c) return;
    if (!st.on) { d.hidden = true; return; }
    var w = c.clientWidth || c.width, h = c.clientHeight || c.height;
    if (w < 40 || h < 40) { d.hidden = true; return; }   /* 页面未显示/画布未布局 */
    var plot = currentPlot(), base = baseOf(plot);
    var a = align(plot, base);
    if (!a.ok) { d.hidden = true; say('卫星底图未显示：' + whyText(a.why)); return; }
    var toWorld = window.ppCanvasToWorld;
    if (!toWorld) { d.hidden = true; return; }
    var wA = toWorld(0, 0), wB = toWorld(w, h);
    var G = window.RyTrunkGeo;
    var llA = G.m2ll(wA.x, wA.y, base, a.sign), llB = G.m2ll(wB.x, wB.y, base, a.sign);
    if (!llA || !llB) { d.hidden = true; return; }
    var mppY = Math.abs(wB.y - wA.y) / h;
    if (!(mppY > 0)) { d.hidden = true; return; }
    var centerLat = (llA.lat + llB.lat) / 2, centerLng = (llA.lng + llB.lng) / 2;
    var zoom = Math.log2(156543.03392 * Math.cos(centerLat * Math.PI / 180) / mppY);
    var map = ensureMap();
    if (!map) { d.hidden = true; return; }
    d.hidden = false;
    map.invalidateSize({ animate: false });
    map.setView([centerLat, centerLng], Math.max(2, Math.min(22, zoom)), { animate: false });   /* [v1306b] 钳制与图层 min/maxZoom 同口径 */
  }

  function whyText(why) {
    return {
      'no-geo-base': '当前地块没有经纬度基准（需在在线地图画框回传，或地块带 geo 基准）',
      'no-plot-ll': '当前地块没有经纬度边界（polyLatLng），无法与影像对齐',
      'no-plot': '还没有当前地块：请先在在线地图回传地块或在地块库「设为当前」',
      'ring-mismatch': '地块边界已被修改，与回传时的经纬度顶点数不一致；请重新回传地块',
      'not-aligned': '地块边界与经纬度对不上（可能已被编辑或旋转），拒绝错误对齐',
      'ambiguous': '地块太窄无法判定南北方向，拒绝错误对齐',
      'no-geo-module': '坐标换算模块未加载，请刷新页面'
    }[why] || '对齐失败（' + why + '）';
  }

  function toggle() {
    st.on = !st.on;
    var btn = $('ppSatToggle');
    if (btn) btn.classList.toggle('active', st.on);
    /* [v1250] 开/关都要立即重绘画布：ppRender 按.isOn() 决定是否填底色，
       不重绘的话背景要等下一次画布操作才切换（肉眼可见的滞后）。 */
    try { if (typeof window.ppRender === 'function') window.ppRender(); } catch (eR) {}
    if (st.on) {
      say('卫星底图已开启：影像按当前地块经纬度自动对齐（在线高德影像）；「标水源」可对照影像落点');
      sync();
    } else {
      var d = div();
      if (d) d.hidden = true;
      say('卫星底图已关闭');
    }
  }

  /* [v1250] 按钮接线：script 在 body 尾部加载，#ppToolbar 早已解析；readyState 兜底防早绑。 */
  function bindToggle() {
    var t = $('ppSatToggle');
    if (t && !t.__rySatBound) { t.__rySatBound = true; t.addEventListener('click', toggle); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindToggle);
  else bindToggle();

  window.RyPpSatbase = {
    VERSION: 'v1250-pp-satbase',
    toggle: toggle,
    sync: sync,
    isOn: function () { return st.on; },
    /* 只读探针（CDP 验证用） */
    debug: function () {
      var d = div(), c = canvas();
      var tiles = d && st.map ? d.querySelectorAll('img.leaflet-tile') : [];
      return {
        on: st.on, hasMap: !!st.map, sign: st.sign || (st.alignMemo && st.alignMemo.sign) || 0,
        divHidden: d ? d.hidden : null, tiles: tiles.length,
        pane: d && d.querySelector('.leaflet-map-pane') ? d.querySelector('.leaflet-map-pane').style.transform : '',
        canvasW: c ? c.clientWidth : 0, canvasH: c ? c.clientHeight : 0
      };
    },
    _align: function () { var plot = currentPlot(); return align(plot, baseOf(plot)); }
  };
})();
