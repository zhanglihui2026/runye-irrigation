#!/usr/bin/env node
/* mod/econ-balance.js —— 管径经济比选纯计算模块。
   这里锁的是「钱和组合」的口径，不是界面：
     · 候选档位 = 设计档在系列里的位置上下各扩（与 tlEconPanel.odOpts 同规则）；
     · 组合必须 支管 ≤ 主管 ≤ 总管；
     · 管材费 = 长度 × 单价；年均 = 管材 ÷ 折旧年限 + 功率 × 年小时 × 电价；
     · 推荐 = 年均最低；并列取管材更省；并给出相对当前设计的节省额与百分比。
   引擎侧只能喂「扬程/流速/功率」，不许在别处另算一套钱。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const EB = require(path.resolve(__dirname, '../mod/econ-balance.js'));

/* 与 mod/inline-09.js 的 CAL_SERIES 逐字一致（含非标 Ø220） */
const CAL_SERIES = [50, 63, 75, 90, 110, 125, 140, 160, 180, 200, 220, 225, 250, 280, 315, 355, 400, 450, 500];

test('① 单层候选：设计档在中间，上下各扩，且设计档本身必在', () => {
  assert.deepEqual(EB.tierCandidates(110, CAL_SERIES), [63, 75, 90, 110, 125, 140]);
  assert.deepEqual(EB.tierCandidates(110, CAL_SERIES, { below: 1, above: 1 }), [90, 110, 125]);
  /* 贴到下界不能越界取小档 */
  assert.deepEqual(EB.tierCandidates(50, CAL_SERIES), [50, 63, 75]);
  /* 贴到上界不能越界取大档 */
  assert.deepEqual(EB.tierCandidates(500, CAL_SERIES), [355, 400, 450, 500]);
  /* minOd/maxOd 是硬边界 */
  assert.deepEqual(EB.tierCandidates(110, CAL_SERIES, { minOd: 90, maxOd: 125 }), [90, 110, 125]);
  /* 非标设计档（不在系列里）落到「不超过它的最大一档」，与 odOpts 同：130 → 125 */
  assert.deepEqual(EB.tierCandidates(130, CAL_SERIES), [75, 90, 110, 125, 140, 160]);
});

test('② 三档组合：强制 支管 ≤ 主管 ≤ 总管，且设计组合一定在其中', () => {
  const design = { front: 160, main: 110, branch: 63 };
  const list = EB.combos(design, CAL_SERIES);
  assert.ok(list.length > 0, '组合为空');
  list.forEach((c) => {
    assert.ok(c.branch <= c.main, '支管不得大于主管：' + JSON.stringify(c));
    assert.ok(c.main <= c.front, '主管不得大于总管：' + JSON.stringify(c));
    assert.ok(CAL_SERIES.includes(c.front) && CAL_SERIES.includes(c.main) && CAL_SERIES.includes(c.branch));
  });
  assert.ok(list.some((c) => EB.isDesignCombo(c, design)), '缺少「当前设计」这一组，对比列会消失');
  /* 组合数 = 三层次数之积减去违规（严格少于笛卡尔积） */
  const nf = EB.tierCandidates(160, CAL_SERIES).length;
  const nm = EB.tierCandidates(110, CAL_SERIES).length;
  const nb = EB.tierCandidates(63, CAL_SERIES).length;
  assert.ok(list.length < nf * nm * nb, '约束没有生效');
  assert.ok(list.length >= nf, '组合数不应少于总管层候选数');
  /* 系列为空 / 设计缺失 → 空表，不抛错 */
  assert.deepEqual(EB.combos(design, []), []);
  assert.deepEqual(EB.combos(null, CAL_SERIES), []);
});

