#!/usr/bin/env node
/* v1163 —— 节点右键/节点面板新增「四通」（用户 2026-12-12）
   「节点 点击右键除了三通阀门这些配件以外，还要增加四通」

   四通与三通同级：面板可勾选/填数量、工程量汇总 bomText() 出现、
   材料表第二真源 nodeFittingBuckets() 也出现、地图节点下拉能插入带标记的节点。
   这里既锁真实运行行为（FITS 驱动面板 + bom + 落盘），也锁五个枚举点，
   防止「面板能选、清单不统计」的半截功能。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const nodesSrc = read('tl-workspace/tl-nodes.js');
const mapSrc = read('mod/online-map.js');
const inlineSrc = read('mod/inline-09.js');
const auditSrc = read('runye-material-audit.js');
const priceSrc = read('mod/material-table.js');

/* --- 最小 DOM/localStorage 桩，真实加载 UMD 跑一遍节点数据链路 --- */
const store = new Map();
const created = [];
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
globalThis.document = {
  createElement() {
    const el = {
      id: '', innerHTML: '', style: { cssText: '', display: 'none' },
      addEventListener() {},
      getBoundingClientRect: () => ({ width: 240, height: 320, left: 0, top: 0 })
    };
    created.push(el);
    return el;
  },
  body: { appendChild() {} },
  addEventListener() {}
};
globalThis.window = globalThis;
globalThis.innerWidth = 1200;
globalThis.innerHeight = 900;
globalThis.tlDiagramData = { frontPipe: [[0, 0], [100, 0]], mainPipes: [], branchPipes: [], valves: [], poly: [] };
require('../tl-workspace/tl-nodes.js');
const N = globalThis.RyTlNodes;

test('① FITS 真含「四通」：面板、勾选、数量、统计、持久化全部走同一份清单', () => {
  assert.deepEqual(N.FITS.map((f) => f.k),
    ['tee', 'cross', 'valve', 'elbow45', 'elbow90', 'reducer'], 'FITS 顺序/键名');
  assert.equal(N.FITS.find((f) => f.k === 'cross').label, '四通');
  assert.match(nodesSrc, /fittings:\{tee,cross,valve,elbow45,elbow90,reducer\}/, '数据契约注释同步');

  N.reset();
  const nd = N.addAt('front', 12, { cross: 2, valve: 1 });
  assert.ok(nd, '节点创建失败');
  assert.equal(nd.fittings.cross, 2, 'addAt 必须把四通带进 fittings');
  assert.equal(N.fitTotal(nd), 3, '节点角标配件总数要含四通');
  assert.equal(N.bom().cross, 2, 'bom() 未统计四通');
  assert.match(N.bomText(), /四通 ×2/, '工程量汇总文案缺四通');
  const snap = N._internals.serialize();
  assert.equal(snap.nodes[0].fittings.cross, 2, '落盘快照丢四通');
});

test('② 节点面板真实渲染出「四通」勾选框与数量框', () => {
  N.reset();
  const nd = N.addAt('front', 8, { cross: 3 });
  N.openPanel(nd.id, 100, 100);
  const panel = created[created.length - 1];
  assert.ok(panel, '面板元素没建出来');
  assert.match(panel.innerHTML, /data-npchk="cross"/, '没有四通勾选框');
  assert.match(panel.innerHTML, /data-npnum="cross"/, '没有四通数量框');
  assert.match(panel.innerHTML, /四通/, '没有四通文字');
  assert.match(panel.innerHTML, /data-npnum="cross"[^>]*value="3"/, '四通数量没回显');
  assert.match(panel.innerHTML, /四通 ×3/, '面板工程量汇总缺四通');
  N.closePanel();
});

test('③ 材料表第二真源同步：显式 fittings.cross 计入「四通（节点）」', () => {
  /* 第二真源单独枚举，必须与第一真源同口径，否则材料表两个入口数量打架。 */
  assert.match(auditSrc, /f\.cross\|\|0/, 'runye-material-audit 未读 fittings.cross');
  assert.match(auditSrc, /add\('cross','四通（节点）'/, '第二真源没有四通行');

  const design = { frontPipe: [[0, 0], [100, 0]], mainPipes: [], branchPipes: [], valves: [], poly: [] };
  const rr = { frontPipe: { od: 110 }, mainPipe: { od: 90 }, branchPipe: { od: 63 } };
  globalThis.RyTlNodes = { list: () => [{ id: 'N-01', pid: 'front', atM: 8, fittings: { cross: 4 } }] };
  globalThis.RyTlAutoEdits = { effPts: () => design.frontPipe };
  globalThis.tlDiagramData = design;
  delete globalThis.tlIsPipeHidden;
  require('../runye-material-audit.js');
  const rows = globalThis.RyMaterialAudit.nodeFittingBuckets(design, rr, { calibersMap: () => ({}) });
  const row = rows.find((r) => r.type === 'nodeFit-cross');
  assert.ok(row, '材料表第二真源没有四通行');
  assert.equal(row.qty, 4, '四通数量没进第二真源');
  assert.equal(row.label, '四通（节点）');
});

test('④ 在线地图节点下拉可插入四通，提示气泡也带四通', () => {
  assert.match(mapSrc, /\{k:'cross',\s*label:'四通'/, '节点下拉缺四通选项');
  assert.match(mapSrc, /\['cross','四通'\]/, '节点气泡配件摘要缺四通');
  assert.ok(mapSrc.includes('插入带四通标记的节点（材料清单计入「四通（节点）」）'), '四通提示文案缺失');
});

test('⑤ 第一真源材料行 + 价格键同步：不能出现「选了四通但材料表没这行」', () => {
  assert.match(inlineSrc, /ndOrder = \['tee', 'cross',/, 'inline-09 材料行排序漏四通');
  assert.match(inlineSrc, /ndBump\('cross', '四通（节点）'/, 'inline-09 没输出四通材料行');
  assert.ok(priceSrc.includes('nodeFit-(?:tee|cross|'), '价格键正则漏 cross');
  /* 派生变径兜底仍只认弯头/阀门，四通不能被误推成变径。 */
  assert.ok(inlineSrc.includes('(nV+n45+n90)>0'), '四通不该触发变径派生（派生条件须保持原样）');
});
