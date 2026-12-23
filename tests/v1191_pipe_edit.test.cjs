/* [v1191 C 管段端点拖拽] UI 接线测试（本地跑，不入库） */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'terrain/terrain-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain/terrain.css'), 'utf8');
const draft = fs.readFileSync(path.join(ROOT, 'terrain/mountain-network-draft.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

test('① 工具轨按钮存在且带说明 title', () => {
  assert.match(html, /id="mtnPipeEditMode"[^>]*title="拖拽管段端点/);
});

test('② 模式注册：pipe-edit 模式切换与按钮 on 状态', () => {
  assert.match(ui, /mtnPipeEditMode'\)\.addEventListener/);
  assert.match(ui, /mountainMode === 'pipe-edit' \? 'select' : 'pipe-edit'/);
  assert.match(ui, /id === 'mtnPipeEditMode' && mountainMode === 'pipe-edit'/);
  ['mtnRoadMode','mtnSplitMode','mtnMergeMode','mtnBranchMode','mtnMainMode','mtnTrunkMode','mtnDeletePipeMode','mtnInletMode','mtnSourceMode','mtnElevationMode'].forEach((id) => {
    assert.ok(ui.includes("'" + id + "',"), '模式清单含该按钮：' + id);
  });
  assert.ok(ui.includes("'mtnElevationMode','mtnPipeEditMode'"), '模式清单尾部追加 mtnPipeEditMode');
});

test('③ moveNode 导出并接线 finish 函数', () => {
  assert.match(draft, /moveNode: moveNode/);
  assert.match(ui, /MountainN\.moveNode\(state\.mountain, drag\.nodeId, dropPoint/);
  assert.match(ui, /function mountainFinishPipeNodeDrag/);
});

test('④ 拖拽状态机：pointerdown/move/up/Escape/取消 全链路', () => {
  assert.match(ui, /mountainPipeNodeDrag = \{ nodeId: dragNodeId, origin: dragNode\.point\.slice\(\), point: dragNode\.point\.slice\(\), snap: null \}/);
  assert.match(ui, /mountainPipeNodeDrag\.point = local;/);
  assert.match(ui, /if \(mountainPipeNodeDrag\) mountainFinishPipeNodeDrag\(\);/);
  assert.match(ui, /mountainCut \|\| mountainRoad \|\| mountainPipe \|\| mountainVertexDrag \|\| mountainPipeNodeDrag/); // Escape
  assert.match(ui, /mountainMidInsert = null; mountainPipeNodeDrag = null; mountainDrawingPointerId = null;/); // 取消重置
  assert.match(ui, /excludeNode: mountainPipeNodeDrag\.nodeId, excludeSegmentIds: dragExSegs/); // 吸附排除
});

test('⑤ 渲染：pipe-edit 模式节点手柄 + 磁吸圈 + 管段端点跟手预览', () => {
  assert.match(ui, /data-mtn-node="' \+ esc\(node\.id\)/);
  assert.match(ui, /t-mountain-node-handle/);
  assert.match(ui, /mountainPipeNodeDrag\.snap \? \[mountainPipeNodeDrag\.snap\.x, mountainPipeNodeDrag\.snap\.y\] : mountainPipeNodeDrag\.point/);
  assert.match(css, /\.t-mountain-node-handle\{[^}]*cursor:grab/);
});

test('⑥ 接驳段拒拆与设备冲突的用户提示', () => {
  assert.match(ui, /分区接驳段不可拆分（接入位置无法安全重指），请先删除该分区接驳再调整/);
  assert.match(ui, /两个节点都有设备（阀门\/水源），不能合并/);
  assert.match(ui, /'端点已并入既有节点' : moved\.action === 'split' \? '端点已 T 接拆分管段' : '管路端点已调整'/);
});

test('⑦ 版本串一致性：引用页 ?v= 均为内容哈希（[H09] 不再绑定 sw VERSION）', () => {
  /* [v1332-terrain-merge] 引用宿主移交主页 index.html */
  const { auditPageRefs } = require('./_verhash_lib.cjs');
  const bad = auditPageRefs('index.html', html).filter((r) => r.got !== r.want);
  assert.deepEqual(bad, [], 'index.html 存在与内容哈希不符的引用：' +
    bad.map((r) => r.rel + ' got=' + r.got + ' want=' + r.want).join('; '));
});
