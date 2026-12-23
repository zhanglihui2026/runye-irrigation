/* v1342 数据唯一性收敛（2026-12-23 用户口径「一件事一条数据链，一件事不要取多个输入值」）
   A：唯一合成器 tlEffectiveCalibers/tlEffectiveCaliberOf（覆盖层 = AE 逐管 || 整类档，v1340 逐管优先）
      ——读者切换：底部状态条 figOdTxt（原漏整类档，实锤 R2）、面板当前值 pp-trunk-panel:430（原自拼兜底，实锤 R1）
   B：发布快照 inspect() 加「卡片口径 ≡ 图面有效口径」断言（签名一致≠数据没分叉的深度防御）
   C：总管口径两份存储（tlManualCals.front vs 图面 od）发布闸门 fail-closed 断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const s27 = fs.readFileSync(path.join(ROOT, 'mod/inline-27.js'), 'utf8');
const sPanel = fs.readFileSync(path.join(ROOT, 'mod/pp-trunk-panel.js'), 'utf8');
const flowPub = require(path.join(ROOT, 'mod/flow-publication.js'));

/* ---------- A：唯一合成器行为测试 ---------- */
function fixture(opts) {
  const perPipe = (opts && opts.perPipe) || {};
  const win = {
    tlDiagramData: {}, tlManualCals: Object.assign({ front: null, main: null, branch: null }, (opts && opts.manual) || {}),
    RyTlAutoEdits: {
      allPids: () => ['front', 'main-0', 'branch-0', 'branch-1'],
      caliberOf: pid => (pid in perPipe ? perPipe[pid] : null),
      geometryKey: () => 'geometry-1'
    },
    tlPipeCaliberSnapshot: () => ({ geoKey: 'geometry-1', calibers: Object.assign({}, perPipe) }),
    tlIsPipeHidden: () => false
  };
  const ctx = {
    window: win, tlPipeOdOverride: undefined,
    tlNormalizePipeOverride: x => x,
    tlWorstPathLen: () => ({ zones: [{ zi: 0 }, { zi: 1 }] })
  };
  /* 切片：tlAppliedPipeOverride → v1342 唯一合成器块 + tlBuildPipeOverride（依赖链） */
  const aStart = s09.indexOf('function tlAppliedPipeOverride()');
  const aEnd = s09.indexOf('/* ===== 2026-09-24 用户要求', aStart);
  const bStart = s09.indexOf('function tlBuildPipeOverride()');
  const bEnd = s09.indexOf('/* 面板三个直径选择', bStart);
  const code = s09.slice(bStart, bEnd) + '\n' + s09.slice(aStart, aEnd);
  vm.runInNewContext(code, ctx);
  return { ctx, win };
}

test('A① 唯一合成器：逐管优先 + 整类档兜底 + 无覆盖返回 null', () => {
  const f = fixture({ perPipe: { 'branch-0': 110 }, manual: { branch: 160 } });
  assert.equal(f.ctx.window.tlEffectiveCaliberOf('branch-0'), 110, '逐管记录优先');
  assert.equal(f.ctx.window.tlEffectiveCaliberOf('branch-1'), 160, '无逐管记录 → 整类档');
  assert.equal(f.ctx.window.tlEffectiveCaliberOf('main-0'), null, '无覆盖 → null（调用方回落设计档）');
  const m = f.ctx.window.tlEffectiveCalibers();
  /* vm 对象与测试上下文原型不同，deepStrictEqual 会误判；用 JSON 比较值。 */
  assert.equal(JSON.stringify(m), JSON.stringify({ 'branch-0': 110, 'branch-1': 160 }), 'map 形态一致');
});

test('A② geoKey 失配 → 覆盖层失效返回空 map（不串图）', () => {
  const f = fixture({ perPipe: { 'branch-0': 110 }, manual: { branch: 160 } });
  f.win.RyTlAutoEdits.geometryKey = () => 'geometry-2';
  assert.equal(Object.keys(f.ctx.window.tlEffectiveCalibers()).length, 0, '图面几何换代后覆盖层整体失效');
});

test('A③ 读者切换：figOdTxt 走唯一合成器、pp-trunk-panel:430 走唯一合成器', () => {
  assert.ok(s27.includes('window.tlEffectiveCaliberOf'), 'figOdTxt 必须调唯一合成器');
  assert.ok(!/cals\[pids\[i\]\]\s*\|\|\s*designOd/.test(s27), 'figOdTxt 旧自拼兜底必须移除');
  assert.ok(sPanel.includes('root.tlEffectiveCaliberOf ? root.tlEffectiveCaliberOf(pid)'), '面板当前值必须走唯一合成器');
  assert.ok(!/\(AE\.caliberOf && AE\.caliberOf\(pid\)\)\s*\|\|\s*\(root\.tlManualCals && root\.tlManualCals\[tier\]\)/.test(sPanel),
    '面板自拼兜底链必须移除（与合成器一致纯属巧合，无契约锁定）');
});

