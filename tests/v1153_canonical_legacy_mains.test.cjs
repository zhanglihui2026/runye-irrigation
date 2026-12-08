#!/usr/bin/env node
/* v1153-canonical-legacy-mains：修「分区变化后自动布管未完成：当前画布与规范设计不一致：
   partition、network」（用户截图弹窗，改任一分区参数就报，随即清空管线）。

   根因链（与 v1138 主管手绘化 / v1150 加载洗主管同源）：
     · network.mainPipes 现在只有两种来源 —— 用户手绘（运行时 manualMeta 有注册）与
       旧版自动生成（无注册，v1150 起**加载即洗**：ppSanitizeLegacyMains 同时重建
       pipeIds.main、清 hiddenPipes.main）；
     · 旧存档的**规范设计（canonical）**里仍留着那批自动主管（adapter 只建模 mainPipes、
       不建模 manualMeta ⇒ round-trip 也带不出来）；
     · 于是 preimage（运行时，已洗）与 canonical（未洗）在 network 上**恒**不一致
       ⇒ 任何分区参数调整都被 fail-closed 拦下，还把管线清空。
   修法：比对前两侧都按**运行时注册表**（beforePlan.manualMeta）剔除无注册/已 stale 的主管，
   并同步剔 pipeIds.main 与 hiddenPipes.main 键（三者对齐）。
   本文件直接 eval 源码里的 dropUnregisteredMains / normalized 两个纯函数（不是复述逻辑）。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'mod/inline-12.js'), 'utf8');

/* 从源码里截出完整函数体（按大括号配对，容忍字符串内含括号的极少数情形） */
function sliceFn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at > 0, '源码里找不到 function ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error('函数体不闭合：' + name);
}
const sandbox = new Function('"use strict";' + sliceFn('dropUnregisteredMains') + sliceFn('normalized') +
  'return { dropUnregisteredMains: dropUnregisteredMains, normalized: normalized };')();

const META = { m1: { anchors: [], points: [] }, m2: { anchors: [], points: [], stale: true } };
const plotOf = (net) => ({
  geometry: { boundary: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }] },
  partition: { xCuts: [], yCuts: [], angleDeg: 0, mode: 'auto', stepOverrides: { sig: '', x: {}, y: {}, slotOverrides: {} } },
  network: JSON.parse(JSON.stringify(net))
});

