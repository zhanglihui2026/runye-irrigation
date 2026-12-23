'use strict';
/* tests/v1186_snap_visual.test.cjs —— 管路吸附可视化（方案 A，用户选型）
 *
 * 背景（用户 2026-12-16）：「主管 支管 总管的管道端点要可编辑的，端点可以直接吸附到附近管道，
 * 吸附完成后那个吸附点自然变成一个节点……通过节点把各个类型的管道连接起来，最终形成水路闭环」。
 * 摸底结论：底层吸附能力 MountainN.addRoute 早就有（容差内复用既有节点/投影 T 接拆分），
 * 缺的是感知——固定 0.5m 容差打不中、无吸附提示、节点不可见。
 * 用户拍板方案 A（不做端点拖拽编辑）：①容差按画布像素自适应（12px，最小 0.5m）；
 * ②画线橡皮筋端点磁吸预览（绿圈+状态条提示）；③管网节点常显（阀门/水源绿底）；
 * 画错的段用既有「删除管段」删掉重画。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ui = read('terrain/terrain-ui.js');
const css = read('terrain/terrain.css').replace(/\/\*[\s\S]*?\*\//g, '');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
/* 山地区块切片：从 #terrainSection 起到下一个业务 section（DOM 搬入时结构与 id 原样） */
const tStart = html.indexOf('id="terrainSection"');
const tEnd = html.indexOf('id="detailsSection"') > tStart ? html.indexOf('id="detailsSection"') : html.length;
const tSeg = html.slice(tStart, tEnd);

test('① 容差自适应：12px 换算世界距离，最小 0.5m；finishPipe 用它替代固定 0.5', () => {
  assert.ok(ui.includes('function mountainSnapTolM()'), 'mountainSnapTolM 在位');
  assert.ok(/Math\.max\(0\.5,\s*12 \* worldW \/ cw\)/.test(ui), '12px/最小 0.5m 口径');
  assert.ok(!ui.includes('snapToleranceM: 0.5 }') && ui.includes('snapToleranceM: mountainSnapTolM()'),
    'addRoute 容差改为自适应（预览与实际吸附同口径）');
});

test('② 吸附目标计算：优先既有节点、其次管段投影（T 接点）', () => {
  assert.ok(ui.includes('function mountainSnapTarget('), 'mountainSnapTarget 在位');
  assert.ok(/kind: 'node'/.test(ui) && /kind: 'pipe'/.test(ui), '两类目标');
  /* 投影公式与 mountain-network-draft.js 的 projection 同式（t∈[0,1] 段内有效） */
  assert.ok(/t < 0 \|\| t > 1/.test(ui), '投影段内判定在位');
});

test('③ 画线预览：move 更新 mountainPipe.snap；渲染绿磁吸圈；状态条提示将吸附', () => {
  assert.ok(ui.includes('mountainPipe.snap = snapHit ? { x: snapHit.x, y: snapHit.y, kind: snapHit.kind } : null;'), 'move 写入 snap 预览');
  assert.ok(/class="t-mountain-snap-target"/.test(ui), '磁吸圈渲染在位');
  assert.ok(ui.includes("★端点将吸附' + (snapHit.kind === 'node' ? '既有节点' : '管路并生成节点')"), '状态条吸附提示');
  assert.ok(css.includes('.t-mountain-snap-target{'), '磁吸圈样式在位');
});

test('④ 管网节点常显：白圈节点 + 阀门/水源绿底节点（有管段才画）', () => {
  assert.ok(ui.includes('data-mtn-graph-node="') && ui.includes('t-mountain-net-node-device'), '节点带可选择身份，设备节点渲染保留');
  assert.ok(css.includes('.t-mountain-net-node{'), '节点样式在位');
  assert.ok(css.includes('.t-mountain-net-node-device{'), '设备节点样式在位');
  /* 渲染顺序：节点圆点在接驳/水源/高程手柄之前（手柄盖在节点上） */
  const nodeAt = ui.indexOf('t-mountain-net-node');
  const inletAt = ui.indexOf('t-mountain-inlet-handle');
  assert.ok(nodeAt > 0 && inletAt > nodeAt, '节点先渲染、手柄后渲染（手柄在上层）');
});

