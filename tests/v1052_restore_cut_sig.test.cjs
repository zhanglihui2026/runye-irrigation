#!/usr/bin/env node
'use strict';
/* tests/v1052_restore_cut_sig.test.cjs —— 恢复链分区切割签名校验锁（数据唯一性）
 *
 * 用户实测（2026-11-13）：滴灌带纵向敷设、主管/支管竖直与滴灌带平行、方向报告还是
 * 旧布局的「30 个分区带长超单边铺设长度」、支管总米数对不上当前分区——
 * 画布上滴灌带/分区标签是实时几何，管线却是 v355 恢复链盖回来的旧分区布局存档。
 * 根因：v355 恢复签名只锚边界多边形，改了分区参数（分区数/角度/切割线/末排并入）
 * 边界没变 ⇒ 旧管线照样恢复。
 *
 * 用户拍板（v1051「数据唯一性」延续）：管线必须与当前分区切割同代；不同代宁可清空
 * 让用户点「生成施工图」，也不许异代数据同图。
 * 锁四件事：
 *   ① 管线生成时必须记录分区切割签名（两条成功路径 + ppGenerate 的 v355 记签）；
 *   ② 快照必须带 ppGenCutSig，恢复链必须做异代校验并清空过期管线；
 *   ③ 画布必须对过时管线常驻警示（右上，避开 v251 左上像素禁区）；
 *   ④ 生成时签名必须挂在 ppCurrentCutSignature 单一出口（含角度与末排并入）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod', 'plot-editor.js'), 'utf8');
const i12 = fs.readFileSync(path.join(ROOT, 'mod', 'inline-12.js'), 'utf8');

test('① 管线生成成功必须记录分区切割签名（两条成功路径 + window 层同步）', () => {
  const auto = pe.slice(pe.indexOf('function ppAutoGeneratePipes()'), pe.indexOf('function ppRepartitionDesign'));
  const hits = auto.match(/ppState\.__ppGenCutSig=ppCurrentCutSignature\(\);/g) || [];
  assert.ok(hits.length >= 2, 'ppAutoGeneratePipes 的整组与单块两条成功路径都必须写 __ppGenCutSig（实际 ' + hits.length + ' 处）');
  assert.match(auto, /window\.__ryPpGenCutSig=ppState\.__ppGenCutSig\|\|null/,
    '成功路径必须同步 window 层签名（v355 恢复链消费；v1054 起记签在生成处而非按钮处）');
});

test('② 恢复链必须校验切割签名：异代清空管线，快照必须带 ppGenCutSig', () => {
  const save = i12.slice(i12.indexOf('ppGenSig:'), i12.indexOf('ppGenSig:') + 600);
  assert.match(save, /ppGenCutSig:\(!_groupActive&&window\.__ryPpGenCutSig\)\?window\.__ryPpGenCutSig:null/,
    'runyeSaveProject 快照必须带 ppGenCutSig');
  const restore = i12.slice(i12.indexOf('function ryPpGenRestoreProject()'), i12.indexOf('function ryPpGenRestoreProject()') + 4200);
  assert.match(restore, /snap\.ppGenCutSig\s*&&\s*snap\.ppGenCutSig!==_curSig/,
    '恢复链必须比较快照切割签名与现算签名');
  assert.match(restore, /_staleState=window\.ppGetState\(\)/, '异代清理必须通过编辑器公开状态读取接口');
  assert.match(restore, /_staleState\.mainPipes=\[\]/, '异代时必须清空旧主管');
  assert.match(restore, /_staleState\.couplerNodes=\[\]/, '异代时必须清空接驳节点');
  assert.match(restore, /window\.ppSetState\(_staleState\)/, '清理必须写回编辑器状态');
  assert.match(restore, /分区参数已变化，旧管线已清空/, '异代清空必须 toast 让用户看见并指引重新生成');
  assert.match(i12, /window\.__ryPpGenCutSig=null/, '切地块时切割签名必须随边界签名一起清');
});

test('③ 过时管线警示必须常驻（v1118 起由 #ppStatusPanel 面板承载，画布绘制退役）', () => {
  /* [v1118 口径移交] 用户拍板警示+回执合并进一个可关闭 DOM 面板；画布丸壳绘制退役。
     本测试改为锁：ppRender 尾部刷新面板 + 面板 refresh 内仍做签名比对与 v1052 文案。 */
  const render = pe.slice(pe.indexOf('function ppRender()'), pe.indexOf('var ppRenderBase=ppRender'));
  assert.match(render, /window\.ppStatusPanel\) window\.ppStatusPanel\.refresh\(\)/, 'ppRender 尾部必须刷新状态面板');
  assert.match(pe, /管线为旧分区布局生成，与当前分区不一致/, '过时警示文案必须在场（面板 warn 行）');
  const panel = pe.slice(pe.indexOf('window.ppStatusPanel={'), pe.indexOf('bump:function'));
  assert.match(panel, /ppState\.__ppGenCutSig/, '面板警示判定必须读生成时签名');
  assert.match(panel, /ppCurrentCutSignature\(\)/, '面板警示判定必须与现算签名比对');
  assert.ok(panel.indexOf("getElementById('ppCanvas')") > -1, '面板仍锚定画布区域显示');
});

test('④ 分区切割签名单一出口：含角度与末排并入，挂 window 供恢复链调用', () => {
  assert.match(pe, /window\.ppCurrentCutSignature=ppCurrentCutSignature/, '必须挂 window');
  const sig = pe.slice(pe.indexOf('function ppCurrentCutSignature()'), pe.indexOf('function ppGetZoneCutSignature'));
  assert.match(sig, /ppGetZoneCutSignature\(b,ppGetZoneLayout\(b,n\)\)/, '签名必须走 ppGetZoneCutSignature 单一口径');
  const inner = pe.slice(pe.indexOf('function ppGetZoneCutSignature('), pe.indexOf('function ppGetZoneCuts('));
  assert.match(inner, /\|a'\+ppZoneAngle\(\)\.toFixed\(3\)/, '签名必须含分区角度');
  assert.match(inner, /ppZoneMergeLastOn\(\)/, '签名必须含末排并入开关');
  assert.match(pe, /genCutSig:ppState\.__ppGenCutSig\|\|null/, 'ppGetState 必须导出 genCutSig');
  assert.match(pe, /ppState\.__ppGenCutSig=\(typeof saved\.genCutSig==='string'&&saved\.genCutSig\)\?saved\.genCutSig:null/,
    'ppSetState 必须回填 genCutSig（旧存档自然回退 null）');
});
