'use strict';
/* tests/v1141_headcap_path.test.cjs —— 扬程反推分区路径修复（v1141）
 *
 * 背景（用户 2026-12-06 实测）：轮灌动画演示成功，扬程反推却报
 * 「存在缺失或估算的分区路径，无法可靠反推」。用户点破：「沿着动画演示的路径
 * 寻找就是分区路径」——反推链本来就是同款引擎（tlRoutesWorstPath → routesAll），
 * 漏在 tlMapGroupHydraulicsOf 的 calcZones 过滤：`z.flow > 0 && z.main > 0`
 * 把「主链长为 0」的区整区丢弃——总管取水点恰落在该区支管进水点上时，
 * 该区路线不经过任何主管段（main=0 是合法拓扑，不是路径缺失）⇒ 该组退估算
 * ⇒ evalAll 见 estimated 直接放弃全部反推。
 *
 * 钉住契约：
 *   ① calcZones 只按 flow>0 过滤（main=0 的合法拓扑保留，主管损失=0 物理正确）。
 *   ② pipe-path-loss 对 main=0 / 空 mainSegs 的区：mainLoss=0、路径行照常产出。
 *   ③ evalAll 失败收集 badZones（缺失/估算的分区号），报错文案点名分区，不再笼统。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const i09 = read('mod/inline-09.js');

test('① calcZones 只按 flow>0 过滤（main=0 合法拓扑不再整区丢弃）', () => {
  assert.ok(i09.includes('}).filter(function (z) { return z.flow > 0; });'),
    'calcZones 过滤条件应只剩 flow>0');
  assert.ok(!i09.includes('z.flow > 0 && z.main > 0'),
    '旧的 main>0 丢弃口径已退役');
  assert.ok(i09.includes('[v1141] 只按 flow>0 过滤'), '修复注释在位');
});

test('② pipe-path-loss：main=0 / 空 mainSegs 的区照常产出路径行（主管损失 0）', () => {
  const PPL = require(path.join(ROOT, 'hydraulic-calc', 'pipe-path-loss.js'));
  const hazen = (L, q, id) => (L <= 0 || q <= 0) ? 0 : L * q * 0.0001;   /* 简化：非负即可 */
  const innerDiam = (od) => od;
  const zones = [
    { zi: 0, run: 10, main: 30, branch: 20, flow: 10,
      mainSegs: [{ key: 'main:0', len: 30, downZi: [0] }] },
    /* 主链长 0：总管取水点=支管进水点，无 mainSegs（v1141 前被 calcZones 丢弃） */
    { zi: 1, run: 20, main: 0, branch: 20, flow: 8 },
  ];
  const r = PPL.calculate({
    zones, groups: [[0, 1]], calibers: {}, innerDiam, hazen,
    frontOd: 280, mainOd: 280, branchOd: 160, branchCount: 2, branchF: 1,
  });
  assert.equal(r.paths.length, 2, '两个区都产出路径行');
  const z1 = r.paths.find(p => p.zoneIndex === 1);
  assert.ok(z1, 'main=0 的区没有被丢');
  assert.equal(z1.mainLoss, 0, '主链长 0 ⇒ 主管损失 0（物理正确）');
  assert.ok(z1.total > 0, '总损失仍由总管/支管段贡献');
});

test('③ evalAll 失败收集 badZones，报错点名分区（不再笼统一句）', () => {
  assert.ok(i09.includes('if (badZones.length) return { ok: false, badZones:'),
    'evalAll 返回 ok:false + badZones');
  assert.ok(!i09.includes("if (!x || x.estimated || !Array.isArray(x.zones) || !x.zones.length || !isFinite(x.head)) return null;"),
    '旧的裸 return null 已退役');
  assert.ok(i09.includes("if (!before.ok) return { ok: false, reason: '存在缺失或估算的分区路径（' +"),
    '首查失败报错点名分区');
  assert.ok(i09.includes("badZones.map(function (zi) { return (zi + 1) + '区'; })"),
    '分区号 +1 转人话（zi 0 基 → 1区/2区…）');
  assert.ok(i09.includes("if (!state.ok) return { ok: false, reason: '管径层级校验后的水力路径不可用（涉及 ' +"),
    '层级校验后失败同样点名分区');
  /* 估算链的 missing（缺路径分区号集）优先取，整组成员兜底 */
  assert.ok(i09.includes("(x && Array.isArray(x.missing) && x.missing.length) ? x.missing : groups[gi]"),
    'badZones 取估算链 missing，缺省回退整组成员');
});
