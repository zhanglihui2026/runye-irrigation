/* v1351 材料清单段级拆行（2026-12-23）
   背景：均衡引擎段级改径（'main-<i>:<k>'）后，材料表主管行仍按整管档一行计——
   pipeBuckets 只认整管键。本切片：RyMaterialAudit.buckets 主管分支按段拆档
   （每段 od = 段级键→整管覆盖→设计档，与 pipe-path-loss v1345 段级取径同优先级），
   红线 = **总量守恒**（Σ段长+余量 = 原整管口径长，材料总用量与拆行前逐位一致）；
   段长和超出整管口径长 → fail-safe 整根按原整管档计，不拆行、不丢量。
   模块为 IIFE 挂 globalThis（Node 下 require 即可用），全部行为级直测。
   注入体检配套：tmp/_inject_v1351_gate.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

require('../runye-material-audit.js');
const Ry = globalThis.RyMaterialAudit;
assert.ok(Ry && typeof Ry.buckets === 'function', 'RyMaterialAudit.buckets 必须可用');

const ROOT = path.join(__dirname, '..');
const sMat = fs.readFileSync(path.join(ROOT, 'runye-material-audit.js'), 'utf8');

/* r mock：主管线 0 整管口径长 120 m（[v1393] mainCalcLen 图面优先；fixture 图面长
   = 设计值 120，两口径同值，守恒断言不受 v1393 口径切换影响），
   路由段 seg0=80 + seg1=40（wp.zones[].mainSegs，key='main:0'）。 */
function mkR(segLens) {
  return {
    frontPipe: { od: 180 }, mainPipe: { od: 160 }, branchPipe: { od: 90 },
    inversePath: { zones: [{ zi: 0, main: 120 }] },
    wp: { zones: [{ mainSegs: segLens.map(function (e) { return { key: 'main:0', seg: e[0], len: e[1] }; }) }] }
  };
}
function mkD() {
  return { frontPipe: [{ x: 0, y: 0 }, { x: 0, y: 100 }],
    mainPipes: [[{ x: 0, y: 0 }, { x: 0, y: 120 }]],
    branchPipes: [[{ x: 0, y: 0 }, { x: 30, y: 0 }]] };
}
function mkA(cals) { return { calibersMap: function () { return cals; } }; }
function mainRows(b) { return (b.main || []).map(function (x) { return { od: x.od, len: +x.len.toFixed(4) }; }); }
function mainTotal(b) { return (b.main || []).reduce(function (s, x) { return s + x.len; }, 0); }

test('G① 无段级键：主管行为与旧版逐位一致（单桶整管档）', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80], [1, 40]]), mkA({}), function () { return false; }, 1, []);
  assert.equal(mainRows(b).length, 1, '单桶');
  assert.equal(mainRows(b)[0].od, 160);
  assert.equal(mainRows(b)[0].len, 120, 'mainCalcLen 口径');
});

test('G② 段级拆行：改径段单列，其余按整管档，总量守恒', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80], [1, 40]]), mkA({ 'main-0:1': 180 }), function () { return false; }, 1, []);
  const rows = mainRows(b);
  assert.deepEqual(rows.find(x => x.od === 180), { od: 180, len: 40 }, '改径段 Ø180×40m');
  assert.deepEqual(rows.find(x => x.od === 160), { od: 160, len: 80 }, '其余 Ø160×80m');
  assert.equal(+mainTotal(b).toFixed(4), 120, '总量守恒');
});

test('G③ 余量补桶：改径段有路由、其余段无路由数据 → 差值按整管档补齐', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80]]), mkA({ 'main-0:0': 180 }), function () { return false; }, 1, []);
  const rows = mainRows(b);
  assert.deepEqual(rows.find(x => x.od === 180), { od: 180, len: 80 });
  assert.deepEqual(rows.find(x => x.od === 160), { od: 160, len: 40 }, 'rest=120-80 补整管档');
  assert.equal(+mainTotal(b).toFixed(4), 120);
});

test('G④ fail-safe：段长和超出整管口径长 → 整根按原整管档，不拆行不丢量', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 150]]), mkA({ 'main-0:0': 180 }), function () { return false; }, 1, []);
  const rows = mainRows(b);
  assert.equal(rows.length, 1, '不拆行');
  assert.deepEqual(rows[0], { od: 160, len: 120 }, '整管档 120m，段级档丢弃保总量');
});

test('G⑤ 段 od 链：段级键→整管覆盖→设计档（与 pipe-path-loss v1345 同优先级）', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80], [1, 40]]),
    mkA({ 'main-0': 200, 'main-0:0': 180 }), function () { return false; }, 1, []);
  const rows = mainRows(b);
  assert.deepEqual(rows.find(x => x.od === 180), { od: 180, len: 80 }, '段级键优先');
  assert.deepEqual(rows.find(x => x.od === 200), { od: 200, len: 40 }, '无段级键段回落整管覆盖');
  assert.equal(+mainTotal(b).toFixed(4), 120);
});

test('G⑥ 整管遮蔽：主管整根跳过（含段级档），main 桶空', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80], [1, 40]]), mkA({ 'main-0:1': 180 }), function (id) { return id === 'main-0'; }, 1, []);
  assert.equal((b.main || []).length, 0);
});

test('G⑦ branch/front 不拆行（段级键存在也只对 main 生效）', () => {
  const b = Ry.buckets(mkD(), mkR([[0, 80], [1, 40]]),
    mkA({ 'branch-0:0': 120, 'front:0': 200 }), function () { return false; }, 1, []);
  assert.equal((b.branch || []).length, 1, 'branch 单桶整管档');
  assert.equal((b.branch || [])[0] && (b.branch || [])[0].od, 90);
  assert.equal((b.front || []).length, 1, 'front 单桶');
  assert.equal((b.front || [])[0] && (b.front || [])[0].od, 180);
});

test('G⑧ 多线场景：线 0 拆行、线 1 原样，两线总量各自守恒', () => {
  const d = mkD(); d.mainPipes.push([{ x: 0, y: 0 }, { x: 0, y: 100 }]);
  const r = mkR([[0, 80], [1, 40]]);
  r.inversePath.zones.push({ zi: 1, main: 100 });
  const b = Ry.buckets(d, r, mkA({ 'main-0:1': 180 }), function () { return false; }, 1, []);
  const rows = mainRows(b);
  assert.deepEqual(rows.find(x => x.od === 180), { od: 180, len: 40 }, '线 0 改径段');
  assert.equal(+rows.filter(x => x.od === 160).reduce((s, x) => s + x.len, 0).toFixed(4), 180, '线 0 余 80 + 线 1 整根 100 = 180（同 od 合并）');
  assert.equal(+mainTotal(b).toFixed(4), 220, '两线总量 = 120 + 100 = 220（守恒）');
});

test('H 源契约：段级拆行的守恒与 fail-safe 必须在源码中可证', () => {
  assert.ok(sMat.includes("function mainSegLensOf(i)"), '段长表 helper 存在');
  assert.ok(sMat.includes("String(kk).indexOf(id+':')===0"), '段级键识别按 id 前缀');
  assert.ok(sMat.includes('used<=len+0.05'), '守恒闸：段长和超长即 fail-safe');
  assert.ok(sMat.includes('if(rest>0.05)add(k,c[id]||defaults[k],rest);'), '余量按整管档补桶');
  assert.ok(sMat.includes("c[id+':'+sg]||c[id]||defaults[k]"), '段 od 优先级：段级键→整管覆盖→设计档');
});
