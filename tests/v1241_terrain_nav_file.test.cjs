/* v1241-terrain-nav-file：多地形规划「文件 ▾」菜单接入 + 导航左侧留边（用户指令两处）。
   [v1332-terrain-merge] 2026-12-23 用户拍板「彻底并入」（反向 v974）：terrain/index.html
   退役为重定向页，山地并入主页 #terrainSection。本测试口径整体移交：
   ① inline-32 由主页装载；4 个地形导入动作统一 clickInSection('terrainSection', …)
     直接触发区块内文件选择器（__ryTerrainPage 标记与 window.open 跳页双双退役）；
   ② terrain.css 的 #terrainSection 嵌入段接管布局（.fn-inner 内距契约不变）；
   ③ 独立页重定向契约：旧链接 location.replace('../index.html#terrainSection')。
   防回流：装载缺失 / 直触丢失 / 导航内距丢失 / 重定向缺失，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const mainHtml = read('index.html');
const terrainHtml = read('terrain/index.html');
const terrainCss = read('terrain/terrain.css');
const i32 = read('mod/inline-32.js');
const style01 = read('mod/style-01.css');
const sw = read('sw.js');

/* ① 文件菜单接入（宿主=主页） */
assert.ok(mainHtml.includes('<script src="mod/inline-32.js'), '主页必须装载 mod/inline-32.js');
for (const id of ['fileSHP', 'fileBoundaryCSV', 'fileElevCSV', 'filePRJ']) {
  assert.ok(i32.includes("clickInSection('terrainSection', '" + id + "')"), `inline-32 直触山地区块内 ${id}`);
}
assert.ok(!i32.includes("window.open('terrain/index.html', '_blank')"), '跳独立页兜底已随并入退役（v1332 口径）');
/* 去注释正文（版本沿革注释里的历史记录不算引用） */
const i32Code = i32.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
assert.ok(!i32Code.includes('__ryTerrainPage'), '__ryTerrainPage 页面标记已随并入退役');
/* 独立页重定向兜底：主页无 terrainSection 时（理论不可达）由 online-map 兜底落重定向页 */
assert.match(terrainHtml, /location\.replace\('\.\.\/index\.html#terrainSection'\)/, 'terrain/index.html 必须重定向到主页山地工作区');

/* ② 导航左侧留边 → [v1322 用户指令] 导航文字整体左移对齐：容器内距 12px→0，
   左距由 .fn-link padding:0 10px 供给，「文件」文字对齐 10px 基准线（下方工具栏容器
   padding:3px 10px / 左栏 10px 同一竖线）。v1241 的 12px 内距标准随之退役。 */
/* [v1373] terrain.css 的 body.t-page .fn-nav 分支已随死宿主清理（独立页退役为
   重定向壳不装载 terrain.css，主页导航内距由 style-01/runye-nav.css 供给，同值 2px）：
   断言演进为「死分支不得回流 + 主页两处 2px 同步保留」。 */
assert.ok(!terrainCss.includes('body.t-page .fn-nav'), 'terrain.css body.t-page .fn-nav 死分支不得回流（v1373 清理）');
assert.ok(style01.includes('body.ry-tool .fn-nav .fn-inner{max-width:none;margin:0;padding:0 0 0 2px}'), '主页工具模式容器左距 2px 同步');
assert.ok(style01.includes('.fn-nav .fn-inner{max-width:1120px;margin:0 auto;padding:0 0 0 2px}'), '主页非工具模式 1120px 居中 + 左距 2px 同步');
const navCss = read('runye-nav.css');
assert.ok(/\.fn-nav \.fn-link\{[^}]*padding:0 10px/.test(navCss), 'runye-nav.css .fn-link 必须是 padding:0 10px（导航文字 10px 基准线）');
assert.ok(!navCss.includes('padding:0 14px'), '.fn-link 14px 旧内距不得回流');

/* ③ 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1241-terrain-nav-file/.test(sw), 'VERSION 沿革必须含 v1241 条目');

console.log('v1241_terrain_nav_file: all assertions passed');
