/* 管径经济比选 · 纯计算模块（无 DOM、无存储、可在 Node 直接 require）
 *
 * 定位：把「总管 / 主管 / 支管」三档管径的组合枚举、管材费、年电费、年均总成本与排序
 *       收敛成一份**唯一口径**，供「在线地图轮灌演示旁」的经济比选面板与后续任何面板复用。
 *
 * ★口径来源（不许在这里另立一套）：
 *   · 候选档位 = 与 mod/inline-27.js 的 tlEconPanel.odOpts 同一规则：
 *     设计档在 CAL_SERIES 中的位置，向下取 below 档（不越 minOd）、向上取 above 档（不越 maxOd）。
 *   · 层级约束 = 支管 ≤ 主管 ≤ 总管（与 tlEconPanel.combos 的 m>f / b>m 过滤等价）。
 *   · 管材费 = 长度 × 单价（元/m，按管径取价，价目录入端负责覆盖层优先）。
 *   · 年电费 = 功率 kW × 年运行小时 × 电价（元/kWh）；
 *     年均总成本 = 管材费 ÷ 折旧年限 + 年电费（与 inline-07 的 annual 同式）。
 *
 * 本模块只做算术与排序：扬程、流速、功率由调用方（水力引擎）算好再传进来。
 * 这样 Node 单测能锁死组合与钱，引擎侧改动不会把经济口径悄悄改掉。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyEconBalance = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULTS = { below: 3, above: 2, years: 8, hours: 1200, elecPrice: 0.65 };

  function finitePositive(n) { return typeof n === 'number' && Number.isFinite(n) && n > 0; }

  /* 设计档在系列里的落点：命中就用；未命中取「不超过设计档的最大一档」（与 odOpts 同）。 */
  function seriesIndex(designOd, series) {
    var i = series.indexOf(designOd);
    if (i >= 0) return i;
    i = 0;
    for (var j = 0; j < series.length; j++) if (series[j] <= designOd) i = j;
    return i;
  }

  /* 单层候选：设计档本身必须在内（否则「对比当前设计」这一列会凭空消失）。 */
  function tierCandidates(designOd, series, options) {
    if (!Array.isArray(series) || !series.length) return [];
    var opt = options || {};
    var below = opt.below == null ? DEFAULTS.below : opt.below;
    var above = opt.above == null ? DEFAULTS.above : opt.above;
    var minOd = opt.minOd == null ? 0 : opt.minOd;
    var maxOd = opt.maxOd == null ? Infinity : opt.maxOd;
    var i = seriesIndex(designOd, series);
    var lower = [];
    for (var j = i - 1; j >= 0 && lower.length < below; j--) {
      if (series[j] < minOd) break;
      lower.unshift(series[j]);
    }
    var upper = [];
    for (var k = i + 1; k < series.length && upper.length < above; k++) {
      if (series[k] > maxOd) break;
      upper.push(series[k]);
    }
    var self = [series[i]];
    if (maxOd != null && series[i] > maxOd) self = [];   /* 设计档本身越界就只留合规邻居 */
    return lower.concat(self, upper);
  }

  /* [v1160] 显式档位：用户直接点名的几档（如支管 90/110/125/140），不再是「设计档 ±N」。
     去重 + 升序 + 越界剔除，保证 combos 出来的顺序稳定（Node 单测要能锁）。 */
  function explicitTiers(list, options) {
    var opt = options || {};
    var minOd = opt.minOd == null ? 0 : opt.minOd;
    var maxOd = opt.maxOd == null ? Infinity : opt.maxOd;
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (od) {
      var n = Number(od);
      if (!finitePositive(n)) return;
      if (n < minOd || n > maxOd) return;
      if (out.indexOf(n) < 0) out.push(n);
    });
    return out.sort(function (a, b) { return a - b; });
  }

  /* 三档组合：先各自取候选，再按 支≤主≤总 过滤（与 tlEconPanel 的过滤条件逐条对应）。
     [v1160] options.tiers = {front:[], main:[], branch:[]} 时改用**用户点名的档位**——
     这是「管径 → 反推扬程」的唯一入口：口径由人定，扬程由水力算。 */
  function combos(design, series, options) {
    if (!design || !Array.isArray(series) || !series.length) return [];
    var opt = options || {};
    var t = opt.tiers || null;
    var listF = t && Array.isArray(t.front) ? explicitTiers(t.front, opt)
      : tierCandidates(design.front, series, { below: opt.below, above: opt.above });
    var listM = t && Array.isArray(t.main) ? explicitTiers(t.main, opt)
      : tierCandidates(design.main, series, { below: opt.below, above: opt.above });
    var listB = t && Array.isArray(t.branch) ? explicitTiers(t.branch, opt)
      : tierCandidates(design.branch, series, { below: opt.below, above: opt.above });
    var out = [];
    listF.forEach(function (f) {
      listM.forEach(function (m) {
        if (!(m <= f)) return;
        listB.forEach(function (b) {
          if (!(b <= m)) return;
          out.push({ front: f, main: m, branch: b });
        });
      });
    });
    return out;
  }

  function isDesignCombo(combo, design) {
    return !!combo && !!design && combo.front === design.front &&
      combo.main === design.main && combo.branch === design.branch;
  }

  /* 管材费：长度按「层」汇总，单价按「该层选定口径」取。
     长度缺失（不是正数）按 0 计但会在 missingLengths 里点名 —— 不静默当成免费管。
     priceOf(od, tier)：第二参给「层」，便于上层实现「按角色单价（总/主/支元每米）优先」。 */
  function materialCost(lengthByTier, odByTier, priceOf) {
    var len = lengthByTier || {}, od = odByTier || {};
    var tiers = ['front', 'main', 'branch'];
    var byTier = {}, total = 0, missingLengths = [], missingPrices = [];
    tiers.forEach(function (tier) {
      var metres = Number(len[tier]);
      if (!finitePositive(metres)) { metres = 0; missingLengths.push(tier); }
      var diameter = Number(od[tier]);
      var unit = typeof priceOf === 'function' ? priceOf(diameter, tier) : null;
      var price = Number(unit);
      if (!finitePositive(price)) { price = 0; missingPrices.push(tier); }
      var cost = metres * price;
      byTier[tier] = { lengthM: metres, outerDiameterMm: diameter, unitPrice: price, cost: cost };
      total += cost;
    });
    return { cost: total, byTier: byTier, missingLengths: missingLengths, missingPrices: missingPrices };
  }

  /* 年均总成本：管材 ÷ 折旧年限 + 电费。缺项一律按 0 计但标 invalid，便于上层提示。 */
  function annualCost(materialCostValue, kilowatts, assumptions) {
    var a = assumptions || {};
    var years = finitePositive(Number(a.years)) ? Number(a.years) : DEFAULTS.years;
    var hours = finitePositive(Number(a.hours)) ? Number(a.hours) : DEFAULTS.hours;
    var price = finitePositive(Number(a.elecPrice)) ? Number(a.elecPrice) : DEFAULTS.elecPrice;
    var mat = Number(materialCostValue);
    var kw = Number(kilowatts);
    var invalid = [];
    if (!finitePositive(mat)) { mat = 0; invalid.push('materialCost'); }
    if (!finitePositive(kw)) { kw = 0; invalid.push('kilowatts'); }
    var electricity = kw * hours * price;
    var capexPerYear = mat / years;
    return {
      annual: capexPerYear + electricity, electricity: electricity, capexPerYear: capexPerYear,
      years: years, hours: hours, elecPrice: price, invalid: invalid
    };
  }

  /* 排序与推荐：年均最低者为推荐；同时给出「相对当前设计」的节省额与百分比。
     并列时取管材更省的一组（施工一次投入更轻），仍并列则保持输入顺序（稳定排序）。

     [v1160] options.orderBy = 'head' 时改按**扬程升序**排（并列取功率更小）：
     这是「管径 → 反推扬程」的口径 —— 用户 2026-12-12「经济比选受材料价格影响，
     我用 PE 管 PVC 管得到的结果可能都不一样，意义不大；我实际想要的就是通过管道
     数值反推扬程」。此时不筛 annual（没配单价也要能排），也不给节省额（没有共同的
     钱口径就不该编一个出来）。 */
  function rank(rows, options) {
    var opt = options || {};
    var byHead = opt.orderBy === 'head';
    var design = opt.design || null;
    var list = (Array.isArray(rows) ? rows : []).filter(function (row) {
      if (!row) return false;
      return byHead ? Number.isFinite(Number(row.head)) : Number.isFinite(Number(row.annual));
    });
    if (!list.length) return { ok: false, reason: 'no-rows', rows: [], best: null, designRow: null, saving: null, savingPct: null };
    var sorted = list.slice().sort(function (a, b) {
      if (byHead) {
        var dh = Number(a.head) - Number(b.head);
        if (dh !== 0) return dh;
        return Number(a.kw || 0) - Number(b.kw || 0);
      }
      var d = Number(a.annual) - Number(b.annual);
      if (d !== 0) return d;
      return Number(a.materialCost || 0) - Number(b.materialCost || 0);
    });
    var best = sorted[0];
    var designRow = design ? (sorted.filter(function (row) {
      return row.front === design.front && row.main === design.main && row.branch === design.branch;
    })[0] || null) : null;
    var saving = null, savingPct = null;
    if (!byHead && designRow && Number.isFinite(Number(designRow.annual)) && Number(designRow.annual) > 0) {
      saving = Number(designRow.annual) - Number(best.annual);
      savingPct = saving / Number(designRow.annual) * 100;
    }
    return { ok: true, rows: sorted, best: best, designRow: designRow, saving: saving, savingPct: savingPct };
  }

  /* 便于面板一行话：把三档口径写成 Ø160/Ø110/Ø63 */
  function label(combo) {
    if (!combo) return '—';
    return 'Ø' + combo.front + '/Ø' + combo.main + '/Ø' + combo.branch;
  }

  return Object.freeze({
    schema: 'runye-econ-balance', version: '0.2', DEFAULTS: DEFAULTS,
    seriesIndex: seriesIndex, tierCandidates: tierCandidates, explicitTiers: explicitTiers, combos: combos,
    isDesignCombo: isDesignCombo, materialCost: materialCost, annualCost: annualCost,
    rank: rank, label: label
  });
});
