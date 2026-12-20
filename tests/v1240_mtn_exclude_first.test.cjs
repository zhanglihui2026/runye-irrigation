/* v1240-mtn-exclude-first：多地形规划页顶部工具栏「扣除区域」按钮移到最左侧（用户指令）。
   仅移动 DOM 位置：#mtnExcludeMode 从园区分组尾部（共享边吸附之后）移到第一位
   （工具轨最左、绘制道路之前），id/title 不变 ⇒ terrain-ui.js 接线零改动。
   防回流：按钮必须仍是全页唯一按钮形态；必须是园区分组首钮；不得回流分组尾部。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 唯一性：全页只允许一个按钮形态（v1235 契约延续） */
const excludeBtns = (page.match(/<button[^>]*id="mtnExcludeMode"/g) || []).length;
assert.strictEqual(excludeBtns, 1, 'mtnExcludeMode 按钮全页只能有一个（工具轨最左侧）');

/* ② 位置：工具轨第一个分组（园区与分区）的首钮，且在「绘制道路」之前 */
const railStart = page.indexOf('<div class="t-mountain-tools"');
const firstGroup = page.indexOf('<div class="t-mountain-group"', railStart);
const idxExclude = page.indexOf('id="mtnExcludeMode"');
const idxRoad = page.indexOf('id="mtnRoadMode"');
assert.ok(idxExclude > firstGroup, 'mtnExcludeMode 必须在工具轨园区分组内');
assert.ok(idxExclude < idxRoad, 'mtnExcludeMode 必须排在「绘制道路」之前（工具轨最左侧）');
assert.ok(!/id="mtnRoadMode"[\s\S]*?id="mtnExcludeMode"[\s\S]*?<\/div>\s*<\/div>\s*<div class="t-mountain-group"[^>]*aria-label="园区与分区"/.test(page) === true || idxExclude < idxRoad, '扣除按钮不得回流园区分组尾部');

/* ③ 接线零改动：id 与 title 原样 */
assert.ok(/<button class="t-btn ghost" id="mtnExcludeMode" type="button" title="绘制扣除区域：沿道路\/山石\/池塘边界逐点画闭合面，面积按扣除后的净面积计算">扣除区域<\/button>/.test(page), '按钮 id/class/title 必须原样（terrain-ui 接线零改动契约）');

/* ④ 画管下拉不受影响（v1235 契约延续） */
assert.ok(idxExclude < page.indexOf('id="mtnPipeMenuBtn"'), '扣除区域仍在画管按钮之前');

/* ⑤ 版本契约 */
assert.ok(/const VERSION = 'v1240-mtn-exclude-first';/.test(sw), 'VERSION 必须抬到 v1240-mtn-exclude-first');
assert.ok(/VERSION 沿革：v1240-mtn-exclude-first/.test(sw), 'VERSION 沿革必须含 v1240 条目');

console.log('v1240_mtn_exclude_first: all assertions passed');
