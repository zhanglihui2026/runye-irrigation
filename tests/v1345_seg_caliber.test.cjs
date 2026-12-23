/* v1345 扬程均衡阶段2 第一增量：段级改径（main-<i>:<k>）数据层 + 水力取径链路
   A：AE 段级 pid 数据层（CAL_PID_RE 只放行 main 段级；segGuard fail-closed；几何红线不动）
   B：RyPipePathLoss 段级取径（段级 > 整管 > 区整管 > 默认；无 seg 逐位兼容旧口径）
   C：链路源契约（map-flow-demo segK → inline-09 mainSegs seg 透传 → normalize 放行）
   D：B 断言段级键语义（flow-publication prefixVals 整管精确匹配，防发布误拦） */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const AE = require(path.join(ROOT, 'tl-workspace/tl-auto-edits.js'));
const PathLoss = require(path.join(ROOT, 'hydraulic-calc/pipe-path-loss.js'));
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const sMfd = fs.readFileSync(path.join(ROOT, 'mod/map-flow-demo.js'), 'utf8');
const sFlowPub = fs.readFileSync(path.join(ROOT, 'mod/flow-publication.js'), 'utf8');

/* ---------- A：AE 段级数据层 ---------- */
function aeData() {
  return {
    version: 1,
    frontPipe: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
    mainPipes: [
      [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 80 }],
      [{ x: 100, y: 0 }, { x: 100, y: 60 }]
    ],
    branchPipes: [[{ x: 50, y: 80 }, { x: 90, y: 80 }]],
    valves: [], poly: null
  };
}
function aeFresh() { AE.reset(); AE.discardSaved(); }

test('A① 段级改径写入与读取：main-0:2 接受，caliberOf 精确键查询', () => {
  aeFresh();
  const d = aeData();
  assert.equal(AE.setCaliber('main-0:2', 110, d, 'test'), true, '段级 pid 写入成功');
  assert.equal(AE.caliberOf('main-0:2'), 110, '段级键精确读取');
  assert.equal(AE.caliberOf('main-0'), null, '段级改径不泄漏到整管键（查表按精确键）');
  AE.clearCaliber('main-0:2', 'test');
  assert.equal(AE.caliberOf('main-0:2'), null, '段级键可清除');
});

test('A② 段级写入基础校验：base 管不存在 / branch 段级 / 非法段号格式一律拒绝', () => {
  aeFresh();
  const d = aeData();
  assert.equal(AE.setCaliber('main-9:0', 110, d, 'test'), false, 'base 主管不存在 → 拒绝');
  assert.equal(AE.setCaliber('branch-0:0', 110, d, 'test'), false, 'branch 段级暂不放行（需沿程出流模型，单独增量）');
  assert.equal(AE.setCaliber('main-0:-1', 110, d, 'test'), false, '负段号拒绝');
  assert.equal(AE.setCaliber('main-0:x', 110, d, 'test'), false, '非数字段号拒绝');
  assert.equal(AE.setCaliber('main-0', 110, d, 'test'), true, '整管 pid 行为不变');
});

test('A③ segGuard fail-closed：注入拒绝 guard 后段级写入被拦，卸载后放行', () => {
  aeFresh();
  const d = aeData();
  const prev = AE.setCaliberSegGuard(function (base, seg) { return seg < 2; });
  assert.equal(AE.setCaliber('main-0:1', 110, d, 'test'), true, 'guard 放行 seg<2');
  assert.equal(AE.setCaliber('main-0:2', 110, d, 'test'), false, 'guard 拒绝 seg>=2（fail-closed）');
  AE.setCaliberSegGuard(prev);   /* 卸载（恢复注入前状态） */
  assert.equal(AE.setCaliber('main-0:2', 110, d, 'test'), true, 'guard 卸载后仅格式校验');
});

test('A④ guard 只约束段级：guard 拒绝一切段级时整管改径不受影响', () => {
  aeFresh();
  const d = aeData();
  AE.setCaliberSegGuard(function () { return false; });
  assert.equal(AE.setCaliber('main-0', 110, d, 'test'), true, '整管 pid 不走 guard');
  AE.setCaliberSegGuard(null);
});

