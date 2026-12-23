/* v1340 2026-12-23 用户报告「轮灌区4、5 演示卡支管 Ø160 vs 图面标注 Ø110」数据分叉。
   根因：tlBuildPipeOverride() 面板整类档（tlManualCals.main/branch）对 AE.allPids 全量覆盖，
   压掉 AE 逐管改径记录（AE.caliberOf）→ 图面标注（逐管链）与演示卡/水力（覆盖链）不同源。
   契约：逐管改径记录优先于面板整类档——整类档只填充无逐管记录的管段（AE 循环与 wp2.zones
   兜底链两处都要遵守）。mc.front 为单一实物口径，不涉及逐管，行为不变。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');

function buildSlice() {
  const start = s09.indexOf('function tlBuildPipeOverride()');
  const end = s09.indexOf('/* 面板三个直径选择', start);
  assert.ok(start >= 0 && end > start, 'tlBuildPipeOverride 切片存在');
  return s09.slice(start, end);
}

function fixture(opts) {
  const perPipe = (opts && opts.perPipe) || {};           /* AE 逐管改径记录 */
  const win = {
    tlDiagramData: (opts && opts.noDiagram) ? null : {},
    tlManualCals: Object.assign({ front: null, main: null, branch: null }, (opts && opts.manual) || {}),
    RyTlAutoEdits: {
      /* 故意让 allPids 多于 wp2.zones（branch-2 不在 zones）：AE 循环是 branch-2 逐管记录
         的唯一防线，兜底链够不到 ⇒ 注入体检必须用这种非平凡样本才能单独验证 AE 循环。 */
      allPids: () => ['front', 'main-0', 'main-1', 'branch-0', 'branch-1', 'branch-2'],
      caliberOf: pid => (pid in perPipe ? perPipe[pid] : null),
      geometryKey: () => 'geometry-1'
    },
    /* 真身（inline-27.js:545）：无图时返回 null；有图时返回活在图上的逐管记录快照。 */
    tlPipeCaliberSnapshot: (opts && opts.noSnapshot) ? undefined
      : (opts && opts.noDiagram) ? () => null
      : () => ({ geoKey: 'geometry-1', calibers: Object.assign({}, perPipe) })
  };
  const ctx = {
    window: win,
    tlNormalizePipeOverride: x => x,
    tlWorstPathLen: () => ({ zones: [{ zi: 0 }, { zi: 1 }] })
  };
  return { ctx, win };
}

function runBuild(f) {
  /* 切片只含函数定义；拼一句调用真正执行 tlBuildPipeOverride()。 */
  vm.runInNewContext(buildSlice() + '\ntlBuildPipeOverride();', f.ctx);
  return f.ctx.tlPipeOdOverride && f.ctx.tlPipeOdOverride.calibers;
}

test('① 整类档 + 逐管改径并存：逐管记录必须保留，不被整类档压掉', () => {
  const f = fixture({ perPipe: { 'branch-0': 110, 'branch-2': 110 }, manual: { branch: 160 } });
  const cals = runBuild(f);
  assert.equal(cals['branch-0'], 110, 'branch-0 有逐管记录 Ø110 ⇒ 整类档 Ø160 不得覆盖（图面与卡片同源）');
  assert.equal(cals['branch-1'], 160, 'branch-1 无逐管记录 ⇒ 应用整类档 Ø160');
  assert.equal(cals['branch-2'], 110, 'branch-2 逐管记录保留（该键不在 wp2.zones 内，AE 循环是唯一防线）');
  assert.equal(cals['main-0'], undefined, 'mc.main 为空 ⇒ 主管不动');
});

test('② 主类同理：main-0 有逐管记录时整类 main 档不得覆盖', () => {
  const f = fixture({ perPipe: { 'main-0': 200 }, manual: { main: 160 } });
  const cals = runBuild(f);
  assert.equal(cals['main-0'], 200, 'main-0 逐管 Ø200 保留');
  assert.equal(cals['main-1'], 160, 'main-1 无逐管记录 ⇒ 整类档 Ø160');
});

test('③ 纯整类档（无逐管记录）：整类档全量生效（既有行为不变）', () => {
  const f = fixture({ manual: { main: 180, branch: 140 } });
  const cals = runBuild(f);
  assert.equal(cals['main-0'], 180 && cals['main-1'], 180, '主管两段均 Ø180');
  assert.equal(cals['branch-0'], 140, '支管无逐管记录 ⇒ Ø140');
  assert.equal(cals['branch-1'], 140, '支管无逐管记录 ⇒ Ø140');
});

test('④ 兜底健壮性：tlPipeCaliberSnapshot 缺失时逐管值仍抄入 override（不依赖快照）', () => {
  /* typeof 检查回退路径：window.tlPipeCaliberSnapshot 不存在 ⇒ base=null，geoKey 由 AE 提供。 */
  const f = fixture({ perPipe: { 'branch-0': 110 }, manual: { branch: 160 }, noSnapshot: true });
  const cals = runBuild(f);
  assert.equal(cals['branch-0'], 110, '无快照 ⇒ AE 循环逐管记录优先抄入 branch-0=110');
  assert.equal(cals['branch-1'], 160, 'branch-1 无逐管记录 ⇒ 整类档 Ø160');
  assert.equal(cals['main-0'], undefined, 'mc.main 为空 ⇒ 主管不动');
});

test('⑤ mc.front 单一实物口径不受逐管优先规则影响', () => {
  const f = fixture({ perPipe: { front: 250 }, manual: { front: 200 } });
  const cals = runBuild(f);
  assert.equal(cals.front, 200, 'front 为单管实物口径，整类档直接生效');
});

test('⑥ 源码契约：两条链都必须「逐管记录优先抄入、无记录才用整类档」（防复活）', () => {
  const slice = buildSlice();
  const aeLoop = slice.slice(slice.indexOf('AE.allPids'), slice.indexOf('var wp2'));
  assert.ok(aeLoop.includes('if (aeOd != null) cals[pid] = aeOd;'), 'AE 循环：逐管记录值优先抄入');
  assert.ok(aeLoop.includes("else if (mc.main != null) cals[pid] = mc.main;"), 'AE 循环：主管无记录才用整类档');
  assert.ok(aeLoop.includes("else if (mc.branch != null) cals[pid] = mc.branch;"), 'AE 循环：支管无记录才用整类档');
  const wpLoop = slice.slice(slice.indexOf('wp2.zones.forEach'), slice.indexOf('if (mc.front != null)'));
  assert.ok(wpLoop.includes("if (aeB != null) cals['branch-' + z.zi] = aeB;"), '兜底链：支管逐管记录优先抄入');
  assert.ok(wpLoop.includes("if (aeM != null) cals['main-' + z.zi] = aeM;"), '兜底链：主管逐管记录优先抄入');
  assert.ok(slice.includes('逐管改径记录优先于面板整类档'), '修复意图注释在位');
});
