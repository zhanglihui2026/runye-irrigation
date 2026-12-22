'use strict';
/* tests/v1329_trunk_cut_drag_exclude.test.cjs —— 手绘总管模式排除切割线拖拽吞点。
 * 背景：v1327 探针 S0b 实锤——trunk 模式（空草稿）时 ppCutDragReady() 仍返回 true，
 * 点击位置靠近即时切割线（planN 默认 4 档 + thr=9px 换算，小画布命中放大）会被
 * dragCut 吞掉落点，用户体感「点了没反应」。v1139b 当年只排除了 manualMain/editMain。
 * v1329：三个画线/编辑模式统一名单 manualMain/editMain/trunk。
 * 防回流：名单漏 trunk / 排除失效，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const src = read('mod/plot-editor.js');
const sw = read('sw.js');
const idxHtml = read('index.html');
const terrainHtml = read('terrain/index.html');

function sliceFn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, '源码须含函数 ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  assert.fail('函数体不闭合：' + name);
}

/* ---------- ① 源码契约：trunk 在排除名单 ---------- */
test('① ppCutDragReady 排除名单必须含 trunk（与 manualMain/editMain 统一）', () => {
  const fn = sliceFn('ppCutDragReady');
  assert.match(fn, /mode==='manualMain'\|\|ppState\.mode==='editMain'\|\|ppState\.mode==='trunk'/,
    '排除名单必须三项齐全：manualMain/editMain/trunk');
});

/* ---------- ② sandbox：trunk 空草稿时切割线不抢点击 ---------- */
test('② sandbox：trunk 模式（空草稿）ppCutDragReady 恒 false，落点不被吞', () => {
  const fn = sliceFn('ppCutDragReady');
  const body = `"use strict";
    var ppState = { mode: 'trunk', currentLine: [], dragCut: null };
    ${fn}
    return ppCutDragReady;`;
  const ready = new Function(body)();
  assert.equal(ready(), false, 'trunk 模式必须返回 false（切割拖拽不得抢点击语义）');
  /* 空草稿时其他模式仍按原语义（manualMain 同款已排除；默认模式空线仍可拖网格） */
  const body2 = `"use strict";
    var ppState = { mode: 'idle', currentLine: [], dragCut: null };
    ${fn}
    return ppCutDragReady;`;
  assert.equal(new Function(body2)()(), true, '默认模式空草稿仍可拖网格（不误伤原功能）');
});

/* ---------- ③ 版本契约 ---------- */
test('③ 版本契约：v1329 沿革在案（当前版本 v1330，meta 断言见 v1330 测试）', () => {
  assert.ok(/VERSION 沿革：v1329-trunk-cut-drag-exclude/.test(sw), 'sw.js 沿革必须含 v1329 条目');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});
