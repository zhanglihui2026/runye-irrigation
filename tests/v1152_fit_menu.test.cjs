#!/usr/bin/env node
/* v1152-fit-menu：「配件 ▾」下拉菜单（用户要求「把阀门弯头之类的按钮整合到一个可以起名配件，
   点击之后向下展开，插入相应的配件」）。
   形态：工具轨由「三通 / 弯头 / 节点」三个常驻按钮 + 一个「配件 ▾」主按钮 + 一个浮层菜单
   （三通 / 弯头 / 阀门 / 节点（配件组合）四项）组成。四个菜单项**保留原 id**，
   故 mod/inline-24.js 的 FIT_BTNS 接线与 RyTlWs.setFitMode(k) 通路零改动。
   ★ 首轮实测抓到的两个真问题（本文件一并锁住）：
     ① 主按钮被 inline-18 写上 data-ry-icon 后受 v802 的 font-size:0!important 支配，
        而 ry-icons BY_ID 没有它 ⇒ 不插 SVG ⇒ 工具栏上一个空白方块。必须双登记。
     ② 菜单容器必须在 document.body（浮层出口）：留在 #ryDrawingHost 内则①被
        工具轨 32×32!important 压成图标方块、②被 body 直属的 #ppStatusPanel（z 9998）
        盖住、点菜单项被状态面板拦走。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('index.html');

test('① 形态：一个「配件 ▾」主按钮 + 四项菜单，三个旧常驻按钮已收进菜单', () => {
  assert.ok(html.includes('id="tlWsFitMenuBtn"'), '配件主按钮缺失');
  assert.ok(/id="tlWsFitMenuBtn"[^>]*aria-haspopup="true"[^>]*aria-expanded="false"/.test(html),
    '主按钮应声明 aria-haspopup/aria-expanded（菜单开合状态）');
  assert.ok(/<div class="tl-ws-fitmenu" id="tlWsFitMenuList" role="menu"[^>]*hidden>/.test(html),
    '菜单容器应默认 hidden（浮层常驻 DOM、只切 hidden）');
  /* 三项 + 阀门共四项，全部 .tl-ws-fitmenu-item 且带 data-fit */
  ['tee', 'elbow', 'valve', 'node'].forEach((k) => {
    const re = new RegExp('<button[^>]*class="tl-ws-fitmenu-item"[^>]*id="tlWsFit' +
      k.charAt(0).toUpperCase() + k.slice(1) + '"[^>]*data-fit="' + k + '"');
    assert.ok(re.test(html), k + ' 菜单项缺失或格式不符（class 必须是 tl-ws-fitmenu-item + data-fit=' + k + '）');
  });
  /* 旧形态：三通/弯头/节点是 .tl-ws-btn 常驻按钮 —— 必须已经不在（否则工具栏里两份入口） */
  ['tlWsFitTee', 'tlWsFitElbow', 'tlWsFitNode'].forEach((id) => {
    const stand = new RegExp('<button[^>]*class="tl-ws-btn"[^>]*id="' + id + '"');
    assert.ok(!stand.test(html), id + ' 不得再作为独立常驻按钮存在（已收进配件菜单）');
  });
});

test('② ry-icons 双登记：BY_ID + P.fitmenu（否则主按钮是空白方块）', () => {
  const ico = read('mod/ry-icons.js');
  assert.ok(/tlWsFitMenuBtn:'fitmenu'/.test(ico), 'BY_ID 未登记 tlWsFitMenuBtn（不插 SVG ⇒ font-size:0 空白方块）');
  assert.ok(/^\s{4}fitmenu:/m.test(ico), 'P.fitmenu 图标笔画未定义');
  /* 菜单项不进图标系统：进了就被 v802 的 32×32/font-size:0 压成空白图标方块 */
  const i = ico.indexOf('function decorate(root)');
  assert.ok(ico.slice(i, i + 900).includes("button.closest('.tl-ws-fitmenu')"), 'decorate 未豁免配件菜单项');
  assert.ok(read('mod/inline-18.js').includes("button.closest&&button.closest('.tl-ws-fitmenu')"),
    'inline-18 图标循环未豁免配件菜单项（会写 data-ry-icon 触发 32×32 尺寸规则）');
});

test('③ 浮层出口：菜单挂 body，避开堆叠上下文与工具轨尺寸规则', () => {
  const i24 = read('mod/inline-24.js');
  assert.ok(/fitMenuList\.parentNode!==document\.body\)document\.body\.appendChild\(fitMenuList\)/.test(i24),
    '菜单容器未挂到 body（会在宿主内被状态面板盖住 / 被 32×32!important 压扁）');
  assert.ok(/if\(!fitMenuBtn\.getClientRects\(\)\.length\)return;/.test(i24),
    '缺少「工具轨不可见则不展开」守卫（无施工图时工具栏 display:none）');
  const css = read('mod/style-01.css');
  assert.ok(/\.tl-ws-fitmenu\{[^}]*position:fixed/.test(css), '菜单必须是 fixed 浮层（工具轨 overflow 会裁切）');
  assert.ok(/\.tl-ws-fitmenu\[hidden\]\{display:none\}/.test(css), 'hidden 态未定义（flex 会盖掉 hidden 默认值）');
});

