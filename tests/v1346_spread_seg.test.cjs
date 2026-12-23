/* v1346 均衡引擎段级化（2026-12-23 阶段2 第二增量）
   A：tlSegRoutesOf/tlSegPathOfZone 纯函数（路由段并集、len-max、index 升序、非法段跳过、旧快照空回落）
   B：卡片段级 od 优先链源契约（与 RyPipePathLoss v1345 同一优先级，防损失/显示分叉）
   C：tlApplyHeadCapAdvice 段级双重把关（segIndex 校验 fail-closed + AE segGuard 注入/恢复）
   D：tlHeadSpreadAdvice 段级化源契约（segMode 分支 / hi 区路径候选 / advice.segIndex）
   E：B 断言恢复段级键参与（prefixVals ^main-\d+(:\d+)?$） */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const sFlowPub = fs.readFileSync(path.join(ROOT, 'mod/flow-publication.js'), 'utf8');

/* ---------- A：段清单提取纯函数 ---------- */
function segCtx() {
  const start = s09.indexOf('window.tlSegRoutesOf = function (wpZones)');
  const end = s09.indexOf('/* ── [v1339] 分区扬程均衡', start);
  assert.ok(start > 0 && end > start, '切片锚点必须存在');
  const win = {};
  vm.runInNewContext(s09.slice(start, end), { window: win });
  return win;
}

test('A① 段清单：并集去重 + index 升序 + 共享段 len 取 max', () => {
  const w = segCtx();
  const zones = [
    { zi: 0, mainSegs: [
      { key: 'main:0', len: 30, seg: 0, downZi: [0, 1] },
      { key: 'main:0', len: 25.5, seg: 1, downZi: [0] },
      { key: 'main:1', len: 40, seg: 0, downZi: [0] } ] },
    { zi: 1, mainSegs: [
      { key: 'main:0', len: 30.2, seg: 0, downZi: [0, 1] },
      { key: 'main:0', len: 22, seg: 2, downZi: [1] } ] }
  ];
  const r = w.tlSegRoutesOf(zones);
  const pids = r.list.map(s => s.pid).sort();
  assert.equal(JSON.stringify(pids), JSON.stringify(['main-0:0', 'main-0:1', 'main-0:2', 'main-1:0']), '段并集去重');
  const s0 = r.list.find(s => s.pid === 'main-0:0');
  assert.equal(s0.len, 30.2, '共享段 len 取 max（30 vs 30.2，成本口径保守）');
  assert.equal(s0.base, 'main-0');
  assert.equal(JSON.stringify(r.index['main-0']), JSON.stringify([0, 1, 2]), 'index 段号升序');
  assert.equal(JSON.stringify(r.index['main-1']), JSON.stringify([0]));
});

test('A② 非法段跳过：负数/小数/缺 seg/非 main 键一律不入清单', () => {
  const w = segCtx();
  const r = w.tlSegRoutesOf([
    { zi: 0, mainSegs: [
      { key: 'main:0', len: 10, seg: -1 },
      { key: 'main:0', len: 10, seg: 1.5 },
      { key: 'main:0', len: 10, seg: 0 },
      { key: 'main:0', len: 10 },                       /* 旧切片无 seg */
      { key: 'trunk:0', len: 10, seg: 3 },              /* 非 main 键 */
      { key: 'main:0', len: 10, seg: 2 } ] }
  ]);
  assert.equal(JSON.stringify(r.index['main-0']), JSON.stringify([0, 2]), '只有合法整数段号入集');
  assert.equal(r.list.length, 2);
});

test('A③ 旧快照（mainSegs 全无 seg）→ list 空（调用方回落整管粒度）', () => {
  const w = segCtx();
  const r = w.tlSegRoutesOf([{ zi: 0, mainSegs: [{ key: 'main:0', len: 30 }] }]);
  assert.equal(r.list.length, 0, 'segMode=false，引擎回落阶段 1 整管行为');
  assert.equal(JSON.stringify(r.index), '{}');
});

test('A④ tlSegPathOfZone：按序映射段 pid、非法切片跳过、无路径返回空', () => {
  const w = segCtx();
  assert.equal(JSON.stringify(
    w.tlSegPathOfZone({ zi: 3, mainSegs: [
      { key: 'main:0', len: 10, seg: 0 },
      { key: 'main:0', len: 10, seg: 9.9 },
      { key: 'main:1', len: 10, seg: 1 } ] })),
    JSON.stringify(['main-0:0', 'main-1:1']));
  assert.equal(JSON.stringify(w.tlSegPathOfZone({ zi: 0 })), '[]');
  assert.equal(JSON.stringify(w.tlSegPathOfZone(null)), '[]');
});

/* ---------- B/C/D：源契约 ---------- */
test('B① 卡片逐段口径改段级优先链（与 pipe-path-loss 同一优先级）', () => {
  assert.ok(s09.includes('trialCalibers[segPid]'),
    '卡片口径必须先查段级键（损失同链，否则显示与损失分叉）');
  assert.ok(!s09.includes("var od = Number(pid && trialCalibers && trialCalibers[pid] || trialCalibers && trialCalibers['main-' + z.zi] || mainOdEff);"),
    '卡片旧整管单链取径必须移除');
});

test('C① tlApplyHeadCapAdvice 段级双重把关：segIndex 校验 fail-closed + segGuard 注入/恢复', () => {
  assert.ok(s09.includes('if (badSeg) return false;'), '非法段号必须整笔拒绝（fail-closed）');
  assert.ok(s09.includes('AE0.setCaliberSegGuard(function (base, seg) {'), '写入层必须注入真实 segGuard');
  assert.ok(s09.includes('AE0.setCaliberSegGuard(segGuardPrev)'), 'finally 必须恢复原 guard（用完即卸）');
});

test('D① tlHeadSpreadAdvice 段级化：segMode 分支 + hi 区路径候选 + advice.segIndex', () => {
  assert.ok(s09.includes('window.tlSegRoutesOf(r.wp && r.wp.zones)'), '段清单必须取自当轮路由');
  assert.ok(s09.includes('segIndex: segMode ? segR.index : null'), 'advice 必须携带合法段集合');
  assert.ok(s09.includes('function stepCandidates()'), '贪心候选必须按 hi 区路径收敛');
  assert.ok(s09.includes("Object.keys(ods).filter(function (pid) { return Number(current[pid] || ods[pid]) !== ods[pid]; })"),
    'changes 必须遍历含段级键的 ods 全集');
  const orderedSeg = s09.indexOf('if (segMode) {\n      routes.forEach(function (z) {\n        var branch = \'branch-\' + z.zi;');
  assert.ok(orderedSeg > 0, 'ordered 必须有段级分支（floor 沿段路径传递）');
  /* 段级分支内 floor 必须逐段落键（注入 I3：floor 不写 → 层级约束失效，此断言必须红）。 */
  assert.ok(s09.includes('          out[pid] = floor;'),
    'ordered 段级分支必须逐段落键 out[pid] = floor（Di≥Di+1 约束载体）');
});

test('E① B 断言恢复段级键参与（段级档位未生效 → mainOds 缺值 → 红）', () => {
  assert.ok(sFlowPub.includes("'(\\\\d+)?(:\\\\d+)?$'") || sFlowPub.includes('(\\d+)?(:\\d+)?$'),
    'prefixVals 正则必须同时匹配整管与段级键');
  assert.ok(sFlowPub.includes('v1346'), '段级参与语义必须有 v1346 注释依据');
});
