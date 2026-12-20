#!/usr/bin/env node
/* v1172 二次切“留下来的区”修复：
 * v1171 把「点目标分区」同时当第 1 个折线顶点；用户点留下来的区选目标后，从外侧起笔
 * 会先回到区内再穿出，形成折返尖刺 ⇒ splitCommit 报 invalid-split-line/self-intersect。
 * 修复＝折线模式第 1 下点分区只选目标不落点，后续落点固定切该目标。
 * 断言 = UI 事务契约 + 几何根因锁（单调线成功、折返线失败）+ 语法门。 */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const R = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('ok - ' + name); }
  else { fail++; console.log('FAIL - ' + name); }
}
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');
const G = require(path.join(R, 'terrain/mountain-zone-geometry.js'));

/* ── 1. 目标选择事务 ───────────────────────────────────────────────── */
t('新增 mountainSplitTargetPicked 状态（点目标与落点分离）',
  /var mountainSplitTargetPicked = false;/.test(ui));

t('入口提示讲清「先点目标，这一下不落点」',
  ui.includes('① 先点击要切分的分区') && ui.includes('只选目标、不落点'));

t('目标选择分支在落点分支之前，且选中后立即 return（不产生 mountainCut）',
  (function () {
    var pick = ui.indexOf("if (!mountainCut && !mountainSplitTargetPicked) {");
    var make = ui.indexOf('mountainCut = { zoneId: id, points: []', pick);
    var ret = ui.indexOf(' mountainSplitTargetPicked = true;', pick);
    var stop = ui.indexOf('e.preventDefault(); e.stopPropagation(); return;', ret);
    return pick >= 0 && ret > pick && make > ret && stop > ret && stop < make;
  })());

t('起笔目标取已选分区，不随落点跳到相邻分区',
  /var id = state\.mountain\.selectedZoneId;\s*var zone = state\.mountain\.zones\.find/.test(ui));

t('目标选中后状态栏点名目标，便于确认切的是哪一块',
  ui.includes("mountainStatus('已选「' + (pickZone.name || pickId) + '」；现在逐点画线"));

t('取消/提交/撤完/重建都清理目标选择事务',
  (function () {
    var cancel = ui.indexOf('function mountainCancelDrawing(message) {');
    var finish = ui.indexOf('function mountainFinishCut(confirmPreview) {');
    /* [v1175] polygon 撤点链路取消，撤空文案只剩折线一条 */
    var key = ui.indexOf('已撤完全部点，折线分区取消');
    return /mountainSplitTargetPicked = false;[\s\S]{0,160}if \(!mountainCut/.test(ui.slice(cancel)) &&
      /mountainSplitTargetPicked = false;/.test(ui.slice(finish, ui.indexOf('/* [v1175]', finish))) &&
      /mountainSplitTargetPicked = false;/.test(ui.slice(key - 200, key + 100)) &&
      (ui.match(/mountainSplitTargetPicked = false;/g) || []).length >= 6;
  })());

/* ── 2. 几何根因锁：留下来的区本身可切，折返线才是假故障 ─────────── */
const base = { outer: [[0, 0], [120, 0], [120, 100], [0, 100]], holes: [] };
const first = G.splitCommit(base, [[-10, 50], [40, 50], [80, 50], [130, 50]]);
const lower = first.ok && first.pieces.find(function (pc) {
  return pc.outer.some(function (p) { return p[1] > 60; });
});
const upper = first.ok && first.pieces.find(function (pc) { return pc !== lower; });

t('第一刀产生 2 块且面积守恒（构造真实“留下来的区”）',
  first.ok && first.pieces.length === 2 &&
  Math.abs(first.metrics.areaDeltaM2) <= first.metrics.toleranceM2 && !!lower && !!upper);

t('★ 留下来的区（带共享边中间点）可被单调折线正常二次切分',
  (function () {
    if (!upper) return false;
    const res = G.splitCommit(upper, [[-3.363, 25], [42, 25], [84, 25], [123.363, 25]]);
    return res.ok && res.pieces.length === 2 &&
      Math.abs(res.metrics.areaDeltaM2) <= res.metrics.toleranceM2;
  })());

t('★ 把“先点目标”当成第 1 个顶点会折返，真因是 self-intersect',
  (function () {
    if (!upper) return false;
    const res = G.splitCommit(upper, [[60, 25], [-3.363, 25], [42, 25], [84, 25], [123.363, 25]]);
    return !res.ok && res.errors.some(function (e) {
      return e.code === 'invalid-split-line' && e.detail && e.detail.reason === 'self-intersect';
    });
  })());

t('目标锁定后首点落在相邻分区不影响几何（同一单调线仍成功）',
  (function () {
    if (!lower || !upper) return false;
    const res = G.splitCommit(upper, [[60, 25], [-3.363, 25], [42, 25], [123.363, 25]].slice(1));
    return res.ok && res.pieces.length === 2;
  })());

/* ── 3. 语法门 ─────────────────────────────────────────────────────── */
['terrain/terrain-ui.js', 'terrain/mountain-zone-geometry.js'].forEach(function (f) {
  let ok = true;
  try { execFileSync(process.execPath, ['--check', path.join(R, f)], { stdio: 'pipe' }); }
  catch (e) { ok = false; }
  t(f + ' 语法检查通过', ok);
});

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
