#!/usr/bin/env node
/* v1148-front-display-retire：自动总管（front）显示层退役（用户拍板「先退役显示层」）。
   背景：主管手绘化（v1138）+ 总管手绘（地图页 plot.trunk）后，三级 front 自动寻路路线
   与段总管在图面上已无存在意义（用户「已经隐藏的自动总管是不是没意义了」）。
   本版只退显示，水力数据链（AE front 路线/遮蔽态/分段比例、segTrunk 快照、
   segWorstPath 扬程链、图纸简图）全部不动。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function read(p){ return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function strip(src){ return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); }

const tw = read('tl-workspace/tl-workspace.js');
const twLive = strip(tw);
const i9 = read('mod/inline-09.js');

test('① drawFrontSegsEx 恒返回空串（显示退役开关）', () => {
  assert.ok(tw.includes("[v1148 显示退役（用户拍板「先退役显示层」）"),
    '退役注释锚点缺失');
  assert.ok(/function drawFrontSegsEx\(T, data, lm, mode\) \{\s*\n\s*return '';/.test(tw),
    'drawFrontSegsEx 必须在函数体首行 return \'\'');
  assert.ok(tw.includes("恢复显示=删除本行"),
    '恢复说明注释缺失');
});

test('② drawFrontSegs 三参入口保留（verify_v165 S10 签名冻结）', () => {
  assert.ok(tw.includes("function drawFrontSegs(T, data, lm) { return drawFrontSegsEx(T, data, lm, ''); }"),
    '三参入口字面串被改动——S10 闸门会假红');
});

test('③ 克隆底图 front 原生 path 隐藏机制不动（fNodes visibility:hidden）', () => {
  assert.ok(tw.includes("fNodes[fk].setAttribute('visibility', 'hidden')"),
    'pipeBaseSVG 克隆的 front 隐藏行被改动——退役后 front 会借底图回潮');
  /* M13 透明化只碰 main-/branch-，不得误扩到 front（front 靠 fNodes 隐藏 + 插回拿几何） */
  assert.ok(!/m13Pipes[^;]*front/.test(twLive), 'M13 透明化选择器不应包含 front');
});

test('④ 覆盖层调用点保留（恒空后自然失效，代码结构零变动）', () => {
  /* 插回点：_fInner = drawFrontSegsEx(...,'geom') → '' ⇒ _fSank=false ⇒ 底图原样（front 隐藏） */
  assert.ok(tw.includes("drawFrontSegsEx(T, data, AE.lensMap(), 'geom')"),
    '#tlWsFrontBase 插回调用点被删除');
  /* 覆盖层：skipFront ? label : 三参兜底 */
  assert.ok(/skipFront \? drawFrontSegsEx\(T, data, lm, 'label'\) : drawFrontSegs\(T, data, lm\)/.test(tw),
    'autoSVG front 标注调用点被删除');
  /* v1057 兜底断言字面仍在（hidAttr('front', COLORS.front, 4)） */
  assert.ok(tw.includes("hidAttr('front', COLORS.front, 4)"),
    'autoSVG 兜底分支字面被删——v1057 测试会假红');
});

test('⑤ 段总管图面死块已删（v1017b if(false) 残留清理）', () => {
  assert.ok(!i9.includes('if (false && tlSegTrunkLoc)'),
    'v1017b 死代码块仍在（data-tlpipe="segTrunk" 渲染残留）');
  assert.ok(!i9.includes("parts.push('<path data-tlpipe=\"segTrunk\""),
    'segTrunk 图面渲染 push 残留');
  /* tlSegTrunkLoc 计算保留（数据快照靠它） */
  assert.ok(i9.includes('window.RySegTrunk.build(mainPipes'),
    'tlSegTrunkLoc 计算被误删——segTrunk 快照将恒 missing');
});

test('⑥ 水力/演示数据链零改动（只退显示）', () => {
  /* segTrunk 快照仍写入 tlDiagramData（IIFE 快照落地，v1017 恢复口径） */
  assert.ok(i9.includes('segTrunk: (function(){'),
    'tlDiagramData.segTrunk 快照写入点丢失');
  /* segWorstPath 扬程引擎引用仍在 */
  assert.ok(i9.includes('segWorstPath'), 'segWorstPath 引用丢失');
  /* trunkSource 排障字段保留 */
  assert.ok(i9.includes("trunkSource: tlSegTrunkLoc ? 'auto'"), 'trunkSource 字段丢失');
  /* 演示消费 segTrunk 保留 */
  assert.ok(i9.includes('routeGeometry.segTrunk') || read('mod/map-flow-demo.js').includes('routeGeometry.segTrunk'),
    'map-flow-demo 的 segTrunk 消费丢失');
});
