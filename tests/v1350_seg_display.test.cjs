/* v1350 图面侧段级诚实化（2026-12-23）
   背景：均衡引擎（v1346）已按段级键 'main-<i>:<k>' 写覆盖层，但图面消费链只认整管口径：
   状态条 figOdTxt 档位区间漏段级档、改径结果面板 tlPipeCardInfo 段级 pid 出残缺行。
   A：segLenOf 纯函数（段长 = 全分区路由汇总取 max，v1346 tlSegRoutesOf 同口径；无数据 null 不编造）
   B：tlPipeCardInfo 段级分支（「主管N·第K段」+ 段级 od/设计档/段长；hf/delta 显式 null）
   C：figOdTxt 行为（段级档纳入 main 区间；整管遮蔽排除；非 main 类不纳入）
   D：figOdTxt 源契约（唯一合成器 tlEffectiveCalibers 口径 + 整管遮蔽 + 段级正则）
   E：tlPipeCardInfo 段级分支源契约（名称语义 + segLenOf 接线 + 不编造段流量口径）
   注入体检配套：tmp/_inject_v1350_gate.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s27 = fs.readFileSync(path.join(ROOT, 'mod/inline-27.js'), 'utf8');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');

/* 切片：segLenOf + tlPipeCardInfo（函数声明挂 sandbox 本体，window 赋值挂 window）。 */
function cardCtx(mockWp, mockAE) {
  const start = s27.indexOf('function segLenOf(segPid) {');
  const end = s27.indexOf('window.tlPipeHfMark = function (pid) {', start);
  assert.ok(start > 0 && end > start, '切片锚点必须存在');
  const sandbox = {
    window: { tlWorstPathLen: mockWp, RyTlPathMeasure: undefined },
    AE: mockAE,
    baseCal: function (pid) {
      var s = String(pid);
      if (s.indexOf('branch') === 0) return 90;
      if (s.indexOf('main') === 0) return 160;
      return 110;
    },
    pipeLenM: function () { return 300; },
    hfFor: function () { return 2.5; }
  };
  vm.createContext(sandbox);
  vm.runInContext(s27.slice(start, end), sandbox);
  return sandbox;
}

function defaultAE() {
  return {
    caliberOf: function (pid) { return pid === 'main-0:2' ? 180 : (pid === 'main-0' ? 110 : null); },
    pipeName: function (pid) { return pid; }
  };
}