test('A⑤ 几何红线：段级 pid 在几何类接口一律落空', () => {
  aeFresh();
  const d = aeData();
  assert.equal(AE.pipePts('main-0:2', d), null, 'pipePts 不认段级 pid');
  assert.equal(AE.effPts('main-0:2', d), null, 'effPts 不认段级 pid');
  assert.equal(AE.setLen('main-0:2', 100, d, 'test'), false, 'setLen 不认段级 pid');
  assert.ok(AE.allPids(d).indexOf('main-0:2') < 0, 'allPids 只枚举整管');
  assert.ok(AE.allPids(d).indexOf('main-0') >= 0, 'allPids 整管枚举不变');
});

test('A⑥ 序列化红线：cals 不进存档；带段级 cals 键的旧档不被拒收', () => {
  aeFresh();
  const d = aeData();
  AE.setCaliber('main-0:2', 110, d, 'test');
  assert.deepEqual(AE.serialize().cals, {}, 'v145 红线：改径不持久化（serialize 强制置空）');
  /* restore 校验放宽到段级：带段级键的 state 不因 validPid 收紧被误拒 */
  const st = AE.serialize();
  st.cals = { 'main-0:2': 110 };   /* 模拟异常旧档带 cals */
  st.geoKey = AE.serialize().geoKey || '';
  assert.equal(AE.restore(st, true), true, 'restore 不因段级键拒收整档');
});

/* ---------- B：RyPipePathLoss 段级取径 ---------- */
function lossFixture(cals, zonesExtra) {
  const calls = [];
  const input = {
    zones: [{ zi: 0, flow: 10, run: 30, main: 120, branch: 50 }].map(z => Object.assign({}, z, zonesExtra || {})),
    calibers: cals || {},
    groups: [[0]],
    innerDiam: od => { calls.push({ kind: 'inner', od: od }); return od * 0.8; },
    hazen: (len, flow, inner) => { calls.push({ kind: 'hazen', len: len, flow: flow, inner: inner }); return len * flow * inner; },
    frontOd: 110, mainOd: 90, branchOd: 75,
    branchCount: 1, branchF: 1, sourceDistance: 0
  };
  return { input, calls };
}
function mainSegCalls(calls) {
  return calls.filter(c => c.kind === 'hazen' && Math.abs(c.flow - 10) < 1e-9 && c.len > 0 && Math.abs(c.len - 120) < 1e-9);
}

test('B① 段级优先：seg=1 命中 main-0:1 档位，优先于整管 main-0 与默认', () => {
  const segs = [{ key: 'main:0', len: 120, seg: 1, downZi: [0] }];
  const f = lossFixture({ 'main-0:1': 200, 'main-0': 110 }, { mainSegs: segs });
  const r = PathLoss.calculate(f.input);
  const seg = mainSegCalls(f.calls);
  assert.equal(seg.length, 1, '主管段正好一次 hazen');
  assert.equal(seg[0].inner, 200 * 0.8, '段级档 200 优先（内径=inner(200)）');
  /* 数值断言（防恒绿）：mainLoss 必须等于手算值 120*10*inner(200)。
     注入体检 META 会摘除段级 hazen 累加——没有这条断言时摘除后仍全绿。 */
  assert.equal(r.paths[0].mainLoss, 120 * 10 * (200 * 0.8), 'mainLoss 数值 = 段级档路径损失');
});

test('B② 无段级键回落整管：main-0:1 缺失时用 main-0', () => {
  const segs = [{ key: 'main:0', len: 120, seg: 1, downZi: [0] }];
  const f = lossFixture({ 'main-0': 110 }, { mainSegs: segs });
  PathLoss.calculate(f.input);
  const seg = mainSegCalls(f.calls);
  assert.equal(seg[0].inner, 110 * 0.8, '整管档 110');
});

