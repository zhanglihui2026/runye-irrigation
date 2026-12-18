/* [v1192 G 管件库自动局部损失] 段上挂管件清单（弯头/三通/变径等 ζ 值），
   水力校核时自动算 Σζ·v²/2g；人工值保留覆盖（覆盖口径在 UI 层：mtnSegmentLocalLoss 非空时全段人工值生效）。
   ζ 取常用推荐值（水力手册通用范围中值）：90°弯头 1.0、45°弯头 0.4、三通直通 0.1、
   三通分支 1.5、渐缩变径 0.25、闸阀 0.2。仅供规划初算，最终以实际管件样本为准。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyMountainFittings = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var LIBRARY = [
    { kind: 'elbow90', label: '90°弯头', zeta: 1.0 },
    { kind: 'elbow45', label: '45°弯头', zeta: 0.4 },
    { kind: 'tee-through', label: '三通直通', zeta: 0.1 },
    { kind: 'tee-branch', label: '三通分支', zeta: 1.5 },
    { kind: 'reducer', label: '变径', zeta: 0.25 },
    { kind: 'valve-gate', label: '闸阀', zeta: 0.2 }
  ];
  function byKind(kind) {
    for (var i = 0; i < LIBRARY.length; i++) if (LIBRARY[i].kind === kind) return LIBRARY[i];
    return null;
  }
  /* 解析「90°弯头=3,三通分支=1,变径=1」（label 或 kind 皆可，中英逗号分号均可）；
     空串 = 清除该段全部管件。非法项如实报错（bad-format / unknown-fitting / bad-count / duplicate）。 */
  function parseCounts(raw) {
    if (typeof raw !== 'string') return { ok: false, error: 'invalid-input' };
    var text = raw.trim();
    if (!text) return { ok: true, fittings: [] };
    var out = [], seen = {};
    var parts = text.split(/[,，;；]+/);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].trim();
      if (!part) continue;
      var m = part.split(/[=＝:：]/);
      if (m.length !== 2 || !m[0].trim() || !m[1].trim()) return { ok: false, error: 'bad-format', at: part };
      var key = m[0].trim(), count = Number(m[1].trim());
      var f = null;
      for (var j = 0; j < LIBRARY.length; j++) if (LIBRARY[j].label === key || LIBRARY[j].kind === key) { f = LIBRARY[j]; break; }
      if (!f) return { ok: false, error: 'unknown-fitting', at: key };
      if (!isFinite(count) || count < 0 || count > 999 || count % 1 !== 0) return { ok: false, error: 'bad-count', at: key };
      if (seen[f.kind]) return { ok: false, error: 'duplicate-fitting', at: key };
      seen[f.kind] = true;
      if (count > 0) out.push({ kind: f.kind, count: count });
    }
    return { ok: true, fittings: out };
  }
  function formatCounts(fittings) {
    if (!Array.isArray(fittings)) return '';
    var out = [];
    for (var i = 0; i < fittings.length; i++) {
      var f = fittings[i], lib = f && byKind(f.kind);
      if (lib && typeof f.count === 'number' && f.count > 0) out.push(lib.label + '×' + f.count);
    }
    return out.join('、');
  }
  /* 回填编辑框用的「label=数量」串（与 parseCounts 互逆） */
  function toInput(fittings) {
    if (!Array.isArray(fittings)) return '';
    var out = [];
    for (var i = 0; i < fittings.length; i++) {
      var f = fittings[i], lib = f && byKind(f.kind);
      if (lib && typeof f.count === 'number' && f.count > 0) out.push(lib.label + '=' + f.count);
    }
    return out.join(',');
  }
  /* 局部损失 h = Σ(count·ζ)·v²/(2g)。velocityMps 来自管径初选（共享水力引擎 selectPipe 的 v）。 */
  function localLossM(fittings, velocityMps) {
    if (!Array.isArray(fittings)) return { ok: false, error: 'invalid-fittings' };
    if (typeof velocityMps !== 'number' || !isFinite(velocityMps) || velocityMps < 0) return { ok: false, error: 'invalid-velocity' };
    var sum = 0;
    for (var i = 0; i < fittings.length; i++) {
      var f = fittings[i];
      if (!f || typeof f.kind !== 'string' || typeof f.count !== 'number' || !isFinite(f.count) || f.count < 0)
        return { ok: false, error: 'invalid-fittings' };
      var lib = byKind(f.kind);
      if (!lib) return { ok: false, error: 'unknown-fitting', at: f.kind };
      sum += f.count * lib.zeta;
    }
    var g = 9.81;
    return { ok: true, lossM: sum * velocityMps * velocityMps / (2 * g), zetaSum: sum };
  }
  return Object.freeze({
    LIBRARY: Object.freeze(LIBRARY.map(function (f) { return Object.freeze(Object.assign({}, f)); })),
    byKind: byKind, parseCounts: parseCounts, formatCounts: formatCounts, toInput: toInput, localLossM: localLossM
  });
});
