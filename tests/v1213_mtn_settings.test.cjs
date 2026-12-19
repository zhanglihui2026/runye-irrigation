'use strict';
/* v1213-mtn-settings：山地页设置入口（精简版）。
   ① 入口：层级条 ⚙️设置按钮 + 两个脚本装载 + sw CORE 预缓存；
   ② 单一来源纪律：山地模块绝不复制 TL_PIPE_PRICE_DEF 字面量（价目默认表唯一出处仍是 mod/material-table.js）；
   ③ buildHtml：19 档价目输入（键集含 220）+ 角色单价 + 造价假设，值来自共享 store；
   ④ store 行为：patchAssumptions 非正数删除键（恢复默认语义）、覆盖层写读清。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const vm = require('node:vm');

const R = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(R, p), 'utf8'); }

test('① 山地页设置入口：按钮 + 脚本装载 + sw CORE', () => {
  const html = read('terrain/index.html');
  assert.match(html, /id="mtnSettingsBtn"/, '层级条 ⚙️设置按钮在位');
  assert.match(html, /id="mtnSettingsBtn"[^>]*>设置<\/button>/, '设置文字按钮在位');
  assert.ok(html.indexOf('mtnSettingsBtn') < html.indexOf('id="mtnStepNav"'), '设置按钮在层级条（步骤导航之前）');
  assert.match(html, /<script src="\.\.\/core\/economic-settings-store\.js">/, '装载共享经济设置存储');
  assert.match(html, /<script src="mountain-settings\.js">/, '装载山地设置模块');
  const sw = read('sw.js');
  assert.ok(sw.includes('"core/economic-settings-store.js"'), 'store 进 sw CORE 预缓存');
  assert.ok(sw.includes('"terrain/mountain-settings.js"'), '设置模块进 sw CORE 预缓存');
});

test('② 单一来源纪律：山地模块不复制价目表字面量，只做键集枚举', () => {
  const ms = read('terrain/mountain-settings.js');
  assert.ok(!/var TL_PIPE_PRICE_DEF\s*=/.test(ms) && !/TL_PIPE_PRICE_DEF\s*=/.test(ms),
    '不得赋值主页价目表变量（注释提及出处可以，长出第二份字面量不行）');
  assert.ok(!/\{ 50: 6/.test(ms), '不得复制 19 档价目字面量');
  assert.ok(ms.includes('window.RyEconomicSettingsStore'), '读写走共享 store');
  assert.match(ms, /PRICE_ODS = \[[^\]]*220[^\]]*\]/, '键集含 220（水力 PE_OD_SERIES 没有，须显式列）');
  assert.ok(ms.includes('两边改动互通') || ms.includes('共用同一份数据'), '面板须注明与主页互通');
});

test('③ buildHtml：19 档 + 角色单价 + 假设，值读自 store', () => {
  const saved = {};
  let writes = 0;
  const store = {
    readPriceOverrides: () => Object.assign({}, saved.prices),
    readAssumptions: () => Object.assign({}, saved.assum),
    writePriceOverrides: (p) => { writes++; saved.prices = p; return true; },
    patchAssumptions: (patch) => {
      writes++;
      saved.assum = saved.assum || {};
      for (const k in patch) { const v = patch[k]; if (typeof v === 'number' && isFinite(v) && v > 0) saved.assum[k] = v; else delete saved.assum[k]; }
      return true;
    },
    clearPriceOverrides: () => { writes++; saved.prices = null; return true; }
  };
  const ctx = {
    window: { RyEconomicSettingsStore: store },
    document: { readyState: 'loading', addEventListener() {}, getElementById: () => null, createElement: () => { throw new Error('open 之前不应建 DOM'); } }
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('terrain/mountain-settings.js'), ctx, { filename: 'mountain-settings.js' });
  const S = ctx.window.RyMountainSettings;
  assert.ok(S && typeof S.buildHtml === 'function', '模块挂载 RyMountainSettings');
  saved.prices = { 160: 50, 220: 90 };
  saved.assum = { price: 0.8, pf: 12 };
  const html = S.buildHtml();
  const priceInputs = html.match(/data-ms-price=/g) || [];
  assert.equal(priceInputs.length, 19, '19 档价目输入');
  assert.match(html, /data-ms-price="220"/, '含 220 档');
  assert.match(html, /value="50"/, '覆盖值回显 Ø160=50');
  assert.match(html, /value="90"/, '覆盖值回显 Ø220=90');
  const roleInputs = html.match(/data-ms-role=/g) || [];
  assert.equal(roleInputs.length, 3, '三个角色单价');
  assert.match(html, /data-ms-role="pf"[\s\S]{0,120}value="12"/, '角色单价回显');
  const assumInputs = html.match(/data-ms-assum=/g) || [];
  assert.equal(assumInputs.length, 3, '三个造价假设');
  assert.match(html, /value="0.8"/, '电价回显');
  assert.match(html, /data-ms-act="save"/, '保存按钮');
  /* 未填的键不预填 0（0 = 覆盖层语义里的「未填」） */
  assert.doesNotMatch(html, /value="0"/, '不得把 0 写成默认值');
  assert.equal(writes, 0, 'buildHtml 只读不写');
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
