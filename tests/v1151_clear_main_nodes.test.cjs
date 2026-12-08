#!/usr/bin/env node
/* v1151-clear-main-nodes：清空主管时同步清除挂管节点/配件（用户要求
   「点击清空主管按钮之后，主管上的节点也应同步清除」）。
   两套体系：① RyTlNodes（三级节点，含 v1131 自动阀门节点）pid=main-N → removeNode
   （级联删 links）；② AE.fits（图面配件）pid=main-N → removeFitting。
   清空后走 ppRefreshTLAfterCuts 完整刷新（避免克隆底图仍画旧主管/节点层残留），
   回执带上节点/配件条数。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const pe = fs.readFileSync(path.join(ROOT, 'mod/plot-editor.js'), 'utf8');

test('① ppClearMainAttachedNodes：两套体系按 pid=main-* 清理', () => {
  assert.ok(pe.includes('[v1151 用户要求「点击清空主管按钮之后，主管上的节点也应同步清除」]'),
    '注释锚点缺失');
  const i = pe.indexOf('function ppClearMainAttachedNodes');
  assert.ok(i > 0, '函数未定义');
  const body = pe.slice(i, i + 1600);
  assert.ok(/RyTlNodes/.test(body) && /removeNode/.test(body), '未清三级节点（RyTlNodes.removeNode）');
  assert.ok(/RyTlAutoEdits/.test(body) && /removeFitting/.test(body), '未清图面配件（AE.removeFitting）');
  assert.ok(/\^main-\\d\+\$/.test(body), 'pid 过滤正则缺失');
  /* 两处都必须按 pid 判定（front/branch 不能误伤） */
  assert.equal((body.match(/\^main-\\d\+\$/g) || []).length, 2, '节点/配件两处都要按 main-* 过滤');
});

test('② ppClearManualMainsAll 内接入清理并记录条数', () => {
  const i = pe.indexOf('function ppClearManualMainsAll');
  const body = pe.slice(i, i + 1200);
  assert.ok(/ppClearMainAttachedNodes\(\)/.test(body), '清空链未调用节点清理');
  assert.ok(/window\.__ppClearedMainNodes=\{nodes:pr\.nodes,fits:pr\.fits\}/.test(body),
    '节点/配件条数未记录供回执');
});

test('③ ppClearAllMainsNow：完整刷新 + 回执带节点数', () => {
  const i = pe.indexOf('window.ppClearAllMainsNow=function');
  const body = pe.slice(i, i + 1200);
  assert.ok(/ppRefreshTLAfterCuts\(\)/.test(body), '未走三级完整刷新（克隆底图会残留旧主管）');
  assert.ok(/挂管节点 '\+clr\.nodes\+' 个、配件 '\+clr\.fits/.test(body), '回执未带节点/配件条数');
  assert.ok(/__ppClearedMainNodes=null/.test(body), '回执读取后未复位（下次清空会带旧数）');
});

test('④ 行为模拟：main 节点/配件全清、分支/总管不动', () => {
  const RE = /^main-\d+$/;
  const nodes = [{ id: 'N-01', pid: 'main-0' }, { id: 'N-02', pid: 'main-1' },
    { id: 'N-03', pid: 'branch-0' }, { id: 'N-04', pid: 'front' }];
  const delN = nodes.filter(nd => RE.test(String((nd && nd.pid) || ''))).map(x => x.id);
  assert.deepEqual(delN, ['N-01', 'N-02'], '只清主管节点');
  const fits = [{ id: 'A-F01', pid: 'main-0' }, { id: 'A-F02', pid: 'branch-2' }, { id: 'A-F03', pid: 'main-3' }];
  const delF = fits.filter(f => RE.test(String((f && f.pid) || ''))).map(x => x.id);
  assert.deepEqual(delF, ['A-F01', 'A-F03'], '只清主管配件');
  /* 级联语义：removeNode 删节点同时删关联连线（tl-nodes 内建） */
  const tn = fs.readFileSync(path.join(ROOT, 'tl-workspace/tl-nodes.js'), 'utf8');
  assert.ok(/links = links\.filter\(function \(lk\) \{ return lk\.a !== id && lk\.b !== id; \}\)/.test(tn),
    'removeNode 的级联删连线契约被改动');
});
