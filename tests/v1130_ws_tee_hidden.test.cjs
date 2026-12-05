#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1130_ws_tee_hidden.test.cjs — v1130 工作区克隆底图隐藏三通/弯头方块 结构回归锁
   ------------------------------------------------------------
   用户反馈：「箭头指向的位置显示不对，应该是阀门，怎么是小方块呢，是两个内容
   混在一起来，是两个图层，还是就一个图层，内容不对？…主管跟支管连接的位置是
   阀门才对」。
   根源：统一工作区 = 二级画布（阀门，下层）+ 三级 SVG 克隆叠层（上层）；
   M13 克隆时只透明化了 data-tlvalve 组（阀门+连接管），三通/弯头方块
   （data-junction-tee / data-junction-elbow-mark）留在叠层里 —— 方块与
   画布阀门重叠时压住阀门。
   修复：克隆底图时方块一并 opacity=0，工作区由画布阀门唯一标识主管×支管连接；
   三级简图（图纸输出）不受影响（那里顺序本就方块先、阀门后，v1127 已锁）。
   版本串断言自 v1126 起停写（并发山地会话共用工作区版本串），本文件只锁结构。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const ws = read('tl-workspace/tl-workspace.js');
const i09 = read('mod/inline-09.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1130_ws_tee_hidden]');

ok('克隆底图：三通/弯头方块与阀门组一并透明化', () => {
  assert.ok(ws.includes("clone.querySelectorAll('[data-junction-tee],[data-junction-elbow-mark]')"), '方块透明化缺失');
  const seg = ws.slice(ws.indexOf("var m13Valves = clone.querySelectorAll('[data-tlvalve=\"1\"]');"), ws.indexOf("var m13Tees") + 300);
  assert.ok(seg.includes("setAttribute('opacity', '0')"), '透明化赋值缺失');
  /* 方块透明化必须紧跟阀门透明化（同一段克隆逻辑内） */
  const vIdx = ws.indexOf("var m13Valves");
  const tIdx = ws.indexOf("var m13Tees");
  assert.ok(vIdx >= 0 && tIdx > vIdx && tIdx - vIdx < 900, '方块透明化未紧跟阀门透明化');
});

ok('简图纸图输出的方块保留（inline-09 绘制不动，叠层隐藏只在克隆侧）', () => {
  assert.ok(i09.includes('data-junction-tee'), '简图方块标记丢失');
  assert.ok(i09.includes("parts.push('<rect data-junction-tee x="), '简图方块绘制丢失');
});

ok('阀门仍由二级画布唯一显示（M13 单一可见层口径不变）', () => {
  assert.ok(ws.includes("clone.querySelectorAll('[data-tlvalve=\"1\"]')"), 'M13 阀门透明化丢失');
  const pe = read('mod/plot-editor.js');
  assert.ok(pe.includes('window.ryValveCanvas(ppCtx,vp.x,vp.y)'), '二级画布阀门绘制丢失');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