/* 切片：figOdTxt（自由变量 d / window 注入）。 */
function figCtx(opts) {
  const start = s27.indexOf('function figOdTxt(kind, designOd) {');
  const end = s27.indexOf('function fmtLen(v)', start);
  assert.ok(start > 0 && end > start, 'figOdTxt 切片锚点必须存在');
  const sandbox = {
    d: { mainPipes: [{}, {}], branchPipes: [{}] },
    window: {
      RyTlAutoEdits: { calibersMap: function () { return opts.cals || {}; } },
      tlEffectiveCalibers: function () { return opts.eff || {}; },
      tlIsPipeHidden: function (pid) { return !!(opts.hidden && opts.hidden[pid]); }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(s27.slice(start, end), sandbox);
  return sandbox;
}

test('A① segLenOf 多路由共享段取 max（v1346 tlSegRoutesOf 同口径）', () => {
  const w = cardCtx(() => ({ zones: [
    { mainSegs: [{ key: 'main:0', seg: 2, len: 100 }, { key: 'main:0', seg: 0, len: 50 }] },
    { mainSegs: [{ key: 'main:0', seg: 2, len: 120 }] }
  ] }), defaultAE());
  assert.equal(w.segLenOf('main-0:2'), 120, '同段多路由取最大 len');
});

test('A② segLenOf 无路由数据 → null（不编造）', () => {
  assert.equal(cardCtx(null, defaultAE()).segLenOf('main-0:0'), null, 'tlWorstPathLen 缺失');
  assert.equal(cardCtx(() => null, defaultAE()).segLenOf('main-0:0'), null, 'wp null');
  assert.equal(cardCtx(() => ({}), defaultAE()).segLenOf('main-0:0'), null, 'zones 缺失');
  assert.equal(cardCtx(() => ({ zones: [{}] }), defaultAE()).segLenOf('main-0:0'), null, 'mainSegs 缺失');
});

test('A③ segLenOf 非法 pid → null', () => {
  const w = cardCtx(() => ({ zones: [{ mainSegs: [{ key: 'main:0', seg: 2, len: 100 }] }] }), defaultAE());
  assert.equal(w.segLenOf('front'), null);
  assert.equal(w.segLenOf('main-0'), null, '整管 pid 不是段级');
  assert.equal(w.segLenOf('main-0:abc'), null);
  assert.equal(w.segLenOf(''), null);
  assert.equal(w.segLenOf(null), null);
});

test('A④ segLenOf 段未找到 / len≤0 → null', () => {
  const w = cardCtx(() => ({ zones: [{ mainSegs: [{ key: 'main:1', seg: 2, len: 100 }] }] }), defaultAE());
  assert.equal(w.segLenOf('main-0:2'), null, 'key 不匹配');
  const w0 = cardCtx(() => ({ zones: [{ mainSegs: [{ key: 'main:0', seg: 2, len: 0 }] }] }), defaultAE());
  assert.equal(w0.segLenOf('main-0:2'), null, 'len 0');
});

test('B① tlPipeCardInfo 段级分支：名称/od/baseOd/len 正确，hf/delta 不编造', () => {
  const w = cardCtx(() => ({ zones: [
    { mainSegs: [{ key: 'main:0', seg: 2, len: 120 }] }
  ] }), defaultAE());
  const info = w.window.tlPipeCardInfo('main-0:2');
  assert.ok(info, '段级 pid 必须返回卡片数据');
  assert.equal(info.name, '主管1·第3段', '段级中文命名（与 pp-trunk-panel changeName 同语义）');
  assert.equal(info.od, 180, 'od = 段级覆盖');
  assert.equal(info.baseOd, 160, 'baseOd = 设计档（baseCal 按类别前缀）');
  assert.equal(info.len, 120, 'len = 路由段长');
  assert.equal(info.hf, null, '段流量口径未建，hf 不编造');
  assert.equal(info.delta, null);
});

test('B② tlPipeCardInfo 段级 od 回落设计档（无段级覆盖）', () => {
  const w = cardCtx(() => ({ zones: [
    { mainSegs: [{ key: 'main:1', seg: 0, len: 80 }] }
  ] }), defaultAE());
  const info = w.window.tlPipeCardInfo('main-1:0');
  assert.equal(info.name, '主管2·第1段');
  assert.equal(info.od, 160, '无段级覆盖 → 设计档');
  assert.equal(info.len, 80);
});

test('B③ tlPipeCardInfo 整管分支不受影响（回归）', () => {
  const w = cardCtx(() => ({ zones: [{ mainSegs: [] }] }), defaultAE());
  const info = w.window.tlPipeCardInfo('main-0');
  assert.equal(info.name, 'main-0', '走 AE.pipeName（stub 原样返回）');
  assert.equal(info.od, 110, '整管覆盖');
  assert.equal(info.baseOd, 160);
  assert.equal(info.len, 300, 'pipeLenM 整管长度');
  assert.equal(info.hf, 2.5, '整管照算损失');
});

test('C① figOdTxt 段级档纳入 main 区间（状态条不再显示错档）', () => {
  const w = figCtx({ eff: { 'main-0:2': 180 } });
  assert.equal(w.figOdTxt('main', 160), '160~180', '设计 160 + 段级 180 → 区间');
  const w2 = figCtx({ eff: { 'main-0:2': 180, 'main-1:0': 200 } });
  assert.equal(w2.figOdTxt('main', 160), '160~200');
});

test('C② figOdTxt 整管遮蔽 → 该管段级档不入区间', () => {
  const w = figCtx({ eff: { 'main-0:2': 180 }, hidden: { 'main-0': true } });
  assert.equal(w.figOdTxt('main', 160), '160', 'main-0 被遮蔽，其段级档排除');
});

test('C③ figOdTxt 非 main 类不纳入段级键', () => {
  const w = figCtx({ eff: { 'main-0:2': 180 } });
  assert.equal(w.figOdTxt('branch', 90), '90');
  assert.equal(w.figOdTxt('front', 110), '110');
});

test('C④ figOdTxt 段级收集前未改径管按设计档计入（区间覆盖全部管语义不变）', () => {
  const w = figCtx({ eff: {} });
  assert.equal(w.figOdTxt('main', 160), '160', '无任何覆盖 → 设计档');
});

test('D figOdTxt 源契约：唯一合成器口径 + 整管遮蔽 + 段级正则', () => {
  const start = s27.indexOf('function figOdTxt(kind, designOd) {');
  const end = s27.indexOf('function fmtLen(v)', start);
  const sl = s27.slice(start, end);
  assert.ok(sl.includes("var eff = (typeof window.tlEffectiveCalibers === 'function') ? window.tlEffectiveCalibers() : null;"),
    '段级键必须从唯一合成器 tlEffectiveCalibers() 收集（禁止直读 AE.calibersMap 拼口径）');
  assert.ok(sl.includes('/^main-(\\d+):\\d+$/.exec(pk)'), '只放行 main 段级键');
  assert.ok(sl.includes("window.tlIsPipeHidden('main-' + mSegK[1])"), '遮蔽按整管 main-i 判');
  assert.ok(sl.includes("if (kind === 'main') {"), '段级收集只在 main 类生效');
});

test('E tlPipeCardInfo 段级分支源契约：名称语义 + segLenOf 接线 + 不编造', () => {
  const start = s27.indexOf('function segLenOf(segPid) {');
  const end = s27.indexOf('window.tlPipeHfMark = function (pid) {', start);
  const sl = s27.slice(start, end);
  assert.ok(sl.includes("name: '主管' + (Number(mMainSeg[1]) + 1) + '·第' + (Number(mMainSeg[2]) + 1) + '段',"),
    '段级中文命名（主管N·第K段）');
  assert.ok(sl.includes('len: segLenOf(pid),'), '段长必须走 segLenOf（路由 max 口径）');
  assert.ok(sl.includes('hf: null,') && sl.includes('delta: null'),
    'hf/delta 显式 null（段流量口径未建，禁止整管口径冒充）');
});

/* ── F：tlBuildPipeOverride 段级键并入覆盖层（v1350 真机缺口修复）──
   缺口实录：pipeCaliberSnapshot 经 allPids 枚举（只含整管 pid）→ 段级键被静默丢弃
   → tlAppliedPipeOverride 不含段级档 ⇒ 水力段级取径空转回落整管（v1346 真机
   spreadAfter 2.47 vs 实际 heads 区际差 2.95 即此缺口）、figOdTxt 收集不到段级键。
   切片含 tlNormalizePipeOverride / tlAppliedPipeOverride / tlEffectiveCalibers /
   tlBuildPipeOverride 四件套，端到端验证。 */
function buildCtx(opts) {
  const start = s09.indexOf('function tlNormalizePipeOverride(value) {');
  const end = s09.indexOf('function tlCalSelOptions(designOd, curOd, flow, maxOd)', start);
  assert.ok(start > 0 && end > start, 'build 切片锚点必须存在');
  const sandbox = {
    window: {
      tlManualCals: opts.mc || { front: null, main: null, branch: null },
      tlDiagramData: {},
      RyTlAutoEdits: {
        calibersMap: function () { return opts.aeCals || {}; },
        caliberOf: opts.aeCaliberOf || function () { return null; },
        allPids: function () { return opts.allPids || ['front', 'main-0', 'main-1', 'branch-0']; },
        geometryKey: function () { return 'g1'; }
      },
      tlPipeCaliberSnapshot: function () { return { version: 1, geoKey: 'g1', calibers: opts.baseCals || {} }; }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(s09.slice(start, end), sandbox);
  return sandbox;
}

test('F① AE 段级键并入覆盖层（tlEffectiveCalibers 必须含段级档）', () => {
  const w = buildCtx({ aeCals: { 'main-0:2': 180 } });
  const eff = w.window.tlEffectiveCalibers();
  assert.equal(eff['main-0:2'], 180, '段级键必须进覆盖层（水力 segPid 链与状态条 figOdTxt 共用）');
  const ap = w.tlAppliedPipeOverride();
  assert.ok(ap && ap.calibers['main-0:2'] === 180, 'tlAppliedPipeOverride 端到端含段级档');
});

test('F② 段级键与整类档并存（anyManual 整类覆盖不排挤段级键）', () => {
  const w = buildCtx({ aeCals: { 'main-0:2': 180 }, mc: { front: null, main: 200, branch: null } });
  const eff = w.window.tlEffectiveCalibers();
  assert.equal(eff['main-0:2'], 180, '段级键保留');
  assert.equal(eff['main-0'], 200, '整类档照常并入');
});

test('F③ 整管 AE 逐管记录优先语义不变（v1340 回归）', () => {
  const w = buildCtx({
    aeCals: { 'main-0': 110, 'main-0:2': 180 },
    aeCaliberOf: function (pid) { return pid === 'main-0' ? 110 : null; },
    mc: { front: null, main: 200, branch: null }
  });
  const eff = w.window.tlEffectiveCalibers();
  assert.equal(eff['main-0'], 110, 'AE 逐管记录优先于面板整类档');
  assert.equal(eff['main-0:2'], 180, '段级键保留');
});
