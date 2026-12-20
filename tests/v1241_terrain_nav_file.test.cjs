/* v1241-terrain-nav-file：多地形规划页「文件 ▾」菜单接入 + 导航左侧留边（用户指令两处）。
   ① terrain/index.html 装载 ../mod/inline-32.js（此前未加载 ⇒ 点「文件」退化跳主页=在线地图）；
     页面标记 __ryTerrainPage；inline-32 四个地形导入动作本地直触文件选择器（不新开页）。
   ② terrain.css 补 .fn-nav .fn-inner{padding:0 12px}（与主页工具模式/整幅页同一标准）。
   防回流：装载缺失 / 本地直触丢失 / 导航内距丢失 / 主页内距被误改，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const terrainHtml = read('terrain/index.html');
const terrainCss = read('terrain/terrain.css');
const i32 = read('mod/inline-32.js');
const style01 = read('mod/style-01.css');
const sw = read('sw.js');

/* ① 文件菜单接入 */
assert.ok(terrainHtml.includes('<script src="../mod/inline-32.js'), 'terrain 页必须装载 ../mod/inline-32.js');
assert.ok(/<script>window\.__ryTerrainPage=true;<\/script>/.test(terrainHtml), 'terrain 页必须有 __ryTerrainPage 页面标记');
assert.ok(/__ryTerrainPage.*fileSHP/.test(i32.replace(/\s+/g, ' ')) || (i32.includes('__ryTerrainPage') && i32.includes("getElementById('fileSHP')")), 'inline-32 的 SHP 导入动作必须本地直触 fileSHP');
for (const id of ['fileSHP', 'fileBoundaryCSV', 'fileElevCSV', 'filePRJ']) {
  assert.ok(i32.includes(`getElementById('${id}')`), `inline-32 本地直触 ${id}`);
}
assert.ok(i32.includes("window.open('terrain/index.html', '_blank')"), '非地形页时保留跳独立页兜底（v974 口径不变）');

/* ② 导航左侧留边（一套标准） */
assert.ok(/\.fn-nav \.fn-inner\{max-width:none;margin:0;padding:0 12px\}/.test(terrainCss), 'terrain.css 必须补 .fn-inner 12px 内距（整幅页标准）');
assert.ok(style01.includes('body.ry-tool .fn-nav .fn-inner{max-width:none;margin:0;padding:0 12px}'), '主页工具模式 12px 内距标准不得被改动');
assert.ok(style01.includes('.fn-nav .fn-inner{max-width:1120px;margin:0 auto;padding:0}'), '主页非工具模式 1120px 居中标准不得被改动');

/* ③ 版本契约 */
assert.ok(/const VERSION = 'v1241-terrain-nav-file';/.test(sw), 'VERSION 必须抬到 v1241-terrain-nav-file');
assert.ok(/VERSION 沿革：v1241-terrain-nav-file/.test(sw), 'VERSION 沿革必须含 v1241 条目');

console.log('v1241_terrain_nav_file: all assertions passed');
