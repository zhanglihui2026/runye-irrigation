/* ============================================================
   terrain-core.js — 润野灌溉 地形模块 · 纯逻辑层（阶段1 基础框架）
   ------------------------------------------------------------
   [NEW MODULE: 地形模块] 解耦架构：本文件不含任何 DOM 操作，
   浏览器（window.RyTerrainData）与 Node（module.exports）均可加载，
   便于纯函数冒烟测试与注入体检。

   阶段1 范围（2026-10-07 用户需求）：
     · 地块边界导入：shp 矢量 / RTK 边界 CSV（仅 X,Y 平面坐标）
     · 坐标系识别：CGCS2000 校验（.prj 精确识别 + 无 prj 时数值启发式）
     · 水平投影面积（鞋带公式，底层统一平方米）
     · 高程数据源统一接口层：只做文件上传/解析/标记类型，
       统一输出结构 { data_type, point_list, raster_info,
       boundary_constraint, confidence }
     · 多子多边形（梯田分层预留：每级台面独立子多边形 + 汇总）
     · sampleAlongPath 沿管线轨迹采样高程 —— 接口桩（阶段2实现）

   明确不做（用户禁止开发范围）：
     航飞控制 / 像控点 / 点云过滤 / DTM 生成 / RTK 驱动 /
     现场采集 / 在线 DEM 下载。高程、边界成果全部由外部第三方
     设备/测绘软件提前产出，本模块仅负责导入与解析。

   行为约定：
     · 单位底层一律平方米；亩仅 UI 层换算（1 亩 = 666.67 ㎡）。
     · 经纬度坐标（度）不做面积计算——度²换亩无意义，必须告警。
     · DSM（数字表面模型，含树冠/建筑）只能预览，禁止参与工程
       水力计算，识别到即标记 confidence:'low' + previewOnly。
   ============================================================ */
