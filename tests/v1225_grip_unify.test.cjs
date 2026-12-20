/* v1225-grip-unify：三页左栏宽度拖拽把手统一为「分区与布管」#ryCadWGrip 口径 ——
   7px 透明热区贴栏右缘 + 3px×36px 竖条（#cfdcd4，hover/拖动 #173e32 高 60px）；
   制图区紧贴工具栏（山地/在线地图不再有独立间隙列）。
   防回流：grid 恢复三列间隙、把手改回整列变色即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const tPage = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const tCss = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const tUi = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const omCss = fs.readFileSync(path.join(ROOT, 'mod', 'online-map.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 山地：两列 grid（制图区紧贴）+ 把手 overlay 贴栏右缘 */
assert.ok(!tPage.includes('var(--t-grip-w'), '独立页骨架不得再引用 --t-grip-w 间隙列');
assert.ok(tPage.includes('grid-template-columns:var(--t-side-w,clamp(272px,20vw,318px)) minmax(0,1fr)'), '独立页 .t-body 必须两列（工具栏+制图区紧贴）');
assert.ok(tPage.includes('position:relative; /* [v1225] .t-grip 改 absolute overlay'), '.t-body 必须是把手 overlay 的定位父级');
assert.ok(!tCss.includes('--t-grip-w:10px'), '--t-grip-w 变量必须退役');
assert.ok(tCss.includes('grid-template-columns:var(--t-side-w,clamp(272px,20vw,318px)) minmax(0,1fr)'), '嵌入态骨架同步两列');

/* ② 山地把手：#ryCadWGrip 口径 */
assert.ok(/\.t-grip\{[\s\S]{0,400}?position:absolute;top:0;bottom:0;width:7px/.test(tCss), '把手必须 7px 热区 overlay');
assert.ok(/left:calc\(var\(--t-side-w,318px\) - 7px\)/.test(tCss), '把手必须贴工具栏右缘');
assert.ok(tCss.includes('width:3px;height:36px;background:#cfdcd4'), '竖条 3px×36px #cfdcd4');
assert.ok(/\.t-grip:hover::before,[\s\S]{0,60}\.t-grip\.dragging::before\{background:#173e32;height:60px\}/.test(tCss), 'hover/拖动 #173e32 高 60px');

/* ③ 山地拖拽上限：overlay 后不再扣 10px 列宽 */
assert.ok(tUi.includes('- 28 - CANVAS_MIN') && !tUi.includes('- 28 - 10 - CANVAS_MIN'), 'gripMax 必须去掉 10px 列宽项');

/* ④ 在线地图：骑缝把手同口径，map-wrap 紧贴 */
assert.ok(/\.side-grip\{flex:none;width:7px;margin-left:-7px/.test(omCss), '.side-grip 必须 7px 骑缝（margin-left:-7px 贴 side 右缘）');
assert.ok(omCss.includes('.side-grip::before{content:"";width:3px;height:36px;background:#cfdcd4'), '在线地图竖条同口径');
assert.ok(omCss.includes('.side-grip:hover::before,#onlineMapSection .side-grip:active::before{background:#173e32;height:60px}'), '在线地图 hover/按下 #173e32 高 60px');
assert.ok(!omCss.includes('.side-grip:hover,.side-grip:active{background:var(--g-100)}'), '旧「整列变灰」样式必须移除');

/* ⑤ sw.js 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1225-grip-unify');
assert.ok(/VERSION 沿革：v1225-grip-unify/.test(sw), 'VERSION 沿革必须含 v1225 条目');

console.log('v1225_grip_unify: 5 组断言全部通过');