test('③ 管材费：长度×单价按层汇总，缺长度/缺单价要报出来而不是当免费', () => {
  const priceOf = (od) => ({ 110: 24, 160: 47, 63: 9 })[od] || 0;
  const m = EB.materialCost({ front: 100, main: 200, branch: 300 }, { front: 160, main: 110, branch: 63 }, priceOf);
  assert.equal(m.cost, 100 * 47 + 200 * 24 + 300 * 9);
  assert.deepEqual(m.missingLengths, []);
  assert.deepEqual(m.missingPrices, []);
  const broken = EB.materialCost({ front: 0, main: 200, branch: 300 }, { front: 160, main: 110, branch: 63 }, priceOf);
  assert.deepEqual(broken.missingLengths, ['front'], '长度缺失必须点名');
  assert.equal(broken.byTier.front.cost, 0);
  const noPrice = EB.materialCost({ front: 100, main: 200, branch: 300 }, { front: 999, main: 110, branch: 63 }, priceOf);
  assert.deepEqual(noPrice.missingPrices, ['front'], '单价缺失必须点名');
});

test('④ 年均总成本：管材÷折旧年限 + 功率×年小时×电价', () => {
  const r = EB.annualCost(8000, 1, { years: 8, hours: 1200, elecPrice: 0.65 });
  assert.equal(r.capexPerYear, 1000);
  assert.equal(r.electricity, 780);
  assert.equal(r.annual, 1780);
  /* 假设缺项用默认值（8 年 / 1200 h / 0.65 元），不产生 NaN */
  const d = EB.annualCost(8000, 1, {});
  assert.equal(d.annual, 1780);
  assert.equal(EB.annualCost(8000, 1, { years: -3, hours: 0, elecPrice: -1 }).annual, 1780);
  /* 管材/功率缺失按 0 计但标 invalid，上层要提示 */
  const bad = EB.annualCost(NaN, -1, {});
  assert.equal(bad.annual, 0);
  assert.deepEqual(bad.invalid, ['materialCost', 'kilowatts']);
});

test('⑤ 排序与推荐：年均最低者胜；并列取管材更省；给出相对当前设计的节省', () => {
  const rows = [
    { front: 160, main: 125, branch: 75, annual: 12000, materialCost: 38600 },   /* 当前设计 */
    { front: 160, main: 110, branch: 63, annual: 10600, materialCost: 31200 },
    { front: 200, main: 140, branch: 90, annual: 13200, materialCost: 52000 }
  ];
  const r = EB.rank(rows, { design: { front: 160, main: 125, branch: 75 } });
  assert.equal(r.ok, true);
  assert.equal(r.best.front, 160);
  assert.equal(r.best.main, 110);
  assert.equal(r.designRow.main, 125);
  assert.equal(r.saving, 1400);
  assert.ok(Math.abs(r.savingPct - 11.6667) < 0.01);
  assert.equal(r.rows.map((x) => x.annual).join(','), '10600,12000,13200', '必须按年均升序');
  /* 并列：年均相同取管材更省 */
  const tie = EB.rank([
    { front: 160, main: 110, branch: 75, annual: 10000, materialCost: 40000 },
    { front: 160, main: 110, branch: 63, annual: 10000, materialCost: 30000 }
  ], {});
  assert.equal(tie.best.branch, 63);
  /* 无设计行 → saving 用 null（不是 0，避免面板报「省 0 元」） */
  assert.equal(EB.rank([{ front: 110, main: 90, branch: 63, annual: 9 }], { design: { front: 160, main: 125, branch: 75 } }).saving, null);
  assert.equal(EB.rank([], {}).ok, false);
  assert.deepEqual(EB.rank([{ annual: NaN }], {}).rows, []);
});

test('⑥ 标签与常量对外契约', () => {
  assert.equal(EB.label({ front: 160, main: 110, branch: 63 }), 'Ø160/Ø110/Ø63');
  assert.equal(EB.label(null), '—');
  assert.equal(EB.schema, 'runye-econ-balance');
  assert.deepEqual(EB.DEFAULTS, { below: 3, above: 2, years: 8, hours: 1200, elecPrice: 0.65 });
});
