/* v1223-mtn-headrow → v1321 更新：[v1321 用户要求] 「山地规划」栏头整行取消、
   「园区」按钮降级为第①步「地块与底图」卡内「园区」小节（地块/分区下一级）。
   防回流：栏头行 / .t-headrow 样式 / 「山地规划」栏头文字回流即红；
   园区按钮 id 与文字丢失即红（terrain-ui.js 点击接线与 plot 绑定隐藏逻辑零改动）。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html（结构原样搬入 #terrainSection） */
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 页面结构：栏头行已删；园区按钮落在第①步 #mtnSetupCard 卡内（步骤导航之后） */
assert.ok(!page.includes('t-headrow'), '「山地规划」栏头行不得回流（v1321 已取消）');
assert.ok(!/<(strong|h[1-6])[^>]*>[^<]*山地规划/.test(page.replace(/<title>[\s\S]*?<\/title>/, '')),
  '侧栏不得再出现「山地规划」栏头文字（<title> 保留不算）');
const parkPos = page.indexOf('id="mtnParkBtn"');
const navPos = page.indexOf('id="mtnStepNav"');
const cardPos = page.indexOf('id="mtnSetupCard"');
assert.ok(parkPos > 0, '园区按钮（id=mtnParkBtn）不得丢失');
assert.ok(parkPos > navPos && parkPos > cardPos && page.indexOf('</details>', cardPos) > parkPos,
  '园区按钮必须位于第①步「地块与底图」卡内（地块/分区下一级）');
assert.match(page, /id="mtnParkBtn"[^>]*>园区<\/button>/, '园区文字按钮在位');
assert.ok(!page.includes('id="mtnSettingsBtn"'), '左侧栏重复设置入口不得回流');
assert.match(page, /id="fnSettings"[^>]*>⚙️ 设置<\/button>/, '顶部导航栏设置入口在位（并入后由主页共享 fn-nav 供给）');

/* ② CSS 契约：.t-headrow 规则组已删；园区钮走 .t-btncol/.t-btn 通用口径（无需专属规则） */
assert.ok(!/\.t-headrow\s*[,{]/.test(css), '.t-headrow 样式规则必须随栏头取消一并删除（注释提及不算）');

/* ③ sw.js 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1321-mtn-headless-park-sub/.test(sw), 'VERSION 沿革必须含 v1321 条目');

console.log('v1223_mtn_header_row: 3 组断言全部通过');
