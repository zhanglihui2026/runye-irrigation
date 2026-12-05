#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1127_valve_topmost.test.cjs — v1127 阀门符号永远在最上层 结构回归锁
   ------------------------------------------------------------
   用户要求：「调整一下图层，让阀门图标始终位于最上层，把主管上的小方块遮住」。
   ① mod/inline-29.js grRenderFittings（块级管路图）：绘制顺序由
     斜管→阀门→三通方块（v671 方块最后画，压住落在主管上的阀门）
     改为 斜管→三通方块→阀门（阀门最后画，盖住方块；方块白框仍在线之上）；
   ② mod/inline-09.js 三级简图 SVG 本就方块先、阀门后（valve 在 square 之后 push），
     一并锁住防回退。
   版本串断言自 v1126 起停写（并发山地会话共用工作区版本串），本文件只锁结构。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const i29 = read('mod/inline-29.js');
const i09 = read('mod/inline-09.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1127_valve_topmost]');

ok('inline-29 grRenderFittings：方块先画、阀门后画（阀门在最上层）', () => {
  const fnBody = i29.slice(i29.indexOf('function grRenderFittings'), i29.indexOf('function grPick'));
  const sq = fnBody.indexOf("ctx.fillRect(a.x - 4.5, a.y - 4.5, 9, 9)");
  const vl = fnBody.indexOf('window.ryValveCanvas');
  assert.ok(sq >= 0, '三通方块绘制缺失');
  assert.ok(vl >= 0, '阀门绘制缺失');
  assert.ok(sq < vl, '层序不对：方块必须在阀门之前绘制（阀门最后画=最上层）');
});

ok('inline-29 注释同步（层序说明不再是「方块最后画」）', () => {
  assert.ok(!i29.includes('阀门→三通方块（方块最后画，白框不被线压）'), '旧层序注释残留');
  assert.ok(i29.includes('三通方块→阀门'), '新层序注释缺失');
});

ok('inline-09 三级简图 SVG：阀门在方块之后 push（已是最上层，锁防回退）', () => {
  const blk = i09.slice(i09.indexOf('valves.forEach(function(v,idx){'), i09.indexOf('// ===== 地块组结束'));
  const tee = blk.indexOf('data-junction-tee');
  const valve = blk.indexOf("window.ryValveSVG(vp.x, vp.y)");
  assert.ok(tee >= 0 && valve >= 0, '方块或阀门绘制缺失');
  assert.ok(tee < valve, '三级简图层序回退：阀门必须在方块之后');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
