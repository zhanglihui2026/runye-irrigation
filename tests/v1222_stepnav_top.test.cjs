/* v1222-stepnav-top → v1321 更新：山地页四步标题栏贴顶 —— [v1321 用户要求]
   「山地规划」栏头整行取消后，.t-stepnav 成为 aside.t-side 的第一个子元素，
   直接贴住顶部导航栏；第②步专用块（流量来源/默认末端压头/未测末端高差）仍在其后。
   防回流：任何人再往步骤导航上方插栏头或 step 专属块即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html（结构原样搬入 #terrainSection） */
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

const asidePos = page.indexOf('<aside class="t-side">');
const navPos = page.indexOf('id="mtnStepNav"');
const step2Pos = page.indexOf('id="mtnDemandMode"');

/* ① 四步标题栏是侧栏第一个子元素（栏头已取消，导航直接贴住顶部导航栏），
      与导航之间不得再插 step 专属块或栏头行 */
assert.ok(asidePos > 0 && navPos > asidePos, '主页必须含山地侧栏与四步标题栏');
const head = page.slice(asidePos, navPos);
assert.ok(!/<(?:div|details|section)[^>]*data-mtn-step/.test(head), '步骤导航上方不得出现 step 专属块');
assert.ok(!head.includes('t-headrow'), '「山地规划」栏头不得回流（v1321 已取消）');
assert.ok(!/<(strong|h[1-6])[^>]*>[^<]*山地规划/.test(head), '栏头「山地规划」文字不得回流（<title> 除外）');

/* ② 第②步块仍在（导航之后、作为第②步面板首卡），三个输入 id 保留（链路零改动） */
assert.ok(step2Pos > navPos, '流量来源/末端压头/高差块必须位于步骤导航之后');
['mtnDemandMode', 'mtnEstimatePressure', 'mtnEstimateRise'].forEach(function (id) {
  assert.ok(page.includes('id="' + id + '"'), '第②步输入 ' + id + ' 不得丢失');
});

/* ③ CSS 契约：标题栏 sticky 贴顶 + step 块 hidden 生效 + 栏头规则已删 */
assert.ok(/\.t-stepnav\{[^}]*position:sticky;top:0/.test(css), '.t-stepnav 必须保持 sticky top:0');
assert.ok(css.includes('.t-side>[data-mtn-step][hidden]{display:none!important}'), 'step 块 hidden 规则不得删除');
assert.ok(!/\.t-headrow\s*[,{]/.test(css), '.t-headrow 样式规则必须随栏头取消一并删除（注释提及不算）');

/* ④ sw.js 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1321-mtn-headless-park-sub/.test(sw), 'VERSION 沿革必须含 v1321 条目');

console.log('v1222_stepnav_top: 4 组断言全部通过');
