'use strict';
/* tests/v1213_mtn_settings.test.cjs —— v1281 改口径：多地形规划页设置并入总设置。
 *
 * 沿革：v1213 山地页精简设置面板（mountain-settings.js + 左侧栏按钮）
 *   → v1280 入口移到导航栏（仍打开精简面板）
 *   → v1280+ 用户指令「多地形规划中的设置作为总设置中的一项合并」+「导航栏设置点击
 *     之后应该进入总设置」⇒ terrain 页装载与主页同一套总设置弹窗（#rySetModal，
 *     7 页签含「多地形规划」聚合页），mountain-settings.js 精简面板退役。
 * 防回流：删总设置装载、回引 mountain-settings.js、DOM 后置于模块均红。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const R = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(R, p), 'utf8'); }

test('① terrain 页装载总设置：DOM + 皮肤 + 共享常量 + 模块', () => {
  /* [v1332-terrain-merge] 山地并入主页：总设置弹窗/皮肤/模块本就由主页装载，
     断言宿主移交 index.html（路径由 ../mod 相对形式改主页根相对形式）。 */
  const html = read('index.html');
  assert.match(html, /<link rel="stylesheet" href="mod\/style-05\.css/, '总设置弹窗皮肤与主页同一份');
  assert.match(html, /<div id="rySetModal" role="dialog" aria-modal="true" aria-label="设置">/, '总设置弹窗 DOM 在位');
  assert.match(html, /<button type="button" data-tab="mtn">多地形规划<\/button>/, '「多地形规划」页签在位');
  assert.match(html, /<script src="mod\/econ-defs\.js">/, '共享常量模块装载（inline-28 load-time 硬引用 SERIES/PDEF）');
  assert.match(html, /<script src="mod\/inline-28\.js\?v=/, '总设置模块与主页同一份文件');
  const domPos = html.indexOf('<div id="rySetModal"');
  const i28Pos = html.indexOf('<script src="mod/inline-28.js');
  assert.ok(domPos > 0 && i28Pos > domPos, 'DOM 必须先于 inline-28（其 load-time 绑定弹窗元素）');
  assert.match(html, /<script src="core\/economic-settings-store\.js(\?v=[0-9a-f]{8})?">/, '共享经济设置存储继续装载');
});

test('② 导航栏 ⚙️设置打开总设置并定位「多地形规划」页签', () => {
  /* [v1332-terrain-merge] 山地并入主页：主页共享 fn-nav 的设置钮即山地设置入口
     （ryOpenSettings 打开弹窗，「多地形规划」页签常驻可点）。 */
  const html = read('index.html');
  assert.match(html, /id="fnSettings"[^>]*onclick="ryOpenSettings\(/, '导航栏设置按钮打开总设置');
  assert.match(html, /<button type="button" data-tab="mtn">多地形规划<\/button>/, '「多地形规划」页签可达');
  /* 山地精简面板 API 引用不残留（注释里的退役沿革记录不算引用） */
  assert.ok(!/onclick="[^"]*RyMountainSettings/.test(html), '山地精简面板 API 引用不残留');
});

test('③ 山地面板退役不回流 + sw CORE 同步', () => {
  /* [v1332-terrain-merge] 断言宿主移交 index.html */
  const html = read('index.html');
  /* 锁真实 script 标签（注释提及退役沿革不算引用） */
  assert.ok(!/<script src="mountain-settings\.js">/.test(html), 'terrain 页不得再装载 mountain-settings.js');
  const sw = read('sw.js');
  assert.ok(!sw.includes('"terrain/mountain-settings.js"'), 'sw CORE 移除退役面板');
  assert.ok(sw.includes('"mod/econ-defs.js"'), 'sw CORE 收编共享常量模块');
  assert.ok(sw.includes('"mod/style-05.css"') && sw.includes('"mod/inline-28.js"'), '总设置皮肤与模块已在 CORE（terrain 页离线可用）');
});

test('④ store 真身行为：非正数删除键 + 覆盖层写读清', () => {
  const mem = {};
  const stub = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; }
  };
  const ctx = { window: { localStorage: stub }, localStorage: stub };
  ctx.globalThis = ctx;
  const vm = require('node:vm');
  vm.createContext(ctx);
  vm.runInContext(read('core/economic-settings-store.js'), ctx, { filename: 'economic-settings-store.js' });
  const st = ctx.window.RyEconomicSettingsStore;
  st.patchAssumptions({ price: 0.8, hours: 0, years: 10 });
  /* store 对象诞生在 vm realm，原型不同 ⇒ 拷贝回宿主再比（内容断言） */
  assert.deepEqual({ ...st.readAssumptions() }, { price: 0.8, years: 10 }, '0 值删除键（= 恢复默认语义）');
  st.writePriceOverrides({ 160: 50 });
  assert.equal(st.readPriceOverrides()[160], 50);
  st.clearPriceOverrides();
  assert.deepEqual({ ...st.readPriceOverrides() }, {}, '清空后为空对象');
});