test('⑤ 进模式提示告知吸附行为（用户可发现性）', () => {
  assert.ok(ui.includes('端点靠近既有管路/节点会自动吸附连接（绿圈提示）'), '提示文案在位');
});

test('⑥ 工具栏按钮演进（v1191 C 批注补端点拖拽：新增 mtnPipeEditMode；画管入口原样）', () => {
  assert.ok(tSeg.includes('mtnPipeEditMode'), 'v1191 端点拖拽模式按钮在位（用户批注 C 选了编辑入口）');
  assert.ok(/id="mtnMainMode"/.test(tSeg), '画主管入口原样');
});

/* ---------- ⑦ 导航回归（用户最终口径：「不带品牌条，在线地图/分区与管路这些页面根本没品牌条」） ---------- */
test('⑦a 品牌条整条撤掉：山地区块内回归裸工具视角（[v1332-terrain-merge] 并入主页宿主）', () => {
  /* [v1332] 原断言锁「独立页整页无品牌条」；并入后宿主是主页（主页自身的品牌条/主导航
     属于主页外壳，不归山地管）⇒ 断言 scope 到 #terrainSection 区块切片。 */
  assert.ok(!tSeg.includes('main-header'), 'main-header 已删');
  assert.ok(!tSeg.includes('class="ry-nav"'), '.ry-nav 容器已删');
  assert.ok(!tSeg.includes('brand-logo'), '品牌 logo 已删');
  assert.ok(!tSeg.includes('main-nav'), '页面级主导航已删');
  assert.ok(!tSeg.includes('nav-home-btn'), '返回主页钮已删');
  assert.ok(!/\.ry-nav\{/.test(tSeg), '.ry-nav 皮肤样式已删');
  /* 导航挂载点由主页共享 fn-nav 供给（山地区块内不再自备 fn-nav） */
  assert.ok(/<nav class="fn-nav" [^>]*aria-label="功能区导航">/.test(html), '主页共享 fn-nav 在位');
  assert.ok(html.includes('data-ry-fnnav'), 'runye-nav.js 清单挂载点保留');
  assert.ok(html.includes('runye-nav.css?v=' +
    require('./_verhash_lib.cjs').refSha8(path.join(ROOT, 'runye-nav.css'))),
    'fn-nav 皮肤与其他页面同源（H09 内容哈希口径）');
  /* data-root="../" 系子目录页契约：独立页退役后由 terrain/index.html 重定向页续用旧链接，
     主页宿主为根相对路径，不再断言。 */
});

test('⑦b 版本号胶囊保留在 fn-nav 右上角（v1280 起改由设置钮吸空白，胶囊 8px 紧随）', () => {
  assert.ok(/id="fnSettings"[^>]*margin-left:auto/.test(html), '设置钮 margin-left:auto 吸走剩余空白（主页同款）');
  assert.ok(/id="ryNavVersion"[^>]*margin-left:8px/.test(html), '胶囊 8px 紧随设置右侧');
});

test('⑦c 工作区高度：视口减导航算式由 terrain.css 嵌入段接管（[v1332] 宿主=主页）', () => {
  /* 原断言锁 terrain 页内联 <style> 的 calc；并入后等价规则在 terrain.css #terrainSection 段：
     calc 中间层 + flex 承重接管条（顺序承重：flex 条必须写在 calc 之后）。 */
  assert.ok(/#terrainSection \.t-body\{[^}]*height:calc\(100vh - var\(--fn-nav-h,48px\) - 42px\)/.test(css), '高度算式已还原（42px 模式条遗产待真机核验）');
  const flexAt = css.indexOf('#terrainSection>.t-body{flex:1;min-height:0;height:auto}');
  assert.ok(flexAt > css.indexOf('height:calc(100vh - var(--fn-nav-h,48px) - 42px)'), 'flex 接管条在 calc 之后（v535 承重顺序）');
  assert.ok(!/- 73px/.test(css), '73px 残留清除');
});
