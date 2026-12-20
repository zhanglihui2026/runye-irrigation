/* v1239-remove-multiplot-ui：山地状态提示迁出工具轨 → 制图区右下角浮层（用户截图指令）。
   #mtnStatus id/role 不变 ⇒ mountainStatus() 写入与 .is-flash 闪光零改动；
   样式 absolute 右下角白底胶囊（同 .t-canvas-meta 浮层口径），工具轨不再被长提示撑宽。
   防回流：status 回到工具轨 / 浮层样式缺失 / is-flash 闪光规则丢失，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 结构：status 在画布容器内、不在工具轨内 */
const wrapAt = page.indexOf('id="canvasWrap"');
const statusAt = page.indexOf('id="mtnStatus"');
const toolsAt = page.indexOf('class="t-mountain-tools"');
assert.ok(wrapAt > 0 && statusAt > wrapAt, '#mtnStatus 必须在 .t-canvas-wrap（制图区）内');
assert.ok(!page.slice(toolsAt, toolsAt + 900).includes('id="mtnStatus"'), '#mtnStatus 不得在工具轨内');
assert.ok((page.match(/id="mtnStatus"/g) || []).length === 1, '#mtnStatus 全页只能有一个');
assert.ok(page.includes('role="status"'), 'aria live 语义必须保留');

/* ② 样式：右下角浮层 + 白底胶囊 + 闪光规则保留 */
assert.ok(/#mtnStatus\{[\s\S]{0,200}?position:absolute;right:10px;bottom:10px/.test(css), '#mtnStatus 必须绝对定位在制图区右下角');
assert.ok(/#mtnStatus\{[\s\S]{0,300}?background:rgba\(255,255,255,\.94\)/.test(css), '浮层必须有白底胶囊（画布上可读）');
assert.ok(css.includes('#mtnStatus.is-flash{color:#1d7a4f;font-weight:700}'), 'is-flash 闪光规则必须保留（v1166 锁定）');

/* ③ 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1237 条目');

console.log('v1237_mtn_status_corner: 3 组断言全部通过');
