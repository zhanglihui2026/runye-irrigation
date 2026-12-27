/* v1393 材料清单数量口径与左下角完全一致（2026-12-24 用户拍板）
   背景：用户反馈「材料清单的数量跟实际数量不匹配，主管跟支管应该引用大田规划
   左下角的数据，手绘总管长度应该引用手绘总管的实测数据」。
   三条口径决策（AskUserQuestion 拍板）：
   ① 与左下角完全一致：去 ×1.1 余量，表头「含约 10% 余量」删除；
   ② 主管材料量 = 图面有效几何（与 plotLen('main') 同源），不再优先 inversePath 设计值；
   ③ 手绘补充管线（RyTlEditPipes）两边都计入：BOM buckets 已含，左下角 plotLen 同步累加；
      总管 = tlMapTrunkLen() 手绘实测优先（与左栏「总管长度」同源），无手绘回退 frontLenUsed。
   红线：水力口径（inversePath / frontLenUsed / SAFETY_FACTOR 扬程）一律不动。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

require('../runye-material-audit.js');
const Ry = globalThis.RyMaterialAudit;
assert.ok(Ry && typeof Ry.buckets === 'function', 'RyMaterialAudit.buckets 必须可用');

const ROOT = path.join(__dirname, '..');
const sMat = fs.readFileSync(path.join(ROOT, 'runye-material-audit.js'), 'utf8');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const s27 = fs.readFileSync(path.join(ROOT, 'mod/inline-27.js'), 'utf8');

function mkR() {
  return { frontPipe: { od: 200 }, mainPipe: { od: 160 }, branchPipe: { od: 110 },
    inversePath: { zones: [{ zi: 0, main: 718 }] } };
}
function mkD(mainLen) {
  return { frontPipe: [{ x: 0, y: 0 }, { x: 0, y: 100 }],
    mainPipes: [[{ x: 0, y: 0 }, { x: mainLen, y: 0 }]],
    branchPipes: [[{ x: 0, y: 0 }, { x: 30, y: 0 }]] };
}
const noHidden = function () { return false; };
const noAE = null;

test('V① 主管图面优先：设计值 718 ≠ 图面 90.14 时取图面（复现用户 789.8 vs 5654.2 断点）', () => {
  const drawn = 90.13878188659973;
  const d = mkD(drawn); /* 图面 [{0,0},{90.14,5}] ≈ 90.14m */
  const b = Ry.buckets(d, mkR(), noAE, noHidden, 1, []);
  const total = (b.main || []).reduce((s, x) => s + x.len, 0);
  assert.ok(Math.abs(total - drawn) < 0.05, '主管桶 = 图面几何长 ' + drawn + '，实际 ' + total);
  assert.ok(total < 718, '不再取 inversePath 设计理论值');
});

test('V② fail-safe：图面无有效几何时回退 inversePath 设计值', () => {
  const d = mkD(100); d.mainPipes = [[{ x: 0, y: 0 }, { x: 0, y: 0 }]]; /* 图面退化：零长折线 */
  const b = Ry.buckets(d, mkR(), noAE, noHidden, 1, []);
  const total = (b.main || []).reduce((s, x) => s + x.len, 0);
  assert.equal(total, 718, '回退设计值 718');
});

test('V③ 手工管线计入 buckets（kind=main/branch），与左下角「两边都计入」拍板一致', () => {
  const b = Ry.buckets(mkD(100), mkR(), noAE, noHidden, 1,
    [{ kind: 'branch', od: null, pts: [{ x: 0, y: 0 }, { x: 9, y: 0 }] }]);
  const branchTotal = (b.branch || []).reduce((s, x) => s + x.len, 0);
  assert.equal(branchTotal, 39, '图面 30 + 手工 9 = 39');
});

test('V④ buckets 输出为净长：无 ×1.1 余量残留（量级护栏）', () => {
  const b = Ry.buckets(mkD(100), mkR(), noAE, noHidden, 1, []);
  const mainTotal = (b.main || []).reduce((s, x) => s + x.len, 0);
  assert.ok(Math.abs(mainTotal - 100) < 0.05, '主管桶 = 100 净长，实际 ' + mainTotal);
});

test('V⑤ inline-09 管材行/连接管/滴灌带 qty 全面去 ×1.1', () => {
  assert.ok(s09.includes('q=+v.len.toFixed(1)'), 'pipeMaterialRows 不再乘 1.1');
  assert.ok(!s09.includes('q=+(v.len*1.1)'), '旧 ×1.1 写法已移除');
  assert.ok(!s09.includes('var q = b.len * 1.1;'), '连接管（节点连线）不再乘 1.1');
  assert.ok(!s09.includes('matTapeLen * 1.1'), '滴灌带行不再乘 1.1');
});

test('V⑥ inline-09 表头与总管收口契约', () => {
  assert.ok(s09.includes('按图面实测长度计'), '表头副题改为实测口径');
  assert.ok(!s09.includes('含约 10% 余量'), '「含约 10% 余量」已删除');
  assert.ok(s09.includes("(typeof tlMapTrunkLen==='function')?tlMapTrunkLen():null"), '总管收口存在手绘实测优先');
  assert.ok(s09.includes('mapTrunkMat&&mapTrunkMat.ok&&mapTrunkMat.len>0'), '实测有效才覆盖，否则回退 frontLenUsed');
  assert.ok(s09.includes('SAFETY_FACTOR = 1.10'), '水力扬程安全系数不动');
});

test('V⑦ inline-27 plotLen 计入手绘补充管线（两边都计入）', () => {
  assert.ok(s27.includes('RyTlEditPipes.list'), 'plotLen 读取手工管线清单');
  assert.ok(s27.includes('mp2.kind === kind'), '按 kind 匹配累加');
  assert.ok(s27.includes('[v1393 用户拍板「手绘补充管线两边都计入」]'), '口径注释在源可证');
});

test('V⑧ 段级拆行守恒源契约在 v1393 口径下仍然成立', () => {
  assert.ok(sMat.includes('used<=len+0.05'), '守恒闸保留（len 现为图面口径）');
  assert.ok(sMat.includes('[v1393 用户拍板「材料清单与左下角完全一致」]'), 'mainCalcLen 口径注释在源可证');
});
