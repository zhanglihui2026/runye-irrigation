/* v1239-remove-multiplot-ui：「定位到绘图工具轨」按钮取消（用户：没什么实际用处）。
   第③步「绘制完整水路」卡的 #mtnStep3Focus（scrollIntoView 定位 + .is-flash 闪光）
   随 HTML 与 terrain-ui.js 接线一并删除；工具轨常驻页面顶部，无滚动配合场景。
   防回流：按钮或接线复辟即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

assert.ok(!page.includes('mtnStep3Focus'), 'terrain/index.html 不得再有 mtnStep3Focus 按钮');
assert.ok(!page.includes('>定位到绘图工具轨</button>'), '按钮不得残留（版本注释里的移除记录不受影响）');
assert.ok(!/addEventListener/.test((ui.match(/mtnStep3Focus[\s\S]{0,300}/) || [''])[0]) || !ui.includes("$('mtnStep3Focus')"), 'terrain-ui.js 不得再接线 mtnStep3Focus');
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1236 条目');

console.log('v1236_remove_step3_focus: 断言全部通过');
