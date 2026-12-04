#!/usr/bin/env node
'use strict';
/* ============================================================
   tests/v1114_main_dir_rotate.test.cjs — v1114 主管转向 90° 回归锁
   ------------------------------------------------------------
   用户要求：「现在主管是沿着支管上下平行布置，增加一个功能就是主管的方向可以
   调整的，旋转九十度。注意逻辑，还是先确认滴灌带 再确认支管 然后再确认主管」。
   实现：ppState.mainDirRot 开关（默认 false=∥支管）。几何推导次序固定：
   tapeAxisOf 定滴灌带 → 支管 ⊥ 带（克隆主管链路保留为默认）→ 主管按开关决定
   ∥支管（同线）或旋转 90°（⊥支管∥带，走行/列统一中心线）。
   本文件锁：状态字段、六条持久化通道、几何两处旋转分支、签名代际、
   UI 按钮与绑定、回执文案带方向、版本串 v1114。
   ============================================================ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const i12 = read('mod/inline-12.js');
const html = read('index.html');
const sw = read('sw.js');

let passed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
}

console.log('[v1114_main_dir_rotate]');

/* ---------- ① 状态字段与默认值 ---------- */
ok('ppState 初值含 mainDirRot:false（默认主管∥支管，老地块零迁移）', () => {
  assert.ok(/mainDirRot:false,/.test(pe), 'ppState 初值缺 mainDirRot');
});

/* ---------- ② 六条持久化通道 ---------- */
ok('组槽 PP_SLOT_KEYS 与 ppBlankSlot 均带 mainDirRot', () => {
  assert.ok(pe.includes("'zoneRotated','zoneAngleDeg','zoneAuto','couplerNodes','mainDirRot'];"), 'PP_SLOT_KEYS 未加');
  assert.ok(pe.includes('couplerNodes:[],mainDirRot:false'), 'ppBlankSlot 未加');
});
ok('撤销链 ppCloneState / ppRestoreState 带 mainDirRot', () => {
  assert.ok(pe.includes('mainDirRot:!!ppState.mainDirRot,   /* [v1114] undo 快照带主管转向 */'), 'ppCloneState 未加');
  assert.ok(pe.includes('ppState.mainDirRot=!!snap.mainDirRot;'), 'ppRestoreState 未加');
});
ok('工程存档 ppGetState / ppSetState 带 mainDirRot', () => {
  assert.ok(pe.includes('mainDirRot:!!ppState.mainDirRot,   /* [v1114] 主管转向随存档走 */'), 'ppGetState 未加');
  assert.ok(pe.includes('ppState.mainDirRot=!!saved.mainDirRot;'), 'ppSetState 未加');
});
ok('L2 按块留档 archivePlotDesign / ppInheritSlot / canonical 侧车带 mainDirRot', () => {
  assert.ok(i12.includes('mainDirRot:!!pp.mainDirRot,   /* [v1114] 主管转向随块档案留档（旧档案无字段 ⇒ false） */'), 'archivePlotDesign 未加');
  assert.ok(pe.includes('slot.mainDirRot=!!d.mainDirRot;'), 'ppInheritSlot 未加');
  assert.ok(pe.includes('projected.snapshot.pipePlan.mainDirRot=!!d.design.mainDirRot;'), 'canonical 侧车未加');
});

