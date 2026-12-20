/* v1224-locate-zoom：初估「图上定位」改轻量放大 —— 只缩放视图到该管段 + 橙色闪烁高亮，
   不弹「所选对象」卡、不改当前选择/绘制模式。
   防回流：接线改回 mountainFocusObject（弹卡版）或删掉闪烁通道即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const ui = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① mountainLocatePipe 存在且为轻量版：函数体内不得出现弹卡/改模式副作用 */
const fnStart = ui.indexOf('function mountainLocatePipe(');
assert.ok(fnStart > 0, '必须存在 mountainLocatePipe 函数');
/* 顶层函数以「\n  function」开头；直接搜 'function ' 会被函数体内的内联回调截断 */
const fnBody = ui.slice(fnStart, ui.indexOf('\n  function ', fnStart + 30));
assert.ok(!fnBody.includes('mountainInspectObject'), 'mountainLocatePipe 不得调用 mountainInspectObject（不弹对象卡）');
assert.ok(!fnBody.includes("mountainMode='select'"), 'mountainLocatePipe 不得切换选择模式');
assert.ok(!fnBody.includes('mtnObjectCard'), 'mountainLocatePipe 不得滚动到对象卡');
assert.ok(fnBody.includes('mountainLocateFlash') && fnBody.includes('canvasView'), '必须缩放 canvasView 并置 mountainLocateFlash');

/* ② 绘制通道：drawCanvas 重建 polyline 时对目标段加 flash 类；定时清除存在 */
assert.ok(ui.includes("mountainLocateFlash && mountainLocateFlash.id === segment.id ? ' t-pipe-locate-flash'"), 'polyline 绘制必须带 t-pipe-locate-flash 条件类');
assert.ok(/mountainLocateTimer = setTimeout\(function \(\) \{ mountainLocateFlash = null; drawCanvas\(\); \}/.test(ui), '必须有定时清除闪烁状态并重绘');

/* ③ CSS：橙色脉冲闪烁规则存在 */
assert.ok(css.includes('.t-mountain-pipe.t-pipe-locate-flash'), 'CSS 缺闪烁规则');
assert.ok(css.includes('@keyframes t-pipe-locate-pulse'), 'CSS 缺脉冲动画');

/* ④ 接线与版本契约 */
assert.ok(/mtnEstimateSummary'\)\.addEventListener\('click'[\s\S]{0,300}data-est-locate[\s\S]{0,300}mountainLocatePipe\(/.test(ui), '初估定位按钮必须委托 mountainLocatePipe');
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1224-locate-zoom');
assert.ok(/VERSION 沿革：v1224-locate-zoom/.test(sw), 'VERSION 沿革必须含 v1224 条目');

console.log('v1224_locate_zoom: 4 组断言全部通过');