/* ---------- B：快照一致性断言 ---------- */
function snapFixture(results) {
  const p = { version: 1, plotId: 'plot-1', geometrySig: 'g1', hydraulicSignature: 'h1',
    trunk: null, groups: results.map((r, i) => [i]), results: results, editSignature: 'e1', manual: false };
  /* inspect 的快照从 net.flowPresentation 取。 */
  return {
    net: { needsReplan: false, plotId: 'plot-1', diagramGeometrySig: 'g1', hydraulicSignature: 'h1', flowPresentation: p },
    owner: { id: 'plot-1', trunk: null },
    p: p,
    sig: 'h1', diagram: null, editSig: 'e1'
  };
}

test('B① 覆盖层档位 ⊆ 卡片档位集合：一致放行', () => {
  const f = snapFixture([
    { flow: 10, head: 20, pipes: { branchOds: [110, 160], mainOds: [200] } },
    { flow: 10, head: 20, pipes: { branchOds: [160], mainOds: [200] } }
  ]);
  const view = flowPub.inspect(f.net, f.owner, f.sig, f.diagram, f.editSig, { 'branch-0': 110, 'branch-1': 160, 'main-0': 200 });
  assert.equal(view.ok, true, '覆盖层 {110,160} ⊆ 卡片 {110,160} → 放行');
});

test('B② 卡片缺覆盖层档位（s2 分叉形态）→ fail-closed', () => {
  const f = snapFixture([
    { flow: 10, head: 20, pipes: { branchOds: [160], mainOds: [200] } }
  ]);
  const view = flowPub.inspect(f.net, f.owner, f.sig, f.diagram, f.editSig, { 'branch-0': 110, 'branch-1': 160, 'main-0': 200 });
  assert.equal(view.ok, false, '覆盖层 110 不在卡片集合 → 带病快照必须拒绝');
  assert.match(view.error, /口径与图面标注不一致/, '报错可辨认');
});

test('B③ 纯设计档（覆盖层空）不触发断言，零误报', () => {
  const f = snapFixture([{ flow: 10, head: 20, pipes: { branchOds: [140], mainOds: [200] } }]);
  const view = flowPub.inspect(f.net, f.owner, f.sig, f.diagram, f.editSig, {});
  assert.equal(view.ok, true, '覆盖层为空 → 跳过断言');
  const view2 = flowPub.inspect(f.net, f.owner, f.sig, f.diagram, f.editSig, null);
  assert.equal(view2.ok, true, '未传覆盖层（旧调用方兼容）→ 跳过断言');
});

test('B④ mainOds 同样受断言把守', () => {
  const f = snapFixture([{ flow: 10, head: 20, pipes: { branchOds: [110], mainOds: [160] } }]);
  const view = flowPub.inspect(f.net, f.owner, f.sig, f.diagram, f.editSig, { 'main-0': 200 });
  assert.equal(view.ok, false, '主管覆盖层 200 不在卡片 mainOds → 拒绝');
});

test('B⑤ read() 必须把唯一合成器产物传给 inspect', () => {
  const s = fs.readFileSync(path.join(ROOT, 'mod/flow-publication.js'), 'utf8');
  assert.ok(s.includes("typeof root.tlEffectiveCalibers === 'function' ? root.tlEffectiveCalibers() : null"), 'read() 传入覆盖层');
  assert.ok((s.match(/inspect\(net, plot\(id\), sig, root\.tlDiagramData, edits\(\), eff\)/g) || []).length === 1, '第 6 参接线在位');
});

/* ---------- C：总管口径两份存储一致性断言 ---------- */
test('C① 发布闸门 fail-closed：面板档 vs 图面 od 不一致必须拒绝发布', () => {
  assert.ok(s09.includes('总管口径两份存储不一致'), '断言报错文案在位');
  assert.ok(/if\(options\.publishSnapshot===true\)\{\s*var frontManual=\(window\.tlManualCals&&window\.tlManualCals\.front!=null\)/.test(s09),
    '断言挂在唯一发布闸门（publishSnapshot 块）');
  assert.ok(/frontManual!==Number\(mapTrunkNow\.od\)/.test(s09), '两份存储逐值比对');
  assert.ok(/mapTrunkNow\.ok&&Number\(mapTrunkNow\.od\)>0/.test(s09), '无手绘总管/无面板档不触发（零误报）');
});

test('C② 注释登记数据唯一性意图，防后人误删', () => {
  assert.ok(s09.includes('总管口径两份存储一致性断言（fail-closed）'), 'C 类意图注释在位');
  assert.ok(s09.includes('「当前有效口径覆盖层」唯一合成器'), 'A 类意图注释在位');
  assert.ok(fs.readFileSync(path.join(ROOT, 'mod/flow-publication.js'), 'utf8').includes('卡片口径 ≡ 图面有效口径'), 'B 类意图注释在位');
});
