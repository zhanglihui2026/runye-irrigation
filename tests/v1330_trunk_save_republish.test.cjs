'use strict';
/* tests/v1330_trunk_save_republish.test.cjs —— 总管保存即自动重发布（合并自足最后一环）。
 * 背景：扬程链（routesAll → 手绘总管与主管接通校验）读发布快照，旧流程要求用户保存总管后
 * 手动「生成并同步管网」（tip 原话）——用户不知道这一步就卡在扬程三格「—」。
 * v1330：ppCommitPlotTrunk 保存成功即自动 tlAutoGenerate({publishSnapshot:true})（v1304/v1328
 * 同款模式；同布局 geometryKey 不变 ⇒ AE 编辑保留；总管不在 geometryKey 内），
 * 发布失败降级为手动指引提示，不阻塞保存结果。
 * 探针 PUB-DIAG（_p1/_probe_trunk_commit_v1327.cjs）：探针种子缺分区面积前置 → 发布降级
 * 「请点生成施工图同步」，保存本身不受阻；真实环境前置由「生成施工图」流程建立。
 * 防回流：自动重发布被删 / 降级指引丢失 / 旧手动话术复活为唯一文案，任一即红。 */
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

/* ---------- ① 自动重发布块在位（v1331 起去抖化：ppQueueTrunkRepublish） ---------- */
test('① ppCommitPlotTrunk：保存成功即排队自动重发布（600ms 去抖）', () => {
  const fn = sliceFn('ppCommitPlotTrunk');
  assert.match(fn, /ppQueueTrunkRepublish\(\);/, '保存成功必须排队重发布');
  assert.match(fn, /扬程校核随图面自动刷新/, '保存提示不得再要求手动「生成并同步管网」');
  assert.ok(fn.indexOf('请生成并同步管网后到在线地图演示') < 0,
    '旧手动同步话术必须从保存路径移除（v1330 合并自足语义）');
  const q = sliceFn('ppQueueTrunkRepublish');
  assert.match(q, /tlAutoGenerate\(\{scroll:false,publishSnapshot:true,rethrowError:true\}\)===true/,
    '必须走 tlAutoGenerate publishSnapshot（与 v1304/v1328 同款调用）');
  assert.match(q, /window\.measuredPolygon&&window\.measuredPolygon\.length>=3/,
    '必须有地块边界前置检查（无地块静默跳过）');
  assert.match(q, /setTimeout/, '顶点连拖场景必须去抖（600ms 合并连续保存）');
});

/* ---------- ② 降级文案 ---------- */
test('② 发布失败降级文案：指引手动同步，不阻塞保存', () => {
  const q = sliceFn('ppQueueTrunkRepublish');
  assert.match(q, /图面自动刷新未完成，请重新生成管线图后再校核扬程/, '失败降级分支提示');
  assert.match(q, /!okPub&&typeof tip==='function'/, '失败才提示（成功静默，不吵用户）');
});

/* ---------- ③ 版本契约 ---------- */
test('③ 版本契约：v1330 沿革在案（当前版本 v1331，meta 断言见 v1331 测试）', () => {
  assert.ok(/VERSION 沿革：v1330-trunk-save-republish/.test(sw), 'sw.js 沿革必须含 v1330 条目');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});