test('① 源码锚点：注册表取自运行时 preimage.manualMeta，两侧过同一归一', () => {
  assert.ok(/\[v1153 用户实测弹窗/.test(src), '注释锚点缺失（根因说明）');
  assert.ok(/var liveMeta=\(beforePlan&&beforePlan\.manualMeta/.test(src),
    '注册表必须取自运行时的 beforePlan.manualMeta（canonical 建模不到它）');
  assert.ok(/normalized\(design\.plots\[0\],liveMeta\)/.test(src) &&
    /normalized\(before\.design\.plots\[0\],liveMeta\)/.test(src),
    'canonical 与 preimage 两侧必须走同一份归一（否则仍会用未洗的一方比对）');
  assert.ok(!/function comparable\(plot\)/.test(src), '旧的 comparable 应已被 normalized 取代');
});

test('② 旧存档垃圾主管：无注册 ⇒ 两侧都剔光（弹窗消失），ids/hidden 同步对齐', () => {
  const legacy = plotOf({
    mainPipes: [[{ x: 10, y: -10 }, { x: 200, y: -10 }]],
    branchPipes: [[{ x: 0, y: 0 }, { x: 0, y: -100 }]],
    subBranchPipes: [], valves: [{ x: 1, y: 2 }],
    ids: { main: ['m9'], branch: ['b1'], subbranch: [] },
    hidden: { main: { m9: 1 }, branch: {}, subbranch: {} },
    nextPipeId: 10
  });
  const runtime = plotOf({
    mainPipes: [], branchPipes: [[{ x: 0, y: 0 }, { x: 0, y: -100 }]], subBranchPipes: [],
    valves: [{ x: 1, y: 2 }], ids: { main: [], branch: ['b1'], subbranch: [] },
    hidden: { main: {}, branch: {}, subbranch: {} }, nextPipeId: 10
  });
  const a = sandbox.normalized(legacy, META), b = sandbox.normalized(runtime, META);
  assert.deepStrictEqual(a.network.mainPipes, [], '无注册主管应被剔除');
  assert.deepStrictEqual(a.network.ids.main, [], 'pipeIds.main 应同步清空（否则其它消费点错位）');
  assert.deepStrictEqual(a.network.hidden.main, {}, 'hiddenPipes.main 键应同步清空（v1150 口径）');
  assert.strictEqual(JSON.stringify(a), JSON.stringify(b), '归一后两侧必须相等 ⇒ 事务继续、管线照常生成');
});

test('③ 手绘主管仍受保护：有注册就参与比对，几何不同照样拦', () => {
  const canonical = plotOf({
    mainPipes: [[{ x: 5, y: -60 }, { x: 250, y: -60 }]], branchPipes: [], subBranchPipes: [], valves: [],
    ids: { main: ['m1'], branch: [], subbranch: [] }, hidden: { main: {}, branch: {}, subbranch: {} }, nextPipeId: 3
  });
  const runtime = plotOf({
    mainPipes: [[{ x: 5, y: -20 }, { x: 250, y: -20 }]], branchPipes: [], subBranchPipes: [], valves: [],
    ids: { main: ['m1'], branch: [], subbranch: [] }, hidden: { main: {}, branch: {}, subbranch: {} }, nextPipeId: 3
  });
  const a = sandbox.normalized(canonical, META), b = sandbox.normalized(runtime, META);
  assert.strictEqual(a.network.mainPipes.length, 1, 'm1 有注册，不得被剔除');
  assert.notStrictEqual(JSON.stringify(a.network), JSON.stringify(b.network),
    '手绘主管几何不一致必须仍然报 network（并发改动防线不许松动）');
});

test('④ stale 注册（绑定断裂）：不参与比对；未注册与 stale 都算「无主」', () => {
  const p = plotOf({
    mainPipes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 0, y: -5 }, { x: 100, y: -5 }], [{ x: 0, y: -9 }, { x: 100, y: -9 }]],
    branchPipes: [], subBranchPipes: [], valves: [],
    ids: { main: ['m1', 'm2', 'm3'], branch: [], subbranch: [] },
    hidden: { main: {}, branch: {}, subbranch: {} }, nextPipeId: 4
  });
  const n = sandbox.normalized(p, META).network;
  assert.deepStrictEqual(n.ids.main, ['m1'], '只保留 m1（m2 stale、m3 无注册）');
  assert.strictEqual(n.mainPipes.length, 1);
});

test('⑤ 边界差异仍拦：归一不得顺手把 boundary/partition 也抹平', () => {
  const p = plotOf({ mainPipes: [], branchPipes: [], subBranchPipes: [], valves: [],
    ids: { main: [], branch: [], subbranch: [] }, hidden: { main: {}, branch: {}, subbranch: {} }, nextPipeId: 1 });
  const q = JSON.parse(JSON.stringify(p));
  q.geometry.boundary = [{ x: 0, y: 0 }, { x: 290, y: 0 }, { x: 290, y: -220 }, { x: 0, y: -220 }];
  const a = sandbox.normalized(p, META), b = sandbox.normalized(q, META);
  const changed = ['boundary', 'partition', 'network'].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  assert.deepStrictEqual(changed, ['boundary'], '边界改动必须仍被判出来（实际 ' + changed.join('、') + '）');
  /* 只差 partition ⇒ 放行口径不变 */
  const r = JSON.parse(JSON.stringify(p));
  r.partition.angleDeg = 30;
  const c = sandbox.normalized(r, META);
  const only = ['boundary', 'partition', 'network'].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(c[k]));
  assert.deepStrictEqual(only, ['partition'], '仅分区差异应放行');
});
