/* v1347 段级覆盖层生命周期（2026-12-23）
   背景：均衡是段级键唯一写入方；分组/拓扑演进后旧段级键可能失联（不再被任何
   最短路经过）→ B 断言拦发布且用户无 UI 手段清除 = 死锁。
   A：tlStaleSegCalsOf 纯函数（失联键检测：越界段号 / 未覆盖整线 / 正常键保留 / 非段级键忽略）
   B：引擎接入源契约（先清后建基线 + 现算 tlAppliedPipeOverride 重建，不读旧缓存）
   C：注入体检配套（见 tmp/_inject_v1347_gate.cjs） */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');

function segCtx() {
  const start = s09.indexOf('window.tlSegRoutesOf = function (wpZones)');
  const end = s09.indexOf('/* ── [v1339] 分区扬程均衡', start);
  assert.ok(start > 0 && end > start, '切片锚点必须存在');
  const win = {};
  vm.runInNewContext(s09.slice(start, end), { window: win });
  return win;
}

test('A① 失联检测：越界段号 / 未覆盖整线判失联，覆盖内键保留', () => {
  const w = segCtx();
  const segIndex = { 'main-0': [0, 1, 2], 'main-1': [0] };
  const cals = {
    'main-0:0': 180,    /* 覆盖内 → 保留 */
    'main-0:3': 180,    /* 越界段号 → 失联 */
    'main-2:0': 160,    /* 整线未覆盖（segIndex 无 main-2）→ 失联 */
    'main-1:0': 200,    /* 覆盖内 → 保留 */
    'main-0': 110,      /* 整管键 → 忽略（不受段生命周期管理） */
    'branch-0': 90,     /* 非段级键 → 忽略 */
    'front': 180
  };
  const stale = w.tlStaleSegCalsOf(cals, segIndex);
  assert.equal(JSON.stringify(stale), JSON.stringify(['main-0:3', 'main-2:0']), '恰好两个失联键且排序稳定');
});

test('A② 边界：segIndex 为 null（旧快照/整管回落）→ 全部段级键判失联；空 cals → 空', () => {
  const w = segCtx();
  assert.equal(JSON.stringify(w.tlStaleSegCalsOf({ 'main-0:0': 180 }, null)),
    JSON.stringify(['main-0:0']), 'segIndex 缺失 ⇒ 段级键全部失联（fail-closed）');
  assert.equal(JSON.stringify(w.tlStaleSegCalsOf({}, { 'main-0': [0] })), '[]');
  assert.equal(JSON.stringify(w.tlStaleSegCalsOf(null, null)), '[]');
});

test('B① tlHeadSpreadAdvice 生成前清理失联段级键：先清后建基线', () => {
  assert.ok(s09.includes("window.tlStaleSegCalsOf(AE.calibersMap(), segR.index)"),
    '引擎必须用当前路由 segIndex 检测覆盖层失联键');
  assert.ok(s09.includes("AE.clearCaliber(pid, 'spread-stale-seg')"),
    '失联键必须经 AE.clearCaliber 清理（通知订阅者重渲染）');
  /* 清理后基线重建必须现算覆盖层，不得读 computeThreeLevel 旧缓存。 */
  assert.ok(s09.includes('var appliedNow = (typeof tlAppliedPipeOverride === \'function\') ? tlAppliedPipeOverride() : null;'),
    '基线重建必须现算 tlAppliedPipeOverride（r.inversePath.calibers 是含失联键的旧缓存）');
  assert.ok(!/staleCleared\.forEach[\s\S]{0,220}base = Object\.assign\(\{\}, r\.inversePath/.test(s09),
    '禁止清理后从 r.inversePath 重建基线（自摆乌龙形态：清了等于没清）');
});

test('B② advice 必须携带 staleCleared（面板/测试可观察）', () => {
  assert.ok(s09.includes('staleCleared: staleCleared,'),
    'advice 返回必须带 staleCleared 字段');
});
