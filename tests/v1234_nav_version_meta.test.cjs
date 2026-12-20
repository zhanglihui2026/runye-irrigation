/* v1239-remove-multiplot-ui：导航版本胶囊数据源修复——本地 file:// 下显示真版本号。
   用户实测：本地看分区与布管页角标显示「v7」、山地页显示「v916」，质疑「本地版本号跟线上不一样」。
   根因：胶囊在 file:// 下 fetch('sw.js') 被浏览器拦截，降级路径从 style-01.css?v=7e2ed708 /
   runye-nav.js?v=916ed7d8 提取开头数字（内容哈希前缀，无意义）；山地页连线上也是哈希短显。
   修复：两页加 <meta name="ry-app-version">（version-hash --write 自动与 sw.js VERSION 同步，
   --check 不一致即红），胶囊优先读 meta → fetch sw.js → 哈希降级。
   防回流：meta 缺失 / 胶囊不读 meta / version-hash 不校验 meta，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const terrain = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const vh = fs.readFileSync(path.join(ROOT, 'scripts', 'version-hash.cjs'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 两页都有 meta，且内容与 sw.js VERSION 一致 */
const ver = (/const\s+VERSION\s*=\s*'([^']+)'/.exec(sw) || [])[1];
assert.ok(ver, 'sw.js 必须可解析出 VERSION');
const idxMeta = (/<meta name="ry-app-version" content="([^"]*)"/.exec(idx) || [])[1];
const tMeta = (/meta name="ry-app-version" content="([^"]*)"/.exec(terrain) || [])[1];
assert.strictEqual(idxMeta, ver, 'index.html 的 ry-app-version meta 必须与 sw.js VERSION 一致');
assert.strictEqual(tMeta, ver, 'terrain/index.html 的 ry-app-version meta 必须与 sw.js VERSION 一致');

/* ② 一套标准：胶囊只读 meta；fetch sw.js 与哈希前缀两条降级路径必须废除（用户定案：
   「本地引用的标准如果是错误的没用的就取消，都用线上的标准，改一处线上线下都跟着变」） */
assert.ok(/var meta = document\.querySelector\('meta\[name="ry-app-version"\]'\);[\s\S]{0,120}if \(!mv\) \{ el\.style\.display = 'none'; return; \}/.test(idx), 'index.html 胶囊必须只读 meta，meta 缺失即隐藏');
assert.ok(/var meta = document\.querySelector\('meta\[name="ry-app-version"\]'\);[\s\S]{0,120}if \(!mv\) \{ el\.style\.display = 'none'; return; \}/.test(terrain), 'terrain 页胶囊必须只读 meta，meta 缺失即隐藏');
assert.ok(!idx.includes("fetch('sw.js', { cache: 'no-store' })"), 'index.html 的 fetch sw.js 降级路径必须废除（一套标准）');
assert.ok(!idx.includes('link[href^="mod/style-01.css"]'), 'index.html 的哈希前缀降级选择器必须废除');
assert.ok(!terrain.includes('link[href*="mod/style-01.css"]'), 'terrain 页哈希前缀降级选择器必须废除');

/* ③ version-hash 脚本必须同步并校验 meta */
assert.ok(vh.includes('function syncMeta(write)'), 'version-hash 必须提供 syncMeta');
assert.ok(vh.includes('syncMeta(true)'), '--write/refresh 必须自动同步 meta');
assert.ok(vh.includes('syncMeta(false)'), '--check 必须校验 meta 与 VERSION 一致（不一致退出码 1）');
assert.ok(vh.includes('module.exports = { scan, refresh, syncMeta }'), 'syncMeta 必须导出（测试/工具可复用）');

/* ④ 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1234 条目');

console.log('v1234_nav_version_meta: 4 组断言全部通过');