test('④ 开合：主按钮 toggle / 外部点击 / Esc / 滚动与缩放收起', () => {
  const i24 = read('mod/inline-24.js');
  const i = i24.indexOf('function openFitMenu()');
  const body = i24.slice(i, i + 2600);
  assert.ok(/fitMenuList\.hidden=false/.test(body) && /fitMenuBtn\.setAttribute\('aria-expanded','true'\)/.test(body),
    '展开未同步 hidden/aria-expanded');
  assert.ok(/function closeFitMenu\(\)/.test(body) && /fitMenuList\.hidden=true/.test(body),
    '收起未复位 hidden');
  /* 定位口径：按钮 rect 下方 4px、左对齐 */
  assert.ok(/Math\.round\(r\.left\)\+'px'/.test(body), '菜单未按按钮 left 对齐（fixed 定位口径）');
  assert.ok(/r\.bottom\+4/.test(body), '菜单未在按钮下方 4px 展开');
  assert.ok(/if\(fitMenuOpen\(\)\)closeFitMenu\(\); else openFitMenu\(\);/.test(body),
    '主按钮应为开合 toggle');
  assert.ok(/e\.key==='Escape'\|\|e\.keyCode===27/.test(body), 'Esc 未收起菜单（提示语已承诺 Esc 退出）');
  assert.ok(/document\.addEventListener\('scroll'/.test(body), '滚动后菜单与按钮错位，应收起');
  assert.ok(/window\.addEventListener\('resize', closeFitMenu\)/.test(body), '窗口尺寸变化应收起');
  assert.ok(/window\.__tlFitMenuClose=closeFitMenu/.test(i24), '缺少探针/测试锚点');
});

test('⑤ 状态回推：主按钮高亮 + 换成当前配件 glyph（屏上文字被 font-size:0 隐藏）', () => {
  const i24 = read('mod/inline-24.js');
  const i = i24.indexOf('function drawFitBtns(fm)');
  const body = i24.slice(i, i + 1400);
  assert.ok(/RyIcons\.setIcon\(fmb, fm\|\|'fitmenu'\)/.test(body),
    '未把主按钮图标切成当前配件（工具栏文字不可见，只能靠图标表达当前选项）');
  assert.ok(/fmb\.classList\.toggle\('active', !!fm\)/.test(body), '主按钮未随插入态高亮');
  assert.ok(/fm \? \('配件·'\+FIT_CN\[fm\]\+' ▾'\) : '配件 ▾'/.test(body), '主按钮文案未随插入态切换');
  /* 菜单项高亮仍走 aria-pressed（与 .active 类同源），菜单里选中的那项要看得出 */
  assert.ok(/b\.setAttribute\('aria-pressed', fm===k\?'true':'false'\)/.test(body),
    '菜单项选中态未回推 aria-pressed');
  /* 四项 → setFitMode(k) 的绑定必须还在（id 未变） */
  assert.ok(/RyTlWs\.setFitMode\(k\)/.test(i24), '菜单项未接到 RyTlWs.setFitMode');
});

test('⑥ 行为模拟：setFitMode 同款 toggle 语义（再点同名项 = 退出）', () => {
  /* 与 tl-workspace.js:1670 一致：只接受四个合法值，同值再点变 null */
  function setFitMode(cur, m, lineMode) {
    lineMode = lineMode || null;
    if (m !== 'valve' && m !== 'tee' && m !== 'elbow' && m !== 'node') m = null;
    if (cur === m) m = null;
    if (lineMode && m) lineMode = null;
    return { fitMode: m, lineMode };
  }
  assert.deepStrictEqual(setFitMode(null, 'valve'), { fitMode: 'valve', lineMode: null }, '空态选阀门应进入插入模式');
  assert.deepStrictEqual(setFitMode('valve', 'valve'), { fitMode: null, lineMode: null }, '再点同名项应退出');
  assert.deepStrictEqual(setFitMode('valve', 'node'), { fitMode: 'node', lineMode: null }, '直接换项应切换');
  assert.deepStrictEqual(setFitMode(null, 'bogus'), { fitMode: null, lineMode: null }, '非法值应归 null');
  assert.deepStrictEqual(setFitMode(null, 'tee', 'line'), { fitMode: 'tee', lineMode: null }, '与划线模式互斥');
});
