/* mod/map-right-drawer.js —— 在线地图右缘抽屉（v961，用户 2026-11-04）
 *
 * 用户原话：「在线地图的图层悬浮面板及总管参数设置面板都靠右侧收起来，做法参照
 *   ② 分区与布管页面中的多地块编辑 与图层控制面板。」
 *
 * 参照物口径（`mod/inline-18.js` + `mod/style-01.css` 的 #ppPlotDrawerTab / #tlWsLayerDrawerTab）：
 *   · 平时**收起**（面板 hidden），右缘只留一枚竖排标签（writing-mode:vertical-rl、12px、
 *     白底细边、min-height 96px），点击展开、再点收起，展开态标签变深绿底白字；
 *   · 面板展开后贴右缘标签左侧（right:36px），不压住标签 —— 否则收不回去；
 *   · 同一时刻只开一个：两个面板都从右缘弹出，同时开会互相盖住。
 *
 * 与参照页的差别（刻意的）：
 *   · 参照页两张卡**不许拖**（inline-18 把拖拽属性整组摘掉）。地图这两张卡原本就能拖/能调宽，
 *     这里**保留**拖拽能力：抽屉只负责「打开时把它摆回右缘」（每次 open 重新锚一次），
 *     用户拖走是自由，下次重新打开又回到右缘。不改成 !important 钉死，是因为钉死后
 *     ry-panel 的拖拽会「按了没反应」，比能拖更让人困惑。
 *   · 面板本体（`.rym-layer-panel` 在 #map 里、`#trunkPropPanel` 在 .map-wrap 里）**坐标系不同**：
 *     #map 从 .map-wrap 顶部 40px 处开始（工具条占位）。所以同一视觉高度要写两个 top：
 *     图层卡 top:12px（相对 #map）＝ 总管面板 top:52px（相对 .map-wrap）＝ 视口同一行。
 *
 * 启动时序：两个面板都是**别处懒创建**的（图层面板在 runye-map-enhance 建图时追加到 #map；
 *   总管面板在 online-map 的 ensureTrunkPanel 里挂到 .map-wrap），本模块用 MutationObserver
 *   等它们出现 —— 谁先到就先接管谁，不假设顺序（慢 CDN 下顺序会变）。
 *
 * 总管面板的特殊态：它「选中总管才弹、点 × 就不再自动弹」（online-map.syncTrunkPanel）。
 *   ⇒ 没选中总管时点标签**不能硬把空面板弹出来**（refresh 里 `if(!entry){hide();return;}` 会
 *     立刻又收起来，表现为闪一下）。宿主在 syncTrunkPanel 里写 `data-ry-has-trunk="1|0"`，
 *     本模块据此决定「展开」还是「提示先点选总管」。
 */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var RAIL_TOP = 52;      /* 相对 .map-wrap：工具条 40px + 12px 留白 */
  var PANEL_TOP_IN_MAP = 12;   /* 图层卡在 #map 内的等效高度（#map 顶 = .map-wrap 顶 + 40） */
  var PANEL_TOP = 52;          /* 总管面板在 .map-wrap 内的 top */
  var PANEL_RIGHT = 36;        /* 标签约 28px 宽 + 8px 间距，留出可点区域 */
  var HINT_MS = 1800;

  /* inMap：面板是否挂在高 40px 工具条的 #map 里（决定 top 用哪一档） */
  var DEFS = [
    { key: 'layer', label: '图层', sel: '.rym-layer-panel', inMap: true },
    { key: 'trunk', label: '总管参数', sel: '#trunkPropPanel', inMap: false },
    /* [v1158] 第三张卡：最初是「比选明细」（管径经济比选的逐区流量/扬程/三段损失）。
       [v1160] 改叫「管径反推」：这一页现在的主线是「给你点名的三档口径算实际扬程」，
       组合表（一行一个口径）是它的主场；比选的逐区表退成同一张卡里的另一种视图。
       顺序即右缘标签顺序 ⇒ 排在「总管参数」**下面**（用户 2026-12-11 点名要的位置）。
       面板由 mod/map-flow-demo.js 的 setupEcon() 懒创建（点「反推扬程 / 比选」后才可能有内容），
       所以这里只登记选择器，attach 由 .map-wrap 的 MutationObserver 兜住。 */
    { key: 'econ', label: '管径反推', sel: '#mapEconDetailPanel', inMap: false }
  ];

  function byKey(key) {
    for (var i = 0; i < DEFS.length; i++) if (DEFS[i].key === key) return DEFS[i];
    return null;
  }
  function findPanel(def) {
    try { return document.querySelector(def.sel); } catch (e) { return null; }
  }

  /* ---- 右缘标签条 ---- */
  function ensureRail(wrap) {
    var rail = wrap.querySelector('.ry-map-rail');
    if (rail) return rail;
    rail = document.createElement('div');
    rail.className = 'ry-map-rail';
    rail.setAttribute('role', 'group');
    rail.setAttribute('aria-label', '地图右侧面板（点击展开 / 收起）');
    rail.style.top = RAIL_TOP + 'px';
    DEFS.forEach(function (def) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ry-map-rail-tab';
      b.setAttribute('data-ry-rail', def.key);
      /* aria-controls 只对「面板有 id」的两张卡有意义（图层卡是 class 选择器，没有 id） */
      b.setAttribute('aria-controls', def.sel.charAt(0) === '#' ? def.sel.slice(1) : '');
      b.setAttribute('aria-expanded', 'false');
      b.textContent = def.label;
      b.title = def.label + '：点击展开 / 收起';
      b.addEventListener('click', function () { toggle(def); });
      rail.appendChild(b);
    });
    wrap.appendChild(rail);
    return rail;
  }

  function railTab(key) {
    return document.querySelector('#onlineMapSection .ry-map-rail-tab[data-ry-rail="' + key + '"]');
  }

  /* ---- 位置锚定：每次展开都摆回右缘 ---- */
  function anchor(panel, def) {
    if (!panel || !panel.style) return;
    /* left/bottom 必须清掉：ry-panel 拖拽写的是 left/top，只改 right/top 会变成
       「left 和 right 同时生效被拉伸」或「bottom 和 top 同时生效被撑高」。 */
    panel.style.left = 'auto';
    panel.style.bottom = 'auto';
    panel.style.right = PANEL_RIGHT + 'px';
    panel.style.top = (def.inMap ? PANEL_TOP_IN_MAP : PANEL_TOP) + 'px';
    if (def.key === 'trunk' || def.key === 'econ') {
      /* 吸底改吸顶后，原来那条 max-height:calc(100% - 140px) 是按 bottom:30 量的，
         吸顶后要留出底部状态条（地图底部提示栈 ~40px），否则面板会压到提示条上。 */
      panel.style.maxHeight = 'calc(100% - 70px)';
    }
  }

  function closeOther(key) {
    DEFS.forEach(function (d) {
      if (d.key === key) return;
      var p = findPanel(d);
      if (p && !p.hidden) {
        p.hidden = true;
        /* ★ 必须**同步**刷一次标签态：只写 hidden 的话，标签高亮要等 MutationObserver
           的下一个微任务才熄灭 —— 探针在同一 tick 里读 classList 会读到「两个标签都亮」
           （v961 实测：外观上是一帧的错位，逻辑上是「谁是当前面板」有两个答案）。 */
        sync(d);
      }
    });
  }

  function flash(tab, msg) {
    if (!tab) return;
    var old = tab.title;
    tab.title = msg;
    tab.classList.add('is-hint');
    setTimeout(function () {
      tab.classList.remove('is-hint');
      tab.title = old;
    }, HINT_MS);
  }

  /* ---- 状态同步：以面板的 hidden 为唯一真相 ----
     ★ 不做「标签驱动面板」的单向同步：面板也会被别处打开/关闭（选中总管自动弹、点 × 关），
       只有盯着 hidden 才不会出现「标签亮着但面板关着」。 */
  function sync(def) {
    var panel = findPanel(def), tab = railTab(def.key);
    if (!tab) return;
    if (!panel) { tab.classList.remove('open'); tab.setAttribute('aria-expanded', 'false'); return; }
    var open = !panel.hidden;
    tab.classList.toggle('open', open);
    tab.setAttribute('aria-expanded', String(open));
    /* 「还没算过」的标签弱化一档（只在比选明细这张卡上）：用户不必点开就知道
       这张卡现在是空的；比选完 renderDetail 置 data-ry-has-data=1，标签随即恢复。
       宿主改的是属性，属性变化不在本文件的 MutationObserver 监听范围内
       （只盯 hidden），所以这里在 sync 时顺带读一次，并在宿主填充后由 reanchor 触发。 */
    if (def.key === 'econ') {
      tab.classList.toggle('is-empty', panel.getAttribute('data-ry-has-data') !== '1');
    }
    if (open) {
      anchor(panel, def);
      closeOther(def.key);
    }
  }

  function toggle(def) {
    var panel = findPanel(def);
    if (!panel) { flash(railTab(def.key), def.label + '：面板还没准备好，请稍后再点'); return; }
    if (!panel.hidden) { panel.hidden = true; sync(def); return; }   /* 收起 */
    if (def.key === 'trunk' && panel.getAttribute('data-ry-has-trunk') !== '1') {
      /* 没选中总管时硬弹空面板会「闪一下就没」（refresh 里 !entry 直接 hide） */
      flash(railTab(def.key), '先在地图上点选一条总管，再打开参数面板');
      return;
    }
    /* [v1159 用户实测「这个面板无法打开」] 这里**不能**学 trunk 那样拦下：
       trunk 的空态会被宿主立刻 hide（弹出来闪一下就没），所以必须先拦住；
       而比选明细的空态是一张**稳定的提示卡**（写着「先点左侧「比选」」+ 去比选按钮），
       拦下只会让用户看到「点了没反应」（实测现场：hidden 仍 true、只闪 1.8s 黄框，
       而提示文案还藏在 hover 才出现的 title 里）。⇒ 允许展开，把下一步写在卡里。 */
    anchor(panel, def);        /* 先摆位再显示，避免在旧位置闪一帧 */
    closeOther(def.key);
    panel.hidden = false;
    sync(def);
  }

  /* ---- 接管一个面板 ---- */
  function attach(panel, def) {
    if (!panel || panel.getAttribute('data-ry-rail-bound') === '1') return;
    panel.setAttribute('data-ry-rail-bound', '1');
    panel.setAttribute('data-ry-rail', def.key);
    /* 默认收起（用户口径「平时是折叠起来的，在右侧」）。图层面板在别处是默认展开的，
       这里统一压成 hidden —— 它上面那些勾选状态存在 localStorage，收起不影响状态。 */
    panel.hidden = true;
    /* 面板自身的显隐只改 hidden 属性，不需要监听 style/class（面板内部刷新不会改 hidden） */
    if (window.MutationObserver) {
      /* 除了 hidden，还要盯「有没有数据 / 有没有选中总管」这类宿主写的属性：
         标签的弱化态（比选明细的 is-empty）与 trunk 的守卫都读它们，
         只盯 hidden 的话比选完成后标签要等下一次开合才变样。 */
      var mo = new MutationObserver(function () { sync(def); });
      mo.observe(panel, { attributes: true, attributeFilter: ['hidden', 'data-ry-has-data', 'data-ry-has-trunk'] });
      panel.__ryRailMO = mo;
    }
    sync(def);
  }

  function boot() {
    var wrap = document.querySelector('#onlineMapSection .map-wrap');
    if (!wrap) return false;
    ensureRail(wrap);
    DEFS.forEach(function (def) {
      var p = findPanel(def);
      if (p) attach(p, def);
    });
    /* 两个面板都是懒创建的（慢 CDN 下顺序不定）⇒ 盯着 .map-wrap 子树，
       谁后到就补接管谁；已接管的会被 attach 的 guard 跳过。 */
    if (!wrap.__ryRailObserver && window.MutationObserver) {
      var mo = new MutationObserver(function () {
        DEFS.forEach(function (def) {
          var p = findPanel(def);
          if (p) attach(p, def);
        });
      });
      mo.observe(wrap, { childList: true, subtree: true });
      wrap.__ryRailObserver = mo;
    }
    return true;
  }

  var tries = 0;
  (function wait() {
    if (boot()) return;
    if (++tries > 120) return;         /* ~36s 后放弃（页面没地图区的引用页） */
    setTimeout(wait, 300);
  })();

  window.RyMapRightDrawer = {
    VERSION: VERSION,
    boot: boot,
    open: function (key) { var d = byKey(key); if (d) { var p = findPanel(d); if (p && p.hidden) toggle(d); } },
    close: function (key) { var d = byKey(key); if (d) { var p = findPanel(d); if (p && !p.hidden) { p.hidden = true; sync(d); } } },
    /* 面板内容变高/变矮后重新贴回右缘（比选明细行数会变）：只在**展开态**重锚，
       收起态不碰位置，免得下次展开前先闪一帧。 */
    reanchor: function (key) {
      var d = byKey(key), p = d && findPanel(d);
      if (!p) return;
      if (!p.hidden) anchor(p, d);   /* 展开态才动位置 */
      sync(d);                       /* 收起态也要刷标签表现（is-empty / has-data） */
    },
    isOpen: function (key) { var d = byKey(key); if (!d) return false; var p = findPanel(d); return !!(p && !p.hidden); },
    state: function () {
      return DEFS.map(function (d) {
        var p = findPanel(d);
        return { key: d.key, exists: !!p, open: !!(p && !p.hidden) };
      });
    }
  };
})();
