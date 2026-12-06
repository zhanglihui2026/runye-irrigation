#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1139_publish_manual_main.test.cjs — v1139 手绘主管发布到在线地图 回归锁
   ------------------------------------------------------------
   用户反馈（v1138 线上实测）：点「生成施工图」弹「在线地图管线、阀门或
   节点寻路快照不完整/不同步」。用户目标：把手绘主管跟节点一起传给在线
   地图，地图手绘总管后连成水路闭环。
   根因两处（都在 inline-09 发布事务）：
   ① 阀门 mi 兜底 mi=i 是「每分区一根主管」时代的巧合口径——主管手绘化后
     阀门不再自带 mi（分区生成 out.main=[]），只剩一条手绘主管时 i≥1 全部
     越界，寻路快照校验（mi<expectedMainCount）必拒。
     → 显式合法 mi 直用；否则按锚点/阀位就近归属当前主管。
   ② 节点所属管线已不存在（旧自动主管时代遗留节点）发布时硬抛
     「施工节点所属管线不存在」阻断整次发布 → 改跳过并提示（与配件
     「宽容失败」同口径），route.nodes 与 publishedNodes.items 用同一份
     过滤清单，快照天然一致。
   版本串断言自 v1126 起停写。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const i09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1139_publish_manual_main]');

ok('阀门 mi 兜底改为就近归属当前主管（不再用阀门序号 i）', () => {
  assert.ok(i09.includes('[v1139] 阀门归属主管'), '修复注释缺失');
  const seg = i09.slice(i09.indexOf('[v1139] 阀门归属主管'), i09.indexOf('[v1139] 阀门归属主管') + 1500);
  assert.ok(seg.includes('Number.isInteger(__vMi)&&__vMi>=0&&__vMi<routeMainWorld.length'), '显式合法 mi 未直用');
  assert.ok(seg.includes("ref=(v.ax!=null&&v.ay!=null)?{x:v.ax,y:v.ay}:v"), '就近归属未优先锚点');
  /* [v1140 口径移交] push 行带 zi:i（分区号），mi 只表示接哪根主管 */
  assert.ok(seg.includes('routeGeometry.valves.push({ll:ll,anchorLL:anchor,mi:__vMiOut,zi:i,tier:\'zone\'})'), 'route 阀门未写归属 mi');
  assert.ok(!seg.includes('mi:Number.isFinite(Number(v.mi))?Number(v.mi):i'), '旧阀门序号兜底残留');
});

ok('悬挂节点跳过不阻断发布（与配件宽容失败同口径）', () => {
  const seg = i09.slice(i09.indexOf('var __skippedNodes=[]'), i09.indexOf('var __skippedNodes=[]') + 1600);
  assert.ok(seg.includes('__skippedNodes.push(String(node.id||\'?\'))'), '悬挂节点未收集跳过');
  assert.ok(!seg.includes("throw new Error('施工节点所属管线不存在"), '硬抛残留（仍会阻断整次发布）');
  assert.ok(i09.includes('节点所属管线已不存在，未随本次发布'), '跳过提示缺失');
});

ok('route.nodes 与 publishedNodes.items 用同一份清单（快照一致性）', () => {
  const seg = i09.slice(i09.indexOf('var publishedNodes=[];'), i09.indexOf('pendingMapNetwork.publishedNodes=') + 100);
  assert.ok(seg.includes('publishedNodes.push(frozen);routeGeometry.nodes.push'), '两份清单不同源（校验必失配）');
});

console.log(passed + '/3 passed');
