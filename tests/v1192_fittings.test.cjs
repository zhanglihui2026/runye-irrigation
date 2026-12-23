/* [v1192 G 管件库自动局部损失] 模块与接线测试（本地跑，不入库） */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const FT = require('../terrain/mountain-fittings.js');
const ROOT = path.join(__dirname, '..');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'terrain/terrain-ui.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

test('① 管件库：6 种管件 ζ 值在档', () => {
  const kinds = FT.LIBRARY.map((f) => f.kind);
  assert.deepEqual(kinds, ['elbow90', 'elbow45', 'tee-through', 'tee-branch', 'reducer', 'valve-gate']);
  const z90 = FT.byKind('elbow90');
  assert.equal(z90.label, '90°弯头');
  assert.equal(z90.zeta, 1.0);
});

test('② parseCounts：label/kind 皆可、中英分隔符、空串=清除', () => {
  const r1 = FT.parseCounts('90°弯头=3,三通分支=1,变径=1');
  assert.ok(r1.ok);
  assert.deepEqual(r1.fittings, [{ kind: 'elbow90', count: 3 }, { kind: 'tee-branch', count: 1 }, { kind: 'reducer', count: 1 }]);
  const r2 = FT.parseCounts('elbow90=2；tee-through=1');
  assert.ok(r2.ok);
  assert.deepEqual(r2.fittings, [{ kind: 'elbow90', count: 2 }, { kind: 'tee-through', count: 1 }]);
  const r3 = FT.parseCounts('');
  assert.ok(r3.ok && r3.fittings.length === 0);
  assert.ok(!FT.parseCounts('弯头=3').ok, '未知管件拒收');
  assert.ok(!FT.parseCounts('90°弯头=x').ok, '非数字数量拒收');
  assert.ok(!FT.parseCounts('90°弯头=1.5').ok, '小数数量拒收');
  assert.ok(!FT.parseCounts('90°弯头').ok, '缺 = 拒收');
  assert.ok(!FT.parseCounts('90°弯头=1,90°弯头=2').ok, '重复项拒收');
});

test('③ localLossM：Σζ·v²/2g 数值正确', () => {
  const r = FT.localLossM([{ kind: 'elbow90', count: 3 }, { kind: 'tee-branch', count: 1 }], 1.5);
  assert.ok(r.ok);
  const zetaSum = 3 * 1.0 + 1 * 1.5;
  assert.ok(Math.abs(r.zetaSum - zetaSum) < 1e-12);
  assert.ok(Math.abs(r.lossM - zetaSum * 1.5 * 1.5 / (2 * 9.81)) < 1e-12);
  const zero = FT.localLossM([], 1.5);
  assert.ok(zero.ok && zero.lossM === 0, '空清单 = 0');
  assert.ok(!FT.localLossM([{ kind: 'ghost', count: 1 }], 1.5).ok, '未知管件拒算');
  assert.ok(!FT.localLossM([], 'x').ok, '非法流速拒算');
});

test('④ toInput 与 parseCounts 互逆', () => {
  const fittings = [{ kind: 'elbow90', count: 3 }, { kind: 'valve-gate', count: 2 }];
  const back = FT.parseCounts(FT.toInput(fittings));
  assert.ok(back.ok);
  assert.deepEqual(back.fittings, fittings);
});

test('⑤ UI：管件清单模式按钮/注册/侧栏数量录入/拒收提示', () => {
  assert.match(html, /id="mtnFittingsMode"[^>]*title="管件清单/);
  assert.match(html, /mountain-fittings\.js\?v=[^"\s]+/);
  assert.match(ui, /var MountainFT = window\.RyMountainFittings;/);
  assert.match(ui, /mountainMode === 'fittings' \? 'select' : 'fittings'/);
  assert.match(html, /id="mtnObjectFields"/);
  assert.match(ui, /MountainFT\.parseCounts\(MountainFT\.LIBRARY\.map/);
  assert.match(ui, /管件数量须为0～999的整数/);
  assert.match(ui, /fittings:parsed\.fittings,fittingsNeedsReview:false/);
  assert.ok(ui.includes("'mtnPipeEditMode','mtnFittingsMode'"), '模式清单含 mtnFittingsMode');
});

test('⑥ 自动局部损失接线：人工留空自动算/没挂=0/人工覆盖/同源流速', () => {
  assert.match(ui, /人工值留空时——没挂管件的段填 0（= 该段确无）；/);
  assert.match(ui, /if \(!\(Array\.isArray\(segment\.fittings\) && segment\.fittings\.length > 0\)\) segLossMap\[segment\.id\] = 0;/);
  assert.match(ui, /autoLocalLossWhenFittings: fittingsAuto/);
  assert.match(ui, /fittings: MountainFT/); // analyze 注入管件模块
  assert.match(ui, /逐段局部损失留空：挂管件的段按 Σζ·v²\/2g 自动算（流速与摩擦损失同源），没挂管件的段按 0（=确无）计/);
  const hyd = fs.readFileSync(path.join(ROOT, 'terrain/mountain-network-hydraulics.js'), 'utf8');
  assert.match(hyd, /lim\.autoLocalLossWhenFittings === true && ftModule && typeof ftModule\.localLossM === 'function'/);
  assert.match(hyd, /localSource = 'fittings-auto'/);
  assert.match(hyd, /流速与摩擦损失同源（design\.pipes 的 applied\.velocityMps）/);
});

test('⑦ 版本串一致性：管件模块引用等于内容哈希（[H09] 不再绑定 sw VERSION）', () => {
  const { refSha8 } = require('./_verhash_lib.cjs');
  const ref = (html.match(/mountain-fittings\.js\?v=([0-9a-f]{8})/) || [])[1];
  assert.ok(ref, 'index.html 必须以 ?v= 引用 terrain/mountain-fittings.js');
  assert.equal(ref, refSha8(path.join(ROOT, 'terrain', 'mountain-fittings.js')));
});