test('B③ 无 seg 字段逐位兼容：结果与「整管档」路径完全一致（老快照零影响）', () => {
  const withSeg = lossFixture({ 'main-0': 110 }, { mainSegs: [{ key: 'main:0', len: 120, seg: 1, downZi: [0] }] });
  const noSeg = lossFixture({ 'main-0': 110 }, { mainSegs: [{ key: 'main:0', len: 120, downZi: [0] }] });
  const r1 = PathLoss.calculate(withSeg.input);
  const r2 = PathLoss.calculate(noSeg.input);
  assert.deepEqual(JSON.stringify(r1), JSON.stringify(r2), '无 seg 与有 seg（未命中段级键）逐位相同');
  assert.equal(mainSegCalls(noSeg.calls)[0].inner, 110 * 0.8, '无 seg → 整管档');
});

test('B④ 全无覆盖回落 input.mainOd；seg 非法（负数）回落整管链', () => {
  const segs = [{ key: 'main:0', len: 120, seg: 1, downZi: [0] }];
  const f0 = lossFixture({}, { mainSegs: segs });
  PathLoss.calculate(f0.input);
  assert.equal(mainSegCalls(f0.calls)[0].inner, 90 * 0.8, '无任何覆盖 → mainOd 90');
  const fNeg = lossFixture({ 'main-0': 110 }, { mainSegs: [{ key: 'main:0', len: 120, seg: -1, downZi: [0] }] });
  PathLoss.calculate(fNeg.input);
  assert.equal(mainSegCalls(fNeg.calls)[0].inner, 110 * 0.8, 'seg 负数 → 跳过段级键回落整管');
});

test('B⑤ 旧口径回归：无 mainSegs 单段路径走 diameter(main-<zi>) 行为不变', () => {
  const f = lossFixture({ 'main-0': 110 });
  const r = PathLoss.calculate(f.input);
  assert.equal(r.paths.length, 1);
  const seg = f.calls.filter(c => c.kind === 'hazen' && Math.abs(c.len - 120) < 1e-9);
  assert.equal(seg.length, 1, 'main 直算路径一次 hazen');
  assert.equal(seg[0].inner, 110 * 0.8, '区整管档位');
});

/* ---------- C：链路源契约 ---------- */
test('C① map-flow-demo 边构建补 segK（切分区间序号）且 route 透传', () => {
  assert.ok(sMfd.includes('segK:i-1'), '边对象必须带 segK:i-1（节点区间序号）');
  assert.ok(sMfd.includes('segK:s.edge.segK'), 'route slice 必须透传 segK');
});

test('C② inline-09 mainSegs 产出与两处透传补 seg', () => {
  assert.ok(s09.includes('seg: s.segK'), 'mainSegs 产出必须带 seg: s.segK');
  const n = (s09.match(/seg: s\.seg,/g) || []).length;
  assert.ok(n >= 2, 'computeThreeLevel 两处 mainSegs 透传必须带 seg（实见 ' + n + ' 处）');
});

test('C③ tlNormalizePipeOverride 放行 main 段级键', () => {
  assert.ok(s09.includes('/^(front|main-\\d+|branch-\\d+|main-\\d+:\\d+)$/'),
    'normalize 正则必须含 main-\\d+:\\d+（段级键进覆盖层）');
});

/* ---------- D：B 断言段级键语义 ---------- */
test('D① flow-publication prefixVals：整管精确匹配 + [v1346] 段级键参与', () => {
  assert.ok(sFlowPub.includes("exact.test(k)"), 'prefixVals 必须用整管精确正则过滤');
  assert.ok(!sFlowPub.includes("k.indexOf(prefix) === 0"), '旧前缀 includes 匹配必须移除（会把 main-0:3 误入断言）');
  /* [v1346 语义升级] 段级键恢复参与断言（均衡引擎段级改径的档位须在卡片 mainOds 真实生效），
     正则升级为 ^main-\d+(:\d+)?$；v1345 注释依据由 v1346 接替。 */
  assert.ok(sFlowPub.includes('v1346'), '段级参与语义必须有 v1346 注释依据');
  assert.ok(sFlowPub.includes('(:\\\\d+)?$'), '段级可选组必须在正则中（v1346 段级参与）');
});
