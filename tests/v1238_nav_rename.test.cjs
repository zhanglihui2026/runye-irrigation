/* v1241-terrain-nav-file：导航栏改名（用户指令）——「分区与布管」→「大田规划」、「山地」→「多地形规划」。
   仅改 runye-nav.js 显示 label 与 mountain-plan 的 title 提示；hash/id/feat/pre 全部不动
   （v1105 data-ry-nav-id 契约）；oldLabel 溯源链更新为上一代名。
   防回流：旧名回流导航 / 新名缺失 / 锚点漂移，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const nav = fs.readFileSync(path.join(ROOT, 'runye-nav.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 新名在位 */
assert.ok(nav.includes("label: '大田规划'"), 'zone-split 必须改名大田规划');
assert.ok(nav.includes("label: '多地形规划'"), 'mountain-plan 必须改名多地形规划');
assert.ok(/title:\s*'多地形规划：/.test(nav), '山地入口 title 提示必须同步');

/* ② 旧名只允许存在于 oldLabel 溯源链与注释，不得再作为 label */
assert.ok(!nav.includes("label: '分区与布管'") && !nav.includes("label: '山地',"), '旧名不得再作为导航 label');
assert.ok(/oldLabel:\s*'分区与布管'/.test(nav), 'zone-split oldLabel 必须溯源到分区与布管');
assert.ok(/oldLabel:\s*'山地'/.test(nav), 'mountain-plan oldLabel 必须溯源到山地');

/* ③ 锚点契约：hash/id/feat 不动（v1105 data-ry-nav-id）。
   [v1332-terrain-merge] mountain-plan 由外跳 href 改为主页 hash 切换（用户拍板「彻底并入」） */
for (const anchor of ["id: 'zone-split'", "id: 'mountain-plan'", "hash: 'pipePlanSection'", "hash: 'terrainSection'"]) {
  assert.ok(nav.includes(anchor), '锚点保留：' + anchor);
}

/* ④ 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1241-terrain-nav-file/.test(sw), 'VERSION 沿革必须含 v1238 条目');

console.log('v1238_nav_rename: 4 组断言全部通过');
