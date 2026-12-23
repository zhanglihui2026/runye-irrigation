'use strict';
/* v1214-mtn-parks：多园区支持（独立模式）。
   ① terrain-core 园区存储 API：listMountainDrafts / getActiveParkId / setActiveParkId /
      renameMountainDraftPark / removeMountainDraftPark；saveMountainDraft 补 parkUpdatedAt；
   ② 边界纪律：'unbound' 受保护（遗留默认园区）、改名不抬修订、地块绑定草稿不入园区列表（UI 过滤）；
   ③ terrain-ui 接线：init/保存/loadMountainPlan 走活动园区、园区弹窗 + 切换/新建/复制/删除、
      plot 绑定模式按钮隐藏且不受影响；
   ④ 入口：层级条 🏞园区按钮 + sw 版本抬号。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const R = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(R, p), 'utf8'); }

/* 完整 localStorage stub（含 length/key，供 listMountainDrafts 枚举） */
function makeStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  const keys = () => Array.from(map.keys());
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    key: i => keys()[i] ?? null,
    get length() { return map.size; }
  };
}
const PREFIX = 'runye_terrain_module_v1:mountain:';

function seedStorage() {
  const legacyUnbound = { draftOf: 'runye-mountain-plan/v0.1', projectId: 'pid-unbound', revision: 7,
    zones: [{ id: 'z1' }], network: {}, operation: {}, boundPlotId: null };
  const parkA = { draftOf: 'runye-mountain-plan/v0.1', projectId: 'pid-a', revision: 3,
    parkName: '东区', parkUpdatedAt: '2026-12-19T10:00:00.000Z',
    zones: [{ id: 'z1' }, { id: 'z2' }], network: {}, operation: {}, boundPlotId: null };
  const plotBound = { draftOf: 'runye-mountain-plan/v0.1', projectId: 'pid-x', revision: 2,
    parkName: '地块草稿', zones: [{ id: 'z1' }], network: {}, operation: {}, boundPlotId: 'plot-x' };
  return makeStorage({
    [PREFIX + 'unbound']: JSON.stringify(legacyUnbound),
    [PREFIX + 'park-a']: JSON.stringify(parkA),
    [PREFIX + encodeURIComponent('plot-x')]: JSON.stringify(plotBound)
  });
}

