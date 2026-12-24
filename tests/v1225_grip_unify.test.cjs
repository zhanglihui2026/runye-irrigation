/* v1225-grip-unify：三页左栏宽度拖拽把手统一为「分区与布管」#ryCadWGrip 口径 ——
   7px 透明热区贴栏右缘 + 3px×36px 竖条（#cfdcd4，hover/拖动 #173e32 高 60px）；
   制图区紧贴工具栏（山地/在线地图不再有独立间隙列）。
   防回流：grid 恢复三列间隙、把手改回整列变色即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

/* [v1332-terrain-merge] 山地并入主页：原「独立页骨架」断言移交 terrain.css 的
   #terrainSection 嵌入段（两列 grid 与 overlay 定位父级同一条规则承载）。 */
const tPage = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const tCss = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const tUi = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const omCss = fs.readFileSync(path.join(ROOT, 'mod', 'online-map.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 山地：两列 grid（制图区紧贴）+ 把手 overlay 贴栏右缘 */
assert.ok(!tPage.includes('var(--t-grip-w'), '主页山地区块不得再引用 --t-grip-w 间隙列');
assert.ok(tCss.includes('grid-template-columns:var(--t-side-w,clamp(272px,20vw,318px)) minmax(0,1fr)'), '嵌入态骨架两列（工具栏+制图区紧贴）');
assert.ok(tCss.includes('position:relative') && tCss.includes('display:grid;\n  grid-template-columns:var(--t-side-w'), '.t-body 必须是把手 overlay 的定位父级');

/* ② 山地把手：#ryCadWGrip 口径 */
/* [v1373 2026-12-24 用户指令「拖抓条跟大田规划页一样」] 把手演进两处：①top:0→34px
   （大田 #ryCadWGrip top:34px，竖条屏幕 y 两页完全相同）；②left 算式随 .t-body
   padding 归零简化为「栏宽-7px」——与大田把手「贴栏内右缘」同式。★注意：v1363
   曾禁「-7px 算式」是因它漏加 padding-left:8px 造成左偏；v1373 padding 归零后
   -7px 即正确贴栏内缘（不再是漏加语义），断言随口径演进。 */
assert.ok(/\.t-grip\{[\s\S]{0,400}?position:absolute;top:34px;bottom:0;width:7px/.test(tCss), '把手 7px 热区 overlay 且 top:34px（v1373 对齐大田把手起始高度）');
assert.ok(tCss.includes('left:calc(var(--t-side-w,318px) - 7px)'), '把手定位 = 栏宽-7px（v1373 padding 归零后与大田贴栏内右缘同式）');
assert.ok(!tCss.includes('--t-body-pl'), 'v1363 的 --t-body-pl 未声明变量花活已清除，不得回流');
assert.ok(/grid-template-columns:var\(--t-side-w,clamp\(272px,20vw,318px\)\) minmax\(0,1fr\);\s*\n?\s*column-gap:0;row-gap:0;\s*\n?\s*padding:0;/.test(tCss) || /\.t-body\{[^}]*padding:0;/.test(tCss), '.t-body 四边间距归零（v1373 对齐大田贴边零留白）');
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
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
assert.ok(/VERSION 沿革：v1225-grip-unify/.test(sw), 'VERSION 沿革必须含 v1225 条目');

console.log('v1225_grip_unify: 5 组断言全部通过');
