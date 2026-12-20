/* v1222-stepnav-top：山地页四步标题栏复位 —— 标题栏必须紧贴「山地规划/园区/设置」标题行，
   第②步专用块（流量来源/默认末端压头/未测末端高差）移到标题栏之后。
   防回流：任何人再把 step 专属块插回标题栏上方即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

const headerEnd = page.indexOf('id="mtnSettingsBtn"');
const navPos = page.indexOf('id="mtnStepNav"');
const step2Pos = page.indexOf('id="mtnDemandMode"');

/* ① 标题栏紧跟标题行：山地规划/园区/设置 与四步标题栏之间不得再插 step 专属块 */
assert.ok(headerEnd > 0 && navPos > headerEnd, 'terrain/index.html 必须含标题行与四步标题栏');
const between = page.slice(headerEnd, navPos);
assert.ok(!between.includes('<div data-mtn-step'), '标题栏上方不得出现 step 专属块（<div data-mtn-step）');

/* ② 第②步块仍在（标题栏之后、作为第②步面板首卡），三个输入 id 保留（链路零改动） */
assert.ok(step2Pos > navPos, '流量来源/末端压头/高差块必须位于标题栏之后');
['mtnDemandMode', 'mtnEstimatePressure', 'mtnEstimateRise'].forEach(function (id) {
  assert.ok(page.includes('id="' + id + '"'), '第②步输入 ' + id + ' 不得丢失');
});

/* ③ CSS 契约：标题栏 sticky 贴顶 + step 块 hidden 生效 */
assert.ok(/\.t-stepnav\{[^}]*position:sticky;top:0/.test(css), '.t-stepnav 必须保持 sticky top:0');
assert.ok(css.includes('.t-side>[data-mtn-step][hidden]{display:none!important}'), 'step 块 hidden 规则不得删除');

/* ④ sw.js 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1222-stepnav-top');
assert.ok(/VERSION 沿革：v1222-stepnav-top/.test(sw), 'VERSION 沿革必须含 v1222 条目');

console.log('v1222_stepnav_top: 4 组断言全部通过');
