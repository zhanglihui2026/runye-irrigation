/* v1267「管道编辑」：图标改文字（主管+总管都可编辑）。
   ①文案/样式/图标例外 ②editMain 载入总管草稿 ③命中/拖拽/提交/渲染四条 kind 分流
   ④vm 逻辑：ppCommitPlotTrunk(override) 用草稿替换主干点、revision+1、不动 currentLine。 */
'use strict';
const fs = require('fs');
const vm = require('node:vm');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const R = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(R, p), 'utf8');
const html = read('index.html');
const pe = read('mod/plot-editor.js');
const ico = read('mod/ry-icons.js');
const i18 = read('mod/inline-18.js');
const css = read('mod/style-01.css');

let n = 0;
function ok(cond, msg) { n++; if (!cond) { console.error('  ✗ ' + msg); process.exitCode = 1; } else console.log('  ✓ ' + msg); }

/* ---- ① 文字钮 ---- */
ok(/data-mode="editMain" id="ppMainEditBtn"[\s\S]{0,220}>管道编辑<\/button>/.test(html), '按钮文案=管道编辑');
ok(!html.includes('>主管编辑</button>'), '旧文案已清');
ok(!ico.includes("ppMainEditBtn:'mainedit'"), 'BY_ID 图标映射已撤');
ok(ico.includes("if(button.id === 'ppMainEditBtn') return;"), 'ry-icons 文字钮例外');
ok(i18.includes("if(button.id==='ppMainEditBtn')return;"), 'inline-18 文字钮例外');
ok(css.includes('#pipePlanSection #ppMainEditBtn{') && /#ppMainEditBtn\{[^}]*border:1px solid transparent/.test(css), '无框文字钮样式（同 v1266 口径）');

/* ---- ② 总管草稿载入/清理 ---- */
ok(pe.includes('editTrunk:null'), 'ppState.editTrunk 草稿字段');
ok(/if\(mode==='editMain'\)\{[\s\S]{0,400}ppState\.editTrunk=__it\.points\.map/.test(pe), '进 editMain 从库内主干克隆草稿');
ok(/ppState\.editTrunk=null;\s*\n\s*if\(mode==='editMain'\)/.test(pe), '离模式清草稿（Esc 同路）');

/* ---- ③ kind 分流四条链 ---- */
ok(/best=\{kind:'trunk',vi:tvi,dpx:td\}/.test(pe), '命中：总管顶点入候选');
ok(/best=\{kind:'main',idx:idx,vi:vi,dpx:dpx\}/.test(pe), '命中：主管顶点带 kind:main');
ok(/if\(__meh\.kind==='trunk'\)\{\s*\n\s*ppState\.dragMainEdit=\{kind:'trunk'/.test(pe), 'mousedown：总管顶点不进 ppUndo 事务');
ok(/var __mline=\(ppState\.dragMainEdit\.kind==='trunk'\)\?ppState\.editTrunk/.test(pe), 'mousemove：拖总管改 editTrunk');
ok(/if\(__de\.kind==='trunk'\)\{[\s\S]{0,300}ppCommitPlotTrunk\(ppState\.editTrunk\)/.test(pe), 'mouseup：草稿走 ppCommitPlotTrunk 写库');
ok(/if\(__trunkDraft\)tk\.forEach\(function\(q,tvi\)/.test(pe), '渲染：总管顶点手柄（深棕，与主管蓝区分）');
ok(/function ppCommitPlotTrunk\(ptsOverride\)\{[\s\S]{0,160}var ptsSrc=ptsOverride\|\|ppState\.currentLine/.test(pe), '写库：override 优先，手绘收线路径不变');
ok(pe.includes('管道编辑：拖动手绘主管或总管上的顶点手柄'), '提示文案含主管+总管');
ok(/ppManualMainWsPassthrough\(mode==='manualMain'\|\|mode==='trunk'\|\|mode==='editMain'\)/.test(pe), 'editMain 必须放行三级层点击（否则总管/主管顶点拖不动）');

/* ---- ④ vm 逻辑：override 写库（不污染 currentLine） ---- */
test('ppCommitPlotTrunk(override)：替换主干点保留参数、revision+1、currentLine 不动', () => {
  const body = pe.slice(pe.indexOf('  function ppCommitPlotTrunk(ptsOverride){'),
    pe.indexOf('  function ppManualMainWsPassthrough(', pe.indexOf('  function ppCommitPlotTrunk(ptsOverride){')));
  let replaced = null, tipMsg = '';
  const w = {
    console, Math, JSON, String, Number, isFinite, Array, Object,
    tip: msg => { tipMsg = msg; },
    ppHistoryAction: (label, action) => action(),
    ppState: { currentLine: [{ x: 99, y: 99 }], mode: 'editMain' },
    /* [v1319] 源码 ppCommitPlotTrunk 新增节点绑定准备/回滚（override 编辑路径无 refs⇒空 bindings）。
       沙箱补桩：原样透传点、bindings 空、before 为 null。 */
    ppPrepareTrunkNodes: pts => ({ points: pts.map(p => ({ x: p.x, y: p.y })), bindings: [], before: null }),
    ppRollbackTrunkNodes: () => true,
    ppBoundTrunkPoint: () => null,
    ppMainPipeIdAt: () => null,
    ppIsManualMainAt: () => true,
    __runyeImportedTrunk: null,
    __runyeGeoBase: { refLat: 18, refLng: 109 },
    ppGetPolyPts: () => [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
    RyTrunkSchema: {
      VERSION: 2,
      normalize: t => t,
      validate: () => ({ ok: true, errors: [] }),
      pickMainTrunk: t => t.trunks[0]
    },
    RyTrunkGeo: {
      autoSign: () => ({ ok: true, sign: 1 }),
      m2ll: (x, y) => ({ lat: 18 + x / 1e5, lng: 109 + y / 1e5 })
    },
    RyPlotLibraryStore: {
      read: () => ({ ok: true, revision: 7, plots: [{ id: 'P', trunk: { revision: 5, trunks: [{ id: 'T1', main: true, points: [], params: { dn: 100 } }] }, geo: { refLat: 18, refLng: 109 }, polyLatLng: [{ lat: 18, lng: 109 }, { lat: 18, lng: 109.001 }, { lat: 18.001, lng: 109 }] }] }),
      replace: (plots, rev) => { replaced = { plots, rev }; return { ok: true }; }
    }
  };
  w.window = w; w.globalThis = w; w.currentPlotId = 'P';
  vm.createContext(w);
  vm.runInContext(body, w);
  const draft = [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }];
  const ret = vm.runInContext('ppCommitPlotTrunk(__draft)', Object.assign(w, { __draft: draft }));
  assert.equal(ret, true, '写库应成功');
  assert.equal(replaced.rev, 7, 'CAS revision 未用库内当前值');
  const out = replaced.plots[0].trunk;
  assert.equal(out.revision, 6, 'revision 应 +1');
  assert.equal(out.trunks[0].points.length, 3, '主干点应替换为草稿三点');
  assert.equal(out.trunks[0].params.dn, 100, '编号/参数未保留');
  assert.deepEqual(w.ppState.currentLine, [{ x: 99, y: 99 }], '手绘收线草稿不应被编辑写库串改');
  assert.equal(w.__runyeImportedTrunk.points.length, 3, '内存主干应同步为最新点');
  assert.ok(tipMsg.includes('总管已保存'), '回执文案');
});

console.log('v1267 结构锁: ' + n + ' 过' + (process.exitCode ? ' / 有红' : ' / 全绿'));
if (process.exitCode) console.error('v1267 结构锁有红');