/* ---------- ③ 几何：先带 → 再支管 → 最后主管 ---------- */
ok('推导次序注释与默认克隆链路保留（mainDirRot=false 时主干线=支管克隆口径不变）', () => {
  assert.ok(pe.includes('mainDirRot=false（默认）：主管与支管同线（主干线=支管克隆口径不变）'), '推导次序注释缺失');
  assert.ok(/if \(ppState\.mainDirRot\) \{[\s\S]*?\} else \{\n\s*for \(var bm = branchStart; bm < out\.branch\.length; bm\+\+\) \{/.test(pe),
    '竖支管分支的默认克隆链路被破坏');
});
ok('旋转分支①：支管竖直时主管走本行统一线 rowLineY（横向，跨分区连成一条）', () => {
  assert.ok(/var mainYv = \(rowLineY\[zr\] != null\) \? rowLineY\[zr\] : centerY;/.test(pe), '竖支管分支缺 rowLineY 主管线');
  assert.ok(/pushSeg\(out\.main, \{ x: zx, y: mainYv \}, \{ x: zx \+ zoneW, y: mainYv \}\);/.test(pe), '横向主管段缺失');
  assert.ok(/if \(hMainLenV < zoneW \* 0\.5\) \{[\s\S]*?pushSeg\(out\.main, \{ x: zx, y: centerY \}, \{ x: zx \+ zoneW, y: centerY \}\);/.test(pe),
    '横向主管过短回退缺失');
});
ok('旋转分支②：支管横向时主管走本列统一线 colLineX（纵向）', () => {
  assert.ok(/var mainXh = \(colLineX\[zc\] != null\) \? colLineX\[zc\] : centerX;/.test(pe), '横支管分支缺 colLineX 主管线');
  assert.ok(/pushSeg\(out\.main, \{ x: mainXh, y: zy \}, \{ x: mainXh, y: zy \+ zoneH \}\);/.test(pe), '纵向主管段缺失');
});
ok('旋转只改主管：滴灌带/支管生成代码路径未动（tapeAxisOf→支管链路原样）', () => {
  assert.ok(pe.includes("forceDir = (_ryAx.tapeAxis === 'x') ? 'v' : 'h';"), 'tapeAxis 推导被改动');
  assert.ok(pe.includes("pushSeg(out.branch, { x: branchX, y: zy }, { x: branchX, y: zy + zoneH });"), '竖支管生成被改动');
  assert.ok(pe.includes("pushSeg(out.branch, { x: zx, y: branchY }, { x: zx + zoneW, y: branchY });"), '横支管生成被改动');
});

/* ---------- ④ 签名代际与切换路径 ---------- */
ok('切割签名追加 |mainRot=1 ⇒ 切换即触发自动重算与旧代警示', () => {
  assert.ok(pe.includes("+'|pipeEnds=zone-edge-v1|pipeFrame=rotated-zone-v2'+(ppState.mainDirRot?'|mainRot=1':'');"), '签名未含 mainRot');
});
ok('快捷条新按钮 #ppMainDirBtn 存在且绑定判空（v804 同款坑防护）', () => {
  assert.ok(html.includes('id="ppMainDirBtn"'), 'index.html 缺按钮');
  assert.ok(/var btn=document\.getElementById\('ppMainDirBtn'\);\n    if\(!btn\)return;/.test(pe), '绑定未判空');
  assert.ok(pe.includes("btn.textContent=rot?'主管⊥支管':'主管∥支管';"), '按钮文案未随状态切换');
  assert.ok(pe.includes('ppUpdatePipesNow();       /* 确定性重排 + 常驻回执，不推地图 */'), '切换未走确定重排路径');
});
ok('回执文案带主管方向（∥/⊥）——自动与手动两条路径', () => {
  assert.ok(pe.includes("（主管'+(ppState.mainDirRot?'⊥':'∥')+'支管）"), '回执未带方向');
});

/* ---------- ⑤ 版本串 ---------- */
ok('sw.js VERSION = v1114-main-dir-rotate，含沿革注释', () => {
  assert.ok(/const VERSION = 'v1114-main-dir-rotate';/.test(sw), 'sw.js VERSION 未抬到 v1114');
  assert.ok(sw.includes('[v1114-main-dir-rotate]'), 'sw.js 缺 v1114 沿革注释');
});
ok('index.html 26 处版本串抬到 1114 且无 1113 残留', () => {
  assert.strictEqual((html.match(/1114-main-dir-rotate/g) || []).length, 26,
    'index.html v1114 版本串应为 26 处');
  assert.ok(!html.includes('1113-plot-bubble-label'), 'index.html 仍有 v1113 残留');
});

console.log(passed + ' checks passed' + (process.exitCode ? '（有失败项）' : ''));
