/* 工作包 B · 不规则小区几何核心
 * ---------------------------------------------------------------------------
 * 纯函数模块：无 DOM / 无 localStorage / 无网络 / 无第三方依赖。
 * 浏览器挂 window.RyMountainZoneGeometry；Node 直接 require。
 *
 * 口径（与阶段 0 契约 §2.2 一致）：
 *   · 几何统一是设计局部平面米，(x 东, y 北)；环首尾不重复存点。
 *   · 外环 CCW、洞 CW 由本模块规范化；面积用未舍入 m²，亩只用于显示。
 *   · 任何函数**不修改入参**；返回 {ok, ..., errors:[{code,at,detail}], metrics}。
 *
 * 切割为什么不能用半平面裁剪：
 *   凹面、带洞面用一条折线切，可能多次进出边界，洞还会把切线切断。
 *   逐段半平面裁剪（Sutherland–Hodgman 那一类）只能裁凸窗，遇到凹口/洞会
 *   直接算出面积不对的"假两块"。本模块改成构造平面图再遍历取面：
 *     ① 折线与边界求交，把边界边与折线都按交点打断；
 *     ② 只保留落在面内部的折线段（洞内/面外的段丢弃——洞会自然把切线断开）；
 *     ③ 每个节点按方位角排序邻边，沿半边遍历出全部面；
 *     ④ 正面积环是块的外边界，负面积环是洞或外部无限面，按包含关系归组。
 *   这样凹面切开后得到的子面仍是凹面、带洞面切开后子面还能带洞，面积自然守恒。
 * ------------------------------------------------------------------------- */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RyMountainZoneGeometry = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 'b0.7';
  var SCHEMA = 'runye-mountain-zone-geometry';

  /* 面积守恒默认门槛（契约 §2.2）：max(0.01 m², 原面积 × 1e-6) */
  var AREA_TOL_ABS_M2 = 0.01;
  var AREA_TOL_REL = 1e-6;
  /* 顶点吸附默认容差（米）。真实坐标范围下由调用方按需覆盖。 */
  var SNAP_TOL_M = 0.05;
  /* 退化面积下限：小于它就是碎片，不是面 */
  var SLIVER_AREA_M2 = 1e-6;
  /* [v1167] 贴边吸附默认容差（米）：山地分区一边贴地块线是常态，手画沿边线
     有米级抖动；顶点距父区边界 ≤ 此值时投影吸附到边界上。 */
  var HUG_TOL_M = 3;

  /* ── 基础工具 ───────────────────────────────────────────────────────── */

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function isDenseArray(v) { return Array.isArray(v) && v.length > 0; }
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

  function issue(code, at, detail) {
    var o = { code: code, at: at };
    if (detail !== undefined) o.detail = detail;
    return o;
  }

  function push(list, code, at, detail) { list.push(issue(code, at, detail)); }

  function result(errors, warnings, extra) {
    var out = { ok: errors.length === 0, errors: errors, warnings: warnings };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k];
    return out;
  }

  function toPoint(p) {
    var x, y;
    if (Array.isArray(p) && p.length === 2) { x = p[0]; y = p[1]; }
    else if (isObj(p)) { x = p.x; y = p.y; }
    else return null;
    if (!isFiniteNum(x) || !isFiniteNum(y)) return null;
    if (Math.abs(x) > 1e8 || Math.abs(y) > 1e8) return null;   /* 米制平面不该出现这种量级 */
    return [x, y];
  }

  function dist(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }

  function bboxOf(points) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < points.length; i++) {
      if (points[i][0] < minX) minX = points[i][0];
      if (points[i][0] > maxX) maxX = points[i][0];
      if (points[i][1] < minY) minY = points[i][1];
      if (points[i][1] > maxY) maxY = points[i][1];
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY,
      width: maxX - minX, height: maxY - minY, max: Math.max(maxX - minX, maxY - minY) };
  }

  /* 环预处理：去首尾重复点与相邻重复点，不改输入。 */
  function prepared(ring) {
    if (!isDenseArray(ring)) return null;
    var pts = [], i, p, eps = 1e-9;
    for (i = 0; i < ring.length; i++) {
      p = toPoint(ring[i]);
      if (!p) return null;
      if (pts.length && dist(pts[pts.length - 1], p) <= eps) continue;
      pts.push(p);
    }
    if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= eps) pts.pop();
    return pts;
  }

  function signedArea(pts) {
    var s = 0, n = pts.length;
    for (var i = 0; i < n; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      s += a[0] * b[1] - b[0] * a[1];
    }
    return s / 2;
  }

  function orient(a, b, c) {
    var v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(v) < 1e-12) return 0;
    return v > 0 ? 1 : -1;
  }

  function pointOnSegment(p, a, b, eps) {
    if (Math.abs(orient(a, b, p)) > 0) {
      /* 用叉积判断共线会受量级影响，改成「距离 + 投影在段内」 */
    }
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    if (len2 < 1e-24) return dist(p, a) <= eps;
    var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    if (t < -eps || t > 1 + eps) return false;
    var proj = [a[0] + dx * t, a[1] + dy * t];
    return dist(p, proj) <= eps;
  }

  function pointOnRing(p, ring, eps) {
    for (var i = 0; i < ring.length; i++) {
      if (pointOnSegment(p, ring[i], ring[(i + 1) % ring.length], eps)) return true;
    }
    return false;
  }

  function pointInRing(p, ring) {
    var inside = false, n = ring.length;
    for (var i = 0, j = n - 1; i < n; j = i++) {
      var a = ring[j], b = ring[i];
      if ((a[1] > p[1]) !== (b[1] > p[1])) {
        var x = a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
        if (x > p[0]) inside = !inside;
      }
    }
    return inside;
  }

  /* 点与多边形（含洞）的关系：'inside' | 'outside' | 'boundary' */
  function locate(p, poly) {
    /* [b0.7 v1379] 贴边容差随坐标量级缩放：地图投影坐标是百万级大数，
       双精度噪声 ~1e-8 绝对值会把「贴在边界上」误判成 outside/inside。
       eps = max(1e-9, |x|+|y| 的 1e-12)：小坐标行为不变，大坐标下放宽到毫米级。 */
    var eps = Math.max(1e-9, (Math.abs(p[0]) + Math.abs(p[1])) * 1e-12);
    if (pointOnRing(p, poly.outer, eps)) return 'boundary';
    for (var h = 0; h < poly.holes.length; h++) {
      if (pointOnRing(p, poly.holes[h], eps)) return 'boundary';
    }
    if (!pointInRing(p, poly.outer)) return 'outside';
    for (var k = 0; k < poly.holes.length; k++) {
      if (pointInRing(p, poly.holes[k])) return 'outside';
    }
    return 'inside';
  }

  /* 环内部的一点：取最长边中点沿法线向两侧试，取落在环内的那个。
     用途是给「面」找一个确定在内部的代表点，判断包含关系时不踩边界。 */
  function ringInnerPoint(ring) {
    var best = null, bestLen = -1, i, a, b, L;
    for (i = 0; i < ring.length; i++) {
      a = ring[i]; b = ring[(i + 1) % ring.length];
      L = dist(a, b);
      if (L > bestLen) { bestLen = L; best = [a, b]; }
    }
    if (!best || bestLen <= 0) return ring[0] ? [ring[0][0], ring[0][1]] : [0, 0];
    a = best[0]; b = best[1];
    var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var n = [-dy / len, dx / len];
    var step = Math.min(len / 1000, 1e-3);
    for (i = 0; i < 2; i++) {
      var s = i === 0 ? 1 : -1;
      var q = [m[0] + n[0] * step * s, m[1] + n[1] * step * s];
      if (pointInRing(q, ring)) return q;
    }
    return m;
  }

  /* ── 环合法性 ───────────────────────────────────────────────────────── */

  /* 两线段是否「真穿越」（四向 orient 全非 0 且交错）；共线重叠/端点相接不算。 */
  function crossesProperly(a, b, c, d) {
    var o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
  }

  /* 自交检测：非相邻边真穿越 或 共线重叠 或 相邻边折返（三点共线且中间点不在两端之间）。 */
  function ringSelfIntersect(ring) {
    var n = ring.length;
    if (n < 3) return true;
    for (var i = 0; i < n; i++) {
      var a = ring[i], b = ring[(i + 1) % n];
      for (var j = i + 1; j < n; j++) {
        if (j === i) continue;
        var c = ring[j], d = ring[(j + 1) % n];
        /* 相邻边共享端点，跳过 */
        if (j === i + 1 || (i === 0 && j === n - 1)) {
          /* 折返尖刺：a→b 与 b→d 共线，且**端点落在反向延长段内**（a 在 b..d 之间，或 d 在 a..b 之间）。
             注意「三点共线且 b 在 a、d 之间」是 180° 平角，合法且常见（合并/切割后就会出现），不是自交。 */
          if (j === i + 1 && orient(a, b, d) === 0) {
            if (pointOnSegment(a, b, d, 1e-12) || pointOnSegment(d, b, a, 1e-12)) return true;
          }
          continue;
        }
        if (crossesProperly(a, b, c, d)) return true;
        /* 共线重叠 */
        if (orient(a, b, c) === 0 && orient(a, b, d) === 0) {
          if (pointOnSegment(c, a, b, 1e-12) || pointOnSegment(d, a, b, 1e-12)
            || pointOnSegment(a, c, d, 1e-12) || pointOnSegment(b, c, d, 1e-12)) return true;
        }
      }
    }
    return false;
  }

  /**
   * **开折线**自交检测（切割线专用，不闭环）。
   * ringSelfIntersect 会把首尾当同一条边（那是环的语义），而切割线是开放折线：
   * 一条「一路直走、中间带若干共线顶点」的直线是合法切线，闭环后首尾边与自身重叠，
   * 会被 ringSelfIntersect 判成自交 —— 极密折线（顶点点数上百）必然踩这个假阳性。
   * 所以这里只比较真实存在的 n-1 条边，保留「折返尖刺」判据，放宽「共线平角」。
   */
  function polylineSelfIntersect(line) {
    var n = line.length;
    if (n < 3) return false;
    for (var i = 0; i + 1 < n; i++) {
      var a = line[i], b = line[i + 1];
      for (var j = i + 1; j + 1 < n; j++) {
        var c = line[j], d = line[j + 1];
        if (j === i + 1) {
          /* 相邻段：只抓折返（端点落在反向延长段内），共线平角是正常的密折线形态 */
          if (orient(a, b, d) === 0
            && (pointOnSegment(a, b, d, 1e-12) || pointOnSegment(d, b, a, 1e-12))) return true;
          continue;
        }
        if (crossesProperly(a, b, c, d)) return true;
        if (orient(a, b, c) === 0 && orient(a, b, d) === 0) {
          if (pointOnSegment(c, a, b, 1e-12) || pointOnSegment(d, a, b, 1e-12)
            || pointOnSegment(a, c, d, 1e-12) || pointOnSegment(b, c, d, 1e-12)) return true;
        }
      }
    }
    return false;
  }

  /**
   * 单环校验 + 方向规范化。
   * @returns {{ok, ring, areaM2, errors, warnings}}
   */
  function validateRing(ring, options) {
    var opt = options || {};
    var at = opt.at || 'ring';
    var errors = [], warnings = [];
    var pts = prepared(ring);
    if (!pts) { push(errors, 'invalid-ring', at, { reason: 'bad-point-list' }); return result(errors, warnings, { ring: null, areaM2: null }); }
    if (pts.length < 3) { push(errors, 'invalid-ring', at, { reason: 'too-few-points', points: pts.length }); return result(errors, warnings, { ring: null, areaM2: null }); }
    var area = signedArea(pts);
    if (Math.abs(area) <= SLIVER_AREA_M2) {
      push(errors, 'invalid-ring', at, { reason: 'degenerate-area', areaM2: Math.abs(area) });
      return result(errors, warnings, { ring: null, areaM2: null });
    }
    if (ringSelfIntersect(pts)) {
      push(errors, 'invalid-ring', at, { reason: 'self-intersect' });
      return result(errors, warnings, { ring: null, areaM2: null });
    }
    var want = opt.orientation || 'ccw';
    var ccw = area > 0;
    var normalized = pts;
    if ((want === 'ccw' && !ccw) || (want === 'cw' && ccw)) normalized = pts.slice().reverse();
    return result(errors, warnings, { ring: normalized, areaM2: Math.abs(area) });
  }

  /* ── 多边形 ─────────────────────────────────────────────────────────── */

  function normalizePolygon(polygon, options) {
    var opt = options || {};
    var at = opt.at || 'polygon';
    var errors = [], warnings = [];
    var obj = Array.isArray(polygon) ? { outer: polygon, holes: [] } : polygon;
    if (!isObj(obj)) { push(errors, 'invalid-ring', at, { reason: 'not-a-polygon' }); return result(errors, warnings, { polygon: null, areaM2: null, metrics: null }); }

    var outerRes = validateRing(obj.outer, { at: at + '.outer', orientation: 'ccw' });
    errors.push.apply(errors, outerRes.errors);
    if (!outerRes.ring) return result(errors, warnings, { polygon: null, areaM2: null, metrics: null });

    var holes = [];
    var holeArea = 0;
    var rawHoles = isDenseArray(obj.holes) ? obj.holes : [];
    if (obj.holes !== undefined && obj.holes !== null && !Array.isArray(obj.holes)) {
      push(errors, 'invalid-ring', at + '.holes', { reason: 'not-an-array' });
    }
    for (var i = 0; i < rawHoles.length; i++) {
      var hRes = validateRing(rawHoles[i], { at: at + '.holes[' + i + ']', orientation: 'cw' });
      errors.push.apply(errors, hRes.errors);
      if (!hRes.ring) continue;
      /* 洞必须在面里；洞与洞不能相交/相含 */
      if (!pointInRing(ringInnerPoint(hRes.ring), outerRes.ring)) {
        push(errors, 'invalid-ring', at + '.holes[' + i + ']', { reason: 'hole-outside-outer' });
        continue;
      }
      var bad = false;
      for (var k = 0; k < i; k++) {
        if (ringsOverlap(hRes.ring, holes[k])) { bad = true; break; }
      }
      if (bad) { push(errors, 'invalid-ring', at + '.holes[' + i + ']', { reason: 'holes-intersect' }); continue; }
      holes.push(hRes.ring);
      holeArea += hRes.areaM2;
    }

    var area = outerRes.areaM2 - holeArea;
    if (area <= SLIVER_AREA_M2) {
      push(errors, 'invalid-ring', at, { reason: 'holes-consume-polygon', areaM2: area });
    }
    var poly = { outer: outerRes.ring, holes: holes };
    return result(errors, warnings, {
      polygon: poly,
      areaM2: area,
      metrics: {
        outerAreaM2: outerRes.areaM2, holesAreaM2: holeArea, areaM2: area,
        holes: holes.length, extentM: bboxOf(outerRes.ring).max
      }
    });
  }

  /* 两环是否相交或互相包含（面积重叠）。与 ringsOverlapArea 同一套判据，
     避免「环相交」与「面积相交」两处口径不一致。 */
  function ringsOverlap(a, b) { return !!ringsOverlapArea(a, b); }

  function ringAsPoly(ring) { return { outer: ring, holes: [] }; }

  /* 两环之间是否存在面积重叠（内部相交）。
     只查顶点会漏「十字搭接」：两块各有一条边共线重叠、顶点全落在对方边界上（locate 返回 boundary），
     实际中间那块是实实在在的重叠面积。所以补一路边采样。 */
  function ringsOverlapArea(a, b) {
    var i, j;
    var pa = ringAsPoly(a), pb = ringAsPoly(b);
    for (i = 0; i < a.length; i++) {
      if (locate(a[i], pb) === 'inside') return { at: a[i] };
    }
    for (i = 0; i < b.length; i++) {
      if (locate(b[i], pa) === 'inside') return { at: b[i] };
    }
    /* 边采样：共线搭接时，一条边的中段会落到对方内部 */
    var probes = [0.25, 0.5, 0.75];
    for (i = 0; i < a.length; i++) {
      var a1 = a[i], a2 = a[(i + 1) % a.length];
      for (j = 0; j < probes.length; j++) {
        var qa = [a1[0] + (a2[0] - a1[0]) * probes[j], a1[1] + (a2[1] - a1[1]) * probes[j]];
        if (locate(qa, pb) === 'inside') return { at: qa };
      }
    }
    for (i = 0; i < b.length; i++) {
      var b1 = b[i], b2 = b[(i + 1) % b.length];
      for (j = 0; j < probes.length; j++) {
        var qb = [b1[0] + (b2[0] - b1[0]) * probes[j], b1[1] + (b2[1] - b1[1]) * probes[j]];
        if (locate(qb, pa) === 'inside') return { at: qb };
      }
    }
    for (i = 0; i < a.length; i++) {
      for (j = 0; j < b.length; j++) {
        if (crossesProperly(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) {
          return { at: a[i] };
        }
      }
    }
    return null;
  }

  /* [v1166] 两环是否存在 proper 交叉（自 ringsOverlapArea 的第三路检查抽出：
     包含型命中必须先排除真交叉，才能用洞语义重判）。 */
  function ringsProperlyCross(a, b) {
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        if (crossesProperly(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
      }
    }
    return false;
  }

  /* [v1166] a 外环的顶点/边采样点是否有落在 b 实体面积内者（locate=='inside'
     已含洞语义：洞内='outside'、任何环边界上='boundary'，都不算实体命中）。
     自由画多边形切割后「新分区外环＝余区洞环」是同一条切割边界的共边形态，
     必须判不重叠——v1164 起潜伏：包含检查先于洞检查，多边形分区永远过不了
     validateZone，用户报「一点反应都没有」。 */
  function ringSamplesInArea(a, b) {
    var steps = [0, 0.25, 0.5, 0.75];
    for (var i = 0; i < a.length; i++) {
      var a1 = a[i], a2 = a[(i + 1) % a.length];
      for (var j = 0; j < steps.length; j++) {
        var t = steps[j];
        var q = t === 0 ? a1 : [a1[0] + (a2[0] - a1[0]) * t, a1[1] + (a2[1] - a1[1]) * t];
        if (locate(q, b) === 'inside') return true;
      }
    }
    return false;
  }

  /* 两个多边形的内部重叠（洞不是实体，洞区域被对方占住才算重叠） */
  function polygonOverlap(a, b) {
    /* Coincident boundaries have no strictly-inside vertices or proper edge
       crossings. Test verified interior points too; shared edges remain legal. */
    var interior = labelPoint(a);
    if (interior && locate(interior, a) === 'inside' && locate(interior, b) === 'inside') return { at: interior };
    interior = labelPoint(b);
    if (interior && locate(interior, b) === 'inside' && locate(interior, a) === 'inside') return { at: interior };
    var probe = ringsOverlapArea(a.outer, b.outer);
    if (probe) {
      /* [v1166] 包含型命中（无 proper 交叉）必须按洞语义重判：
         旧逻辑顶点落在对方外环内就直接判重叠——切割后三角形整体落在余区
         外环内（实际在洞里）被误报 interior-overlap。
         ①有 proper 交叉 ⇒ 正面积交集，真重叠；
         ②任一方有采样点落在对方实体面积 ⇒ 真重叠（含「大环套小环」的
           既有正确行为：被套方采样点落在套方实体面积即重叠）；
         ③否则（整块住在对方洞里 / 与洞共边贴合）不算重叠。 */
      if (ringsProperlyCross(a.outer, b.outer)) return probe;
      if (ringSamplesInArea(a.outer, b) || ringSamplesInArea(b.outer, a)) return probe;
      probe = null;
    }
    for (var i = 0; i < a.holes.length; i++) {
      probe = ringsOverlapArea(a.holes[i], b.outer);
      if (probe) return probe;
    }
    for (var j = 0; j < b.holes.length; j++) {
      probe = ringsOverlapArea(b.holes[j], a.outer);
      if (probe) return probe;
    }
    return null;
  }

  function areaM2(polygon) {
    var res = normalizePolygon(polygon, { at: 'polygon' });
    return res.ok ? res.areaM2 : null;
  }

  function pointInPolygon(p, polygon) {
    var poly = Array.isArray(polygon) ? { outer: prepared(polygon), holes: [] } : {
      outer: prepared(polygon && polygon.outer), holes: []
    };
    if (!poly.outer) return false;
    if (isObj(polygon) && isDenseArray(polygon.holes)) {
      for (var h = 0; h < polygon.holes.length; h++) {
        var hr = prepared(polygon.holes[h]);
        if (hr) poly.holes.push(hr);
      }
    }
    var q = toPoint(p);
    if (!q) return false;
    return locate(q, poly) !== 'outside';
  }

  /* 显示锚点只用于画布文字；凹区或带洞区的顶点均值可能落在有效面外。 */
  function labelPoint(polygon) {
    var outer = prepared(polygon && polygon.outer);
    if (!outer) return null;
    var holes = Array.isArray(polygon.holes) ? polygon.holes.map(prepared).filter(Boolean) : [];
    var rings = [outer].concat(holes), xs = outer.map(function (p) { return p[0]; });
    var ys = outer.map(function (p) { return p[1]; });
    var center = [(Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2,
      (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2];
    if (pointInPolygon(center, polygon)) return center;
    var levels = [];
    rings.forEach(function (ring) { ring.forEach(function (p) { levels.push(p[1]); }); });
    levels.sort(function (a, b) { return a - b; });
    levels = levels.filter(function (y, i) { return !i || y !== levels[i - 1]; });
    var best = null, bestWidth = -1, step = Math.max(1, Math.ceil((levels.length - 1) / 64));
    for (var k = 0; k + 1 < levels.length; k += step) {
      var y = (levels[k] + levels[Math.min(k + step, levels.length - 1)]) / 2;
      var crossings = [];
      rings.forEach(function (ring) {
        for (var i = 0; i < ring.length; i++) {
          var a = ring[i], b = ring[(i + 1) % ring.length];
          if ((a[1] > y) !== (b[1] > y)) crossings.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
        }
      });
      crossings.sort(function (a, b) { return a - b; });
      for (var j = 0; j + 1 < crossings.length; j++) {
        var width = crossings[j + 1] - crossings[j], candidate = [(crossings[j] + crossings[j + 1]) / 2, y];
        if (width > bestWidth && pointInPolygon(candidate, polygon)) { best = candidate; bestWidth = width; }
      }
    }
    return best || ringInnerPoint(outer);
  }

  /* ── 折线切割（核心） ────────────────────────────────────────────────── */

  function segIntersect(a1, a2, b1, b2) {
    var rx = a2[0] - a1[0], ry = a2[1] - a1[1];
    var sx = b2[0] - b1[0], sy = b2[1] - b1[1];
    var den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-14) return null;
    var qx = b1[0] - a1[0], qy = b1[1] - a1[1];
    var t = (qx * sy - qy * sx) / den;
    var u = (qx * ry - qy * rx) / den;
    if (t < -1e-12 || t > 1 + 1e-12 || u < -1e-12 || u > 1 + 1e-12) return null;
    return { t: t, u: u, point: [a1[0] + rx * t, a1[1] + ry * t] };
  }

  /**
   * 用折线切割多边形。**不改输入**。
   * @returns {{ok, pieces, metrics, errors, warnings}}
   *   pieces: [{outer, holes, areaM2}]，按面积降序（第一块是切线左侧那块，见 metrics.order）
   */
  function cut(polygon, polyline, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    var norm = normalizePolygon(polygon, { at: 'polygon' });
    errors.push.apply(errors, norm.errors);
    if (!norm.polygon) return result(errors, warnings, { pieces: null, metrics: null });
    var poly = norm.polygon;

    var line = prepared(polyline);
    if (!line || line.length < 2) {
      push(errors, 'invalid-split-line', 'polyline', { reason: 'too-few-points' });
      return result(errors, warnings, { pieces: null, metrics: null });
    }
    /* 折线自身不能自交（自交的切线不是一条弧，切出来没有确定的两块）。
       这里用**开折线**判据：切割线不闭环，共线顶点是正常形态。 */
    if (polylineSelfIntersect(line)) {
      push(errors, 'invalid-split-line', 'polyline', { reason: 'self-intersect' });
      return result(errors, warnings, { pieces: null, metrics: null });
    }

    var extent = norm.metrics.extentM;
    var eps = Math.max(1e-9, extent * 1e-9);

    /* ① 节点表（容差合并）与边表 */
    var nodes = [];
    var nodeOf = function (p) {
      for (var i = 0; i < nodes.length; i++) if (dist(nodes[i], p) <= eps) return i;
      nodes.push([p[0], p[1]]);
      return nodes.length - 1;
    };
    var edges = [];
    var addEdge = function (a, b, kind) {
      var u = nodeOf(a), v = nodeOf(b);
      if (u === v) return;
      for (var i = 0; i < edges.length; i++) {
        if ((edges[i].u === u && edges[i].v === v) || (edges[i].u === v && edges[i].v === u)) return;
      }
      edges.push({ u: u, v: v, kind: kind });
    };

    var cutSegs = [];
    for (var si = 0; si + 1 < line.length; si++) cutSegs.push([line[si], line[si + 1]]);

    /* 点 p 落在边 a–b 内部时返回参数 t（0<t<1），否则 null。
       共线重叠时 segIntersect 直接返回 null（den≈0），拿不到打断点，得靠这个补。 */
    var paramOnSeg = function (p, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var len2 = dx * dx + dy * dy;
      if (len2 < 1e-24) return null;
      var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
      if (t <= 0 || t >= 1) return null;
      var proj = [a[0] + dx * t, a[1] + dy * t];
      return dist(p, proj) <= eps ? t : null;
    };

    /* ② 边界边按交点打断 */
    var rings = [poly.outer].concat(poly.holes);
    for (var ri = 0; ri < rings.length; ri++) {
      var ring = rings[ri];
      for (var ei = 0; ei < ring.length; ei++) {
        var a = ring[ei], b = ring[(ei + 1) % ring.length];
        var hits = [];
        for (var ci = 0; ci < cutSegs.length; ci++) {
          var rr = segIntersect(a, b, cutSegs[ci][0], cutSegs[ci][1]);
          if (rr && rr.t > 1e-12 && rr.t < 1 - 1e-12) { hits.push(rr); continue; }
          /* 切线沿边擦过（共线重叠）、或切线端点正好落在边中点上（T 形交汇）时，
             segIntersect 给不出「真穿越」：交点或落在端点、或压根是平行无解。
             此时必须把切线端点当作打断点 —— 否则这条边界边会从该点上方直穿过去，
             拐进内部的那段切线就悬在边上、连不成闭环，明明该切成两块却报「切不开」。 */
          for (var ce = 0; ce < 2; ce++) {
            var tp = paramOnSeg(cutSegs[ci][ce], a, b);
            if (tp !== null) hits.push({ t: tp, u: 0, point: cutSegs[ci][ce] });
          }
        }
        hits.sort(function (x, y) { return x.t - y.t; });
        var prev = a;
        for (var hi = 0; hi < hits.length; hi++) { addEdge(prev, hits[hi].point, 'boundary'); prev = hits[hi].point; }
        addEdge(prev, b, 'boundary');
      }
    }

    /* ③ 折线按交点打断，只保留落在面内部的段（洞内/面外丢弃） */
    var cutSegCount = 0;
    for (var cj = 0; cj < cutSegs.length; cj++) {
      var c0 = cutSegs[cj][0], c1 = cutSegs[cj][1];
      var chits = [];
      for (var rj = 0; rj < rings.length; rj++) {
        var rg = rings[rj];
        for (var k = 0; k < rg.length; k++) {
          var hit = segIntersect(c0, c1, rg[k], rg[(k + 1) % rg.length]);
          if (hit) chits.push(hit);
        }
      }
      chits.sort(function (x, y) { return x.t - y.t; });
      var pts = [c0];
      for (var m = 0; m < chits.length; m++) pts.push(chits[m].point);
      pts.push(c1);
      for (var pi = 0; pi + 1 < pts.length; pi++) {
        var mid = [(pts[pi][0] + pts[pi + 1][0]) / 2, (pts[pi][1] + pts[pi + 1][1]) / 2];
        if (locate(mid, poly) !== 'inside') continue;
        addEdge(pts[pi], pts[pi + 1], 'cut');
        cutSegCount++;
      }
    }
    if (!cutSegCount) {
      push(errors, 'invalid-split-line', 'polyline', { reason: 'no-segment-inside-polygon' });
      return result(errors, warnings, { pieces: null, metrics: null });
    }

    /* ④ 邻接表按方位角排序（CCW） */
    var adj = [];
    for (var ni = 0; ni < nodes.length; ni++) adj.push([]);
    for (var ed = 0; ed < edges.length; ed++) {
      adj[edges[ed].u].push(edges[ed].v);
      adj[edges[ed].v].push(edges[ed].u);
    }
    for (var ai = 0; ai < adj.length; ai++) {
      (function (i) {
        adj[i].sort(function (p, q) {
          return Math.atan2(nodes[p][1] - nodes[i][1], nodes[p][0] - nodes[i][0])
            - Math.atan2(nodes[q][1] - nodes[i][1], nodes[q][0] - nodes[i][0]);
        });
      }(ai));
    }

    /* ⑤ 半边遍历取全部面 */
    var used = {};
    var faces = [];
    /* 遍历上限必须跟图规模走：每条有向边只被用一次，一个面最多 2|E| 步。
       写死 20000 会在「节点上两万」时把面截断成半圈，产出一堆假面 ——
       面积守恒能兜住（ok:false），但报出来的是「切成了五块」而不是「图太大」，误导人。 */
    var guardLimit = 2 * edges.length + 8;
    for (var u0 = 0; u0 < nodes.length; u0++) {
      for (var a0 = 0; a0 < adj[u0].length; a0++) {
        var v0 = adj[u0][a0];
        if (used[u0 + '>' + v0]) continue;
        var loop = [], from = u0, to = v0, guard = 0;
        while (guard++ < guardLimit) {
          used[from + '>' + to] = true;
          loop.push(nodes[from]);
          var list = adj[to];
          var back = list.indexOf(from);
          var nxt = list[(back - 1 + list.length) % list.length];   /* 顺时针下一条 = 有界面在左侧 */
          from = to; to = nxt;
          if (from === u0 && to === v0) break;
        }
        if (loop.length >= 3) faces.push(loop);
      }
    }

    /* ⑥ 归类：正环=块外边界，负环=洞或外部无限面 */
    var info = [];
    for (var fi = 0; fi < faces.length; fi++) {
      info.push({ ring: faces[fi], area: signedArea(faces[fi]), inner: ringInnerPoint(faces[fi]) });
    }
    var pos = [], negAll = [];
    for (var ii = 0; ii < info.length; ii++) {
      if (info[ii].area > eps) pos.push(info[ii]);
      else if (info[ii].area < -eps) negAll.push(info[ii]);
    }
    var isOuterFace = function (n) {
      if (!pos.length) return false;
      for (var i = 0; i < pos.length; i++) if (!pointInRing(pos[i].inner, n.ring)) return false;
      return true;
    };
    var neg = [];
    for (var nj = 0; nj < negAll.length; nj++) if (!isOuterFace(negAll[nj])) neg.push(negAll[nj]);

    var pieces = [];
    for (var pk = 0; pk < pos.length; pk++) {
      var P = pos[pk];
      if (locate(P.inner, poly) === 'outside') continue;         /* 洞内部等：不是本面的块 */
      var holes = [];
      for (var nh = 0; nh < neg.length; nh++) {
        var N = neg[nh];
        if (Math.abs(N.area) >= P.area) continue;
        if (!pointInRing(N.inner, P.ring)) continue;
        holes.push(N.ring);
      }
      holes.sort(function (x, y) { return Math.abs(signedArea(y)) - Math.abs(signedArea(x)); });
      var holeArea = 0;
      for (var hh = 0; hh < holes.length; hh++) holeArea += signedArea(holes[hh]);
      pieces.push({
        outer: canonicalRing(P.ring),
        holes: holes.map(canonicalRing),
        areaM2: P.area + holeArea
      });
    }

    /* ⑦ 判据 */
    pieces.sort(function (x, y) { return y.areaM2 - x.areaM2; });
    var areaAfter = 0;
    for (var q = 0; q < pieces.length; q++) areaAfter += pieces[q].areaM2;
    var tol = areaTolerance(norm.areaM2, opt);
    var metrics = {
      areaBeforeM2: norm.areaM2,
      areaAfterM2: areaAfter,
      areaDeltaM2: areaAfter - norm.areaM2,
      toleranceM2: tol,
      pieceCount: pieces.length,
      piecesAreaM2: pieces.map(function (p) { return p.areaM2; }),
      overlapAreaM2: 0,
      cutSegments: cutSegCount,
      nodes: nodes.length,
      edges: edges.length,
      faces: faces.length
    };

    if (pieces.length !== 2) {
      push(errors, 'split-not-two-faces', 'polyline', {
        reason: pieces.length < 2 ? 'cut-does-not-divide' : 'cut-produces-more-than-two',
        pieces: pieces.length,
        areas: metrics.piecesAreaM2
      });
      return result(errors, warnings, { pieces: pieces, metrics: metrics });
    }

    /* 碎片：面积低于门槛的块不算有效子面 */
    var tiny = [];
    for (var t = 0; t < pieces.length; t++) if (pieces[t].areaM2 <= tol) tiny.push(t);
    if (tiny.length) {
      push(errors, 'split-produces-sliver', 'polyline', {
        reason: 'piece-below-area-tolerance', indices: tiny,
        areas: metrics.piecesAreaM2, toleranceM2: tol
      });
      return result(errors, warnings, { pieces: pieces, metrics: metrics });
    }

    /* 面积守恒 */
    if (Math.abs(metrics.areaDeltaM2) > tol) {
      push(errors, 'area-not-conserved', 'polyline', {
        reason: 'sum-mismatch',
        areaBeforeM2: norm.areaM2, areaAfterM2: areaAfter,
        deltaM2: metrics.areaDeltaM2, toleranceM2: tol
      });
      return result(errors, warnings, { pieces: pieces, metrics: metrics });
    }

    /* 两块不许有面积重叠（共享边界合法）。重叠面积需要布尔求交，这里只判定「有没有」，
       真数值写 null 而不是 0 —— 写 0 会让人以为算过了。 */
    var overlap = piecesOverlap(pieces[0], pieces[1]);
    metrics.overlapAreaM2 = overlap ? null : 0;
    if (overlap) {
      push(errors, 'area-not-conserved', 'polyline', {
        reason: 'pieces-overlap',
        at: overlap.at, overlapAreaM2: null,
        note: '两块有面积重叠（共享边界不算）；重叠面积需布尔求交，此处只判定存在'
      });
      return result(errors, warnings, { pieces: pieces, metrics: metrics });
    }

    return result(errors, warnings, { pieces: pieces, metrics: metrics });
  }

  function canonicalRing(ring) {
    /* 去掉首尾重复点与共线中间点；不改方向（方向已由遍历决定） */
    var out = [], i, n = ring.length;
    for (i = 0; i < n; i++) {
      var p = ring[i];
      if (out.length && dist(out[out.length - 1], p) <= 1e-9) continue;
      out.push([p[0], p[1]]);
    }
    if (out.length > 1 && dist(out[0], out[out.length - 1]) <= 1e-9) out.pop();
    return out;
  }

  function areaTolerance(areaBefore, opt) {
    if (isFiniteNum(opt.areaToleranceM2)) return opt.areaToleranceM2;
    return Math.max(AREA_TOL_ABS_M2, Math.abs(areaBefore) * AREA_TOL_REL);
  }

  /* 两块是否面积重叠：外环相交、或某块的洞被另一块占住 */
  function piecesOverlap(a, b) {
    var probe = ringsOverlapArea(a.outer, b.outer);
    if (probe) return probe;
    for (var i = 0; i < a.holes.length; i++) {
      probe = ringsOverlapArea(a.holes[i], b.outer);
      if (probe) return probe;
    }
    for (var j = 0; j < b.holes.length; j++) {
      probe = ringsOverlapArea(b.holes[j], a.outer);
      if (probe) return probe;
    }
    return null;
  }

  /* 切割预览：只算不改；判据不满足时 ok:false，但 pieces/metrics 仍返回便于诊断。 */
  function splitPreview(polygon, polyline, options) {
    return cut(polygon, polyline, options);
  }

  /* 切割提交：与预览同一套计算，但把 warnings 也当阻断项（提交必须干净）。 */
  function splitCommit(polygon, polyline, options) {
    var res = cut(polygon, polyline, options);
    if (res.ok && res.warnings.length) {
      var errors = res.errors.slice();
      push(errors, 'split-has-warnings', 'polyline', { codes: res.warnings.map(function (w) { return w.code; }) });
      return { ok: false, errors: errors, warnings: res.warnings, pieces: res.pieces, metrics: res.metrics };
    }
    return res;
  }

  /* [v1164 用户拍板「自由画多边形划分」] 闭合多边形不是一条「切开的线」：
     cut() 的开折线半边遍历会把内环当成洞吃掉，只返回 1 块（实测 100×100 面内画
     40×40 闭合环 → pieces=1），所以单独走这条路径。语义＝在目标区内画一个闭合环，
     环内成为新分区；面积必须守恒，否则宁可拒绝也不产出带细缝的伪分区。
     [v1167 贴边] 山地分区一边贴地块线是常态：顶点距父区边界 ≤ hugToleranceM
     （默认 HUG_TOL_M=3m）先投影吸附到边界上；「两端都落在父区同一条边界段上」
     的边视为贴边共线段放行。余区不再一律以洞表达——把父区边界（在接触点处打断）
     与吸附环的无向边放进同一个边袋、成对抵消后沿边界缝合成实心环；不贴边时仍走
     洞路径。余区与新分区来自同一份吸附坐标、互为精确补集，面积守恒天然成立。
     与边界只一点相触（余区在该点被捏成非简单面）仍拒绝。 */

  function projOnSeg(p, a, b) {
    var vx = b[0] - a[0], vy = b[1] - a[1];
    var wx = p[0] - a[0], wy = p[1] - a[1];
    var L2 = vx * vx + vy * vy;
    var t = L2 > 0 ? (wx * vx + wy * vy) / L2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var q = [a[0] + vx * t, a[1] + vy * t];
    return { pt: q, d: dist(p, q) };
  }

  function nearestBoundaryDist(p, parent) {
    var rings = [parent.outer].concat(parent.holes);
    var best = Infinity;
    for (var j = 0; j < rings.length; j++) {
      for (var k = 0; k < rings[j].length; k++) {
        var d = projOnSeg(p, rings[j][k], rings[j][(k + 1) % rings[j].length]).d;
        if (d < best) best = d;
      }
    }
    return best;
  }

  function snapRingToBoundary(ring, parent, tol) {
    var out = [], snapped = 0;
    for (var i = 0; i < ring.length; i++) {
      var d = nearestBoundaryDist(ring[i], parent);
      if (d <= tol) {
        /* 吸附：投影到最近边界段上 */
        var rings = [parent.outer].concat(parent.holes);
        var best = null;
        for (var j = 0; j < rings.length; j++) {
          for (var k = 0; k < rings[j].length; k++) {
            var pr = projOnSeg(ring[i], rings[j][k], rings[j][(k + 1) % rings[j].length]);
            if (!best || pr.d < best.d) best = pr;
          }
        }
        out.push([best.pt[0], best.pt[1]]);
        snapped++;
      } else {
        out.push([ring[i][0], ring[i][1]]);
      }
    }
    return { ring: out, snapped: snapped };
  }

  /* 两端都落在父区同一条边界段上（距离 ≤ eps）⇒ 该边是贴边共线段 */
  function edgeHugsBoundary(a, b, parent, eps) {
    var rings = [parent.outer].concat(parent.holes);
    for (var j = 0; j < rings.length; j++) {
      var rg = rings[j];
      for (var k = 0; k < rg.length; k++) {
        if (projOnSeg(a, rg[k], rg[(k + 1) % rg.length]).d > eps) continue;
        if (projOnSeg(b, rg[k], rg[(k + 1) % rg.length]).d <= eps) return true;
      }
    }
    return false;
  }

  /* 父区各环在接触点处打断（接触点恰为环端点时不重复插入） */
  function splitParentRingsAt(parent, contactPts) {
    var rings = [parent.outer].concat(parent.holes);
    var out = [];
    for (var j = 0; j < rings.length; j++) {
      var rg = rings[j], acc = [];
      for (var k = 0; k < rg.length; k++) {
        var a = rg[k], b = rg[(k + 1) % rg.length];
        acc.push([a[0], a[1]]);
        var hits = [];
        for (var c = 0; c < contactPts.length; c++) {
          var pr = projOnSeg(contactPts[c], a, b);
          if (pr.d <= 1e-7 && dist(pr.pt, a) > 1e-9 && dist(pr.pt, b) > 1e-9) {
            hits.push({ t: dist(a, pr.pt), pt: pr.pt });
          }
        }
        hits.sort(function (x, y) { return x.t - y.t; });
        for (var h = 0; h < hits.length; h++) acc.push([hits[h].pt[0], hits[h].pt[1]]);
      }
      out.push(acc);
    }
    return out;
  }

  /* count==1 的无向边按端点缝合成若干闭环；任一点连接数 ≠2 或走不完 ⇒ null */
  function stitchLoops(edges) {
    var keyOf = function (p) { return Math.round(p[0] * 1e6) + ',' + Math.round(p[1] * 1e6); };
    var byKey = Object.create(null);
    for (var i = 0; i < edges.length; i++) {
      var kp = keyOf(edges[i].p), kq = keyOf(edges[i].q);
      (byKey[kp] = byKey[kp] || []).push(i);
      (byKey[kq] = byKey[kq] || []).push(i);
    }
    var used = edges.map(function () { return false; });
    var loops = [];
    for (var start = 0; start < edges.length; start++) {
      if (used[start]) continue;
      used[start] = true;
      var loop = [edges[start].p, edges[start].q];
      var entryKey = keyOf(edges[start].p), cur = keyOf(edges[start].q);
      var guard = 0;
      while (cur !== entryKey) {
        if (++guard > edges.length + 2) return null;
        var cands = (byKey[cur] || []).filter(function (e) { return !used[e]; });
        if (cands.length !== 1) return null;
        var ei = cands[0];
        used[ei] = true;
        var e = edges[ei];
        var nxt = keyOf(e.p) === cur ? e.q : e.p;
        loop.push(nxt);
        cur = keyOf(nxt);
      }
      loops.push(loop);
    }
    return loops;
  }

  /* 闭环分类成余区：最大环为外环，其余必须落在其内部（作洞）；多块互不包含 ⇒ 拒绝 */
  function loopsToRemainder(loops, errors) {
    if (!loops || !loops.length) { push(errors, 'ring-hug-failed', 'ring', { reason: 'remainder-not-simple' }); return null; }
    var areas = loops.map(function (l) { return Math.abs(signedArea(l)); });
    var order = loops.map(function (_, idx) { return idx; }).sort(function (x, y) { return areas[y] - areas[x]; });
    var outer = loops[order[0]];
    var holes = [];
    for (var i = 1; i < order.length; i++) {
      if (pointInRing(loops[order[i]][0], outer)) holes.push(loops[order[i]]);
      else { push(errors, 'ring-hug-failed', 'ring', { reason: 'remainder-multiple-parts' }); return null; }
    }
    return { outer: outer, holes: holes };
  }

  function splitByRing(polygon, ring, options) {
    var opt = options || {}, errors = [], warnings = [];
    var norm = normalizePolygon(polygon, { at: 'polygon' });
    errors.push.apply(errors, norm.errors);
    var vr = validateRing(ring, { at: 'ring', orientation: 'ccw' });
    errors.push.apply(errors, vr.errors);
    if (!norm.polygon || !vr.ring) return result(errors, warnings, { pieces: null, metrics: null });

    var parent = norm.polygon;
    var hugTol = isFiniteNum(opt.hugToleranceM) ? opt.hugToleranceM : HUG_TOL_M;
    var i, j, k;

    /* [v1167] 贴边吸附：距父区边界 ≤ hugTol 的顶点投影吸附到边界上 */
    var snap = snapRingToBoundary(vr.ring, parent, hugTol);
    var contact = snap.snapped > 0;
    var inner, ringArea;
    if (contact) {
      var vr2 = validateRing(canonicalRing(snap.ring), { at: 'ring', orientation: 'ccw' });
      if (!vr2.ring) {
        push(errors, 'invalid-ring', 'ring', { reason: 'snap-invalid' });
        return result(errors, warnings, { pieces: null, metrics: null });
      }
      inner = vr2.ring;
      ringArea = vr2.areaM2;
    } else {
      inner = vr.ring;
      ringArea = vr.areaM2;
    }

    /* 未吸附的顶点必须严格落在父面内部（洞里、面上、面外都不算） */
    for (i = 0; i < inner.length; i++) {
      if (nearestBoundaryDist(inner[i], parent) > hugTol && locate(inner[i], parent) !== 'inside') {
        push(errors, 'ring-outside-parent', 'ring[' + i + ']', { reason: 'vertex-not-inside' });
        return result(errors, warnings, { pieces: null, metrics: null });
      }
    }
    /* 边采样挡住「顶点都在内、边却跨出去又回来」；非贴边不许真越过父区边界 */
    var boundary = [parent.outer].concat(parent.holes);
    for (i = 0; i < inner.length; i++) {
      var a = inner[i], b = inner[(i + 1) % inner.length];
      if (edgeHugsBoundary(a, b, parent, 1e-7)) continue;   /* 贴边共线段放行 */
      for (k = 1; k <= 3; k++) {
        var t = k / 4;
        var mid = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (locate(mid, parent) !== 'inside') {
          push(errors, 'ring-outside-parent', 'ring[' + i + ']', { reason: 'edge-sample-not-inside', t: t });
          return result(errors, warnings, { pieces: null, metrics: null });
        }
      }
      for (j = 0; j < boundary.length; j++) {
        var br = boundary[j];
        for (k = 0; k < br.length; k++) {
          if (crossesProperly(a, b, br[k], br[(k + 1) % br.length])) {
            push(errors, 'ring-crosses-boundary', 'ring[' + i + ']', { reason: 'crosses-parent-ring' });
            return result(errors, warnings, { pieces: null, metrics: null });
          }
        }
      }
    }
    if (!(ringArea > SLIVER_AREA_M2) || !(norm.areaM2 - ringArea > SLIVER_AREA_M2)) {
      push(errors, 'ring-consumes-parent', 'ring', { reason: 'no-remainder', ringAreaM2: ringArea, parentAreaM2: norm.areaM2 });
      return result(errors, warnings, { pieces: null, metrics: null });
    }

    var remainder;
    if (!contact) {
      var hole = inner.slice().reverse();   /* 洞按 cw 规范化 */
      var rest = normalizePolygon({ outer: parent.outer, holes: parent.holes.concat([hole]) }, { at: 'remainder' });
      errors.push.apply(errors, rest.errors);
      if (!rest.polygon || errors.length) return result(errors, warnings, { pieces: null, metrics: null });
      remainder = { outer: canonicalRing(rest.polygon.outer), holes: rest.polygon.holes.map(canonicalRing), areaM2: rest.areaM2 };
    } else {
      /* 边袋扣减：父区边界（接触点处打断）+ 吸附环的无向边入袋、成对抵消，
         剩余边缝合成余区（贴边切割的余区沿边界缝合，不是洞） */
      /* [v1167] 捏点拒绝：接触顶点若没有任何贴边共线边与之相连，余区在该点
         被捏成非简单面（边袋会把这种退化当成「外环+洞」放行，必须显式拦） */
      for (i = 0; i < inner.length; i++) {
        if (nearestBoundaryDist(inner[i], parent) > 1e-7) continue;
        var hugIncident = edgeHugsBoundary(inner[i], inner[(i + 1) % inner.length], parent, 1e-7) ||
          edgeHugsBoundary(inner[(i - 1 + inner.length) % inner.length], inner[i], parent, 1e-7);
        if (!hugIncident) {
          push(errors, 'ring-hug-failed', 'ring[' + i + ']', { reason: 'boundary-kiss' });
          return result(errors, warnings, { pieces: null, metrics: null });
        }
      }
      var contactPts = [];
      for (i = 0; i < inner.length; i++) {
        if (nearestBoundaryDist(inner[i], parent) <= 1e-7) contactPts.push(inner[i]);
      }
      var splitRings = splitParentRingsAt(parent, contactPts);
      var bag = Object.create(null);
      var addEdge = function (p, q) {
        var ka = Math.round(p[0] * 1e6) + ',' + Math.round(p[1] * 1e6);
        var kb = Math.round(q[0] * 1e6) + ',' + Math.round(q[1] * 1e6);
        var key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        if (bag[key]) bag[key].count++;
        else bag[key] = { p: [p[0], p[1]], q: [q[0], q[1]], count: 1 };
      };
      splitRings.forEach(function (rg) {
        for (var s = 0; s < rg.length; s++) addEdge(rg[s], rg[(s + 1) % rg.length]);
      });
      for (var e2 = 0; e2 < inner.length; e2++) addEdge(inner[e2], inner[(e2 + 1) % inner.length]);
      var restEdges = [];
      for (var bagKey in bag) if (bag[bagKey].count === 1) restEdges.push(bag[bagKey]);
      var hugPoly = loopsToRemainder(stitchLoops(restEdges), errors);
      if (!hugPoly || errors.length) return result(errors, warnings, { pieces: null, metrics: null });
      var normHug = normalizePolygon({ outer: hugPoly.outer, holes: hugPoly.holes }, { at: 'remainder' });
      errors.push.apply(errors, normHug.errors);
      if (!normHug.polygon || errors.length) return result(errors, warnings, { pieces: null, metrics: null });
      remainder = { outer: canonicalRing(normHug.polygon.outer), holes: normHug.polygon.holes.map(canonicalRing), areaM2: normHug.areaM2 };
    }

    var pieces = [
      remainder,
      { outer: canonicalRing(inner), holes: [], areaM2: ringArea }
    ];
    pieces.sort(function (x, y) { return y.areaM2 - x.areaM2; });
    var sum = pieces[0].areaM2 + pieces[1].areaM2;
    var tol = areaTolerance(norm.areaM2, opt);
    if (Math.abs(sum - norm.areaM2) > tol) {
      push(errors, 'area-not-conserved', 'pieces', { reason: 'split-area-mismatch', expectedM2: norm.areaM2, gotM2: sum, toleranceM2: tol });
      return result(errors, warnings, { pieces: null, metrics: null });
    }
    return result(errors, warnings, {
      pieces: pieces,
      metrics: {
        areaBeforeM2: norm.areaM2,
        areaAfterM2: sum,
        areaDeltaM2: sum - norm.areaM2,
        toleranceM2: tol,
        pieceCount: 2,
        ringAreaM2: ringArea,
        snappedVertices: snap.snapped,
        mode: contact ? 'boundary-hug' : 'hole'
      }
    });
  }

  /* ── 分区校验（与园区/禁布区/其他区的关系） ─────────────────────────── */

  /**
   * @param {Object} zone {id,name,polygon,targetAreaM2,locked,valveId,status}
   * @param {Object} options {site, others, lockedOriginal, toleranceM}
   *   site = {boundary:{outer,holes}, features:[{id,kind,geometry,locked,excludeFromIrrigation}]}
   *   others = 已提交的其它 zone（用于重叠检查）
   *   lockedOriginal = 该区锁定前的几何（锁定的区不许改）
   */
  function validateZone(zone, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    if (!isObj(zone)) { push(errors, 'invalid-zone', 'zone', { reason: 'not-an-object' }); return result(errors, warnings, { zone: null, areaM2: null, metrics: null }); }
    if (typeof zone.id !== 'string' || !zone.id) { push(errors, 'invalid-zone', 'zone.id', { reason: 'missing-id' }); }

    var norm = normalizePolygon(zone.polygon, { at: 'zone.polygon' });
    errors.push.apply(errors, norm.errors);
    if (!norm.polygon) return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    var poly = norm.polygon;

    /* 锁定区不许改几何 */
    if (zone.locked === true && isObj(opt.lockedOriginal)) {
      var orig = normalizePolygon(opt.lockedOriginal, { at: 'lockedOriginal' });
      if (orig.polygon && !samePolygon(poly, orig.polygon, opt.toleranceM)) {
        push(errors, 'zone-locked', 'zone.polygon', { reason: 'locked-geometry-changed', zoneId: zone.id });
      }
    }

    /* 不越出园区有效面 */
    if (isObj(opt.site)) {
      var siteRes = normalizePolygon(opt.site.boundary, { at: 'site.boundary' });
      if (siteRes.polygon) {
        var out = geometryOutside(poly, siteRes.polygon);
        if (out.outside) {
          push(errors, 'outside-site', 'zone.polygon', {
            reason: out.reason, zoneId: zone.id,
            vertexOutside: out.vertexOutside, sampleOutside: out.sampleOutside,
            crossings: out.crossings, coveredHoles: out.coveredHoles
          });
        }
      }
    }

    /* [阶段 2] 块隔离：zone.componentId 必须对应当前 components[]，轮廓完全在所属块内，
       与其它块的分区零重叠、零共边；opt.components 未传时保持原有行为逐字节兼容。 */
    var components = opt.components || (isObj(opt.site) && opt.site.components) || null;
    var comp = null;
    if (components) {
      if (!isDenseArray(components)) {
        push(errors, 'invalid-components', 'options.components', { reason: 'not-an-array' });
      } else if (typeof zone.componentId !== 'string' || !zone.componentId) {
        push(errors, 'component-not-found', 'zone.componentId', { reason: 'missing-componentId', zoneId: zone.id });
      } else {
        for (var ci = 0; ci < components.length; ci++) {
          if (components[ci] && components[ci].id === zone.componentId) { comp = components[ci]; break; }
        }
        if (!comp) {
          push(errors, 'component-not-found', 'zone.componentId', { reason: 'unknown-componentId', zoneId: zone.id, componentId: zone.componentId });
        } else if (typeof opt.componentId === 'string' && opt.componentId !== zone.componentId) {
          push(errors, 'component-mismatch', 'zone.componentId', {
            reason: 'not-in-target-component', zoneId: zone.id,
            componentId: zone.componentId, expectedComponentId: opt.componentId
          });
        } else {
          var cn = normalizePolygon(comp.polygon, { at: 'components[' + ci + '].polygon' });
          if (cn.polygon) {
            var compOut = geometryOutside(poly, cn.polygon);
            if (compOut.outside) {
              push(errors, 'outside-component', 'zone.polygon', {
                reason: compOut.reason, zoneId: zone.id, componentId: comp.id,
                vertexOutside: compOut.vertexOutside, sampleOutside: compOut.sampleOutside,
                crossings: compOut.crossings, coveredHoles: compOut.coveredHoles
              });
            }
          }
        }
      }
    }

    /* 不与其他已提交区重叠 */
    if (isDenseArray(opt.others)) {
      var crossTol = isFiniteNum(opt.componentIsolationTolM) ? opt.componentIsolationTolM : SNAP_TOL_M;
      for (var i = 0; i < opt.others.length; i++) {
        var other = opt.others[i];
        if (!isObj(other) || other.id === zone.id) continue;
        var on = normalizePolygon(other.polygon, { at: 'others[' + i + '].polygon' });
        if (!on.polygon) continue;
        var ov = polygonOverlap(poly, on.polygon);
        if (ov) {
          push(errors, 'zone-overlap', 'zone.polygon', {
            reason: 'interior-overlap', zoneId: zone.id, otherId: other.id, at: ov.at
          });
        }
        if (comp && typeof other.componentId === 'string' && other.componentId !== comp.id) {
          var crossEdges = findSharedEdges(poly, on.polygon, crossTol);
          if (crossEdges.length) {
            push(errors, 'cross-component-edge', 'zone.polygon', {
              reason: 'shared-edge-across-components', zoneId: zone.id, otherId: other.id,
              componentId: comp.id, otherComponentId: other.componentId, sharedCount: crossEdges.length
            });
          }
        }
      }
    }

    var area = norm.areaM2;
    var metrics = {
      zoneId: zone.id,
      areaM2: area,
      areaMu: area / 666.67,
      targetAreaM2: isFiniteNum(zone.targetAreaM2) ? zone.targetAreaM2 : null,
      targetDeltaM2: isFiniteNum(zone.targetAreaM2) ? area - zone.targetAreaM2 : null,
      targetDeltaRatio: isFiniteNum(zone.targetAreaM2) && zone.targetAreaM2 > 0
        ? area / zone.targetAreaM2 - 1 : null,
      holes: poly.holes.length,
      extentM: bboxOf(poly.outer).max
    };
    /* 目标面积只是提示，绝不自动移动边界（契约 §2.2） */
    if (metrics.targetDeltaRatio !== null && Math.abs(metrics.targetDeltaRatio) > 0.05) {
      push(warnings, 'target-area-off', 'zone.targetAreaM2', {
        reason: 'beyond-5-percent', targetAreaM2: zone.targetAreaM2, areaM2: area,
        deltaRatio: metrics.targetDeltaRatio, note: '仅提示，未自动调整边界'
      });
    }

    var out2 = {
      id: zone.id,
      name: typeof zone.name === 'string' ? zone.name : null,
      componentId: zone.componentId === undefined ? null : zone.componentId,
      polygon: poly,
      areaM2: area,
      targetAreaM2: isFiniteNum(zone.targetAreaM2) ? zone.targetAreaM2 : null,
      locked: zone.locked === true,
      valveId: zone.valveId === undefined ? null : zone.valveId,
      status: typeof zone.status === 'string' ? zone.status : 'draft'
    };
    return result(errors, warnings, { zone: out2, areaM2: area, metrics: metrics });
  }

  /* 拖动共享顶点：同位置的相邻分区一同移动，提交前整体验证。 */
  function moveSharedVertex(zones, zoneId, vertexIndex, destination, site) {
    var errors = [], warnings = [];
    var nextPoint = toPoint(destination);
    if (!Array.isArray(zones) || !nextPoint) {
      push(errors, 'invalid-vertex-move', 'destination', { reason: 'invalid-input' });
      return result(errors, warnings, { zones: null });
    }
    var target = zones.find(function (z) { return z && z.id === zoneId; });
    var ring = target && target.polygon && target.polygon.outer;
    if (!Array.isArray(ring) || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= ring.length) {
      push(errors, 'invalid-vertex-move', 'vertexIndex', { reason: 'missing-vertex' });
      return result(errors, warnings, { zones: null });
    }
    if (target.locked) {
      push(errors, 'zone-locked', 'zone.polygon', { zoneId: zoneId });
      return result(errors, warnings, { zones: null });
    }
    var origin = toPoint(ring[vertexIndex]);
    if (!origin) {
      push(errors, 'invalid-vertex-move', 'vertexIndex', { reason: 'invalid-origin' });
      return result(errors, warnings, { zones: null });
    }
    if (dist(origin, nextPoint) <= 1e-9) return result(errors, warnings, { zones: zones, changedZoneIds: [] });
    /* [阶段 2] 跨块顶点硬拒绝：不联动其它有效块的顶点 */
    if (typeof target.componentId === 'string' && target.componentId) {
      for (var xi = 0; xi < zones.length; xi++) {
        var oz = zones[xi];
        if (!oz || oz.id === zoneId || oz.componentId === target.componentId) continue;
        var orings = oz.polygon ? [oz.polygon.outer].concat(oz.polygon.holes || []) : [];
        for (var ori = 0; ori < orings.length; ori++) {
          for (var ov = 0; ov < orings[ori].length; ov++) {
            if (dist(orings[ori][ov], origin) <= 1e-6) {
              push(errors, 'cross-component-vertex', 'zones[' + xi + '].polygon', {
                reason: 'vertex-belongs-to-another-component', zoneId: zoneId,
                otherId: oz.id, componentId: target.componentId, otherComponentId: oz.componentId
              });
              return result(errors, warnings, { zones: null });
            }
          }
        }
      }
    }
    var next = zones.map(function (z) {
      return Object.assign({}, z, { polygon: {
        outer: z.polygon.outer.map(function (p) { return [p[0], p[1]]; }),
        holes: (z.polygon.holes || []).map(function (h) { return h.map(function (p) { return [p[0], p[1]]; }); })
      } });
    });
    var changed = [];
    for (var i = 0; i < zones.length; i++) {
      var original = zones[i], candidate = next[i], touched = false;
      var rings = [candidate.polygon.outer].concat(candidate.polygon.holes);
      for (var h = 0; h < rings.length; h++) {
        var r = rings[h];
        for (var k = 0; k < r.length; k++) {
          if (dist(r[k], origin) > 1e-6) continue;
          if (h > 0 || original.locked) {
            push(errors, original.locked ? 'zone-locked' : 'invalid-vertex-move', 'zones[' + i + '].polygon', { reason: 'shared-vertex-not-movable', zoneId: original.id });
            return result(errors, warnings, { zones: null });
          }
          r[k] = [nextPoint[0], nextPoint[1]];
          touched = true;
        }
      }
      if (touched) changed.push(original.id);
      else {
        /* 另一分区的边经过此点但未在此打断，移动将形成 T 形缝。 */
        var edge = candidate.polygon.outer;
        for (var e = 0; e < edge.length; e++) {
          if (pointOnSegment(origin, edge[e], edge[(e + 1) % edge.length], 1e-6)) {
            push(errors, 'invalid-vertex-move', 'zones[' + i + '].polygon', { reason: 'shared-edge-without-vertex', zoneId: original.id });
            return result(errors, warnings, { zones: null });
          }
        }
      }
    }
    for (var j = 0; j < next.length; j++) {
      var checked = validateZone(next[j], { site: site, others: next.filter(function (_, n) { return n !== j; }) });
      if (!checked.ok) {
        errors.push.apply(errors, checked.errors);
        return result(errors, warnings, { zones: null });
      }
      next[j] = checked.zone;
    }
    if (site && site.boundary) {
      var siteArea = areaM2(site.boundary);
      var beforeArea = zones.reduce(function (sum, z) { return sum + areaM2(z.polygon); }, 0);
      var afterArea = next.reduce(function (sum, z) { return sum + areaM2(z.polygon); }, 0);
      var tolerance = Math.max(AREA_TOL_ABS_M2, siteArea * AREA_TOL_REL);
      if (Math.abs(beforeArea - siteArea) <= tolerance && Math.abs(afterArea - siteArea) > tolerance) {
        push(errors, 'area-not-conserved', 'zones', { reason: 'covered-site-would-have-gap', beforeAreaM2: beforeArea, afterAreaM2: afterArea });
        return result(errors, warnings, { zones: null });
      }
    }
    return result(errors, warnings, { zones: next, changedZoneIds: changed });
  }

  /* ── 顶点增删（v1171：把在线地图「⊕ 加点 / 拖到邻点合并」搬到山地分区） ──────
     与 moveSharedVertex 共用同一套共享点口径：一处改动必须同步到所有共点分区，
     否则相邻分区会出现 T 形缝（moveSharedVertex 的 shared-edge-without-vertex 就是拦这个）。
     两个函数都不改入参；锁定区一律拒绝；洞顶点一律拒绝；改后逐区 validateZone + 面积守恒。 */

  function cloneZonesForVertexEdit(zones) {
    return zones.map(function (z) {
      return Object.assign({}, z, { polygon: {
        outer: z.polygon.outer.map(function (p) { return [p[0], p[1]]; }),
        holes: (z.polygon.holes || []).map(function (h) { return h.map(function (p) { return [p[0], p[1]]; }); })
      } });
    });
  }

  /* 校验改动后的 zones：逐区 validateZone + 若原来覆盖园区则仍须覆盖（面积守恒）。 */
  function verifyVertexEdit(zones, next, site, errors) {
    for (var j = 0; j < next.length; j++) {
      var checked = validateZone(next[j], { site: site, others: next.filter(function (_, n) { return n !== j; }) });
      if (!checked.ok) { errors.push.apply(errors, checked.errors); return result(errors, [], { zones: null }); }
      next[j] = checked.zone;
    }
    if (site && site.boundary) {
      var siteArea = areaM2(site.boundary);
      var beforeArea = zones.reduce(function (sum, z) { return sum + areaM2(z.polygon); }, 0);
      var afterArea = next.reduce(function (sum, z) { return sum + areaM2(z.polygon); }, 0);
      var tol = Math.max(AREA_TOL_ABS_M2, siteArea * AREA_TOL_REL);
      if (Math.abs(beforeArea - siteArea) <= tol && Math.abs(afterArea - siteArea) > tol) {
        push(errors, 'area-not-conserved', 'zones', { reason: 'vertex-edit-would-have-gap', beforeAreaM2: beforeArea, afterAreaM2: afterArea });
        return result(errors, [], { zones: null });
      }
    }
    return null;
  }

  /* 在 zoneId 的 outer[edgeIndex]→outer[edgeIndex+1] 之间插入 destination。
     若这条边被相邻分区共享（两端点同坐标、含反向），对方同位置也插入，保持共享联动。 */
  function insertSharedVertex(zones, zoneId, edgeIndex, destination, site) {
    var errors = [], warnings = [];
    var nextPoint = toPoint(destination);
    if (!Array.isArray(zones) || !nextPoint) {
      push(errors, 'invalid-vertex-insert', 'destination', { reason: 'invalid-input' });
      return result(errors, warnings, { zones: null });
    }
    var target = zones.find(function (z) { return z && z.id === zoneId; });
    var ring = target && target.polygon && target.polygon.outer;
    if (!Array.isArray(ring) || !Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= ring.length) {
      push(errors, 'invalid-vertex-insert', 'edgeIndex', { reason: 'missing-edge' });
      return result(errors, warnings, { zones: null });
    }
    if (target.locked) { push(errors, 'zone-locked', 'zone.polygon', { zoneId: zoneId }); return result(errors, warnings, { zones: null }); }
    var a = toPoint(ring[edgeIndex]), b = toPoint(ring[(edgeIndex + 1) % ring.length]);
    if (!a || !b) { push(errors, 'invalid-vertex-insert', 'edgeIndex', { reason: 'invalid-endpoint' }); return result(errors, warnings, { zones: null }); }
    /* 新点若有任一分区的洞顶点同坐标 ⇒ 破坏洞，拒绝。 */
    for (var hi = 0; hi < zones.length; hi++) {
      var holes = (zones[hi].polygon && zones[hi].polygon.holes) || [];
      for (var hk = 0; hk < holes.length; hk++) {
        for (var hp = 0; hp < holes[hk].length; hp++) {
          if (dist(toPoint(holes[hk][hp]) || [Infinity, Infinity], nextPoint) <= 1e-6) {
            push(errors, 'invalid-vertex-insert', 'destination', { reason: 'hole-vertex', zoneId: zones[hi].id });
            return result(errors, warnings, { zones: null });
          }
        }
      }
    }
    var next = cloneZonesForVertexEdit(zones);
    var changed = [];
    var ti = next.findIndex(function (z) { return z.id === zoneId; });
    next[ti].polygon.outer.splice(edgeIndex + 1, 0, [nextPoint[0], nextPoint[1]]);
    changed.push(zoneId);
    /* 共享边联动：任何分区 outer 上一条边两端与 a/b 同坐标（含反向）⇒ 同位置插入。 */
    for (var i = 0; i < next.length; i++) {
      if (next[i].id === zoneId) continue;
      var rg = next[i].polygon.outer;
      for (var k = 0; k < rg.length; k++) {
        var u = rg[k], v = rg[(k + 1) % rg.length];
        var shared = (dist(u, a) <= 1e-6 && dist(v, b) <= 1e-6) || (dist(u, b) <= 1e-6 && dist(v, a) <= 1e-6);
        if (!shared) continue;
        if (typeof target.componentId === 'string' && target.componentId && next[i].componentId !== target.componentId) {
          push(errors, 'cross-component-vertex', 'zones[' + i + '].polygon', {
            reason: 'shared-edge-across-components', zoneId: zoneId, otherId: zones[i].id,
            componentId: target.componentId, otherComponentId: zones[i].componentId
          });
          return result(errors, warnings, { zones: null });
        }
        if (zones[i].locked) { push(errors, 'zone-locked', 'zones[' + i + '].polygon', { zoneId: zones[i].id }); return result(errors, warnings, { zones: null }); }
        rg.splice(k + 1, 0, [nextPoint[0], nextPoint[1]]);
        changed.push(zones[i].id);
        break;
      }
    }
    var bad = verifyVertexEdit(zones, next, site, errors);
    if (bad) return bad;
    return result(errors, warnings, { zones: next, changedZoneIds: changed });
  }

  /* 删除 zoneId 的 outer[vertexIndex]；所有与它共点的分区 outer 顶点一起删。
     环将不足 3 点、锁定区、洞顶点同坐标 ⇒ 拒绝。 */
  function removeSharedVertex(zones, zoneId, vertexIndex, site) {
    var errors = [], warnings = [];
    if (!Array.isArray(zones)) { push(errors, 'invalid-vertex-remove', 'zones', { reason: 'not-an-array' }); return result(errors, warnings, { zones: null }); }
    var target = zones.find(function (z) { return z && z.id === zoneId; });
    var ring = target && target.polygon && target.polygon.outer;
    if (!Array.isArray(ring) || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= ring.length) {
      push(errors, 'invalid-vertex-remove', 'vertexIndex', { reason: 'missing-vertex' });
      return result(errors, warnings, { zones: null });
    }
    if (target.locked) { push(errors, 'zone-locked', 'zone.polygon', { zoneId: zoneId }); return result(errors, warnings, { zones: null }); }
    var origin = toPoint(ring[vertexIndex]);
    if (!origin) { push(errors, 'invalid-vertex-remove', 'vertexIndex', { reason: 'invalid-origin' }); return result(errors, warnings, { zones: null }); }
    var next = cloneZonesForVertexEdit(zones), changed = [];
    for (var i = 0; i < next.length; i++) {
      var holes = next[i].polygon.holes || [];
      for (var hk = 0; hk < holes.length; hk++) {
        for (var hp = 0; hp < holes[hk].length; hp++) {
          if (dist(holes[hk][hp], origin) <= 1e-6) {
            push(errors, 'invalid-vertex-remove', 'zones[' + i + '].polygon', { reason: 'hole-vertex', zoneId: zones[i].id });
            return result(errors, warnings, { zones: null });
          }
        }
      }
      var rg = next[i].polygon.outer, hits = [];
      for (var k = 0; k < rg.length; k++) if (dist(rg[k], origin) <= 1e-6) hits.push(k);
      if (!hits.length) continue;
      if (typeof target.componentId === 'string' && target.componentId && zones[i].componentId !== target.componentId) {
        push(errors, 'cross-component-vertex', 'zones[' + i + '].polygon', {
          reason: 'vertex-belongs-to-another-component', zoneId: zoneId, otherId: zones[i].id,
          componentId: target.componentId, otherComponentId: zones[i].componentId
        });
        return result(errors, warnings, { zones: null });
      }
      if (zones[i].locked) { push(errors, 'zone-locked', 'zones[' + i + '].polygon', { zoneId: zones[i].id }); return result(errors, warnings, { zones: null }); }
      if (rg.length - hits.length < 3) { push(errors, 'invalid-vertex-remove', 'zones[' + i + '].polygon', { reason: 'ring-too-short', zoneId: zones[i].id }); return result(errors, warnings, { zones: null }); }
      for (var d = hits.length - 1; d >= 0; d--) rg.splice(hits[d], 1);
      changed.push(zones[i].id);
    }
    if (!changed.length) { push(errors, 'invalid-vertex-remove', 'vertexIndex', { reason: 'no-shared-vertex' }); return result(errors, warnings, { zones: null }); }
    var bad = verifyVertexEdit(zones, next, site, errors);
    if (bad) return bad;
    return result(errors, warnings, { zones: next, changedZoneIds: changed });
  }

  /* 点到线段的垂足（供 UI 把 ⊕ 手柄拖点吸附到边上，避免插点后面积变化）。 */
  function projectOnSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    if (l2 < 1e-24) return [a[0], a[1]];
    var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return [a[0] + dx * t, a[1] + dy * t];
  }

  function samePolygon(a, b, tolM) {
    var tol = isFiniteNum(tolM) ? tolM : 1e-6;
    if (a.holes.length !== b.holes.length) return false;
    if (!sameRing(a.outer, b.outer, tol)) return false;
    for (var i = 0; i < a.holes.length; i++) if (!sameRing(a.holes[i], b.holes[i], tol)) return false;
    return true;
  }

  /* 环等价 = 点数相同且按同一循环顺序逐点对齐（允许起点不同、方向相同） */
  function sameRing(a, b, tol) {
    if (a.length !== b.length) return false;
    for (var start = 0; start < b.length; start++) {
      var ok = true;
      for (var i = 0; i < a.length; i++) {
        if (dist(a[i], b[(start + i) % b.length]) > tol) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }

  /* 几何是否越出面（顶点 + 边采样 + 真穿越；与 A 包同一套判据口径） */
  function geometryOutside(geom, site) {
    var extent = Math.max(1, bboxOf(site.outer).max);
    var eps = extent * 1e-6;
    var verts = [geom.outer].concat(geom.holes);
    var vertexOutside = 0, sampleOutside = 0, crossings = [];
    var i, k;
    for (i = 0; i < verts.length; i++) {
      for (k = 0; k < verts[i].length; k++) {
        if (locate(verts[i][k], site) === 'outside') vertexOutside++;
      }
    }
    var step = Math.max(extent / 512, 1e-6);
    for (i = 0; i < verts.length; i++) {
      for (k = 0; k < verts[i].length; k++) {
        var a = verts[i][k], b = verts[i][(k + 1) % verts[i].length];
        var len = dist(a, b);
        if (!(len > 0)) continue;
        var pieces = Math.max(1, Math.min(256, Math.ceil(len / step)));
        for (var s = 0; s < pieces; s++) {
          var m = [a[0] + (b[0] - a[0]) * (s + 0.5) / pieces, a[1] + (b[1] - a[1]) * (s + 0.5) / pieces];
          if (locate(m, site) === 'outside') sampleOutside++;
        }
      }
    }
    var siteRings = [{ ring: site.outer, name: 'outer' }];
    for (i = 0; i < site.holes.length; i++) siteRings.push({ ring: site.holes[i], name: 'hole', index: i });
    /* [b0.7 v1379] 穿越判定的 orient 容差随坐标量级缩放：分区边贴着园区边（共线重叠/共享
       端点）在大坐标下 orient 残留 ~1e-8 噪声，零容差 crossesProperly 会把「贴边」误判成
       「真穿越」。容差 = L²×1e-13（L 为最大坐标绝对值）：比浮点噪声高 5 个数量级，
       比真实斜穿（sinθ×len²）低 4 个数量级；真正的越界仍由顶点/采样点检查兜底。 */
    var scaleL = 0;
    for (i = 0; i < verts.length; i++) {
      for (k = 0; k < verts[i].length; k++) {
        scaleL = Math.max(scaleL, Math.abs(verts[i][k][0]), Math.abs(verts[i][k][1]));
      }
    }
    for (i = 0; i < siteRings.length; i++) {
      for (k = 0; k < siteRings[i].ring.length; k++) {
        scaleL = Math.max(scaleL, Math.abs(siteRings[i].ring[k][0]), Math.abs(siteRings[i].ring[k][1]));
      }
    }
    var tolO = Math.max(1e-12, scaleL * scaleL * 1e-13);
    var orientT = function (a, b, c) {
      var v = orient(a, b, c);
      return Math.abs(v) <= tolO ? 0 : v;
    };
    var crossesProperT = function (a, b, c, d) {
      var o1 = orientT(a, b, c), o2 = orientT(a, b, d), o3 = orientT(c, d, a), o4 = orientT(c, d, b);
      return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
    };
    for (i = 0; i < verts.length; i++) {
      for (k = 0; k < verts[i].length; k++) {
        var e1 = verts[i][k], e2 = verts[i][(k + 1) % verts[i].length];
        for (var r = 0; r < siteRings.length; r++) {
          var sr = siteRings[r].ring;
          for (var j = 0; j < sr.length; j++) {
            if (crossesProperT(e1, e2, sr[j], sr[(j + 1) % sr.length])) {
              crossings.push({ boundary: siteRings[r].name, holeIndex: siteRings[r].index === undefined ? null : siteRings[r].index });
            }
          }
        }
      }
    }
    /* 「整个盖住一个洞」是边界检查抓不到的：分区四条边都在洞外、内部却把洞包了进去。
       判据是园区每个洞的代表点不能落在分区内部 —— 压住禁布区与越界同罪。 */
    var coveredHoles = [];
    for (i = 0; i < site.holes.length; i++) {
      if (locate(ringInnerPoint(site.holes[i]), geom) === 'inside') coveredHoles.push(i);
    }
    var outside = vertexOutside > 0 || sampleOutside > 0 || crossings.length > 0 || coveredHoles.length > 0;
    /* reason 优先级与 A 包 geometryBoundaryScan 一致：顶点越界最确定，先说它；
       顶点都在园内、只有边穿出去（跨凹口）才轮到 crossings。 */
    return {
      outside: outside,
      reason: coveredHoles.length ? 'covers-hole'
        : (vertexOutside ? 'vertex-outside'
          : (crossings.length ? 'edge-crosses-boundary' : 'edge-outside')),
      vertexOutside: vertexOutside, sampleOutside: sampleOutside,
      crossings: crossings, coveredHoles: coveredHoles
    };
  }

  /* ── 相邻边吸附 / 归一 ──────────────────────────────────────────────── */

  /**
   * 把相邻分区在容差内的顶点归一到同一坐标（共享边端点完全相同），
   * 归一后任何一块自交/退化 ⇒ 该聚类放弃并出声，不静默改坏几何。
   * @param {Array} zones [{id,polygon}]
   * @param {Object} options {toleranceM}
   */
  function snapSharedEdges(zones, options) {
    var opt = options || {};
    var tol = isFiniteNum(opt.toleranceM) ? opt.toleranceM : SNAP_TOL_M;
    var errors = [], warnings = [];
    if (!isDenseArray(zones)) {
      push(errors, 'invalid-zone', 'zones', { reason: 'not-an-array' });
      return result(errors, warnings, { zones: null, moved: [] });
    }
    /* 顶点表：锁定区的顶点**也要收进来**，但只当锚点（movable:false）。
       复审意见：只收非锁定顶点，会让「非锁定顶点靠近锁定区权威顶点」这件事不成立，
       共享边永远留着那条缝。锁定区的位置是权威，可动顶点应当吸到它身上。 */
    var refs = [];
    for (var zi = 0; zi < zones.length; zi++) {
      var z = zones[zi];
      if (!isObj(z)) continue;
      var movable = z.locked !== true;
      var ringRefs = [];
      if (isObj(z.polygon) && isDenseArray(z.polygon.outer)) ringRefs.push({ href: 'outer', ring: prepared(z.polygon.outer) });
      if (isObj(z.polygon) && isDenseArray(z.polygon.holes)) {
        for (var h = 0; h < z.polygon.holes.length; h++) {
          ringRefs.push({ href: 'holes', index: h, ring: prepared(z.polygon.holes[h]) });
        }
      }
      for (var r = 0; r < ringRefs.length; r++) {
        if (!ringRefs[r].ring) continue;
        for (var v = 0; v < ringRefs[r].ring.length; v++) {
          refs.push({ zi: zi, ringRef: ringRefs[r], vi: v, p: ringRefs[r].ring[v], movable: movable });
        }
      }
    }

    /* 聚类（简单并查集，顶点数量级几百，O(n²) 足够）。
       两个都是锚点时不必合并：谁也动不了，合在一起也没有可执行的动作。 */
    var parent = [];
    for (var i = 0; i < refs.length; i++) parent.push(i);
    var find = function (x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    var union = function (x, y) { var rx = find(x), ry = find(y); if (rx !== ry) parent[ry] = rx; };
    for (var m = 0; m < refs.length; m++) {
      for (var n = m + 1; n < refs.length; n++) {
        if (refs[m].zi === refs[n].zi) continue;                 /* 同区内部不吸附（那是自己的形状） */
        if (!refs[m].movable && !refs[n].movable) continue;
        /* [阶段 2] 不同有效块的顶点永不吸附联动 */
        var ca = zones[refs[m].zi].componentId, cb = zones[refs[n].zi].componentId;
        if ((typeof ca === 'string' || typeof cb === 'string') && ca !== cb) continue;
        if (dist(refs[m].p, refs[n].p) <= tol) union(m, n);
      }
    }
    var groups = {};
    for (var g = 0; g < refs.length; g++) {
      var key = find(g);
      if (!groups[key]) groups[key] = [];
      groups[key].push(g);
    }

    /* 吸附结果必须保住分区对象的其它字段（name/targetAreaM2/locked/valveId/status）——
       集成方拿它直接替换原数组，只回 id 与 polygon 等于把别的字段全丢了。
       锁定区原样返回，不复制也不再写。 */
    var patched = zones.map(function (zz) {
      if (!isObj(zz) || zz.locked === true) return zz;
      var copy = {};
      for (var key in zz) if (Object.prototype.hasOwnProperty.call(zz, key)) copy[key] = zz[key];
      copy.polygon = {
        outer: prepared(zz.polygon && zz.polygon.outer) || [],
        holes: (zz.polygon && isDenseArray(zz.polygon.holes) ? zz.polygon.holes : []).map(function (h) { return prepared(h) || []; })
      };
      return copy;
    });
    var moved = [];
    var brokenGeom = [], anchorConflict = [];
    for (var gk in groups) {
      if (!Object.prototype.hasOwnProperty.call(groups, gk)) continue;
      var members = groups[gk];
      var movers = [], anchors = [];
      for (var mi = 0; mi < members.length; mi++) {
        (refs[members[mi]].movable ? movers : anchors).push(members[mi]);
      }
      if (!movers.length) continue;                              /* 全是锚点：无事可做 */
      if (movers.length < 2 && !anchors.length) continue;        /* 孤立顶点：不动 */

      var target = null;
      if (anchors.length) {
        /* 有锁定锚点 ⇒ 目标点就是锚点位置（锁定区是权威，不取平均）。
           多个锚点位置不一致说明两个锁定区本身就错开了，此时谁让谁都不对，放弃并出声。 */
        var a0 = refs[anchors[0]].p;
        var conflict = null;
        for (var ai = 1; ai < anchors.length; ai++) {
          if (dist(refs[anchors[ai]].p, a0) > 1e-6) { conflict = refs[anchors[ai]].p; break; }
        }
        if (conflict) {
          anchorConflict.push({ at: [a0[0], a0[1]], other: conflict, zoneId: zones[refs[anchors[0]].zi].id });
          continue;
        }
        target = [a0[0], a0[1]];
      } else {
        var cx = 0, cy = 0;
        for (var t = 0; t < movers.length; t++) { cx += refs[movers[t]].p[0]; cy += refs[movers[t]].p[1]; }
        target = [cx / movers.length, cy / movers.length];
      }

      var before = [];
      for (var t2 = 0; t2 < movers.length; t2++) {
        var rf = refs[movers[t2]];
        var zoneCopy = patched[rf.zi];
        var ringArr = rf.ringRef.href === 'outer' ? zoneCopy.polygon.outer : zoneCopy.polygon.holes[rf.ringRef.index];
        before.push({ zi: rf.zi, ringArr: ringArr, vi: rf.vi, old: ringArr[rf.vi] });
        ringArr[rf.vi] = [target[0], target[1]];
      }
      var bad = null;
      for (var t3 = 0; t3 < before.length && !bad; t3++) {
        var chk = validateRing(before[t3].ringArr, { at: 'zone[' + before[t3].zi + ']' });
        if (!chk.ok) bad = { zi: before[t3].zi, codes: chk.errors.map(function (e) { return e.code; }) };
      }
      if (bad) {
        for (var t4 = 0; t4 < before.length; t4++) before[t4].ringArr[before[t4].vi] = before[t4].old;
        brokenGeom.push({ at: target, count: members.length, zoneId: bad.zi });
        continue;
      }
      for (var t5 = 0; t5 < before.length; t5++) {
        var d = dist(before[t5].old, target);
        if (d > 1e-12) moved.push({ zoneId: zones[before[t5].zi].id, from: before[t5].old, to: target, distanceM: d });
      }
    }
    if (brokenGeom.length) {
      push(warnings, 'snap-skipped', 'zones', {
        reason: 'snap-would-break-geometry', skipped: brokenGeom,
        note: '这些顶点没有吸附：吸附后会自交或退化'
      });
    }
    if (anchorConflict.length) {
      push(warnings, 'snap-anchor-conflict', 'zones', {
        reason: 'locked-anchors-differ', conflicts: anchorConflict,
        note: '两个锁定区的相邻顶点位置不同，无法同时满足；需要人工决定哪一边是权威'
      });
    }

    return result(errors, warnings, { zones: patched, moved: moved });
  }

  /* ── 合并 / 删除后校验 ──────────────────────────────────────────────── */

  /** 合并两个相邻分区：要求并成一个连通的简单面，且面积等于两者之和（共享边不重复计）。 */
  function mergeZones(a, b, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    var na = normalizePolygon(a && a.polygon, { at: 'a.polygon' });
    errors.push.apply(errors, na.errors);
    var nb = normalizePolygon(b && b.polygon, { at: 'b.polygon' });
    errors.push.apply(errors, nb.errors);
    if (!na.polygon || !nb.polygon) return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    if (a.locked === true || b.locked === true) {
      push(errors, 'zone-locked', 'zone.locked', { reason: 'locked-zone-cannot-merge', a: a.id, b: b.id });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }
    /* [阶段 2] 跨块合并硬拒绝：块与块之间没有公共边，绝不合并 */
    if ((typeof a.componentId === 'string' || typeof b.componentId === 'string') && a.componentId !== b.componentId) {
      push(errors, 'cross-component-merge', 'zone.componentId', {
        reason: 'zones-in-different-components', a: a.id, b: b.id,
        componentIdA: a.componentId || null, componentIdB: b.componentId || null
      });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }

    /* 用「外环合并」的保守判据：两块必须共享一段边，且合并后面积 = 两者之和。
       做法：把 b 的边界当作切割线不可行（共享边会退化），改用「并集」判定：
       b 的所有顶点要么在 a 边界上、要么在 a 外；a 同理。然后取两环的凸包式拼接不可靠，
       所以这里用实际做法：对 a 的每条边，找 b 上与之重合的边（容差内），把两块按共享边缝合。 */
    /* 「相邻」必须是**共享边端点真的重合**（吸附成功后引用同一坐标），
       不是「差不多贴在一起」。宽容差只用来区分两种失败原因，绝不用它缝合：
       带着 3 cm 缝隙去缝，面积必然不守恒，报出来的却像数学错误，会误导人。 */
    var shared = findSharedEdges(na.polygon, nb.polygon, 1e-6);
    if (!shared.length) {
      var loose = findSharedEdges(na.polygon, nb.polygon, isFiniteNum(opt.toleranceM) ? opt.toleranceM : SNAP_TOL_M);
      push(errors, 'merge-no-shared-edge', 'zone.polygon', {
        reason: loose.length ? 'shared-edge-not-snapped' : 'zones-not-adjacent',
        a: a.id, b: b.id,
        note: loose.length
          ? '两块贴边但端点没归一，先调用 snapSharedEdges 再合并'
          : '按 ID 与共享边判定相邻，不靠像素重合'
      });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }

    /* 带洞分区合并需要洞的重新归属（洞可能落到并集内部、也可能被合并边切掉），
       本版没做，直接拒绝而不是给出一个看着能用的错面。 */
    if (na.polygon.holes.length || nb.polygon.holes.length) {
      push(errors, 'merge-not-simple', 'zone.polygon', {
        reason: 'merge-with-holes-unsupported',
        a: a.id, b: b.id, aHoles: na.polygon.holes.length, bHoles: nb.polygon.holes.length,
        note: '带洞分区暂不支持合并；请先把洞单独处理或改用重画'
      });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }

    var merged = stitchBySharedEdges(na.polygon, nb.polygon);
    if (!merged) {
      push(errors, 'merge-not-simple', 'zone.polygon', {
        reason: 'stitched-ring-invalid', a: a.id, b: b.id,
        note: '共享边不止一段或不连续，合并后不是单个简单面'
      });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }
    var chk = normalizePolygon(merged, { at: 'merged' });
    errors.push.apply(errors, chk.errors);
    if (!chk.polygon) return result(errors, warnings, { zone: null, areaM2: null, metrics: null });

    var expect = na.areaM2 + nb.areaM2;
    var tol = areaTolerance(expect, opt);
    var delta = chk.areaM2 - expect;
    if (Math.abs(delta) > tol) {
      push(errors, 'area-not-conserved', 'merged', {
        reason: 'merge-area-mismatch', expectedM2: expect, gotM2: chk.areaM2, deltaM2: delta, toleranceM2: tol
      });
      return result(errors, warnings, { zone: null, areaM2: null, metrics: null });
    }

    return result(errors, warnings, {
      zone: {
        id: (isObj(opt) && typeof opt.newId === 'string') ? opt.newId : (a.id + '+' + b.id),
        name: (isObj(opt) && typeof opt.newName === 'string') ? opt.newName : null,
        componentId: a.componentId === undefined ? null : a.componentId,
        polygon: chk.polygon,
        areaM2: chk.areaM2,
        targetAreaM2: isFiniteNum(a.targetAreaM2) && a.targetAreaM2 > 0 &&
          isFiniteNum(b.targetAreaM2) && b.targetAreaM2 > 0
          ? a.targetAreaM2 + b.targetAreaM2 : null,
        locked: false,
        valveId: null,
        status: 'geometry-valid'
      },
      areaM2: chk.areaM2,
      metrics: { areaAM2: na.areaM2, areaBM2: nb.areaM2, expectedM2: expect, gotM2: chk.areaM2, deltaM2: delta, sharedEdges: shared.length }
    });
  }

  /* 找两块之间容差内重合的边（同一对端点，可方向相反） */
  function findSharedEdges(a, b, tol) {
    var out = [];
    var ringsA = [a.outer].concat(a.holes);
    var ringsB = [b.outer].concat(b.holes);
    for (var i = 0; i < ringsA.length; i++) {
      for (var j = 0; j < ringsA[i].length; j++) {
        var a1 = ringsA[i][j], a2 = ringsA[i][(j + 1) % ringsA[i].length];
        for (var k = 0; k < ringsB.length; k++) {
          for (var l = 0; l < ringsB[k].length; l++) {
            var b1 = ringsB[k][l], b2 = ringsB[k][(l + 1) % ringsB[k].length];
            if ((dist(a1, b2) <= tol && dist(a2, b1) <= tol)) {
              out.push({ a: [a1, a2], b: [b2, b1], aRing: i, aIndex: j, bRing: k, bIndex: l });
            }
          }
        }
      }
    }
    return out;
  }

  /* 沿共享边缝合两个环。
     做法不是「拼数组」——共享边方向可能相反、可能被打断成多段，拼数组很容易接错。
     改成把两块的无向边放进同一个袋子，共享边正好出现两次（A 一次、B 一次，方向相反），
     删掉它们，剩下的边就是并集边界；再按端点连成环。
     只要出现分叉（某端点不是恰好 2 条边）或走不完（多个环），就判失败。 */
  function pkey(p) { return Math.round(p[0] * 1e6) + ',' + Math.round(p[1] * 1e6); }
  function ukey(p, q) {
    var a = pkey(p), b = pkey(q);
    return a < b ? a + '|' + b : b + '|' + a;
  }

  function stitchBySharedEdges(a, b) {
    var bag = Object.create(null);
    var addEdge = function (p, q) {
      var k = ukey(p, q);
      if (bag[k]) bag[k].count++;
      else bag[k] = { p: [p[0], p[1]], q: [q[0], q[1]], count: 1 };
    };
    var rings = [a.outer, b.outer];
    for (var r = 0; r < rings.length; r++) {
      for (var i = 0; i < rings[r].length; i++) {
        addEdge(rings[r][i], rings[r][(i + 1) % rings[r].length]);
      }
    }
    var remain = [], k;
    for (k in bag) if (bag[k].count === 1) remain.push(bag[k]);
    if (!remain.length) return null;

    /* 端点邻接；简单闭环要求每个端点恰好 2 条边 */
    var byPoint = Object.create(null);
    for (var e = 0; e < remain.length; e++) {
      var kp = pkey(remain[e].p), kq = pkey(remain[e].q);
      (byPoint[kp] = byPoint[kp] || []).push(e);
      (byPoint[kq] = byPoint[kq] || []).push(e);
    }
    for (k in byPoint) if (byPoint[k].length !== 2) return null;   /* 分叉或悬边 ⇒ 不是简单面 */

    var used = Object.create(null);
    var ring = [];
    var cur = 0;
    var from = remain[0].p;
    var to = remain[0].q;
    ring.push(from);
    var guard = 0;
    while (guard++ < remain.length + 2) {
      used[cur] = true;
      ring.push(to);
      var cand = null;
      var list = byPoint[pkey(to)];
      for (var c = 0; c < list.length; c++) if (!used[list[c]]) { cand = list[c]; break; }
      if (cand === null) break;
      var ne = remain[cand];
      from = to;
      to = pkey(ne.p) === pkey(to) ? ne.q : ne.p;
      cur = cand;
    }
    var usedCount = 0;
    for (k in used) usedCount++;
    if (usedCount !== remain.length) return null;                  /* 还有别的环 ⇒ 不连通/带洞 */
    if (dist(ring[0], ring[ring.length - 1]) > 1e-6) return null;  /* 没闭合 */

    var dedup = [];
    for (var d = 0; d < ring.length; d++) {
      if (dedup.length && dist(dedup[dedup.length - 1], ring[d]) <= 1e-9) continue;
      dedup.push([ring[d][0], ring[d][1]]);
    }
    if (dedup.length > 1 && dist(dedup[0], dedup[dedup.length - 1]) <= 1e-9) dedup.pop();
    return { outer: dedup, holes: [] };
  }

  /** 删除分区后的剩余面与未分配面积（不修改输入）。 */
  function checkAfterDelete(zones, site, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    var siteRes = normalizePolygon(site && site.boundary, { at: 'site.boundary' });
    errors.push.apply(errors, siteRes.errors);
    if (!siteRes.polygon) return result(errors, warnings, { assignedAreaM2: 0, unassignedAreaM2: null, remainder: null });

    var assigned = 0, list = isDenseArray(zones) ? zones : [], ids = [];
    var polys = [];
    for (var i = 0; i < list.length; i++) {
      var nz = normalizePolygon(list[i] && list[i].polygon, { at: 'zones[' + i + '].polygon' });
      if (!nz.polygon) { warnings.push(issue('zone-skipped', 'zones[' + i + ']', '几何不合法，未计入已分配面积')); continue; }
      assigned += nz.areaM2;
      polys.push(nz.polygon);
      ids.push(list[i].id);
    }
    /* 剩余面 = 园区有效面减已分配；这里只给面积差与提示，真差集留给阶段 2 的布尔运算 */
    var unassigned = siteRes.areaM2 - assigned;
    if (unassigned < -areaTolerance(siteRes.areaM2, opt)) {
      push(errors, 'zone-overlap', 'zones', {
        reason: 'assigned-exceeds-site', siteAreaM2: siteRes.areaM2, assignedAreaM2: assigned
      });
    }
    var metrics = {
      siteAreaM2: siteRes.areaM2, assignedAreaM2: assigned,
      unassignedAreaM2: Math.max(0, unassigned), unassignedMu: Math.max(0, unassigned) / 666.67,
      zoneCount: polys.length, zoneIds: ids
    };
    return result(errors, warnings, { assignedAreaM2: assigned, unassignedAreaM2: metrics.unassignedAreaM2, metrics: metrics });
  }

  /* 净灌溉面积是派生量，保留分区身份及原始边界。竖向扫描在所有顶点和
     边交点处分带；每带内各边为线性函数，因此两内点的均值积分是精确的。
     扣除面先求区间并集，重叠道路/池塘只扣一次，横穿园区也可形成多个剩余面。
     不依赖像素采样，不把绘图中心线擅自解释为有宽度的道路。 */
  function irrigationArea(polygon, site) {
    var base = normalizePolygon(polygon), boundary = site && normalizePolygon(site.boundary);
    if (!base.ok || (boundary && !boundary.ok)) return NaN;
    var masks = [], features = site && site.features || [];
    for (var f = 0; f < features.length; f++) {
      var feature = features[f];
      if (!feature || feature.excludeFromIrrigation !== true) continue;
      var geometry = feature.geometry;
      if (!geometry || geometry.type !== 'polygon') return NaN;
      var normalized = normalizePolygon(geometry);
      if (!normalized.ok) return NaN;
      masks.push(normalized.polygon);
    }
    if (!boundary && !masks.length) return base.areaM2;
    var polys = [base.polygon];
    if (boundary) polys.push(boundary.polygon);
    polys = polys.concat(masks);
    var segments = [], xs = [], origin = base.polygon.outer[0];
    // 平移后计算，避免工程坐标（千万米）上的面积相消。
    polys = polys.map(function (p) {
      return [p.outer].concat(p.holes || []).map(function (ring) {
        return ring.map(function (v) { return [v[0] - origin[0], v[1] - origin[1]]; });
      });
    });
    polys.forEach(function (rings) { rings.forEach(function (ring) {
      ring.forEach(function (p, i) { xs.push(p[0]); segments.push([p, ring[(i + 1) % ring.length]]); });
    }); });
    // 有界复杂度，拒绝而不是退回毛面积。
    if (segments.length > 2000) return NaN;
    for (var i = 0; i < segments.length; i++) for (var j = i + 1; j < segments.length; j++) {
      var a = segments[i][0], b = segments[i][1], c = segments[j][0], d = segments[j][1];
      var ux = b[0]-a[0], uy = b[1]-a[1], vx = d[0]-c[0], vy = d[1]-c[1];
      var det = ux*vy-uy*vx;
      if (!det) continue; // 共线端点的 x 已纳入分带。
      var t = ((c[0]-a[0])*vy-(c[1]-a[1])*vx)/det;
      var u = ((c[0]-a[0])*uy-(c[1]-a[1])*ux)/det;
      if (t > 0 && t < 1 && u > 0 && u < 1) xs.push(a[0]+t*ux);
    }
    xs.sort(function (a,b) { return a-b; });
    function spans(rings, x) {
      var ys = [];
      rings.forEach(function (ring) { ring.forEach(function (p, k) {
        var q = ring[(k+1)%ring.length];
        if ((p[0] <= x && x < q[0]) || (q[0] <= x && x < p[0]))
          ys.push(p[1]+(x-p[0])*(q[1]-p[1])/(q[0]-p[0]));
      }); });
      ys.sort(function (a,b) { return a-b; });
      var pairs = []; for (var k=0;k+1<ys.length;k+=2) pairs.push([ys[k],ys[k+1]]);
      return pairs;
    }
    function height(x) {
      var allowed = spans(polys[0],x);
      if (boundary) {
        var inside = spans(polys[1],x), clipped = [];
        allowed.forEach(function (p) { inside.forEach(function (q) {
          var lo=Math.max(p[0],q[0]), hi=Math.min(p[1],q[1]); if (hi>lo) clipped.push([lo,hi]);
        }); }); allowed = clipped;
      }
      polys.slice(boundary ? 2 : 1).forEach(function (rings) {
        spans(rings,x).forEach(function (cut) {
          var kept=[];
          allowed.forEach(function (p) {
            if (cut[1]<=p[0] || cut[0]>=p[1]) kept.push(p);
            else { if(cut[0]>p[0]) kept.push([p[0],cut[0]]); if(cut[1]<p[1]) kept.push([cut[1],p[1]]); }
          }); allowed=kept;
        });
      });
      return allowed.reduce(function (sum,p) { return sum+p[1]-p[0]; },0);
    }
    var area=0;
    for (var k=1;k<xs.length;k++) {
      var width=xs[k]-xs[k-1]; if(width<=0) continue;
      area += width*(height(xs[k-1]+width/4)+height(xs[k-1]+width*3/4))/2;
    }
    return Math.max(0,Math.min(base.areaM2,area));
  }

  /* ── 有效灌溉块（effectiveComponents）────────────────────────────────
     由 site.boundary − 扣除面并集 确定性派生「互不相连的有效灌溉块」。
     独立 arrangement + 半边遍历取面（与折线切割 cut() 并存，不复用其逻辑，
     后续收敛另立任务）；不引入第二套面积算法，结果以 irrigationArea 交叉断言
     面积守恒，任何无效输入/超限均 fail-closed。
     显示编号 A/B/C… 按外环左下角排序，可随扣除变更重排；
     内部持久 id 由块自身世界坐标几何指纹派生，或按 priorComponents 的
     几何重叠率 IoU ≥ 0.9 继承旧 id，不随位置、排序或增删其它块而漂移。 */
  function shiftRing(ring, origin, sign) {
    return ring.map(function (p) { return [p[0] + origin[0] * sign, p[1] + origin[1] * sign]; });
  }

  function hashString(str) {
    var h = 2166136261;
    for (var k = 0; k < str.length; k++) {
      h ^= str.charCodeAt(k);
      h = (h * 16777619) >>> 0;
    }
    return h.toString(16);
  }

  function fingerprintOfRings(rings) {
    var parts = [];
    for (var r = 0; r < rings.length; r++) {
      var ring = rings[r], s = '';
      for (var i = 0; i < ring.length; i++) {
        s += Math.round(ring[i][0] * 1000) + ',' + Math.round(ring[i][1] * 1000) + ';';
      }
      parts.push(s);
    }
    parts.sort();
    return hashString(parts.join('|'));
  }

  /* 竖线 x 与多边形（含洞）的实体区间：奇偶规则，外环/洞环交点成对排序 */
  function xIntervalsInPolygon(poly, x) {
    var ys = [], rings = [poly.outer].concat(poly.holes);
    for (var r = 0; r < rings.length; r++) {
      var rg = rings[r];
      for (var i = 0; i < rg.length; i++) {
        var p = rg[i], q = rg[(i + 1) % rg.length];
        if ((p[0] <= x && q[0] > x) || (q[0] <= x && p[0] > x)) {
          var t = (x - p[0]) / (q[0] - p[0]);
          ys.push(p[1] + t * (q[1] - p[1]));
        }
      }
    }
    ys.sort(function (u, v) { return u - v; });
    var out = [];
    for (var k = 0; k + 1 < ys.length; k += 2) out.push([ys[k], ys[k + 1]]);
    return out;
  }

  function intervalOverlapLength(ia, ib) {
    var i = 0, j = 0, sum = 0;
    while (i < ia.length && j < ib.length) {
      var lo = Math.max(ia[i][0], ib[j][0]), hi = Math.min(ia[i][1], ib[j][1]);
      if (hi > lo) sum += hi - lo;
      if (ia[i][1] <= ib[j][1]) i++; else j++;
    }
    return sum;
  }

  /* 两个多边形（可带洞）的交集面积：分带断点取双方顶点 x + 双方边集交点 x，
     带内被积函数为线性，1/4 与 3/4 两点均值积分精确；局部坐标避免大坐标抖动。 */
  function intersectionAreaOfPolygons(a, b) {
    var origin = a.outer[0];
    var la = { outer: shiftRing(a.outer, origin, -1), holes: a.holes.map(function (h) { return shiftRing(h, origin, -1); }) };
    var lb = { outer: shiftRing(b.outer, origin, -1), holes: b.holes.map(function (h) { return shiftRing(h, origin, -1); }) };
    var ra = [la.outer].concat(la.holes), rb = [lb.outer].concat(lb.holes);
    var xs = [], ri, rj, i, j;
    for (ri = 0; ri < ra.length; ri++) for (i = 0; i < ra[ri].length; i++) xs.push(ra[ri][i][0]);
    for (rj = 0; rj < rb.length; rj++) for (j = 0; j < rb[rj].length; j++) xs.push(rb[rj][j][0]);
    for (ri = 0; ri < ra.length; ri++) {
      for (i = 0; i < ra[ri].length; i++) {
        var a1 = ra[ri][i], a2 = ra[ri][(i + 1) % ra[ri].length];
        for (rj = 0; rj < rb.length; rj++) {
          for (j = 0; j < rb[rj].length; j++) {
            var hit = segIntersect(a1, a2, rb[rj][j], rb[rj][(j + 1) % rb[rj].length]);
            if (hit) xs.push(hit.point[0]);
          }
        }
      }
    }
    if (xs.length < 2) return 0;
    xs.sort(function (u, v) { return u - v; });
    var ext = Math.max(1e-9, Math.sqrt(Math.max(1, Math.abs(signedArea(la.outer)))) * 1e-9);
    var uniq = [xs[0]];
    for (i = 1; i < xs.length; i++) if (xs[i] - uniq[uniq.length - 1] > ext) uniq.push(xs[i]);
    var area = 0, probes = [0.25, 0.75];
    for (var e = 0; e + 1 < uniq.length; e++) {
      var x0 = uniq[e], w = uniq[e + 1] - x0;
      if (w <= ext) continue;
      var band = 0;
      for (var pi = 0; pi < probes.length; pi++) {
        var x = x0 + w * probes[pi];
        band += intervalOverlapLength(xIntervalsInPolygon(la, x), xIntervalsInPolygon(lb, x));
      }
      area += w * band / probes.length;
    }
    return Math.max(0, Math.min(area, Math.abs(areaM2(a)), Math.abs(areaM2(b))));
  }

  /* 两块几何重叠率 IoU = 交集 / 并集；用于扣除变更后的「还是不是同一块」判定。
     先把各自平移到自身外环 bbox 左下角，故对整体坐标平移不变（坐标纠偏不失效 ID），
     但对形状/面积变化敏感（切分或明显缩放会掉到阈值以下）。 */
  function normalizedForIoU(poly) {
    var b = bboxOf(poly.outer);
    return {
      outer: shiftRing(poly.outer, [b.minX, b.minY], -1),
      holes: (poly.holes || []).map(function (h) { return shiftRing(h, [b.minX, b.minY], -1); })
    };
  }

  function componentIoU(a, b) {
    var pa = a && a.polygon ? a.polygon : a;
    var pb = b && b.polygon ? b.polygon : b;
    if (!pa || !pb || !isDenseArray(pa.outer) || !isDenseArray(pb.outer)) return 0;
    var na = normalizedForIoU(pa), nb = normalizedForIoU(pb);
    var aa = Math.abs(areaM2(na)), ab = Math.abs(areaM2(nb));
    if (!(aa > 0) || !(ab > 0)) return 0;
    var inter = intersectionAreaOfPolygons(na, nb);
    var union = aa + ab - inter;
    return union > 0 ? inter / union : 0;
  }

  /* 新旧块 1:1 贪心匹配：按 IoU 降序，达到阈值（默认 0.9）才继承旧 id。
     返回与 next 等长的数组，元素为 { priorIndex, iou } 或 null。 */
  function matchComponents(prior, next, options) {
    var opt = options || {};
    var thr = typeof opt.iouThreshold === 'number' ? opt.iouThreshold : 0.9;
    var P = prior || [], N = next || [], pairs = [], i, j;
    for (i = 0; i < N.length; i++) {
      for (j = 0; j < P.length; j++) {
        var iou = componentIoU(N[i], P[j]);
        if (iou >= thr) pairs.push({ nextIndex: i, priorIndex: j, iou: iou });
      }
    }
    pairs.sort(function (x, y) {
      return y.iou - x.iou || x.nextIndex - y.nextIndex || x.priorIndex - y.priorIndex;
    });
    var map = [], k;
    for (i = 0; i < N.length; i++) map.push(null);
    var usedNext = {}, usedPrior = {};
    for (k = 0; k < pairs.length; k++) {
      var p = pairs[k];
      if (usedNext[p.nextIndex] || usedPrior[p.priorIndex]) continue;
      usedNext[p.nextIndex] = true; usedPrior[p.priorIndex] = true;
      map[p.nextIndex] = { priorIndex: p.priorIndex, iou: p.iou };
    }
    return map;
  }

  /* ── 共享 arrangement + 半边遍历取面 ─────────────────────────────────
     effectiveComponents 与 gridPartitionComponent 共用这一套取面内核，
     不允许各自重建。输入 rings 为已局部化（减 origin）的环/辅助线段，
     输出正面 pos、极大负环 maxNeg、面环列表 faces 与统计信息。
     节点用空间哈希查重，段求交用空间网格筛选候选，并支持时间预算 fail-closed。 */
  function arrangementFaces(rings, origin, options) {
    var opt = options || {};
    var limit = typeof opt.segmentLimit === 'number' ? opt.segmentLimit : 2000;
    var budget = typeof opt.timeBudgetMs === 'number' ? opt.timeBudgetMs : null;
    var started = budget !== null ? Date.now() : 0;
    if (budget !== null && budget <= 0) {
      return { ok: false, code: 'time-budget-exceeded', segments: 0, budgetMs: budget, eps: 1e-9 };
    }
    var extent = 0;
    for (var ri0 = 0; ri0 < rings.length; ri0++) {
      var rg0 = rings[ri0];
      for (var pi0 = 0; pi0 < rg0.length; pi0++) {
        var p0 = rg0[pi0];
        extent = Math.max(extent, Math.abs(p0[0]), Math.abs(p0[1]));
      }
    }
    extent = Math.max(1, extent * 2);
    var eps = Math.max(1e-9, extent * 1e-9);

    var segs = [];
    for (var ri = 0; ri < rings.length; ri++) {
      var rg = rings[ri];
      for (var ei = 0; ei + 1 < rg.length; ei++) segs.push([rg[ei], rg[ei + 1]]);
      if (rg.length > 2) segs.push([rg[rg.length - 1], rg[0]]);
    }
    if (segs.length > limit) {
      return { ok: false, code: 'too-many-segments', segments: segs.length, limit: limit, eps: eps };
    }

    var cellSize = Math.max(eps * 8, extent / 32);
    var gridKey = function (cx, cy) { return cx + ',' + cy; };
    var cellOf = function (x, y) { return [Math.floor(x / cellSize), Math.floor(y / cellSize)]; };

    /* 节点空间哈希：桶边长 ≥ eps，查 3×3 邻桶并取最小下标，与线性扫描同语义 */
    var nodeBuckets = Object.create(null), nodes = [];
    var nodeOf = function (p) {
      var c = cellOf(p[0], p[1]);
      var best = -1;
      for (var dx = -1; dx <= 1; dx++) {
        for (var dy = -1; dy <= 1; dy++) {
          var list = nodeBuckets[gridKey(c[0] + dx, c[1] + dy)];
          if (!list) continue;
          for (var k = 0; k < list.length; k++) {
            var idx = list[k];
            if ((best < 0 || idx < best) && dist(nodes[idx], p) <= eps) best = idx;
          }
        }
      }
      if (best >= 0) return best;
      best = nodes.length;
      nodes.push([p[0], p[1]]);
      var nc = cellOf(p[0], p[1]);
      var nk = gridKey(nc[0], nc[1]);
      (nodeBuckets[nk] = nodeBuckets[nk] || []).push(best);
      return best;
    };

    var segBuckets = Object.create(null);
    for (var sb = 0; sb < segs.length; sb++) {
      var sa = segs[sb][0], sz = segs[sb][1];
      var c1 = cellOf(Math.min(sa[0], sz[0]), Math.min(sa[1], sz[1]));
      var c2 = cellOf(Math.max(sa[0], sz[0]), Math.max(sa[1], sz[1]));
      for (var cx = c1[0]; cx <= c2[0]; cx++) {
        for (var cy = c1[1]; cy <= c2[1]; cy++) {
          var sk = gridKey(cx, cy);
          (segBuckets[sk] = segBuckets[sk] || []).push(sb);
        }
      }
    }

    var edges = [], edgeSet = {};
    var addEdge = function (a, b) {
      var u = nodeOf(a), v = nodeOf(b);
      if (u === v) return;
      var key = u < v ? u + '>' + v : v + '>' + u;
      if (edgeSet[key]) return;
      edgeSet[key] = true;
      edges.push({ u: u, v: v, key: key });
    };
    var paramOnSeg = function (p, a, b) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var len2 = dx * dx + dy * dy;
      if (len2 < 1e-24) return null;
      var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
      if (t <= 1e-12 || t >= 1 - 1e-12) return null;
      var proj = [a[0] + dx * t, a[1] + dy * t];
      return dist(p, proj) <= eps ? t : null;
    };

    var stamp = 0, seen = Object.create(null);
    for (var si = 0; si < segs.length; si++) {
      if (budget !== null && (si & 15) === 0 && Date.now() - started > budget) {
        return { ok: false, code: 'time-budget-exceeded', segments: segs.length, budgetMs: budget, eps: eps };
      }
      var a = segs[si][0], b = segs[si][1], hits = [0, 1];
      var bc1 = cellOf(Math.min(a[0], b[0]) - eps, Math.min(a[1], b[1]) - eps);
      var bc2 = cellOf(Math.max(a[0], b[0]) + eps, Math.max(a[1], b[1]) + eps);
      stamp++;
      for (var cx2 = bc1[0]; cx2 <= bc2[0]; cx2++) {
        for (var cy2 = bc1[1]; cy2 <= bc2[1]; cy2++) {
          var cand = segBuckets[gridKey(cx2, cy2)];
          if (!cand) continue;
          for (var ci = 0; ci < cand.length; ci++) {
            var sj = cand[ci];
            if (sj === si || seen[sj] === stamp) continue;
            seen[sj] = stamp;
            var c = segs[sj][0], d = segs[sj][1];
            var ir = segIntersect(a, b, c, d);
            if (ir) hits.push(Math.max(0, Math.min(1, ir.t)));
            var tp1 = paramOnSeg(c, a, b); if (tp1 !== null) hits.push(tp1);
            var tp2 = paramOnSeg(d, a, b); if (tp2 !== null) hits.push(tp2);
          }
        }
      }
      hits.sort(function (x, y) { return x - y; });
      var prev = a;
      for (var hi = 0; hi < hits.length; hi++) {
        var t = hits[hi];
        if (t <= 1e-12 || t >= 1 - 1e-12) continue;
        var pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        addEdge(prev, pt);
        prev = pt;
      }
      addEdge(prev, b);
    }

    var adj = [];
    for (var ni = 0; ni < nodes.length; ni++) adj.push([]);
    for (var ed = 0; ed < edges.length; ed++) {
      adj[edges[ed].u].push(edges[ed].v);
      adj[edges[ed].v].push(edges[ed].u);
    }
    for (var ai = 0; ai < adj.length; ai++) {
      (function (i) {
        adj[i].sort(function (p, q) {
          return Math.atan2(nodes[p][1] - nodes[i][1], nodes[p][0] - nodes[i][0])
            - Math.atan2(nodes[q][1] - nodes[i][1], nodes[q][0] - nodes[i][0]);
        });
      }(ai));
    }

    var used = {}, faces = [], faceKeys = [];
    var guardLimit = 2 * edges.length + 8;
    for (var u0 = 0; u0 < nodes.length; u0++) {
      for (var a0 = 0; a0 < adj[u0].length; a0++) {
        var v0 = adj[u0][a0];
        if (used[u0 + '>' + v0]) continue;
        var loop = [], keys = {}, from = u0, to = v0, guard = 0;
        while (guard++ < guardLimit) {
          used[from + '>' + to] = true;
          keys[from < to ? from + '>' + to : to + '>' + from] = true;
          loop.push(nodes[from]);
          var list = adj[to];
          var back = list.indexOf(from);
          var nxt = list[(back - 1 + list.length) % list.length];
          from = to; to = nxt;
          if (from === u0 && to === v0) break;
        }
        if (loop.length >= 3) { faces.push(loop); faceKeys.push(keys); }
      }
    }

    var info = [];
    for (var fii = 0; fii < faces.length; fii++) {
      info.push({ ring: faces[fii], keys: faceKeys[fii], area: signedArea(faces[fii]), inner: ringInnerPoint(faces[fii]) });
    }
    var pos = [], negAll = [];
    for (var ii = 0; ii < info.length; ii++) {
      if (info[ii].area > eps) pos.push(info[ii]);
      else if (info[ii].area < -eps) negAll.push(info[ii]);
    }
    var isOuterFace = function (n) {
      for (var i = 0; i < pos.length; i++) if (!pointInRing(pos[i].inner, n.ring)) return false;
      return true;
    };
    var neg = [];
    for (var nj = 0; nj < negAll.length; nj++) if (!isOuterFace(negAll[nj])) neg.push(negAll[nj]);
    /* 极大负环：不被任何其它负环包住。重叠扣除并集的外圈是极大负环，
       内部交叠环不是；只把极大负环挂成洞，才不会重复扣面积。
       注意：独立环（不相交的洞/扣除面）与外环无共享边，故不能用共享边判据。 */
    var maxNeg = [];
    for (var mn = 0; mn < neg.length; mn++) {
      var candidate = neg[mn], insideAnother = false;
      for (var kn = 0; kn < neg.length; kn++) {
        var other = neg[kn];
        if (other === candidate || Math.abs(other.area) <= Math.abs(candidate.area)) continue;
        if (pointInRing(candidate.inner, other.ring)) { insideAnother = true; break; }
      }
      if (!insideAnother) maxNeg.push(candidate);
    }
    return {
      ok: true, eps: eps, segs: segs, nodes: nodes, edges: edges, faces: faces,
      pos: pos, maxNeg: maxNeg
    };
  }

  function effectiveComponents(site, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    var nb = normalizePolygon(site && site.boundary, { at: 'site.boundary' });
    errors.push.apply(errors, nb.errors);
    if (!nb.polygon) {
      return result(errors, warnings, { components: null, netAreaM2: null, siteFingerprint: null, metrics: null });
    }

    var masks = [];
    var feats = (site && site.features) || [];
    for (var fi = 0; fi < feats.length; fi++) {
      var f = feats[fi];
      if (!f || f.excludeFromIrrigation !== true) continue;
      var g = f.geometry;
      if (!isObj(g) || g.type !== 'polygon') {
        push(errors, 'invalid-exclusion', 'site.features[' + fi + '].geometry', { reason: 'not-polygon' });
        continue;
      }
      var nm = normalizePolygon(g, { at: 'site.features[' + fi + '].geometry' });
      errors.push.apply(errors, nm.errors);
      if (nm.polygon) masks.push(nm);
    }
    if (errors.length) {
      return result(errors, warnings, { components: null, netAreaM2: null, siteFingerprint: null, metrics: null });
    }

    var origin = nb.polygon.outer[0];
    var extent = nb.metrics.extentM;
    var eps = Math.max(1e-9, extent * 1e-9);
    var boundaryLocal = {
      outer: shiftRing(nb.polygon.outer, origin, -1),
      holes: nb.polygon.holes.map(function (h) { return shiftRing(h, origin, -1); })
    };
    var maskLocal = masks.map(function (m) {
      return {
        outer: shiftRing(m.polygon.outer, origin, -1),
        holes: m.polygon.holes.map(function (h) { return shiftRing(h, origin, -1); })
      };
    });

    var rings = [boundaryLocal.outer].concat(boundaryLocal.holes);
    for (var mi = 0; mi < maskLocal.length; mi++) {
      rings.push(maskLocal[mi].outer);
      for (var mh = 0; mh < maskLocal[mi].holes.length; mh++) rings.push(maskLocal[mi].holes[mh]);
    }
    var arr = arrangementFaces(rings, origin, { segmentLimit: 2000, timeBudgetMs: opt.timeBudgetMs });
    if (!arr.ok) {
      push(errors, arr.code, 'site', { segments: arr.segments, limit: arr.limit, budgetMs: arr.budgetMs });
      return result(errors, warnings, { components: null, netAreaM2: null, siteFingerprint: null, metrics: null });
    }
    var eps = arr.eps, nodes = arr.nodes, edges = arr.edges, faces = arr.faces, pos = arr.pos, maxNeg = arr.maxNeg;

    var items = [];
    for (var pk = 0; pk < pos.length; pk++) {
      var P = pos[pk];
      if (locate(P.inner, boundaryLocal) !== 'inside') continue;
      var excluded = false;
      for (var mk = 0; mk < maskLocal.length; mk++) {
        if (locate(P.inner, maskLocal[mk]) === 'inside') { excluded = true; break; }
      }
      if (excluded) continue;
      var holeRings = [];
      var holeArea = 0;
      for (var nh = 0; nh < maxNeg.length; nh++) {
        var N = maxNeg[nh];
        if (Math.abs(N.area) >= P.area) continue;
        if (!pointInRing(N.inner, P.ring)) continue;
        holeRings.push(N.ring);
        holeArea += N.area;
      }
      var area = P.area + holeArea;
      if (!(area > SLIVER_AREA_M2)) {
        push(warnings, 'tiny-component-ignored', 'site', { areaM2: area });
        continue;
      }
      var outerWorld = canonicalRing(shiftRing(P.ring, origin, 1));
      var holesWorld = holeRings.map(function (hr) { return canonicalRing(shiftRing(hr, origin, 1)); });
      var b = bboxOf(outerWorld);
      var worldRings = [outerWorld].concat(holesWorld);
      items.push({
        polygon: { outer: outerWorld, holes: holesWorld },
        areaM2: area,
        bounds: { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY },
        fingerprintLocal: fingerprintOfRings([P.ring].concat(holeRings)),
        fingerprintWorld: fingerprintOfRings(worldRings)
      });
    }

    items.sort(function (x, y) {
      var ax = Math.round(x.bounds.minX * 1000), bx = Math.round(y.bounds.minX * 1000);
      if (ax !== bx) return ax - bx;
      return Math.round(x.bounds.minY * 1000) - Math.round(y.bounds.minY * 1000);
    });
    var prior = opt.priorComponents;
    var matches = isDenseArray(prior) ? matchComponents(prior, items, opt) : null;
    var usedIds = {};
    var components = items.map(function (it, idx) {
      var m = matches && matches[idx];
      var inherited = !!(m && prior[m.priorIndex] && typeof prior[m.priorIndex].id === 'string' && prior[m.priorIndex].id);
      var id = inherited ? prior[m.priorIndex].id : 'cmp-' + it.fingerprintWorld;
      var dup = 0, baseId = id;
      while (usedIds[id]) id = baseId + '-' + (++dup);
      usedIds[id] = true;
      return {
        id: id,
        name: idx < 26 ? String.fromCharCode(65 + idx) : 'C' + (idx + 1),
        displayOrder: idx + 1,
        polygon: it.polygon,
        areaM2: it.areaM2,
        bounds: it.bounds,
        fingerprint: it.fingerprintWorld,
        fingerprintLocal: it.fingerprintLocal,
        idSource: inherited ? 'inherited' : 'fingerprint',
        matchIoU: m ? m.iou : 0
      };
    });

    if (!components.length && nb.areaM2 > SLIVER_AREA_M2) {
      push(errors, 'no-effective-component', 'site', { reason: 'exclusions-cover-boundary' });
      return result(errors, warnings, { components: [], netAreaM2: 0, siteFingerprint: null, metrics: null });
    }
    var netArea = irrigationArea(site.boundary, site);
    var sumArea = components.reduce(function (s, c) { return s + c.areaM2; }, 0);
    var tol = areaTolerance(netArea, opt);
    var metrics = {
      netAreaM2: netArea,
      sumAreaM2: sumArea,
      areaDeltaM2: sumArea - netArea,
      toleranceM2: tol,
      componentCount: components.length,
      maskCount: masks.length,
      nodes: nodes.length,
      edges: edges.length,
      faces: faces.length
    };
    if (!isFiniteNum(netArea) || Math.abs(metrics.areaDeltaM2) > tol) {
      push(errors, 'area-not-conserved', 'site', {
        reason: 'components-vs-irrigationArea',
        netAreaM2: netArea, sumAreaM2: sumArea, deltaM2: metrics.areaDeltaM2, toleranceM2: tol
      });
      return result(errors, warnings, { components: null, netAreaM2: netArea, siteFingerprint: null, metrics: metrics });
    }
    var siteFp = fingerprintOfRings([boundaryLocal.outer].concat(boundaryLocal.holes).concat(
      maskLocal.reduce(function (acc, m) { return acc.concat([m.outer], m.holes); }, [])
    ));
    return result(errors, warnings, { components: components, netAreaM2: netArea, siteFingerprint: siteFp, metrics: metrics });
  }

  /* ── 块内独立网格分区（gridPartitionComponent）────────────────────────
     每块用自己的旋转格系（只转格系、不转地块外边界）：把旋转格线作切分辅助线
     与该块外环/洞环一起送进共享 arrangement + 极大负环挂洞取面，按格坐标归类
     得到每格显式多边形。碎格只并入同块共边且合并后仍简单单环的邻格；
     minUsableAreaM2 / minWidthM 之下视为细缝，并入同块最近邻格保守恒，
     无可并邻格时诚实记 sliver-ignored。
     [b0.6 阶段 4] 水力布局尺寸模式：opts.tapeLenM（滴灌带单侧长度）+ opts.manifoldLenM
     （支管长度，列方向格宽，滴灌带垂直支管布置）。[b0.7 用户口径] 支管双侧出带，
     行方向格长 = 单侧带长 × 2；格线按固定步距铺排（不整除时末条贴块缘，末格带长/支管长
     更短，水力上仍是更短跑水，安全）；两者必须成对出现，且不得与 targetAreaMu/cols/rows
     混用，违者 invalid-grid fail-closed。不带水力参数时行为与 b0.5 逐位一致。 */
  var MU_TO_M2 = 666.67;
  var GRID_MIN_USABLE_AREA_M2 = 1.0;
  var GRID_MIN_WIDTH_M = 0.5;
  var GRID_MAX_GRIDLINES = 60;

  function rotatePoint(p, rad, center, sign) {
    var dx = p[0] - center[0], dy = p[1] - center[1];
    var c = Math.cos(rad * sign), s = Math.sin(rad * sign);
    return [center[0] + dx * c - dy * s, center[1] + dx * s + dy * c];
  }

  function findGridIndex(pos, value) {
    var idx = 0;
    for (var k = 1; k < pos.length; k++) if (value >= pos[k]) idx = k;
    return Math.min(Math.max(0, idx), pos.length - 2);
  }

  function minFrameDim(poly, toFrame) {
    var pts = poly.outer.map(toFrame), b = bboxOf(pts);
    return Math.min(b.maxX - b.minX, b.maxY - b.minY);
  }

  function gridPartitionComponent(component, opts) {
    var opt = opts || {};
    var errors = [], warnings = [];
    var compId = component && typeof component.id === 'string' ? component.id : null;
    if (!compId) push(errors, 'invalid-component', 'component.id', { reason: 'missing-id' });
    var nc = normalizePolygon(component && component.polygon, { at: 'component.polygon' });
    errors.push.apply(errors, nc.errors);
    var angleDeg = opt.angleDeg === undefined ? 0 : opt.angleDeg;
    if (!isFiniteNum(angleDeg) || angleDeg < -90 || angleDeg > 90) {
      push(errors, 'invalid-angle', 'opts.angleDeg', { reason: 'out-of-range', value: angleDeg });
    }
    var targetAreaMu = opt.targetAreaMu;
    if (targetAreaMu !== undefined && (!isFiniteNum(targetAreaMu) || targetAreaMu <= 0)) {
      push(errors, 'invalid-target-area', 'opts.targetAreaMu', { reason: 'not-positive', value: targetAreaMu });
    }
    /* [b0.6 阶段 4] 水力布局模式：滴灌带长度 × 支管长度定格，成对出现、不与面积/行列混用 */
    var tapeLenM = opt.tapeLenM, manifoldLenM = opt.manifoldLenM;
    var hydraulic = tapeLenM !== undefined || manifoldLenM !== undefined;
    if (hydraulic) {
      if (!isFiniteNum(tapeLenM) || tapeLenM <= 0 || !isFiniteNum(manifoldLenM) || manifoldLenM <= 0) {
        push(errors, 'invalid-grid', 'opts.tapeLenM/manifoldLenM', { reason: 'hydraulic-not-positive', tapeLenM: tapeLenM, manifoldLenM: manifoldLenM });
      }
      if (opt.cols !== undefined || opt.rows !== undefined || opt.targetAreaMu !== undefined) {
        push(errors, 'invalid-grid', 'opts', { reason: 'conflict-hydraulic-vs-area', cols: opt.cols, rows: opt.rows, targetAreaMu: targetAreaMu });
      }
    }
    var minUsable = opt.minUsableAreaM2 === undefined ? GRID_MIN_USABLE_AREA_M2 : opt.minUsableAreaM2;
    var minWidth = opt.minWidthM === undefined ? GRID_MIN_WIDTH_M : opt.minWidthM;
    if (!isFiniteNum(minUsable) || minUsable <= 0 || !isFiniteNum(minWidth) || minWidth <= 0) {
      push(errors, 'invalid-threshold', 'opts.minUsableAreaM2', { reason: 'not-positive', minUsableAreaM2: minUsable, minWidthM: minWidth });
    }
    if (errors.length) {
      return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: null, yPos: null, metrics: null });
    }

    var poly = nc.polygon;
    var cb = bboxOf(poly.outer);
    var center = [(cb.minX + cb.maxX) / 2, (cb.minY + cb.maxY) / 2];
    var rad = angleDeg * Math.PI / 180;
    var toFrame = function (p) { return rotatePoint(p, rad, center, -1); };
    var fromFrame = function (p) { return rotatePoint(p, rad, center, 1); };
    var frameOuter = poly.outer.map(toFrame);
    var fb = bboxOf(frameOuter);
    var fw = Math.max(1e-6, fb.maxX - fb.minX), fh = Math.max(1e-6, fb.maxY - fb.minY);

    var targetCount = targetAreaMu !== undefined
      ? Math.max(1, Math.min(GRID_MAX_GRIDLINES * GRID_MAX_GRIDLINES, Math.round(nc.areaM2 / (targetAreaMu * MU_TO_M2))))
      : 1;
    var cols = opt.cols, rows = opt.rows;
    if (cols !== undefined && (!Number.isInteger(cols) || cols < 1 || cols > GRID_MAX_GRIDLINES)) {
      push(errors, 'invalid-grid', 'opts.cols', { reason: 'out-of-range', value: cols });
    }
    if (rows !== undefined && (!Number.isInteger(rows) || rows < 1 || rows > GRID_MAX_GRIDLINES)) {
      push(errors, 'invalid-grid', 'opts.rows', { reason: 'out-of-range', value: rows });
    }
    if (errors.length) {
      return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: null, yPos: null, metrics: null });
    }
    if (hydraulic) {
      /* [b0.6] 列数/行数由水力步距在后文按块旋转包络推出，不走目标面积推导 */
    } else if (cols === undefined && rows === undefined) {
      cols = Math.max(1, Math.min(targetCount, Math.round(Math.sqrt(targetCount * fw / fh))));
      rows = Math.max(1, Math.ceil(targetCount / cols));
    } else if (cols === undefined) {
      cols = Math.max(1, Math.ceil(targetCount / rows));
    } else if (rows === undefined) {
      rows = Math.max(1, Math.ceil(targetCount / cols));
    }
    if (cols > GRID_MAX_GRIDLINES || rows > GRID_MAX_GRIDLINES) {
      push(errors, 'too-many-gridlines', 'opts', { cols: cols, rows: rows, limit: GRID_MAX_GRIDLINES });
      return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: null, yPos: null, metrics: null });
    }
    var xPos = [], yPos = [], k, j;
    if (hydraulic) {
      var rowStepM = tapeLenM * 2; /* [b0.7] 支管双侧出带：行方向格长 = 单侧带长 × 2 */
      cols = Math.max(1, Math.ceil(fw / manifoldLenM));
      rows = Math.max(1, Math.ceil(fh / rowStepM));
      if (cols > GRID_MAX_GRIDLINES || rows > GRID_MAX_GRIDLINES) {
        push(errors, 'too-many-gridlines', 'opts', { cols: cols, rows: rows, limit: GRID_MAX_GRIDLINES, reason: 'hydraulic-cell-too-small' });
        return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: null, yPos: null, metrics: null });
      }
      for (k = 0; k <= cols; k++) xPos.push(Math.min(fb.minX + manifoldLenM * k, fb.maxX));
      for (j = 0; j <= rows; j++) yPos.push(Math.min(fb.minY + rowStepM * j, fb.maxY));
    } else {
      for (k = 0; k <= cols; k++) xPos.push(fb.minX + fw * k / cols);
      for (j = 0; j <= rows; j++) yPos.push(fb.minY + fh * j / rows);
    }

    /* 辅助格线（世界坐标 → 局部坐标），不作为扣除面 */
    var margin = Math.max(fw, fh) + Math.max(1, (fw + fh) * 0.1);
    var aux = [];
    for (k = 1; k < cols; k++) {
      aux.push([fromFrame([xPos[k], fb.minY - margin]), fromFrame([xPos[k], fb.maxY + margin])]);
    }
    for (j = 1; j < rows; j++) {
      aux.push([fromFrame([fb.minX - margin, yPos[j]]), fromFrame([fb.maxX + margin, yPos[j]])]);
    }
    var origin = poly.outer[0];
    var localBoundary = {
      outer: shiftRing(poly.outer, origin, -1),
      holes: poly.holes.map(function (h) { return shiftRing(h, origin, -1); })
    };
    var rings = [localBoundary.outer].concat(localBoundary.holes);
    for (var ai = 0; ai < aux.length; ai++) rings.push([shiftRing([aux[ai][0]], origin, -1)[0], shiftRing([aux[ai][1]], origin, -1)[0]]);
    var arr = arrangementFaces(rings, origin, {
      segmentLimit: opt.segmentLimit === undefined ? 2000 : opt.segmentLimit,
      timeBudgetMs: opt.timeBudgetMs === undefined ? 800 : opt.timeBudgetMs
    });
    if (!arr.ok) {
      push(errors, arr.code, 'component.polygon', { segments: arr.segments, limit: arr.limit, budgetMs: arr.budgetMs });
      return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: xPos, yPos: yPos, metrics: null });
    }
    var eps = arr.eps;

    var cells = [];
    for (var pi = 0; pi < arr.pos.length; pi++) {
      var P = arr.pos[pi];
      if (locate(P.inner, localBoundary) !== 'inside') continue;
      var holeRings = [], holeArea = 0;
      for (var nh = 0; nh < arr.maxNeg.length; nh++) {
        var N = arr.maxNeg[nh];
        if (Math.abs(N.area) >= P.area) continue;
        if (!pointInRing(N.inner, P.ring)) continue;
        holeRings.push(N.ring);
        holeArea += N.area;
      }
      var area = P.area + holeArea;
      if (!(area > SLIVER_AREA_M2)) {
        push(warnings, 'tiny-cell-ignored', 'component.polygon', { areaM2: area });
        continue;
      }
      var worldPoly = {
        outer: canonicalRing(shiftRing(P.ring, origin, 1)),
        holes: holeRings.map(function (hr) { return canonicalRing(shiftRing(hr, origin, 1)); })
      };
      var innerWorld = shiftRing([P.inner], origin, 1)[0];
      var fpInner = toFrame(innerWorld);
      cells.push({
        col: findGridIndex(xPos, fpInner[0]),
        row: findGridIndex(yPos, fpInner[1]),
        polygon: worldPoly,
        areaM2: area,
        mergedAreaM2: 0,
        minDimM: minFrameDim(worldPoly, toFrame)
      });
    }

    /* 细缝/碎格只并入同块、共边、合并后仍简单单环的邻格 */
    var isSliver = function (c) { return c.areaM2 < minUsable || c.minDimM < minWidth; };
    var sharedTol = Math.max(eps * 10, 1e-4);
    var changed = true, guard = 0;
    while (changed && guard++ < cells.length + 2) {
      changed = false;
      for (var si2 = 0; si2 < cells.length && !changed; si2++) {
        var sl = cells[si2];
        if (!isSliver(sl)) continue;
        var best = null;
        for (var ci = 0; ci < cells.length; ci++) {
          if (ci === si2) continue;
          var nb = cells[ci];
          if (nb.polygon.holes.length || sl.polygon.holes.length) continue;
          var shared = findSharedEdges(sl.polygon, nb.polygon, sharedTol);
          if (!shared.length) continue;
          var merged = stitchBySharedEdges(sl.polygon, nb.polygon);
          if (!merged || ringSelfIntersect(merged.outer)) continue;
          var mn = normalizePolygon(merged, { at: 'merged-cell' });
          if (!mn.polygon) continue;
          if (Math.abs(mn.areaM2 - (sl.areaM2 + nb.areaM2)) > areaTolerance(sl.areaM2 + nb.areaM2, opt)) continue;
          var score = shared.length * 1000 - Math.abs(mn.areaM2 - (sl.areaM2 + nb.areaM2));
          if (!best || score > best.score) best = { index: ci, polygon: mn.polygon, areaM2: mn.areaM2, score: score };
        }
        if (!best) continue;
        var tgt = cells[best.index];
        tgt.polygon = best.polygon;
        tgt.areaM2 = best.areaM2;
        tgt.mergedAreaM2 += sl.areaM2;
        tgt.minDimM = minFrameDim(tgt.polygon, toFrame);
        push(warnings, 'sliver-merged', 'component.polygon', {
          areaM2: sl.areaM2, intoCol: tgt.col, intoRow: tgt.row, mergedAreaM2: tgt.mergedAreaM2
        });
        cells.splice(si2, 1);
        changed = true;
      }
    }
    var unconservedAreaM2 = 0;
    for (var ui = cells.length - 1; ui >= 0; ui--) {
      if (!isSliver(cells[ui])) continue;
      unconservedAreaM2 += cells[ui].areaM2;
      push(warnings, 'sliver-ignored', 'component.polygon', {
        reason: 'no-simple-same-component-neighbor', areaM2: cells[ui].areaM2,
        note: '该部分面积不参与守恒，UI 须显式提示'
      });
      cells.splice(ui, 1);
    }

    cells.sort(function (x, y) {
      return x.row - y.row || x.col - y.col
        || Math.round(x.polygon.outer[0][0] * 1000) - Math.round(y.polygon.outer[0][0] * 1000);
    });
    var usedZoneIds = {};
    var zones = cells.map(function (c, idx) {
      var baseId = 'g-' + compId + '-r' + c.row + 'c' + c.col;
      var id = baseId, dup = 0;
      while (usedZoneIds[id]) id = baseId + '-' + (++dup);
      usedZoneIds[id] = true;
      return {
        id: id,
        code: (typeof component.name === 'string' && component.name ? component.name : '?')
          + '-' + (c.row * cols + c.col + 1),
        componentId: compId,
        angleDeg: angleDeg,
        col: c.col,
        row: c.row,
        polygon: c.polygon,
        areaM2: c.areaM2,
        mergedAreaM2: c.mergedAreaM2
      };
    });

    var compFp = typeof component.fingerprint === 'string' && component.fingerprint
      ? component.fingerprint
      : fingerprintOfRings([poly.outer].concat(poly.holes));
    var sigParts = ['cid=' + compId, 'ang=' + angleDeg, 'mu=' + targetAreaMu,
      'grid=' + cols + 'x' + rows, 'thr=' + minUsable + '/' + minWidth, 'fp=' + compFp];
    if (hydraulic) sigParts.push('mode=hydraulic', 'cell=' + manifoldLenM + 'x' + tapeLenM + 'side2');
    for (var zi = 0; zi < zones.length; zi++) {
      sigParts.push(zones[zi].id + ':' + fingerprintOfRings(
        [zones[zi].polygon.outer].concat(zones[zi].polygon.holes)));
    }
    var signature = hashString(sigParts.join('|'));

    var sumArea = zones.reduce(function (s, z) { return s + z.areaM2; }, 0);
    var mergedAreaM2 = zones.reduce(function (s, z) { return s + z.mergedAreaM2; }, 0);
    var tol = areaTolerance(nc.areaM2, opt);
    var metrics = {
      componentId: compId, componentAreaM2: nc.areaM2, conservedAreaM2: sumArea,
      unconservedAreaM2: unconservedAreaM2, mergedAreaM2: mergedAreaM2,
      areaDeltaM2: sumArea + unconservedAreaM2 - nc.areaM2, toleranceM2: tol,
      cols: cols, rows: rows, angleDeg: angleDeg, zoneCount: zones.length,
      gridMode: hydraulic ? 'hydraulic' : 'area',
      cellManifoldM: hydraulic ? manifoldLenM : null, cellTapeM: hydraulic ? tapeLenM : null,
      cellRowStepM: hydraulic ? tapeLenM * 2 : null,
      nodes: arr.nodes.length, edges: arr.edges.length, faces: arr.faces.length
    };
    if (Math.abs(metrics.areaDeltaM2) > tol) {
      push(errors, 'area-not-conserved', 'component.polygon', {
        reason: 'grid-vs-component', componentId: compId,
        componentAreaM2: nc.areaM2, conservedAreaM2: sumArea,
        unconservedAreaM2: unconservedAreaM2, deltaM2: metrics.areaDeltaM2, toleranceM2: tol
      });
      return result(errors, warnings, { componentId: compId, zones: null, signature: null, xPos: xPos, yPos: yPos, metrics: metrics });
    }
    for (var zj = 0; zj < zones.length; zj++) zones[zj].signature = signature;
    return result(errors, warnings, {
      componentId: compId, angleDeg: angleDeg, cols: cols, rows: rows,
      xPos: xPos, yPos: yPos, signature: signature, zones: zones,
      areaM2: nc.areaM2, conservedAreaM2: sumArea, unconservedAreaM2: unconservedAreaM2,
      mergedAreaM2: mergedAreaM2, metrics: metrics
    });
  }

  /* 折线切割 / 局部精修前的候选邻区过滤：只保留与 componentId 相同的分区。
     未标 componentId 的分区在单块场景（无 components[]）下保留，保持旧行为兼容。 */
  function filterZonesByComponent(zones, componentId) {
    if (!Array.isArray(zones)) return [];
    return zones.filter(function (z) {
      return isObj(z) && (typeof componentId !== 'string' || !z.componentId || z.componentId === componentId);
    });
  }

  /* ── 扣除变更影响分析（componentChangeReport）────────────────────────
     阶段 3：把「哪些块受这次扣除变更影响」写成纯函数。
     prior/next 都是 effectiveComponents 的 components[]（next 应以 prior 为
     priorComponents 计算，匹配上的块已继承 id）。判定：
     unchanged = id 相同且 fingerprint 相同；changed = id 相同但几何变了；
     new = prior 中无此 id；gone = next 中已无此 id。
     affectedIds = changed + new + gone，供事务守卫与「需重排」标记使用。 */
  function componentChangeReport(prior, next) {
    var P = Array.isArray(prior) ? prior : [], N = Array.isArray(next) ? next : [];
    var rows = [], affectedIds = {}, i, j;
    for (i = 0; i < N.length; i++) {
      var c = N[i], prev = null;
      for (j = 0; j < P.length; j++) {
        if (P[j] && P[j].id === c.id) { prev = P[j]; break; }
      }
      var status = prev ? (prev.fingerprint === c.fingerprint ? 'unchanged' : 'changed') : 'new';
      if (status !== 'unchanged') affectedIds[c.id] = true;
      rows.push({
        id: c.id, name: c.name || null, status: status,
        fingerprint: c.fingerprint || null,
        previousFingerprint: prev ? prev.fingerprint : null
      });
    }
    for (i = 0; i < P.length; i++) {
      var pid = P[i] && P[i].id;
      var still = false;
      for (j = 0; j < N.length; j++) if (N[j] && N[j].id === pid) { still = true; break; }
      if (!still) {
        affectedIds[pid] = true;
        rows.push({ id: pid, name: P[i].name || null, status: 'gone', fingerprint: P[i].fingerprint || null, previousFingerprint: null });
      }
    }
    rows.sort(function (x, y) { return x.id < y.id ? -1 : x.id > y.id ? 1 : 0; });
    return { rows: rows, affectedIds: Object.keys(affectedIds) };
  }

  /* ── 导出 ──────────────────────────────────────────────────────────── */

  return {
    VERSION: VERSION,
    SCHEMA: SCHEMA,
    AREA_TOL_ABS_M2: AREA_TOL_ABS_M2,
    AREA_TOL_REL: AREA_TOL_REL,
    SNAP_TOL_M: SNAP_TOL_M,

    validateRing: validateRing,
    normalizePolygon: normalizePolygon,
    areaM2: areaM2,
    irrigationArea: irrigationArea,
    effectiveComponents: effectiveComponents,
    gridPartitionComponent: gridPartitionComponent,
    GRID_MIN_USABLE_AREA_M2: GRID_MIN_USABLE_AREA_M2,
    GRID_MIN_WIDTH_M: GRID_MIN_WIDTH_M,
    intersectionAreaOfPolygons: intersectionAreaOfPolygons,
    componentIoU: componentIoU,
    matchComponents: matchComponents,
    componentChangeReport: componentChangeReport,
    pointInPolygon: pointInPolygon,
    labelPoint: labelPoint,
    ringSelfIntersect: ringSelfIntersect,

    splitPreview: splitPreview,
    splitCommit: splitCommit,
    splitByRing: splitByRing,

    validateZone: validateZone,
    filterZonesByComponent: filterZonesByComponent,
    moveSharedVertex: moveSharedVertex,
    insertSharedVertex: insertSharedVertex,
    removeSharedVertex: removeSharedVertex,
    projectOnSegment: projectOnSegment,
    snapSharedEdges: snapSharedEdges,
    mergeZones: mergeZones,
    checkAfterDelete: checkAfterDelete
  };
}));
