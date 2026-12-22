/* v1223-mtn-headrow：山地规划标题行舒展排版 —— 标题脱开左缘、园区/设置钉右侧、
   按钮样式对齐分区与布管左栏顶部设置钮（.ry-cad-set-btn 白底+描边口径）。
   防回流：删 .t-headrow 规则或改回左挤排版即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 页面结构：标题行带 .t-headrow，标题与园区钮保留；设置入口已移到顶部导航栏 */
assert.ok(/<div class="t-btnrow t-headrow" aria-label="第⑤步 山地">/.test(page), '标题行必须带 t-headrow 修饰类');
['山地规划', 'mtnParkBtn'].forEach(function (k) {
  assert.ok(page.includes(k), '标题行元素 ' + k + ' 不得丢失');
});
assert.ok(!page.includes('id="mtnSettingsBtn"'), '左侧栏重复设置入口不得回流');
assert.match(page, /id="fnSettings"[^>]*>⚙️ 设置<\/button>/, '顶部导航栏设置入口在位（与主页同款）');

/* ② CSS 契约：内边距脱开左缘 + 按钮钉右侧 + 对齐 .ry-cad-set-btn 口径 */
assert.ok(/\.t-headrow[\s\S]{0,200}padding:9px 10px/.test(css), '标题行必须有 9px/10px 内边距（脱开左缘）');
assert.ok(/\.t-headrow \.t-btn,[\s\S]{0,120}margin-left:auto[\s\S]{0,120}background:#fff;border:1px solid #c9d8d0;color:#33604f/.test(css), '园区/设置钮必须 margin-left:auto 钉右侧 + 白底 #c9d8d0 描边 #33604f（.ry-cad-set-btn 口径）');
assert.ok(/\.t-headrow \.t-btn:hover[\s\S]{0,120}border-color:#173e32/.test(css), '按钮 hover 必须对齐（#173e32 描边）');
assert.ok(!/\.t-headrow[^{]*\{[^}]*!important/.test(css), '.t-headrow 规则不得使用 !important（css-budget 不涨）');

/* ③ sw.js 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1223-mtn-headrow/.test(sw), 'VERSION 沿革必须含 v1223 条目');

console.log('v1223_mtn_header_row: 3 组断言全部通过');
