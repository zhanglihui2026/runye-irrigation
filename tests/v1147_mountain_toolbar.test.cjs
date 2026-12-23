'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
/* [v1148 口径移交] 版本串改为动态同源：从 sw.js VERSION 提取，不再硬编码版本号
   （原写法每抬一次号都要改本测试，v1148 已假红一次）。文件覆盖面保持山地 agent
   原清单（bootstrap/两个辅助 html/terrain 引用），主串计数放宽为 ≥30。 */
const { refSha8, auditPageRefs, countHashRefs } = require('./_verhash_lib.cjs');
const version = (read('sw.js').match(/^const VERSION = 'v([^']+)';/m) || [])[1];

test('山地工具栏版本与主程序缓存同步（[H09] 改内容哈希口径）', () => {
  assert.ok(version, 'sw.js 缺少 VERSION 发布标识');
  const main = read('index.html');
  assert.ok(read('sw.js').includes("const VERSION = 'v" + version + "';"));
  assert.ok(countHashRefs(main) >= 30,
    'index.html 内容哈希引用数不足 30：' + countHashRefs(main));
  /* [H09] 导航脚本引用链：bootstrap 的 ESM 入口哈希 + 两个辅助页全量审计 */
  const mImport = read('core/bootstrap.js').match(/from\s+'[^']*ui-shell\.js\?v=([0-9a-f]{8})'/);
  assert.ok(mImport, 'core/bootstrap.js 仍有 ui-shell 哈希引用');
  assert.equal(mImport && mImport[1], refSha8(path.join(root, 'core', 'ui-shell.js')),
    'core/bootstrap.js 的 ui-shell 引用未随内容哈希更新');
  for (const page of ['管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
    const bad = auditPageRefs(page, read(page)).filter((r) => r.got !== r.want);
    assert.deepEqual(bad, [], page + ' 存在与内容哈希不符的引用');
  }
  /* [v1332-terrain-merge] terrain-ui/terrain.css 引用链已随山地并入移交主页装载 */
  for (const file of ['terrain.css', 'terrain-ui.js'])
    assert.ok(main.includes('terrain/' + file + '?v=' + refSha8(path.join(root, 'terrain', file))), file + ' 未更新山地页缓存（内容哈希）');
});

test('山地页采用分组文字工具栏和连续特性侧栏', () => {
  /* [v1332-terrain-merge] 工具轨 DOM 宿主移交主页 index.html（id/类名原样） */
  const html = read('index.html');
  const css = read('terrain/terrain.css');
  assert.match(html, /class="t-mountain-tools" role="toolbar"/);
  /* [v1155 口径移交] 原锁「恰好 3 组」；v1155 接线出图（工作包 D）后新增「出图」组，
     分组数随功能装配增长，改为「≥3 组 + 出图组必须在」。 */
  assert.ok((html.match(/class="t-mountain-group"/g) || []).length >= 3, '分组工具栏至少 3 组');
  assert.match(html, /class="t-mountain-group" role="group" aria-label="出图"/, '出图组缺失');
  assert.match(css, /#terrainSection \.t-mountain-tools \.t-btn\.ghost\{/);
  assert.match(css, /font-size:11px!important/);
  assert.match(css, /\.t-side>details\.t-fold\.t-card\{padding:0;margin:0/);
  assert.match(css, /background:#dcdfdd/);
});