test('① terrain-core 园区存储 API：列表 / 活动园区 / 改名 / 删除', () => {
  const D = require('../terrain/terrain-core.js');
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = seedStorage();
  try {
    /* 列表：返回全部草稿摘要（含地块绑定项，UI 层过滤），按 updatedAt 倒序 */
    const list = D.listMountainDrafts();
    assert.equal(list.length, 3, '三个草稿键都枚举到');
    const ids = list.map(p => p.parkId);
    assert.ok(ids.includes('unbound') && ids.includes('park-a'), 'unbound 与 park-a 在列表');
    assert.ok(list.every(p => !('raw' in p)), '列表只回摘要不回原始草稿');
    const a = list.find(p => p.parkId === 'park-a');
    assert.equal(a.parkName, '东区');
    assert.equal(a.zoneCount, 2);
    assert.equal(a.revision, 3);
    assert.equal(a.boundPlotId, null);
    const x = list.find(p => p.parkId === 'plot-x');
    assert.equal(x.boundPlotId, 'plot-x', '地块绑定草稿带 boundPlotId 标记（UI 过滤依据）');
    assert.ok(a.updatedAt && (!x.updatedAt || a.updatedAt >= x.updatedAt), 'updatedAt 取 parkUpdatedAt');

    /* 活动园区：默认 'unbound'（向后兼容），设置后持久 */
    assert.equal(D.getActiveParkId(), 'unbound', '未设置时回退遗留 unbound');
    const set = D.setActiveParkId('park-a');
    assert.equal(set.ok, true);
    assert.equal(D.getActiveParkId(), 'park-a');

    /* 改名：写 parkName + parkUpdatedAt，不抬修订 */
    const rn = D.renameMountainDraftPark('park-a', '  西区  ');
    assert.equal(rn.ok, true);
    const raw = JSON.parse(globalThis.localStorage.getItem(PREFIX + 'park-a'));
    assert.equal(raw.parkName, '西区');
    assert.equal(raw.revision, 3, '改名不得抬修订');
    assert.ok(raw.parkUpdatedAt, '改名刷新 parkUpdatedAt');
    assert.equal(D.renameMountainDraftPark('park-a', '   ').ok, false, '空名拒绝');
    assert.equal(D.renameMountainDraftPark('park-missing', 'x').ok, false, '未知园区拒绝');

    /* 删除：unbound 受保护；正常删除后键消失 */
    assert.equal(D.removeMountainDraftPark('unbound').ok, false, 'unbound 不可删除');
    assert.equal(D.removeMountainDraftPark('').ok, false);
    assert.equal(D.removeMountainDraftPark('park-a').ok, true);
    assert.equal(globalThis.localStorage.getItem(PREFIX + 'park-a'), null);
    assert.ok(D.listMountainDrafts().every(p => p.parkId !== 'park-a'), '删除后列表不再含 park-a');
  } finally { if (oldStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = oldStorage; }
});

test('② saveMountainDraft 落盘补 parkUpdatedAt；遗留 unbound 语义不变', () => {
  const D = require('../terrain/terrain-core.js');
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = makeStorage();
  try {
    const draft = D.createMountainDraft();
    draft.revision = 1;
    draft.parkName = '新建园区';
    const saved = D.saveMountainDraft('park-new', draft, 0);
    assert.equal(saved.ok, true, '独立园区草稿可落盘');
    const raw = JSON.parse(globalThis.localStorage.getItem(PREFIX + 'park-new'));
    assert.equal(raw.parkName, '新建园区', 'parkName 直接过契约（深拷贝不裁字段）');
    assert.ok(typeof raw.parkUpdatedAt === 'string' && !isNaN(Date.parse(raw.parkUpdatedAt)), '落盘补 parkUpdatedAt');
    /* null 与 'unbound' 同键：遗留保存路径行为不变 */
    const d2 = D.createMountainDraft(); d2.revision = 1;
    assert.equal(D.saveMountainDraft(null, d2, 0).ok, true);
    assert.ok(globalThis.localStorage.getItem(PREFIX + 'unbound'), 'null 落到遗留 unbound 键');
    assert.ok(JSON.parse(globalThis.localStorage.getItem(PREFIX + 'unbound')).parkUpdatedAt, 'unbound 也带 parkUpdatedAt');
  } finally { if (oldStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = oldStorage; }
});

test('③ terrain-ui 接线：init/保存/loadMountainPlan 走活动园区，stub 缺 API 时回退 null', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.match(ui, /function mountainActiveParkIdSafe\(\)/, '安全取活动园区 helper 在位');
  assert.match(ui, /D\.loadMountainDraft\(activeMountainPlotId \|\| mountainActiveParkIdSafe\(\)\)/, 'init 与 loadMountainPlan 走活动园区');
  assert.match(ui, /D\.saveMountainDraft\(mountainActiveParkIdSafe\(\), state\.mountain, before\.revision\)/, '独立保存路径写活动园区（不再硬编码 null）');
  assert.match(ui, /try \{ return typeof D\.getActiveParkId === 'function' \? D\.getActiveParkId\(\) : null; \}/, 'stub 缺新 API 时回退 null ⇒ unbound 兼容');
  assert.match(ui, /mountainParkBtnSync\(\);/, 'loadMountainPlan / initTerrainUI 同步园区按钮显隐');
  assert.match(ui, /btn\.style\.display = activeMountainPlotId \? 'none' : ''/, 'plot 绑定模式隐藏园区按钮');
});

test('④ 园区管理功能与弹窗：切换/新建/复制/改名/删除，纪律齐全', () => {
  const ui = read('terrain/terrain-ui.js');
  for (const fn of ['mountainSwitchPark', 'mountainCreatePark', 'mountainDuplicatePark', 'mountainParkDialog', 'mountainParkBtnSync', 'mountainGenParkId']) {
    assert.match(ui, new RegExp('function ' + fn + '\\('), fn + ' 在位');
  }
  assert.match(ui, /D\.setActiveParkId\(parkId\)/, '切换先落活动园区');
  assert.match(ui, /loadMountainPlan\(null, null\)/, '切换/新建/复制后整状态重置（复用 loadMountainPlan）');
  assert.match(ui, /src\.boundPlotId = null/, '复制副本不带地块绑定');
  assert.match(ui, /!p\.boundPlotId/, '弹窗列表过滤地块绑定草稿（归地块库管）');
  assert.match(ui, /p\.parkId === 'unbound' \? '' : '<button type="button" data-mp-act="remove"/, 'unbound 不提供删除按钮');
  assert.match(ui, /D\.removeMountainDraftPark\(id\)/, '删除走 core API（core 里 unbound 二次保护）');
  assert.match(ui, /draft\.revision = 1/, '新园区草稿以修订 1 落盘');
  assert.match(ui, /parkBtn\.addEventListener\('click', mountainParkDialog\)/, 'bind 里挂园区按钮点击');
  assert.match(ui, /activeMountainPlotId\) return/, 'plot 绑定模式直接拒绝打开弹窗');
});

test('⑤ 入口与版本：层级条 🏞园区按钮 + sw 抬号 v1214', () => {
  /* [v1332-terrain-merge] 断言宿主移交 index.html（设置入口在主页共享 fn-nav，园区按钮在山地区块） */
  const html = read('index.html');
  assert.match(html, /id="mtnParkBtn"/, '层级条园区按钮在位');
  assert.match(html, /id="mtnParkBtn"[^>]*>园区<\/button>/, '园区文字按钮在位');
  assert.ok(html.indexOf('id="fnSettings"') < html.indexOf('id="mtnParkBtn"'), '设置入口已移到顶部导航栏（园区按钮之前）');
  const css = read('terrain/terrain.css');
  assert.ok(css.includes('.mp-mask') && css.includes('.mp-panel') && css.includes('.mp-row'), '园区弹窗样式在位');
  const sw = read('sw.js');
  assert.ok(sw.includes('v1214-mtn-parks'), 'sw VERSION 抬号 v1214-mtn-parks');
});