(function (root, factory) {
  'use strict';
  var hydraulicCore = (typeof module !== 'undefined' && module.exports)
    ? require('../hydraulic-calc/hc-core.js')
    : (root && root.RyHcCore);
  var api = factory(hydraulicCore);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RyTerrainData = api;
})(typeof self !== 'undefined' ? self : this, function (hydraulicCore) {
  'use strict';

  var MU_SQM = 666.67;           /* 1 亩 = 666.67 ㎡（与主页 atFormatArea 一致） */
  var STORAGE_KEY = 'runye_terrain_module_v1';

  /* ---------------- 基础工具 ---------------- */

  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

  /* 鞋带公式：平面坐标（米）→ 有符号面积，取绝对值。
     poly: [{x,y},...] 顶点按边界顺序（顺/逆时针均可）。 */
  function polygonAreaM2(poly) {
    if (!Array.isArray(poly) || poly.length < 3) return 0;
    var s = 0, n = poly.length;
    for (var i = 0; i < n; i++) {
      var a = poly[i], b = poly[(i + 1) % n];
      if (!isNum(a.x) || !isNum(a.y) || !isNum(b.x) || !isNum(b.y)) return 0;
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
  }

  /* ---------------- 环预处理 sanitizeRing（v298 P0-2，纯函数） ----------------
     导入环的三道防线：①去相邻重复点（含首尾闭合重复）；②自交检测并告警（标记不静默）；
     ③可选离群点过滤（opts.outlierK：点到质心距离 > 中位数×K 才剔除，默认不启用）。
     只清洗与告警，不改形状（除重复点/离群点），面积交给 polygonAreaM2。 */

  function segProperX(a, b, c, d) {
    function o(px, py, qx, qy, rx, ry) {
      var v = (qx - px) * (ry - qy) - (qy - py) * (rx - qx);
      return v > 1e-9 ? 1 : (v < -1e-9 ? -1 : 0);
    }
    var o1 = o(a.x, a.y, b.x, b.y, c.x, c.y), o2 = o(a.x, a.y, b.x, b.y, d.x, d.y);
    var o3 = o(c.x, c.y, d.x, d.y, a.x, a.y), o4 = o(c.x, c.y, d.x, d.y, b.x, b.y);
    return (o1 !== o2 && o3 !== o4);
  }

  function sanitizeRing(poly, opts) {
    opts = opts || {};
    var warn = [];
    if (!Array.isArray(poly) || poly.length < 3) return { ok: false, error: '环点数不足 3' };
    var pts = poly.map(function (p) { return { x: +p.x, y: +p.y }; });
    for (var vi = 0; vi < pts.length; vi++) {
      if (!isNum(pts[vi].x) || !isNum(pts[vi].y)) return { ok: false, error: '第 ' + (vi + 1) + ' 点坐标非数值' };
    }
    /* ① 相邻重复点（含首尾闭合重复） */
    var ded = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var last = ded[ded.length - 1];
      if (Math.abs(pts[i].x - last.x) > 1e-9 || Math.abs(pts[i].y - last.y) > 1e-9) ded.push(pts[i]);
    }
    if (ded.length > 1 && Math.abs(ded[0].x - ded[ded.length - 1].x) < 1e-9 && Math.abs(ded[0].y - ded[ded.length - 1].y) < 1e-9) ded.pop();
    var removedDups = pts.length - ded.length;
    if (removedDups > 0) warn.push('已去重 ' + removedDups + ' 个相邻/闭合重复点');
    pts = ded;
    if (pts.length < 3) return { ok: false, error: '去重后有效点数不足 3（输入环退化）' };

    /* ③ 可选离群点过滤：先启用再检自交，保证检测对象是清洗后的环 */
    var removedOutliers = 0;
    if (opts.outlierK > 0) {
      var cx = 0, cy = 0;
      pts.forEach(function (pt) { cx += pt.x; cy += pt.y; });
      cx /= pts.length; cy /= pts.length;
      var ds = pts.map(function (pt) { return Math.hypot(pt.x - cx, pt.y - cy); });
      var sorted = ds.slice().sort(function (a, b) { return a - b; });
      var med = sorted[Math.floor(sorted.length / 2)];
      if (med > 0) {
        var keep = [];
        pts.forEach(function (pt, idx) {
          if (ds[idx] > med * opts.outlierK) { removedOutliers++; warn.push('已过滤离群点 1 个（距质心 ' + ds[idx].toFixed(1) + 'm > 中位数×' + opts.outlierK + '）'); }
          else keep.push(pt);
        });
        if (removedOutliers && keep.length >= 3) pts = keep;
        else if (removedOutliers) warn.push('离群点过滤后点数不足，已放弃过滤');
      }
    }

    /* ② 自交检测（O(n²) 跨立检验，排除相邻边；>5000 点跳过防卡顿） */
    var selfInt = 0, n = pts.length;
    if (n <= 5000) {
      for (i = 0; i < n; i++) {
        for (var j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue; /* 首尾边相邻 */
          if (segProperX(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) selfInt++;
        }
      }
      if (selfInt > 0) warn.push('检测到边界自交 ' + selfInt + ' 处（如「8」字形）：面积与喷灌布置可能失真，请检查/修正边界数据');
    } else {
      warn.push('环点数 ' + n + ' 过多，跳过自交检测');
    }

    return { ok: true, pts: pts, warn: warn, removedDups: removedDups, removedOutliers: removedOutliers, selfInt: selfInt };
  }

  /* ---------------- 地表斜面面积近似（v298 P1-5，纯函数） ----------------
     用 RTK 点云最小二乘拟合平面 z = a·x + b·y + c，平均坡度 = atan(√(a²+b²))，
     表面积 ≈ 水平投影面积 / cos(平均坡度)。规划级近似——精细 TIN 积分属阶段2。 */

  function surfaceAreaApprox(horizSqm, rtkPoints) {
    var pts = (Array.isArray(rtkPoints) ? rtkPoints : []).filter(function (p) {
      return isNum(p && p.x) && isNum(p.y) && isNum(p.z);
    });
    if (pts.length < 3) return { ok: false, error: 'RTK 高程点不足 3 个' };
    var horiz = horizSqm;
    if (!(horiz > 0)) return { ok: false, error: '水平投影面积无效（请先导入地块）' };
    /* 均值中心化后拟合 w = a·u + b·v（u=x−x̄, v=y−ȳ, w=z−z̄；截距 c 不影响坡度）。
       必须中心化：CGCS2000 原始坐标 ~1e6 m，未中心化正规方程行列式因灾难性
       相消退化为 ~1e11，而相对阈值 ~1e18，真实数据恒被误判「退化」（v298 探针实测）。 */
    var mx = 0, my = 0, mz = 0, n = pts.length;
    pts.forEach(function (p) { mx += p.x; my += p.y; mz += p.z; });
    mx /= n; my /= n; mz /= n;
    var Suu = 0, Svv = 0, Suv = 0, Suw = 0, Svw = 0;
    pts.forEach(function (p) {
      var u = p.x - mx, v = p.y - my, w = p.z - mz;
      Suu += u * u; Svv += v * v; Suv += u * v; Suw += u * w; Svw += v * w;
    });
    var D = Suu * Svv - Suv * Suv;
    if (D < 1e-9 * Math.max(1e-12, Suu * Svv)) return { ok: false, error: 'RTK 点平面分布退化（共线/过少），无法拟合坡面' };
    var a = (Suw * Svv - Svw * Suv) / D;
    var b = (Svw * Suu - Suw * Suv) / D;
    var slope = Math.atan(Math.hypot(a, b));
    var surf = horiz / Math.cos(slope);
    return { ok: true, surfSqm: surf, slopeDeg: slope * 180 / Math.PI, n: n, horizSqm: horiz };
  }

  function sqmToMu(sqm) {
    return isNum(sqm) ? Math.round(sqm / MU_SQM * 100) / 100 : 0;
  }

  /* 多子多边形汇总：每级台面独立子多边形（level 字段为梯田预留位，
     null = 未分层），汇总总面积 = 各子多边形面积之和。 */
  function plotsTotalAreaM2(plots) {
    if (!Array.isArray(plots)) return 0;
    var t = 0;
    plots.forEach(function (p) { t += polygonAreaM2(p && p.poly); });
    return t;
  }

  /* ---------------- 坐标系识别（CGCS2000 校验） ----------------
     策略（用户已确认）：.prj 文本精确识别 + 无 prj 时数值启发式。
     返回 { cs, label, confidence, warn }，
       cs: 'CGCS2000' | 'WGS84' | 'unknown-plane' | 'lonlat' | 'unknown'
       confidence: 'high' | 'medium' | 'low'                            */

  function projectedAuthorityCode(text) {
    if (!/^\s*(?:PROJCS|PROJCRS|PROJECTEDCRS)\s*\[/i.test(text)) return null;
    var depth = 0, quoted = false, result = null;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '"') {
        if (quoted && text[i + 1] === '"') { i++; continue; }
        quoted = !quoted; continue;
      }
      if (quoted) continue;
      if (ch === '[') { depth++; continue; }
      if (ch === ']') { depth--; continue; }
      if (depth !== 1 || !/[A-Za-z]/.test(ch) || (i > 0 && /[A-Za-z0-9_]/.test(text[i - 1]))) continue;
      var id = /^(?:AUTHORITY|ID)\s*\[\s*["']EPSG["']\s*,\s*["']?(\d+)/i.exec(text.slice(i));
      if (id) result = 'EPSG:' + id[1];
    }
    return result;
  }

  function parsePRJ(prjText) {
    var t = String(prjText || '');
    var low = t.toLowerCase();
    var projectedCrs = projectedAuthorityCode(t);
    if (!t.trim()) return { cs: 'unknown', label: '未提供 .prj', confidence: 'none', warn: '缺少 .prj 文件，坐标系未知' };
    if (/cgcs2000|china_geodetic_coordinate_system_2000|epsg["'\s:=]+4490|4490[,)]/.test(low))
      return { cs: 'CGCS2000', sourceCrs: projectedCrs || null, label: 'CGCS2000（2000国家大地坐标系）', confidence: 'high', warn: '' };
    if (/wgs\s*1984|wgs_1984|epsg["'\s:=]+4326|4326[,)]/.test(low))
      return { cs: 'WGS84', sourceCrs: projectedCrs || null, label: 'WGS-84 经纬度', confidence: 'high', warn: 'WGS-84 经纬度坐标：请先由测绘软件投影为 CGCS2000 平面坐标（米）再导入，否则面积/水力计算无效' };
    if (/xian_1980|epsg["'\s:=]+4610/.test(low))
      return { cs: 'unknown-plane', sourceCrs: projectedCrs || null, label: '西安-1980（非 CGCS2000）', confidence: 'high', warn: '检测到西安-1980 坐标系：与 CGCS2000 存在系统性偏移（约 dm 级），工程放样前请统一转换' };
    if (/beijing_1954|epsg["'\s:=]+4214/.test(low))
      return { cs: 'unknown-plane', sourceCrs: projectedCrs || null, label: '北京-1954（非 CGCS2000）', confidence: 'high', warn: '检测到北京-1954 坐标系：与 CGCS2000 存在系统性偏移，工程放样前请统一转换' };
    return { cs: 'unknown', sourceCrs: projectedCrs || null, label: '未识别的坐标系', confidence: 'low', warn: '.prj 内容未识别为 CGCS2000，请人工核实后确认' };
  }

  /* 数值启发式：无 prj 时按样本坐标范围猜。
     高斯-克吕格 CGCS2000 平面坐标（米）：x(东) 常见 1e5~1e7，
     y(北) 2e6~5e6；经纬度：x∈[-180,180], y∈[-90,90]。 */
  function heuristicCS(sample) {
    var xs = [], ys = [];
    (sample || []).forEach(function (p) {
      if (p && isNum(p.x) && isNum(p.y)) { xs.push(Math.abs(p.x)); ys.push(Math.abs(p.y)); }
    });
    if (!xs.length) return { cs: 'unknown', label: '无有效坐标样本', confidence: 'low', warn: '无坐标样本，无法判断坐标系' };
    var mx = Math.max.apply(null, xs), my = Math.max.apply(null, ys);
    if (mx <= 180 && my <= 90)
      return { cs: 'lonlat', label: '疑似经纬度（度）', confidence: 'medium', warn: '坐标为经纬度（度）：面积计算将被锁定，请由测绘软件投影为 CGCS2000 平面坐标（米）' };
    if (mx > 180 && my > 1e5)
      return { cs: 'unknown-plane', label: '疑似 CGCS2000 高斯投影平面坐标（米）', confidence: 'medium', warn: '按 CGCS2000 平面坐标（米）处理。请核实：若为其他投影坐标系，面积与水力结果会存在偏差' };
    return { cs: 'unknown', label: '坐标范围异常', confidence: 'low', warn: '坐标数值范围不符合常见平面/经纬度格式，请人工核实' };
  }

  /* 统一入口：prjText 可为 null；sample 为已解析坐标样本。
     prj 结论优先，无 prj 才启发式。 */
  function detectCoordSystem(prjText, sample) {
    if (prjText != null && String(prjText).trim()) return parsePRJ(prjText);
    return heuristicCS(sample);
  }

  /* ---------------- shp 解析（最小实现，零依赖） ----------------
     仅支持 Polygon(5) / PolygonZ(15) 主文件（.shp）。
     一个 feature 的多环：取 |面积| 最大的环作为该地块外环，
     其余环（洞/附加环）数量记入 meta.ringsDropped（阶段2处理洞）。 */

  function parseSHP(input) {
    /* 兼容 ArrayBuffer 与 TypedArray 视图（Node Buffer / 测试便利） */
    var ab = input instanceof ArrayBuffer ? input
      : (input && input.buffer && ArrayBuffer.isView(input)
        ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
        : null);
    if (!ab) return { ok: false, error: '无效输入（需要 ArrayBuffer 或 TypedArray）' };
    var dv = new DataView(ab);
    if (ab.byteLength < 100) return { ok: false, error: '文件过短，不是有效的 .shp' };
    if (dv.getInt32(0, false) !== 9994) return { ok: false, error: '文件头魔数不符（非 Shapefile 主文件）' };
    var shapeType = dv.getInt32(32, true);
    if (shapeType !== 5 && shapeType !== 15)
      return { ok: false, error: '暂只支持面要素（Polygon=5 / PolygonZ=15），当前 type=' + shapeType + '。边界 shp 请先在测绘软件中导出为面要素' };
    var off = 100, features = [];
    while (off + 8 <= ab.byteLength) {
      var contentLen = dv.getInt32(off + 4, false) * 2; /* 16字节单位 → 字节 */
      if (contentLen <= 0) break;
      var rec = off + 8;
      if (rec + 4 > ab.byteLength) break;
      var t = dv.getInt32(rec, true);
      if (t === 5 || t === 15) {
        var p = rec + 4;
        /* box: 4 doubles */
        p += 32;
        var numParts = dv.getInt32(p, true); p += 4;
        var numPoints = dv.getInt32(p, true); p += 4;
        if (numParts < 1 || numPoints < 3 || numParts > 1024 || numPoints > 1e6)
          return { ok: false, error: '要素结构异常（parts=' + numParts + ' points=' + numPoints + '）' };
        var parts = [];
        for (var i = 0; i < numParts; i++) { parts.push(dv.getInt32(p, true)); p += 4; }
        var pts = [];
        for (var j = 0; j < numPoints; j++) {
          pts.push({ x: dv.getFloat64(p, true), y: dv.getFloat64(p + 8, true) });
          p += 16;
        }
        /* PolygonZ 的 Z 数组：读出但仅存于首点（边界 Z 属 boundary_constraint 预留信息） */
        var zOfFirst = null;
        if (t === 15) {
          var zBase = p + 16; /* 跳过 Z 范围 box */
          if (zBase + numPoints * 8 <= ab.byteLength) {
            zOfFirst = dv.getFloat64(zBase, true);
          }
        }
        /* 按环拆分 */
        var rings = [];
        for (var r = 0; r < parts.length; r++) {
          var s = parts[r], e = (r + 1 < parts.length) ? parts[r + 1] : numPoints;
          var ring = pts.slice(s, e);
          if (ring.length >= 3) rings.push(ring);
        }
        if (!rings.length) { off = rec + contentLen; continue; }
        /* 外环 = |面积| 最大者 */
        var outer = rings[0], outerA = -1;
        rings.forEach(function (rg) {
          var a = polygonAreaM2(rg);
          if (a > outerA) { outerA = a; outer = rg; }
        });
        features.push({
          poly: outer,
          areaM2: outerA,
          ringsDropped: rings.length - 1,
          bbox: bboxOf(outer),
          zHint: zOfFirst
        });
      }
      off = rec + contentLen;
    }
    if (!features.length) return { ok: false, error: '未解析出面要素（要素数 0）' };
    return { ok: true, features: features, shapeType: shapeType };
  }

  function bboxOf(poly) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    poly.forEach(function (pt) {
      if (pt.x < b.minX) b.minX = pt.x; if (pt.y < b.minY) b.minY = pt.y;
      if (pt.x > b.maxX) b.maxX = pt.x; if (pt.y > b.maxY) b.maxY = pt.y;
    });
    return b;
  }

  /* ---------------- CSV 解析（RTK 边界 / RTK 高程点共用） ----------------
     自动识别：分隔符（, ; \t）、表头行（首行含字母字段则跳过）、
     取前两个数值列为 x,y（平面坐标）；第三数值列存在 → z。
     返回 { ok, points:[{x,y,z?}], hasZ, skippedRows }               */

  function parseCSV(text, opts) {
    opts = opts || {};
    var lines = String(text || '').split(/\r\n|\r|\n/);
    var delim = opts.delim;
    if (!delim) {
      var probe = '';
      for (var i = 0; i < lines.length && i < 20; i++) if (lines[i].trim()) { probe = lines[i]; break; }
      var cand = [',', ';', '\t'], best = ',', bestN = 0;
      cand.forEach(function (c) { var n = probe.split(c).length - 1; if (n > bestN) { bestN = n; best = c; } });
      delim = best;
    }
    var points = [], skipped = 0, missingZRows = 0;
    lines.forEach(function (ln) {
      if (!ln.trim()) return;
      var cells = ln.split(delim).map(function (s) { return s.trim(); });
      /* 高程 CSV 的列位必须稳定：旧逻辑会 filter 掉空 Z，再把后续数字列错当 Z。 */
      var x = parseFloat(cells[0]), y = parseFloat(cells[1]);
      if (!isNum(x) || !isNum(y)) { skipped++; return; }
      var p = { x: x, y: y };
      if (cells.length >= 3) {
        var z = parseFloat(cells[2]);
        if (isNum(z)) p.z = z;
        else missingZRows++;
      }
      points.push(p);
    });
    if (points.length < (opts.minPoints || 3))
      return { ok: false, error: '有效坐标行不足（解析到 ' + points.length + ' 行，至少 ' + (opts.minPoints || 3) + ' 行）。请确认文件为「X,Y」或「X,Y,Z」格式、分隔符为逗号/分号/Tab' };
    var zCount = points.filter(function (p) { return isNum(p.z); }).length;
    /* RTK 手簿偶有空值：允许少量缺失，但不能把缺 Z 的文件伪装为可插值点云。 */
    var hasZ = zCount >= Math.max(3, Math.ceil(points.length * 0.95));
    return { ok: true, points: points, hasZ: hasZ, zCount: zCount, missingZRows: missingZRows, skippedRows: skipped };
  }

  /* ---------------- 高程数据源统一接口层 ----------------
     三入口：rtk_xyz（RTK CSV X,Y,Z）/ dtm_raster（无人机 DTM tif+shp）/
     dsm_raster（第三方 DSM，仅预览）。统一输出结构（用户契约）：
     { data_type, point_list:[{x,y,z}], raster_info, boundary_constraint, confidence } */

  var ELEV_TYPES = {
    rtk_xyz:    { label: 'RTK 高程点（CSV X,Y,Z）', previewOnly: false, accepts: ['.csv', '.txt'] },
    dtm_raster: { label: '无人机 DTM（tif + shp 边界）', previewOnly: false, accepts: ['.tif', '.tiff'] },
    dsm_raster: { label: '第三方 DSM（仅预览）', previewOnly: true, accepts: ['.tif', '.tiff'] }
  };

  /* 按扩展名 + 文件名关键词分类。返回 { data_type, previewOnly, ok, error } */
  function classifyElevFile(name) {
    var n = String(name || '').toLowerCase();
    var ext = (n.match(/\.[a-z0-9]+$/) || [''])[0];
    if (ext === '.csv' || ext === '.txt')
      return { ok: true, data_type: 'rtk_xyz', previewOnly: false };
    if (ext === '.tif' || ext === '.tiff') {
      /* 关键词启发式：文件名含 dsm/surface → DSM（含树冠建筑，仅预览）；
         含 dtm/DEM/dem → DTM；两者都没有 → 待用户在 UI 下拉里人工指定 */
      if (/dsm|surface/.test(n)) return { ok: true, data_type: 'dsm_raster', previewOnly: true };
      if (/dtm|\bdem\b/.test(n)) return { ok: true, data_type: 'dtm_raster', previewOnly: false };
      return { ok: true, data_type: 'dtm_raster', previewOnly: false, needConfirm: true,
               note: '文件名未标明 DTM/DSM，已暂按 DTM 处理——请人工确认这是数字地形模型（地表）而非数字表面模型（含树冠/建筑）' };
    }
    return { ok: false, error: '不支持的高程文件类型「' + ext + '」。阶段1 支持：CSV/TXT（RTK 点）与 TIF/TIFF（DTM/DSM 栅格）' };
  }

  /* 保守剔除 RTK 明显飞点。全局高程差可能是真实山地，故只剔除同时超过
     6×MAD 且至少相差 15m 的孤立大偏差；结果必须由导入提示明确说明。 */
  function filterElevationOutliers(points) {
    var valid = (points || []).filter(function (p) { return isNum(p && p.x) && isNum(p.y) && isNum(p.z); });
    if (valid.length < 8) return { points: valid, removed: 0, threshold: null };
    var zs = valid.map(function (p) { return p.z; }).sort(function (a, b) { return a - b; });
    var median = zs[Math.floor(zs.length / 2)];
    var devs = zs.map(function (z) { return Math.abs(z - median); }).sort(function (a, b) { return a - b; });
    var mad = devs[Math.floor(devs.length / 2)];
    var threshold = Math.max(15, mad * 6);
    var kept = valid.filter(function (p) { return Math.abs(p.z - median) <= threshold; });
    return { points: kept, removed: valid.length - kept.length, threshold: threshold, median: median };
  }

  /* 组装统一输出记录（严格按用户契约字段）。
     tif 原文件阶段1不持久化（localStorage 容量限制），仅记录元信息。 */
  function buildElevRecord(input) {
    var t = ELEV_TYPES[input.data_type];
    if (!t) return { ok: false, error: '未知高程类型 ' + input.data_type };
    var conf = 'medium';
    if (input.data_type === 'rtk_xyz') {
      var n = (input.point_list || []).filter(function (p) { return isNum(p && p.x) && isNum(p.y) && isNum(p.z); }).length;
      var coverage = Number(input.coverage_area_m2) || 0;
      var density = coverage > 0 ? n / coverage : 0;
      /* 20 点无法代表起伏地形；高置信度同时要求足够点数和已知地块覆盖密度。 */
      conf = n >= 50 && coverage > 0 && density >= 0.001 ? 'high' : (n >= 10 ? 'medium' : 'low');
    }
    if (t.previewOnly) conf = 'low';
    return {
      ok: true,
      record: {
        data_type: input.data_type,
        point_list: input.point_list || [],
        raster_info: input.raster_info || null,
        boundary_constraint: input.boundary_constraint || null,
        confidence: conf,
        meta: {
          file_name: input.file_name || '',
          file_size: input.file_size || 0,
          preview_only: t.previewOnly,
          hydraulic_usable: input.data_type === 'rtk_xyz' && (input.point_list || []).length >= 3,
          coverage_area_m2: Number(input.coverage_area_m2) || 0,
          registered_at: Date.now()
        }
      }
    };
  }

  /* 沿管线轨迹采样高程：path 为 [{x,y},...] 管线折点，step 为采样步长（米）。
     优先 Delaunay 线性插值，凸包外或退化点云以 IDW 兜底；无有效高程才返回 null。 */
  function sampleAlongPath(path, step, elevPoints) {
    if (!Array.isArray(path) || path.length < 2) return null;
    if (!(step > 0)) return null;
    var pts = (Array.isArray(elevPoints) ? elevPoints : []).filter(function (p) {
      return isNum(p && p.x) && isNum(p.y) && isNum(p.z);
    });
    if (pts.length < 3) return null; /* 无有效高程数据 → 降级路径（保持契约） */

    /* 折线等步长采样点 */
    var segs = [], total = 0, i;
    for (i = 0; i < path.length - 1; i++) {
      var a = path[i], b = path[i + 1];
      if (!isNum(a && a.x) || !isNum(a && a.y) || !isNum(b && b.x) || !isNum(b && b.y)) return null;
      var L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L > 1e-9) { segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, L: L }); total += L; }
    }
    if (!(total > 0)) return null;
    var nS = Math.max(2, Math.floor(total / step) + 1);
    var samples = [];
    for (var k = 0; k < nS; k++) {
      var dTarget = Math.min(total, k * step), acc = 0, px = path[0].x, py = path[0].y;
      for (i = 0; i < segs.length; i++) {
        if (dTarget <= acc + segs[i].L || i === segs.length - 1) {
          var t = segs[i].L > 0 ? Math.min(1, (dTarget - acc) / segs[i].L) : 0;
          px = segs[i].ax + (segs[i].bx - segs[i].ax) * t;
          py = segs[i].ay + (segs[i].by - segs[i].ay) * t;
          break;
        }
        acc += segs[i].L;
      }
      samples.push({ x: px, y: py });
    }

    /* Delaunay 三角网（Bowyer-Watson，点数上限 3000，超限/退化走 IDW） */
    var triIdx = delaunayTris(pts);

    function triZ(p) {
      for (var t = 0; t < triIdx.length; t++) {
        var A = pts[triIdx[t][0]], B = pts[triIdx[t][1]], C = pts[triIdx[t][2]];
        var den = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
        if (Math.abs(den) < 1e-12) continue;
        var w1 = ((B.y - C.y) * (p.x - C.x) + (C.x - B.x) * (p.y - C.y)) / den;
        var w2 = ((C.y - A.y) * (p.x - C.x) + (A.x - C.x) * (p.y - C.y)) / den;
        var w3 = 1 - w1 - w2;
        if (w1 >= -1e-9 && w2 >= -1e-9 && w3 >= -1e-9) return w1 * A.z + w2 * B.z + w3 * C.z;
      }
      return null; /* 凸包外 */
    }
    function idwZ(p) { /* k 近邻反距离加权（d=0 直接取该点 z） */
      var arr = pts.map(function (q) { return { d: Math.hypot(q.x - p.x, q.y - p.y), z: q.z }; })
                   .sort(function (a, b) { return a.d - b.d; }).slice(0, 6);
      if (arr[0].d < 1e-9) return arr[0].z;
      var ws = 0, vz = 0;
      arr.forEach(function (it) { var w = 1 / (it.d * it.d); ws += w; vz += w * it.z; });
      return vz / ws;
    }

    return samples.map(function (p) {
      var z = triZ(p);
      if (z === null) z = idwZ(p);
      return { x: p.x, y: p.y, z: z };
    });
  }

  /* Bowyer-Watson 增量 Delaunay（超三角形法）；共线/退化返回 []（调用方走 IDW） */
  function delaunayTris(pts) {
    var n = pts.length;
    if (n < 3) return [];
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach(function (p) {
      if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    });
    var dmax = Math.max(maxX - minX, maxY - minY, 1) * 20;
    var mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
    var P = pts.concat([{ x: mx - dmax, y: my - dmax }, { x: mx, y: my + dmax }, { x: mx + dmax, y: my - dmax }]);
    function inCircum(t, px, py) {
      var a = P[t[0]], b = P[t[1]], c = P[t[2]];
      var ad = a.x * a.x + a.y * a.y, bd = b.x * b.x + b.y * b.y, cd = c.x * c.x + c.y * c.y;
      var D = (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
      if (Math.abs(D) < 1e-12) return false;
      var ux = ((ad * (b.y - c.y) + bd * (c.y - a.y) + cd * (a.y - b.y)) / D - px);
      var uy = ((ad * (c.x - b.x) + bd * (a.x - c.x) + cd * (b.x - a.x)) / D - py);
      return ux * ux + uy * uy < 1e-6; /* 含圆周（容差半径 1e-3 m） */
    }
    var tris = [[n, n + 1, n + 2]];
    for (var i = 0; i < n; i++) {
      var bad = [], good = [];
      tris.forEach(function (t) { (inCircum(t, P[i].x, P[i].y) ? bad : good).push(t); });
      var edges = [];
      bad.forEach(function (t) {
        for (var k = 0; k < 3; k++) {
          var e = [t[k], t[(k + 1) % 3]].sort(function (a, b) { return a - b; });
          var cnt = 0;
          bad.forEach(function (tt) {
            for (var k2 = 0; k2 < 3; k2++) {
              var e2 = [tt[k2], tt[(k2 + 1) % 3]].sort(function (a, b) { return a - b; });
              if (e2[0] === e[0] && e2[1] === e[1]) { cnt++; break; }
            }
          });
          if (cnt === 1) edges.push(e);
        }
      });
      tris = good;
      edges.forEach(function (e) { tris.push([e[0], e[1], i]); });
    }
    return tris.filter(function (t) { return t[0] < n && t[1] < n && t[2] < n; });
  }

  /* ---------------- 在线地图回传：经纬度 → 局部米制投影 ----------------
     接住「回传地形模块」的 WGS-84 经纬度环（{lat,lng} 或 [lat,lng]），
     以首点为原点做等距圆柱投影（米）：小地块范围内面积/形状误差可忽略。
     ★ 口径声明：结果不是 CGCS2000 平面坐标，仅用于地图回传成果的
     预览/面积参考；工程放样与水力计算仍应以 CGCS2000 成果文件导入为准。 */

  function lonlatToLocalMeters(ring) {
    if (!Array.isArray(ring) || ring.length < 3) return { ok: false, error: '环点数不足（<3）' };
    function latOf(p) { return Array.isArray(p) ? p[0] : p.lat; }
    function lngOf(p) { return Array.isArray(p) ? p[1] : (p.lng != null ? p.lng : p.lon); }
    var o = ring[0], lat0 = latOf(o) * Math.PI / 180;
    if (!isFinite(lat0)) return { ok: false, error: '首点坐标无效' };
    var R = 6378137, kx = Math.PI / 180 * R * Math.cos(lat0), ky = Math.PI / 180 * R;
    var out = [];
    for (var i = 0; i < ring.length; i++) {
      var la = latOf(ring[i]), ln = lngOf(ring[i]);
      if (!isFinite(la) || !isFinite(ln)) return { ok: false, error: '第' + (i + 1) + '点坐标非数值' };
      out.push({ x: (ln - lngOf(o)) * kx, y: (la - latOf(o)) * ky });
    }
    return { ok: true, points: out, origin: { lat: latOf(o), lng: lngOf(o) } };
  }

  /* ---------------- 山地喷灌设计 · 参数估算（纯函数） ----------------
     参数依据（2026-10-07 调研综合）：
     · GB/T 50085《喷灌工程技术规范》：灌溉水利用系数 η≈0.7（坡地定喷式）、
       允许喷灌强度按土壤（沙土20/沙壤15/壤土12/黏壤10/黏土8 mm/h，坡地取低档）
     · 坡地学术研究（雨鸟 LF1200/R5000 实测+弹道模型）：坡地喷头间距宜为
       平地射程 R 的 0.8~1.2 倍；三角形布置均匀度优于方形；工作压力影响最大
       （300kPa 附近）；坡度 >15°（约27%）需谨慎，>20% 建议低压补偿
     · IRRICAD / OpenCADIrrication / Qirri 的输入范式：地块+坡度、喷头
       (射程/流量/压力)、布置(三角形/方形)+间距系数、轮灌组(同时工作喷头数)、
       水源流量，输出喷头数/轮灌组/系统流量/组合强度校核(CU 阶段2)          */

  var SOIL_INTENSITY = { sand: 20, sandyloam: 15, loam: 12, clayloam: 10, clay: 8 };

  /* input: {range_m, flow_m3h, pressure_kpa, layout('tri'|'square'), spacing_k,
             heads_per_shift, soil, slope_deg, etc_mm, eta}
     areaM2: 汇总灌溉面积（来自地块清单）
     返回 { ok, warn[], spacing, rowSpacing, headArea, headCount,
            shiftCount, systemFlow, precipRate, precipOk }              */
  function sprinklerEstimate(input, areaM2) {
    input = input || {};
    var warn = [];
    var R = input.range_m, q = input.flow_m3h, k = input.spacing_k;
    var pressure = Number(input.pressure_kpa);
    if (!(R > 0) || !(q > 0) || !(pressure > 0)) return { ok: false, error: '喷头射程、流量和工作压力必须为正数' };
    if (!(areaM2 > 0)) return { ok: false, error: '请先在地块清单中导入或绘制地块' };
    if (pressure > 1000) return { ok: false, error: '喷头工作压力 ' + pressure + ' kPa（' + (pressure / 1000).toFixed(2) + ' MPa）远超常见喷灌喷头范围，已停止估算。请核实是否把 2–3 bar 写成了 2–3 MPa。' };

    /* v384 直接填间距（任务书 20261012 P0）：spacing_m 提供且 >0 时 S=spacing_m，忽略 k 推导。
       12×12 属用户硬参数：偏离 0.8~1.6R 仅提示不硬拦（GB/T 50085 常规 0.8~1.2R）。 */
    var sm = Number(input.spacing_m);
    var fixed = isNum(sm) && sm > 0;
    if (fixed) {
      if (sm / R < 0.8 || sm / R > 1.6) warn.push('直接间距 ' + sm + 'm 为射程 R=' + R + 'm 的 ' + (sm / R).toFixed(2) + ' 倍，偏离常规 0.8~1.6R 区间：请核对喷洒均匀度');
    } else {
      if (!(k > 0.4) || k > 1.6) { k = Math.min(1.6, Math.max(0.5, k || 1.1)); warn.push('间距系数超出常规(0.4~1.6)，已夹回 ' + k); }
    }

    var layout = input.layout === 'square' ? 'square' : 'tri';
    var S = fixed ? sm : R * k;                      /* 喷头间距 */
    var row = layout === 'tri' ? S * Math.sqrt(3) / 2 /* 三角形行距 0.866S */
                              : S;                    /* 方形行距 = S */
    var headArea = layout === 'tri' ? S * row : S * S;

    var headCount = Math.ceil(areaM2 / headArea);
    var N = Math.max(1, Math.round(input.heads_per_shift || 12));
    if (N > headCount) N = headCount;
    var shiftCount = Math.ceil(headCount / N);
    var systemFlow = N * q;

    /* 水源能力只校核当前轮灌组的瞬时需求；主管管损/泵扬程仍交给主页完整水力引擎。 */
    var sourceFlow = Number(input.source_flow_m3h);
    var sourceFlowOk = null;
    if (sourceFlow > 0) {
      sourceFlowOk = sourceFlow + 1e-9 >= systemFlow;
      if (!sourceFlowOk) warn.push('当前轮灌组需水 ' + systemFlow.toFixed(1) + ' m³/h，超过水源可用流量 ' + sourceFlow.toFixed(1) + ' m³/h：请减少同时工作喷头数或增加轮灌组');
    }
    if (pressure < 150 || pressure > 500) warn.push('工作压力 ' + pressure.toFixed(0) + ' kPa 超出常见喷头 150–500 kPa 区间：请核对喷嘴厂家曲线');
    if (pressure < 200 || pressure > 300) warn.push('当前压力不在任务书 2–3 bar（200–300 kPa）范围内：请核对喷头型号和设计压力');

    /* q 与 P 不能仅凭两个数判断对错。用户填入喷嘴铭牌额定 q/P 后，才按 q∝√P 作可追溯校核。 */
    var ratedFlow = Number(input.rated_flow_m3h), ratedPressure = Number(input.rated_pressure_kpa);
    var expectedFlow = null, nozzleOk = null;
    if (ratedFlow > 0 && ratedPressure > 0) {
      expectedFlow = ratedFlow * Math.sqrt(pressure / ratedPressure);
      nozzleOk = Math.abs(q - expectedFlow) / expectedFlow <= 0.10;
      if (!nozzleOk) warn.push('输入流量 ' + q.toFixed(2) + ' m³/h 与喷嘴额定曲线换算值 ' + expectedFlow.toFixed(2) + ' m³/h 相差超过 10%：请核对喷嘴型号、压力或流量单位');
    }

    /* 组合喷灌强度 ρ = 1000·q / headArea（单喷头实际控制面积=间距×行距，含重叠修正），
       与土壤允许值校核。v298 修正：旧分母用理论覆盖圆 πR²，三角形布置下喷洒圆重叠，
       组合强度被系统性低估 30~40%，黏土/坡地场景会漏判超标（P0-1）。 */
    var precipRate = 1000 * q / headArea;
    var soil = SOIL_INTENSITY[input.soil] ? input.soil : 'loam';
    var allow = SOIL_INTENSITY[soil];
    var slope = Number(input.slope_deg) || 0;
    if (slope > 8) allow = Math.max(5, allow - 2);   /* 坡地径流风险：允许强度降档 */
    var precipOk = precipRate <= allow;
    if (!precipOk) warn.push('组合喷灌强度 ' + precipRate.toFixed(1) + ' mm/h 超过 ' + soilLabel(soil) + '允许值 ' + allow + ' mm/h（坡地已降档）：建议换低流量喷嘴或缩短灌水历时');

    /* 坡度建议（学术结论：>15° 常规喷头均匀度难保证） */
    if (slope > 15) warn.push('坡度 ' + slope + '° 超过 15°：常规喷头水量分布明显恶化，建议改用压力补偿喷头/微喷或分台面单独设计');
    else if (slope > 8) warn.push('坡度 ' + slope + '°：建议支管沿等高线布置、喷头间距取 0.8~1.0R 下限');

    var eta = (input.eta > 0 && input.eta <= 1) ? input.eta : 0.7;
    var etc = (input.etc_mm > 0) ? input.etc_mm : 0;
    var dailyHours = null;
    if (etc > 0 && systemFlow > 0) {
      var sysRate = 1000 * systemFlow / areaM2;     /* 轮灌组全开时的系统折算降水强度 mm/h */
      dailyHours = etc / (eta * sysRate);           /* 满足日耗水所需的日纯喷洒小时数 */
    }

    return {
      ok: true, warn: warn,
      spacing: S, rowSpacing: row, headArea: headArea,
      spacingMode: fixed ? 'fixed' : 'factor',
      spacing_m: fixed ? sm : null,
      headCount: headCount, headsPerShift: N, shiftCount: shiftCount,
      systemFlow: systemFlow, precipRate: precipRate,
      precipAllow: allow, precipOk: precipOk,
      sourceFlow: sourceFlow > 0 ? sourceFlow : null, sourceFlowOk: sourceFlowOk,
      expectedFlow: expectedFlow, nozzleOk: nozzleOk,
      dailyHours: dailyHours > 0 ? dailyHours : null,
      soil: soil, layout: layout
    };
  }

  /* 项目工程约束汇总：把设计任务书要求与估算布置分开，避免轮灌组被误当成
     地理灌溉小区，也避免自动管径建议覆盖用户指定的 PE 公称口径。 */
  function sprinklerProjectPlan(input, areaMu, layoutResult) {
    input = input || {};
    var total = Number(areaMu) || 0;
    if (!(total > 0)) return { ok: false, error: '地块总面积必须大于 0 亩' };
    var zoneMin = Number(input.zone_min_mu) || 50;
    var zoneMax = Number(input.zone_max_mu) || 60;
    var macroMin = Number(input.macro_min_mu) || 200;
    var macroMax = Number(input.macro_max_mu) || 250;
    if (!(zoneMin > 0 && zoneMax >= zoneMin && macroMin > 0 && macroMax >= macroMin))
      return { ok: false, error: '灌溉小区/大区面积范围无效' };
    var minZones = Math.ceil(total / zoneMax);
    var maxZones = Math.floor(total / zoneMin);
    var zoneFeasible = minZones <= maxZones;
    var recommendedZones = zoneFeasible ? minZones : Math.max(1, Math.round(total / ((zoneMin + zoneMax) / 2)));
    var zoneArea = total / recommendedZones;
    var macroCountMin = Math.ceil(total / macroMax);
    var macroCountMax = Math.floor(total / macroMin);
    var heads = layoutResult && Array.isArray(layoutResult.heads) ? layoutResult.heads.length : null;
    return {
      ok: true, area_mu: Math.round(total * 100) / 100,
      zones: { min: minZones, max: maxZones, recommended: recommendedZones, average_mu: Math.round(zoneArea * 100) / 100, feasible: zoneFeasible, target_min_mu: zoneMin, target_max_mu: zoneMax },
      macrozones: { min: macroCountMin, max: Math.max(macroCountMin, macroCountMax), feasible: macroCountMin <= macroCountMax, target_min_mu: macroMin, target_max_mu: macroMax },
      heads: heads,
      specifiedNetwork: { main_dn_mm: 160, distribution_dn_mm: 110, branch_dn_mm: 50, riser_dn_mm: 25, riser_height_m: 3, sprinkler_count: heads, sprinkler_flow_lh: Number(input.flow_m3h) > 0 ? Math.round(Number(input.flow_m3h) * 1000) : null, sprinkler_radius_m: Number(input.range_m) || null, sprinkler_interface_mm: 20, sprinkler_pressure_bar_min: 2, sprinkler_pressure_bar_max: 3, sprinkler_pressure_kpa_used: Number(input.pressure_kpa) || null, spacing_m: 12, trench_depth_m: 0.5, voltage: '380 V 三相四线', jointing: 'PE 热熔连接', valve: '每个 50–60 亩灌溉小区设独立总阀；阀门位置需结合道路图确定', filter: '板框过滤茶枯有机肥液', secondary_boost: true },
      notes: [
        '指定管径按任务书列出；地形布置图只含示意干管/支管，长度不是全场施工量，且未完成沿程损失/节点压力校核。',
        '当前只按面积估算 50–60 亩小区数量，没有自动切出地理边界；轮灌组是同时启停的运行批次，不等同于地理小区。',
        '蓄水池容积、主泵/二次泵扬程与电机功率必须结合水源流量、地形高差、管线长度及喷头厂家曲线校核后确定。',
        '12×12m 点位布置按当前地块轮廓做平面估算，边界、道路避让、梯田台面与喷洒均匀度仍需现场复核。'
      ]
    };
  }


  /* ---------------- 喷灌布置图生成（v289，纯函数） ----------------
     在地块联合 bbox 上按喷头间距 S=R·k、行距（三角形 0.866S / 方形 S）铺网格，
     点在多边形内过滤，行序编号分轮灌组（每组 heads_per_shift 个），
     干管 = 过喷头群质心的竖向线，支管 = 每行喷头一条水平线。
     返回几何供 terrain-ui drawCanvas 直接绘制（地块分区=喷头按组着色）。 */

  function pointInPolygon(x, y, poly) {
    if (!Array.isArray(poly) || poly.length < 3) return false;
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      if (!isNum(xi) || !isNum(yi) || !isNum(xj) || !isNum(yj)) continue;
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  /* 管径初估（v293）：经济流速法 d=sqrt(4Q/(3600πv))，向上贴标准 PE/PVC 公称径。
     规划级估算——精确水力计算（沿程损失/多工况校核）属后续阶段。 */
  var PIPE_DN = [32, 40, 50, 63, 75, 90, 110, 125, 140, 160, 180, 200, 225, 250, 280, 315];
  function pipeDN(flowM3h, v) {
    if (!(flowM3h > 0) || !(v > 0)) return null;
    var dmm = 1000 * Math.sqrt(4 * flowM3h / (3600 * Math.PI * v));
    for (var i = 0; i < PIPE_DN.length; i++) {
      if (PIPE_DN[i] >= dmm) return { dn: PIPE_DN[i], theory: dmm, flow: flowM3h, v: v };
    }
    return { dn: PIPE_DN[PIPE_DN.length - 1], theory: dmm, flow: flowM3h, v: v, warn: '超过最大标准径 315' };
  }

  function sprinklerLayout(plots, input) {
    input = input || {};
    var R = input.range_m, k = input.spacing_k;
    if (!(R > 0)) return { ok: false, error: '喷头射程必须为正数' };
    var polys = (plots || []).filter(function (p) { return Array.isArray(p && p.poly) && p.poly.length >= 3; });
    if (!polys.length) return { ok: false, error: '请先在地块清单中导入或绘制地块' };

    var layout = input.layout === 'square' ? 'square' : 'tri';
    /* v384 直接填间距（任务书 20261012 P0）：spacing_m >0 时 S=spacing_m 忽略 k；
       偏离 0.8~1.6R 仅 warn 不拦（12×12 为用户硬参数）。不传时保持 R×k 原行为。 */
    var sm = Number(input.spacing_m);
    var fixed = isNum(sm) && sm > 0;
    var warns = [];
    if (fixed) {
      if (sm / R < 0.8 || sm / R > 1.6) warns.push('直接间距 ' + sm + 'm 为射程 R=' + R + 'm 的 ' + (sm / R).toFixed(2) + ' 倍，偏离常规 0.8~1.6R 区间：请核对喷洒均匀度');
    } else {
      if (!(k > 0.4) || k > 1.6) k = Math.min(1.6, Math.max(0.5, k || 1.1)); /* 与 sprinklerEstimate 同夹取 */
    }
    var S = fixed ? sm : R * k;
    var row = layout === 'tri' ? S * Math.sqrt(3) / 2 : S;

    /* 联合 bbox */
    var B = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    polys.forEach(function (p) {
      var b = bboxOf(p.poly);
      B.minX = Math.min(B.minX, b.minX); B.minY = Math.min(B.minY, b.minY);
      B.maxX = Math.max(B.maxX, b.maxX); B.maxY = Math.max(B.maxY, b.maxY);
    });

    /* 超限拦截必须在生成之前（否则大 bbox × 小 S 直接撑爆内存/卡死主线程） */
    var gnx = Math.ceil((B.maxX - B.minX) / S) + 2, gny = Math.ceil((B.maxY - B.minY) / row) + 2;
    if (gnx * gny > 200000) return { ok: false, error: '喷头网格规模过大（' + (gnx * gny) + ' 点），请增大射程或减小地块范围后再出布置图' };

    /* 生成网格：首选居中偏移(S/2, row/2)；若一个点都落不进地块，换偏移重试，最后兜底质心 */
    function gen(ox, oy) {
      var heads = [];
      var ny = Math.max(1, Math.ceil((B.maxY - B.minY - oy * row) / row) + 1);
      for (var r = 0; r < ny; r++) {
        var y = B.minY + oy * row + r * row;
        var xoff = (layout === 'tri' && (r % 2)) ? S / 2 : 0;  /* 三角形奇数行错位 S/2 */
        var nx = Math.max(1, Math.ceil((B.maxX - B.minX - ox * S - xoff) / S) + 1);
        for (var c = 0; c < nx; c++) {
          var x = B.minX + ox * S + xoff + c * S;
          for (var pi = 0; pi < polys.length; pi++) {
            if (pointInPolygon(x, y, polys[pi].poly)) { heads.push({ x: x, y: y }); break; }
          }
        }
      }
      return heads;
    }
    var heads = [], tried = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.75], [0, 0]];
    for (var t = 0; t < tried.length && !heads.length; t++) heads = gen(tried[t][0], tried[t][1]);
    if (!heads.length) {
      /* 兜底：第一地块顶点均值（凹多边形可能落外，仅极端小地块的展示兜底） */
      var p0 = polys[0].poly, sx = 0, sy = 0;
      p0.forEach(function (pt) { sx += pt.x; sy += pt.y; });
      heads = [{ x: sx / p0.length, y: sy / p0.length }];
    }
    if (heads.length > 4000) return { ok: false, error: '喷头数超过 4000（地块过大或射程过小），请增大射程或减小间距系数后再出布置图' };

    /* 轮灌组：按 y 行序（北为上故 y 大先画）→ 行内 x 升序，连续 N 个一组 */
    var N = Math.max(1, Math.round(input.heads_per_shift || 12));
    heads.sort(function (a, b) { return (Math.abs(a.y - b.y) > row / 2) ? (b.y - a.y) : (a.x - b.x); });
    heads.forEach(function (h, i) { h.g = Math.floor(i / N) + 1; });
    var groupCount = heads.length ? heads[heads.length - 1].g : 0;

    /* 支管：按行聚合（y 相同容差 row/2），每行一条水平线段；干管：过质心的竖向线段 */
    var rowsAgg = [];
    heads.forEach(function (h) {
      var rr = rowsAgg.find(function (ra) { return Math.abs(ra.y - h.y) <= row / 2; });
      if (!rr) { rr = { y: h.y, xs: [] }; rowsAgg.push(rr); }
      rr.xs.push(h.x);
    });
    rowsAgg.sort(function (a, b) { return b.y - a.y; });
    var laterals = rowsAgg.map(function (ra) {
      var minX = Math.min.apply(null, ra.xs), maxX = Math.max.apply(null, ra.xs);
      return { pts: [{ x: minX, y: ra.y }, { x: maxX, y: ra.y }] };
    });
    var cx = 0, cy = 0;
    heads.forEach(function (h) { cx += h.x; cy += h.y; });
    cx /= heads.length; cy /= heads.length;
    var yTop = rowsAgg[0].y, yBot = rowsAgg[rowsAgg.length - 1].y;
    var mainline = { pts: [{ x: cx, y: yTop }, { x: cx, y: yBot }] };

    /* 分区范围多边形（v290）：每组的行段（该组在某行的喷头横向跨度 × 行带高）
       拼成闭合直角多边形——右缘自上而下描迹、左缘自下而上闭合。
       方形布置下每组多边形面积恰 = 组内喷头数 × S × row（可精确断言）。 */
    var zonePolys = [];
    for (var zg = 1; zg <= groupCount; zg++) {
      var segs = [];
      heads.forEach(function (h) {
        if (h.g !== zg) return;
        var last = segs[segs.length - 1];
        if (last && Math.abs(last.yMid - h.y) <= row / 2) {
          last.L = Math.min(last.L, h.x - S / 2); last.R = Math.max(last.R, h.x + S / 2);
        } else {
          segs.push({ yMid: h.y, yT: h.y - row / 2, yB: h.y + row / 2, L: h.x - S / 2, R: h.x + S / 2 });
        }
      });
      if (!segs.length) continue;
      function dedupe(pts) {
        var out = [];
        pts.forEach(function (pt) {
          var p = out[out.length - 1];
          if (!p || Math.abs(p.x - pt.x) > 1e-9 || Math.abs(p.y - pt.y) > 1e-9) out.push(pt);
        });
        return out;
      }
      /* 东缘自南向北 → 北缘 → 西缘自北向南 → 南缘闭合（segs 已按北→南排序） */
      var pts = [];
      for (var si = segs.length - 1; si >= 0; si--) {
        pts.push({ x: segs[si].R, y: segs[si].yT });
        pts.push({ x: segs[si].R, y: segs[si].yB });
        if (si > 0) pts.push({ x: segs[si - 1].R, y: segs[si].yB });
      }
      pts.push({ x: segs[0].L, y: segs[0].yB });
      for (si = 0; si < segs.length; si++) {
        pts.push({ x: segs[si].L, y: segs[si].yB });
        pts.push({ x: segs[si].L, y: segs[si].yT });
        if (si < segs.length - 1) pts.push({ x: segs[si + 1].L, y: segs[si].yT });
      }
      pts.push({ x: segs[segs.length - 1].R, y: segs[segs.length - 1].yT });
      zonePolys.push({ g: zg, pts: dedupe(pts) });
    }

    /* 分区线（v289c）：相邻喷头组号变化处画分隔线——
       同行内切换 = 竖线（跨该行行带宽）；换行处切换 = 横线（跨两行的横向范围）。
       恰好 groupCount-1 条，与轮灌组一一对应。 */
    function rowExtentOf(y) {
      for (var i = 0; i < rowsAgg.length; i++) {
        if (Math.abs(rowsAgg[i].y - y) <= row / 2)
          return { minX: Math.min.apply(null, rowsAgg[i].xs), maxX: Math.max.apply(null, rowsAgg[i].xs) };
      }
      return null;
    }
    var dividers = [];
    for (var di = 1; di < heads.length; di++) {
      if (heads[di].g === heads[di - 1].g) continue;
      var h1 = heads[di - 1], h2 = heads[di];
      if (Math.abs(h1.y - h2.y) <= row / 2) {
        var vx = (h1.x + h2.x) / 2;
        dividers.push({ pts: [{ x: vx, y: h1.y - row / 2 }, { x: vx, y: h1.y + row / 2 }] });
      } else {
        var e1 = rowExtentOf(h1.y), e2 = rowExtentOf(h2.y);
        var my = (h1.y + h2.y) / 2;
        dividers.push({ pts: [{ x: Math.min(e1.minX, e2.minX), y: my }, { x: Math.max(e1.maxX, e2.maxX), y: my }] });
      }
    }

    /* 管径初估（v294）：干管=轮灌组流量 @1.2 m/s（长距离输水取低流速减损失）；
       支管=最不利单管流量（组内同一支管最多同时工作喷头数 ≤ min(每组头数, 该行头数)）
       @1.5 m/s（管段短允许较高流速）——保证主管 ≥ 支管的工程惯例 */
    var mainDN = null, latDN = null, mainFlow = 0, latFlow = 0;
    var qf = isNum(input.flow_m3h) ? input.flow_m3h : 0;
    if (qf > 0 && heads.length) {
      var nShift = Math.min(N, heads.length);
      var maxRowHeads = 0;
      rowsAgg.forEach(function (ra) { maxRowHeads = Math.max(maxRowHeads, ra.xs.length); });
      mainFlow = nShift * qf;
      latFlow = Math.min(nShift, maxRowHeads) * qf;
      mainDN = pipeDN(mainFlow, 1.2);
      latDN = pipeDN(latFlow, 1.5);
    }

    return {
      ok: true, warn: warns,
      range_m: R, spacing: S, rowSpacing: row, layout: layout,
      spacingMode: fixed ? 'fixed' : 'factor',
      spacing_m: fixed ? sm : null,
      heads: heads, groupCount: groupCount, headsPerShift: Math.min(N, heads.length),
      laterals: laterals, mainline: mainline, dividers: dividers, zonePolys: zonePolys,
      mainDN: mainDN, latDN: latDN, mainFlow: mainFlow, latFlow: latFlow
    };
  }

  /* ---------------- 喷灌 BOM 统计（v384，任务书 20261012 P0，纯函数） ----------------
     入参 = sprinklerLayout 返回对象（+ opts 补充喷头流量/立管规格），
     输出施工预算级清单。全部从 layoutResult 现算——不新开公式、不造假数、缺字段置 null：
       · 单头流量 L/h：layoutResult 只存组流量 mainFlow=N×q → 反推 q；无流量参数则 null
       · 管长 = 线段几何长度现算；管径沿用 sprinklerLayout 内 pipeDN 初估口径
         （mainline@1.2 m/s / laterals@1.5 m/s），不得重写
       · risers.count = heads.length；valves.count = groupCount（每轮灌组一个总阀）
     tank/boost/trench/filter/fert 由 P1/P2 补齐，P0 阶段恒为 null。 */
  function segLenOf(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function sprinklerBom(layoutResult, opts) {
    opts = opts || {};
    if (!layoutResult || layoutResult.ok !== true || !Array.isArray(layoutResult.heads) || !layoutResult.heads.length)
      return { ok: false, error: '无有效的喷灌布置结果：请先完成布置计算' };
    var heads = layoutResult.heads;

    var qM3h = null;
    if (isNum(opts.flow_m3h) && opts.flow_m3h > 0) qM3h = opts.flow_m3h;
    else if (layoutResult.mainFlow > 0 && layoutResult.headsPerShift > 0) qM3h = layoutResult.mainFlow / layoutResult.headsPerShift;

    var latLen = 0;
    (layoutResult.laterals || []).forEach(function (l) {
      if (!l || !Array.isArray(l.pts)) return;
      for (var i = 1; i < l.pts.length; i++) latLen += segLenOf(l.pts[i - 1], l.pts[i]);
    });
    var mainLen = 0;
    var ml = layoutResult.mainline;
    if (ml && Array.isArray(ml.pts)) {
      for (var j = 1; j < ml.pts.length; j++) mainLen += segLenOf(ml.pts[j - 1], ml.pts[j]);
    }
    var r1 = Math.round(mainLen * 10) / 10, r2 = Math.round(latLen * 10) / 10;
    var mainDn = layoutResult.mainDN ? layoutResult.mainDN.dn : null;
    var latDn = layoutResult.latDN ? layoutResult.latDN.dn : null;

    /* P2 沟槽土方（任务书 §4.1）：沟深固定 0.5m（需求"沟深50cm"），
       沟宽按主管 0.5 / 干管 0.4 / 支管 0.3 分档。terrain 几何只有干管（mainline）
       与支管（laterals）两级——主管段（外线）不在布置图内，档位字段保留但体积不计入，
       note 明示口径，不造假数。volume = Σ(len × depth × width)。 */
    var trench = null;
    var project = opts.project && opts.project.ok ? opts.project : null;
    var tDepth = isNum(opts.trench_depth_m) && opts.trench_depth_m > 0 ? opts.trench_depth_m : 0.5;
    var wMain = isNum(opts.trench_w_main_m) && opts.trench_w_main_m > 0 ? opts.trench_w_main_m : 0.5;
    var wSub = isNum(opts.trench_w_sub_m) && opts.trench_w_sub_m > 0 ? opts.trench_w_sub_m : 0.4;
    var wLat = isNum(opts.trench_w_lat_m) && opts.trench_w_lat_m > 0 ? opts.trench_w_lat_m : 0.3;
    if (opts.trench !== false) {
      var vol = mainLen * tDepth * wSub + latLen * tDepth * wLat;
      trench = {
        depth_m: tDepth,
        widths: { main_m: wMain, sub_m: wSub, lat_m: wLat },
        volume_m3: Math.round(vol * 10) / 10,
        note: '按干管 ' + wSub + 'm / 支管 ' + wLat + 'm 沟宽计（主管段不在 terrain 布置图内未计入）；沟深固定 ' + tDepth + 'm'
      };
    }
    /* P2 板框过滤 / 溶肥设施（任务书 §4.2）：勾选启用才计入，各默认 1 套 */
    var filter = null, fert = null;
    if (opts.filter && opts.filter.enabled) {
      filter = {
        type: '板框过滤',
        sets: (isNum(opts.filter.sets) && opts.filter.sets > 0) ? opts.filter.sets : 1,
        note: '茶枯有机肥液过滤，防喷头堵塞'
      };
    }
    if (opts.fert && opts.fert.enabled) {
      fert = {
        tank: '溶肥容器', pool: '肥液中转池',
        sets: (isNum(opts.fert.sets) && opts.fert.sets > 0) ? opts.fert.sets : 1
      };
    }

    return {
      ok: true, version: 1,
      heads: {
        count: heads.length,
        flowLh: qM3h ? Math.round(qM3h * 1000) : null,
        radius_m: isNum(layoutResult.range_m) ? layoutResult.range_m : null,
        spacing_m: isNum(layoutResult.spacing) ? Math.round(layoutResult.spacing * 100) / 100 : null
      },
      risers: {
        count: heads.length,
        od_mm: (isNum(opts.riser_od_mm) && opts.riser_od_mm > 0) ? opts.riser_od_mm : 25,
        height_m: (isNum(opts.riser_height_m) && opts.riser_height_m > 0) ? opts.riser_height_m : 3
      },
      pipes: {
        mainline: { dn_mm: mainDn, len_m: r1 },
        laterals: { dn_mm: latDn, len_m: r2 },
        mainDN: mainDn, latDN: latDn
      },
      shifts: { groupCount: layoutResult.groupCount || 0, headsPerShift: layoutResult.headsPerShift || null },
      /* 地理小区阀数按 50–60 亩小区统计；轮灌组是运行批次，不可代替地理分区阀数。 */
      valves: { count: project ? project.zones.recommended : null, basis: project ? 'geographic-irrigation-zones' : null },
      operationGroups: { count: layoutResult.groupCount || 0, headsPerShift: layoutResult.headsPerShift || null },
      /* tank/boost（P1）：UI 先用 tankVolumeEstimate / boostModel 算好再经 opts 传入，
         BOM 只做装配与合法性过滤——缺参/非法一律 null，不造假数。trench/filter/fert P2 补。 */
      tank: (opts.tank && opts.tank.volume_m3 > 0)
        ? { volume_m3: opts.tank.volume_m3, note: opts.tank.note || null } : null,
      boost: (opts.boost && opts.boost.ok === true && opts.boost.stage1 && opts.boost.stage2)
        ? { stage1: opts.boost.stage1, stage2: opts.boost.stage2, note: opts.boost.note || null } : null,
      trench: trench, filter: filter, fert: fert
    };
  }

  /* ---------------- 蓄水池容积估算（v384 P1，任务书 20261012 §3.1，纯函数） ----------------
     V(m³) = area_mu × 667 × etc_mm × days / 1000 / eta
       days = 供水中断缓冲天数（默认 2）；eta 灌溉水利用系数（默认 0.7）。
       容积向上取整（工程惯例），标注建议值属性——可按日轮灌制度调整。 */
  function tankVolumeEstimate(input) {
    input = input || {};
    var a = Number(input.area_mu), etc = Number(input.etc_mm), days = Number(input.days), eta = Number(input.eta);
    if (!(a > 0) || !(etc > 0)) return { ok: false, error: '灌溉亩数与设计日耗水 ETc 必须为正数' };
    if (!(days > 0)) days = 2;
    if (!(eta > 0) || eta > 1) eta = 0.7;
    var v = a * 667 * etc * days / 1000 / eta;
    return {
      ok: true,
      volume_m3: Math.ceil(v),
      raw_m3: Math.round(v * 100) / 100,
      days: days, eta: eta,
      formula: 'V = ' + a + '亩×667×' + etc + 'mm×' + days + 'd / 1000 / ' + eta + ' = ' + v.toFixed(1) + ' m³',
      note: '蓄水池建议值（按 ' + days + ' 天供水中断缓冲、向上取整），可按日轮灌制度调整'
    };
  }

  /* ---------------- 二次加压两段泵模型（v384 P1，任务书 20261012 §3.2，纯函数） ----------------
     功率口径与 hydraulic-calc/hc-core.js power() 完全一致：
       P(kW) = 2.725 × Q(m³/h) × H(m) / η / 1000，常数 2.725 = 1000·9.81/3600，η 默认 0.7
     电机标准功率序列与 hydraulic-calc/design-core.js 同源，按计算功率向上贴标。
     总扬程按二级加压起点切两段：stage1 = 起点扬程，stage2 = 总扬程 − 起点扬程。 */
  var MOTOR_SERIES = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315];

  function boostMotorPick(pkw) {
    for (var i = 0; i < MOTOR_SERIES.length; i++) {
      if (MOTOR_SERIES[i] >= pkw - 1e-9) return MOTOR_SERIES[i];
    }
    return null;   /* 超出 315kW 序列 → null（不造假数，提示另行选型） */
  }

  function boostModel(input) {
    input = input || {};
    var q = Number(input.q_m3h), th = Number(input.total_head_m), sp = Number(input.split_at_m);
    if (!(q > 0) || !(th > 0)) return { ok: false, error: '流量与总扬程必须为正数' };
    if (!(sp > 0) || sp >= th) return { ok: false, error: '二级加压起点扬程必须为正且小于总扬程' };
    if (!hydraulicCore || typeof hydraulicCore.power !== 'function')
      return { ok: false, error: '共享水力公式核心未加载' };
    var eta = (input.eta > 0 && input.eta <= 1) ? input.eta : 0.7;
    function stageOf(headM, label) {
      var pkw = hydraulicCore.power(q, headM, eta);
      return {
        flow: q, head: Math.round(headM * 100) / 100,
        power_kw: Math.round(pkw * 100) / 100,
        motor_kw: boostMotorPick(pkw),
        label: label
      };
    }
    return {
      ok: true, eta: eta, flow: q, total_head_m: th, split_at_m: sp,
      stage1: stageOf(sp, '主加压（到高位水池/主管起端）'),
      stage2: stageOf(th - sp, '二次加压（支管入口压力均衡）'),
      note: '二次加压保障全域水压均衡（分区独立管控）'
    };
  }

  function soilLabel(key) {
    return { sand: '沙土', sandyloam: '沙壤土', loam: '壤土', clayloam: '黏壤土', clay: '黏土' }[key] || key;
  }

  /* ---------------- 存储层 ----------------
    地块 plots + 高程记录 elevations 持久化到 localStorage。
     rtk 点云超 MAX_PERSIST_POINTS 时抽样保存（保首尾），并在 meta 标记 thinned。 */

  var MAX_PERSIST_POINTS = 5000;

  /* 山地草稿身份独立于地块 id；首次生成后随存档稳定保留。 */
  function genMountainProjectId() {
    try {
      var cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
      if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return 'mtn-' + cryptoApi.randomUUID();
    } catch (e) { /* file:// / 旧浏览器允许回退 */ }
    return 'mtn-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function normalizeMountainDraft(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) {
      return { draftOf: 'runye-mountain-plan/v0.1', projectId: genMountainProjectId(), revision: 0,
        frame: null, basemap: null, site: null, zones: [], devices: [],
        network: { nodes: [], segments: [], zoneInlets: [] },
        operation: { groups: [], agronomy: null, designLimits: null },
        drawing: { annotations: [], visibleLayers: [] } };
    }
    /* 深拷贝而不裁字段，避免后续山地编辑器扩展数据被存储白名单误丢。 */
    var out;
    try { out = JSON.parse(JSON.stringify(m)); } catch (e) { return normalizeMountainDraft(null); }
    out.draftOf = 'runye-mountain-plan/v0.1';
    if (typeof out.projectId !== 'string' || !out.projectId) out.projectId = genMountainProjectId();
    if (!Number.isSafeInteger(out.revision) || out.revision < 0) out.revision = 0;
    if (!Array.isArray(out.zones)) out.zones = [];
    if (!out.network || typeof out.network !== 'object') out.network = { nodes: [], segments: [], zoneInlets: [] };
    return out;
  }

  function replaceMountainSite(draft, site, zone, plotId) {
    var operation = draft && draft.operation || {};
    var drawing = draft && draft.drawing || {};
    var previousLimits = operation.designLimits || {}, limits = {};
    /* Only reusable design preferences survive a new physical site/network. */
    ['pipeSeriesMm', 'sdr', 'hazenC', 'targetVelocity', 'targetVelocityMps', 'maxVelocityMps', 'safetyFactor', 'requiredInletPressureM', 'pumpEfficiency'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(previousLimits, key)) limits[key] = Array.isArray(previousLimits[key]) ? previousLimits[key].slice() : previousLimits[key];
    });
    Object.assign(limits, { sourceElevationM: null, sourcePressureHeadM: null, zoneElevationMById: {},
      localLossMBySegmentId: {}, flatMode: false, elevationBeforeFlat: null });
    return Object.assign({}, draft, {
      site: site,
      zones: [zone],
      selectedZoneId: zone.id,
      boundPlotId: plotId,
      frame: null,
      basemap: null,
      devices: [],
      network: { nodes: [], segments: [], zoneInlets: [] },
      operation: Object.assign({}, operation, { groups: [], zoneParams: {}, designLimits: limits,
        agronomy: operation.agronomy ? Object.assign({}, operation.agronomy, { confirmed: false }) : null }),
      drawing: Object.assign({}, drawing, { annotations: [] })
    });
  }

  function normalizePendingPRJ(p) {
    if (!p || typeof p !== 'object' || typeof p.sourceStem !== 'string' || !/^[a-z0-9._-]+$/i.test(p.sourceStem) ||
        typeof p.sourceCrs !== 'string' || !/^EPSG:[0-9]{1,6}$/.test(p.sourceCrs)) return null;
    return { sourceStem: p.sourceStem.toLowerCase(), cs: typeof p.cs === 'string' ? p.cs : 'unknown', sourceCrs: p.sourceCrs };
  }
  function loadState() {
    try {
      var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (s && typeof s === 'object') {
        return {
          plots: Array.isArray(s.plots) ? s.plots : [],
          elevations: Array.isArray(s.elevations) ? s.elevations : [],
          mode: s.mode === 'engineering' ? 'engineering' : 'preview',
          _unit: s._unit === 'mu' ? 'mu' : 'sqm',
          _pendingPRJ: normalizePendingPRJ(s._pendingPRJ),
          /* 旧版本地块旋转值已弃用；地形/喷灌数据始终使用真实坐标。 */
          _plotRot: 0
        };
      }
    } catch (e) { /* 损坏则重置 */ }
    return { plots: [], elevations: [], mode: 'preview', _pendingPRJ: null, _plotRot: 0 };
  }

  function saveState(state) {
    try {
      var out = {
        plots: (state.plots || []).slice(0, 200),
        elevations: (state.elevations || []).map(function (r) {
          if (!r || !Array.isArray(r.point_list) || r.point_list.length <= MAX_PERSIST_POINTS) return r;
          var step = Math.ceil(r.point_list.length / MAX_PERSIST_POINTS);
          var thinned = r.point_list.filter(function (p, i) { return i % step === 0 || i === r.point_list.length - 1; });
          return Object.assign({}, r, { point_list: thinned, meta: Object.assign({}, r.meta, { thinned: true, thinned_from: r.point_list.length }) });
        }),
        mode: state.mode || 'preview',
        _unit: state._unit === 'mu' ? 'mu' : 'sqm',  /* 单位偏好随状态持久化（不可白名单遗漏） */
        _pendingPRJ: normalizePendingPRJ(state._pendingPRJ),
        _plotRot: 0
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message || String(e) };
    }
  }

  /* 山地草稿按地块隔离；主地块库仍是已提交方案的权威存储。 */
  function mountainDraftKey(plotId) { return STORAGE_KEY + ':mountain:' + encodeURIComponent(String(plotId || 'unbound')); }
  function loadMountainDraft(plotId) {
    try {
      var raw = localStorage.getItem(mountainDraftKey(plotId));
      return normalizeMountainDraft(raw ? JSON.parse(raw) : null);
    } catch (e) { return normalizeMountainDraft(null); }
  }
  function saveMountainDraft(plotId, draft, expectedRevision) {
    var key = mountainDraftKey(plotId), current = null;
    try { current = JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (e) { return { ok: false, error: 'invalid-mountain-draft-storage' }; }
    var actual = current && Number.isSafeInteger(current.revision) ? current.revision : 0;
    if (Number(expectedRevision) !== actual) return { ok: false, error: 'revision-conflict', expected: expectedRevision, actual: actual };
    var next = normalizeMountainDraft(draft);
    if (next.revision !== actual + 1) return { ok: false, error: 'invalid-next-revision', expected: actual + 1, actual: next.revision };
    next.parkUpdatedAt = new Date().toISOString(); /* [v1214] 园区列表排序用 */
    try { localStorage.setItem(key, JSON.stringify(next)); return { ok: true, revision: next.revision }; }
    catch (eSave) { return { ok: false, error: eSave && eSave.message || String(eSave) }; }
  }

  /* ---------------- [v1214] 多园区：独立山地草稿按 activeParkId 寻址。
     'unbound' 是遗留独立草稿键，向后兼容；plot 绑定路径不受影响。 ---------------- */
  function listMountainDrafts() {
    var prefix = STORAGE_KEY + ':mountain:';
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (typeof k !== 'string' || k.indexOf(prefix) !== 0) continue;
        var parkId = decodeURIComponent(k.slice(prefix.length));
        var d = null;
        try { d = JSON.parse(localStorage.getItem(k) || 'null'); } catch (eP) { d = null; }
        if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
        out.push({
          parkId: parkId,
          parkName: typeof d.parkName === 'string' && d.parkName ? d.parkName : (parkId === 'unbound' ? '默认园区' : '未命名园区'),
          projectId: typeof d.projectId === 'string' ? d.projectId : '',
          revision: Number.isSafeInteger(d.revision) ? d.revision : 0,
          zoneCount: Array.isArray(d.zones) ? d.zones.length : 0,
          boundPlotId: typeof d.boundPlotId === 'string' && d.boundPlotId ? d.boundPlotId : null,
          updatedAt: typeof d.parkUpdatedAt === 'string' && d.parkUpdatedAt ? d.parkUpdatedAt
            : (typeof d.updatedAt === 'string' && d.updatedAt ? d.updatedAt : null)
        });
      }
    } catch (e) { return out; }
    out.sort(function (a, b) {
      if (a.updatedAt && b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : (a.updatedAt > b.updatedAt ? -1 : 0);
      if (a.updatedAt) return -1;
      if (b.updatedAt) return 1;
      return 0;
    });
    return out;
  }
  var ACTIVE_PARK_KEY = STORAGE_KEY + ':activePark';
  function getActiveParkId() {
    try {
      var v = localStorage.getItem(ACTIVE_PARK_KEY);
      if (typeof v === 'string' && v) return v;
    } catch (e) { /* fall through */ }
    return 'unbound';
  }
  function setActiveParkId(id) {
    try {
      var v = String(id || 'unbound');
      localStorage.setItem(ACTIVE_PARK_KEY, v);
      return { ok: true, parkId: v };
    } catch (e) { return { ok: false, error: e && e.message || String(e) }; }
  }
  function renameMountainDraftPark(parkId, name) {
    var clean = String(name || '').trim().slice(0, 40);
    if (!clean) return { ok: false, error: 'name-required' };
    try {
      var key = mountainDraftKey(parkId);
      var raw = JSON.parse(localStorage.getItem(key) || 'null');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'park-not-found' };
      raw.parkName = clean;
      raw.parkUpdatedAt = new Date().toISOString();
      localStorage.setItem(key, JSON.stringify(raw));
      return { ok: true, parkName: clean };
    } catch (e) { return { ok: false, error: e && e.message || String(e) }; }
  }
  function removeMountainDraftPark(parkId) {
    var pid = String(parkId || '');
    if (!pid) return { ok: false, error: 'park-id-required' };
    if (pid === 'unbound') return { ok: false, error: 'unbound-protected' };
    try { localStorage.removeItem(mountainDraftKey(pid)); return { ok: true }; }
    catch (e) { return { ok: false, error: e && e.message || String(e) }; }
  }

  /* ---------------- [v410] 高程可视化纯函数：坡度 / 高程场 / 等高线 ----------------
     供 terrain-ui 制图区「高程着色 / 等高线」图层使用，全部显示层语义（不重写数据）。 */

  /* 平面拟合坡度（与 surfaceAreaApprox 同口径：中心化最小二乘，抗 CGCS2000 大坐标退化）。 */
  function planeSlope(rtkPoints) {
    var pts = (Array.isArray(rtkPoints) ? rtkPoints : []).filter(function (p) {
      return isNum(p && p.x) && isNum(p.y) && isNum(p.z);
    });
    if (pts.length < 3) return { ok: false, error: '高程点不足 3 个' };
    var mx = 0, my = 0, mz = 0, n = pts.length;
    pts.forEach(function (p) { mx += p.x; my += p.y; mz += p.z; });
    mx /= n; my /= n; mz /= n;
    var Suu = 0, Svv = 0, Suv = 0, Suw = 0, Svw = 0;
    pts.forEach(function (p) {
      var u = p.x - mx, v = p.y - my, w = p.z - mz;
      Suu += u * u; Svv += v * v; Suv += u * v; Suw += u * w; Svw += v * w;
    });
    var D0 = Suu * Svv - Suv * Suv;
    if (D0 < 1e-9 * Math.max(1e-12, Suu * Svv)) return { ok: false, error: '点分布退化' };
    var a = (Suw * Svv - Svw * Suv) / D0;
    var b = (Svw * Suu - Suw * Suv) / D0;
    return { ok: true, slopeDeg: Math.atan(Math.hypot(a, b)) * 180 / Math.PI, n: n };
  }

  /* RTK 点 → 网格高程场（IDW：k 近邻反距离平方加权；点超 1200 先抽样）。
     bbox={minX,minY,maxX,maxY}（数据坐标），n=单边格数。返回 {x0,y0,dx,dy,n,z[][],zmin,zmax}。 */
  function buildElevField(points, bbox, n) {
    var pts = (Array.isArray(points) ? points : []).filter(function (p) {
      return isNum(p && p.x) && isNum(p.y) && isNum(p.z);
    });
    if (pts.length < 5 || !(n >= 8)) return null;
    if (pts.length > 1200) {
      var step = Math.ceil(pts.length / 1200);
      pts = pts.filter(function (p, i) { return i % step === 0; });
    }
    var w = bbox.maxX - bbox.minX, h = bbox.maxY - bbox.minY;
    if (!(w > 0) || !(h > 0)) return null;
    var gdx = w / (n - 1), gdy = h / (n - 1);
    var zmin = Infinity, zmax = -Infinity;
    pts.forEach(function (p) { if (p.z < zmin) zmin = p.z; if (p.z > zmax) zmax = p.z; });
    var K = Math.min(8, pts.length);
    var z = new Array(n);
    for (var gy = 0; gy < n; gy++) {
      var row = new Array(n);
      var y = bbox.minY + gy * gdy;
      for (var gx = 0; gx < n; gx++) {
        var x = bbox.minX + gx * gdx;
        /* k 近邻：插入法维护长度 ≤K 的按 d2 升序表（避免每节点全排序） */
        var bd = [], bz = [];
        for (var i = 0; i < pts.length; i++) {
          var ddx = pts[i].x - x, ddy = pts[i].y - y;
          var d2 = ddx * ddx + ddy * ddy;
          if (bd.length >= K && d2 >= bd[K - 1]) continue;
          var j = bd.length;
          if (j < K) { bd.push(0); bz.push(0); }
          while (j > 0 && bd[j - 1] > d2) { bd[j] = bd[j - 1]; bz[j] = bz[j - 1]; j--; }
          bd[j] = d2; bz[j] = pts[i].z;
          if (bd.length > K) { bd.length = K; bz.length = K; }
        }
        var sw = 0, sz = 0;
        for (var k2 = 0; k2 < bd.length; k2++) {
          var wgt = 1 / Math.max(1e-6, bd[k2]);
          sw += wgt; sz += wgt * bz[k2];
        }
        row[gx] = sz / sw;
      }
      z[gy] = row;
    }
    return { x0: bbox.minX, y0: bbox.minY, dx: gdx, dy: gdy, n: n, z: z, zmin: zmin, zmax: zmax };
  }

  /* marching squares：高程场 → 等高线段集合 [{z, segs:[x1,y1,x2,y2,...]}]（数据坐标扁平数组）。
     角点编码 bit0=左上(TL) bit1=右上(TR) bit2=左下(BL) bit3=右下(BR)，位=该角高于等值线。 */
  function contourSegments(field, count) {
    if (!field || !(count >= 2)) return [];
    var n = field.n, z = field.z;
    function ip(xa, ya, za, xb, yb, zb, lv) {
      var t = (lv - za) / (zb - za);
      return [xa + (xb - xa) * t, ya + (yb - ya) * t];
    }
    var out = [];
    for (var li = 1; li <= count; li++) {
      var lv = field.zmin + (field.zmax - field.zmin) * li / (count + 1);
      var segs = [];
      for (var gy = 0; gy < n - 1; gy++) {
        for (var gx = 0; gx < n - 1; gx++) {
          var z00 = z[gy][gx], z10 = z[gy][gx + 1], z01 = z[gy + 1][gx], z11 = z[gy + 1][gx + 1];
          var code = (z00 > lv ? 1 : 0) | (z10 > lv ? 2 : 0) | (z01 > lv ? 4 : 0) | (z11 > lv ? 8 : 0);
          if (code === 0 || code === 15) continue;
          var x0 = field.x0 + gx * field.dx, y0 = field.y0 + gy * field.dy;
          var bot = (z00 !== z10) ? ip(x0, y0, z00, x0 + field.dx, y0, z10, lv) : null;
          var top = (z01 !== z11) ? ip(x0, y0 + field.dy, z01, x0 + field.dx, y0 + field.dy, z11, lv) : null;
          var lef = (z00 !== z01) ? ip(x0, y0, z00, x0, y0 + field.dy, z01, lv) : null;
          var rig = (z10 !== z11) ? ip(x0 + field.dx, y0, z10, x0 + field.dx, y0 + field.dy, z11, lv) : null;
          var pairs = {
            1: [[lef, bot]], 2: [[bot, rig]], 3: [[lef, rig]], 4: [[lef, top]],
            5: [[bot, top]], 6: [[bot, lef], [rig, top]], 7: [[rig, top]], 8: [[rig, top]],
            9: [[lef, top], [bot, rig]], 10: [[bot, rig], [lef, top]], 11: [[lef, top]],
            12: [[lef, rig]], 13: [[bot, rig]], 14: [[lef, bot]]
          }[code];
          (pairs || []).forEach(function (pr) {
            if (!pr[0] || !pr[1]) return;
            segs.push(pr[0][0], pr[0][1], pr[1][0], pr[1][1]);
          });
        }
      }
      if (segs.length) out.push({ z: lv, segs: segs });
    }
    return out;
  }

  /* ---------------- 导出 ---------------- */

  return {
    version: '1.0.0-stage1',
    MU_SQM: MU_SQM,
    ELEV_TYPES: ELEV_TYPES,
    polygonAreaM2: polygonAreaM2,
    sqmToMu: sqmToMu,
    plotsTotalAreaM2: plotsTotalAreaM2,
    parsePRJ: parsePRJ,
    heuristicCS: heuristicCS,
    detectCoordSystem: detectCoordSystem,
    parseSHP: parseSHP,
    parseCSV: parseCSV,
    lonlatToLocalMeters: lonlatToLocalMeters,
    sprinklerEstimate: sprinklerEstimate,
    sprinklerProjectPlan: sprinklerProjectPlan,
    pointInPolygon: pointInPolygon,
    sanitizeRing: sanitizeRing,
    surfaceAreaApprox: surfaceAreaApprox,
    planeSlope: planeSlope,
    buildElevField: buildElevField,
    contourSegments: contourSegments,
    sprinklerLayout: sprinklerLayout,
    sprinklerBom: sprinklerBom,
    tankVolumeEstimate: tankVolumeEstimate,
    boostModel: boostModel,
    pipeDN: pipeDN,
    SOIL_INTENSITY: SOIL_INTENSITY,
    soilLabel: soilLabel,
    classifyElevFile: classifyElevFile,
    buildElevRecord: buildElevRecord,
    filterElevationOutliers: filterElevationOutliers,
    sampleAlongPath: sampleAlongPath,
    loadState: loadState,
    saveState: saveState,
    createMountainDraft: function () { return normalizeMountainDraft(null); },
    replaceMountainSite: replaceMountainSite,
    loadMountainDraft: loadMountainDraft,
    saveMountainDraft: saveMountainDraft,
    listMountainDrafts: listMountainDrafts,
    getActiveParkId: getActiveParkId,
    setActiveParkId: setActiveParkId,
    renameMountainDraftPark: renameMountainDraftPark,
    removeMountainDraftPark: removeMountainDraftPark
  };
});
