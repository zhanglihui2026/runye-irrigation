/* ============================================================
   terrain/mountain-basemap.js — 润野灌溉 · 山地规划图 工作包 A（底图、坐标与场地要素）

   定位：**纯函数模块**。无 DOM、无 localStorage、无网络、无第三方依赖。
   浏览器挂 `window.RyMountainBasemap`；Node 走 `module.exports`（可直接 require 做单测）。

   依据：
     · project-planning/山地灌溉图_阶段0数据契约_v0.1_2026-11-04.md（§2.1 坐标框架与底图 A、§3 错误码）
     · project-planning/山地灌溉图复刻_多Agent分工与阶段验收_2026-11-04.md（§四 工作包 A、阶段 1A 验收）

   做什么：
     1. `parseCrs`      识别 sourceCrs：LOCAL_TEST_METERS / 常用 CGCS2000 高斯-克吕格 EPSG / 显式描述对象；
                        地理坐标系（度）单独识别，供上层明确拒绝「经纬度当米」。
     2. `calibrate`     控制点最小二乘拟合，输出 localToSource / imageToLocal 与残差报告（rmsMeters、maxMeters）。
                        不足三点、近共线、重复点、镜像、比例异常、单位像度 ⇒ 结构化错误码。
     3. `toWorld`/`fromWorld`   契约式 `localToSource=[a,b,c,d,tx,ty]`（sourceX=a*x+c*y+tx，sourceY=b*x+d*y+ty）
                        的正反变换；`frameRoundTrip` 直接出契约容差内的往返误差。
     4. `validateSite`  园区外环/洞与道路、水体、建筑、禁布区等场地要素的几何合法性、越界判定与排除面积统计。
     5. `normalizeSource`  A 的总入口：把 {frame,basemap,site,controlPoints} 归一成契约片段 + 错误/警告，
                        并给出「能否进入工程模式」的判定（engineeringEligible 只升不降、无证据不升）。
     6. `exportState`/`importState`  契约序列化往返（刷新后来源与校准信息可复原）。

   明确不做（留给后续工作包或集成负责人）：
     · 分区几何、切割、面积守恒 —— 工作包 B。
     · 管网拓扑与水力 —— 工作包 C。
     · 图面布局与 PDF/DXF —— 工作包 D。
     · 页面交互、存储迁移、sw.js 装配 —— 集成负责人。
     · 真实投影正算/反算（CGCS2000 高斯投影 → 经纬度）。本模块只做**平面仿射**与经纬度**显示近似**，
       且显示近似与 runye-geo.js 同一套球形基准，仅用于「和现有在线地图对齐」，不得用于面积/长度。

   硬规则（违反即报错，不做静默修补）：
     · 经纬度当米用       ⇒ `degrees-not-meters`
     · 未知 CRS 冒充工程坐标 ⇒ `unknown-crs`
     · 镜像/翻转进权威帧  ⇒ `orientation-flip`（图像自身的 Y 翻转只许留在 imageToLocal 里，并显式标记 flipY）
     · NaN/Inf、自交环、退化环、范围异常、控制点不足/近共线 ⇒ 结构化错误，原输入保持原样
   ============================================================ */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyMountainBasemap = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 'a1.1';
  var SCHEMA = 'runye-mountain-basemap';
  var PLAN_SCHEMA = 'runye-mountain-plan';   /* 集成后 A 的片段就住在计划对象里 */

  var MAX_ABS_COORD = 1e8;          /* 投影坐标绝对值安全上限（含带号前置的 3.75e7 假东） */
  var MIN_SITE_EXTENT_M = 0.5;      /* 园区最小可判尺度 */
  var MAX_SITE_EXTENT_M = 50000;    /* 山地园区最大可判尺度（50 km，超此必是坐标系/单位错） */

  /* 工程模式的默认残差上限（米）。可由 options.engineeringRmsLimitM 覆盖；
     没设 options.maxRmsMeters 时也用它。0.5 m 是本包对「能算工程面积」的保守门槛，
     真实 RTK 测区通常远小于此 —— 门槛低不等于合格，只是不许悄悄放过更大的偏差。 */
  var ENGINEERING_RMS_LIMIT_M = 0.5;
  var IMAGE_RMS_TOLERANCE_M = 0.001;

  var BASEMAP_KINDS = ['none', 'online-map', 'georeferenced-raster', 'calibrated-image'];
  var CALIBRATION_STATUSES = ['not-calibrated', 'calibrated', 'invalid'];
  var FEATURE_KINDS = ['road', 'water', 'building', 'exclude', 'other'];
  var FEATURE_SOURCE_KINDS = ['online-map', 'survey', 'image', 'manual', 'import'];

  /* ============================================================
     0. 结果对象与小工具
     ============================================================ */

  function issue(code, at, detail) {
    var e = { code: code, at: at };
    if (detail !== undefined && detail !== null) e.detail = detail;
    return e;
  }
  function push(list, code, at, detail) { list.push(issue(code, at, detail)); }

  /* 统一出口：ok 只由 errors 决定；warnings 永不影响 ok（但绝不丢弃）。 */
  function result(errors, warnings, extra) {
    var r = { ok: errors.length === 0, errors: errors, warnings: warnings || [] };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) r[k] = extra[k];
    return r;
  }

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }
  function isBool(v) { return typeof v === 'boolean'; }
  function isId(v) { return typeof v === 'string' && v.trim().length > 0; }
  function isDenseArray(v) {
    if (!Array.isArray(v)) return false;
    for (var i = 0; i < v.length; i++) if (!(i in v)) return false;
    return true;
  }

  /* 点接受 [x,y] 或 {x,y}；不合法返回 null（调用方必须显式报错，不许默认 0）。 */
  function toPoint(p) {
    var x, y;
    if (Array.isArray(p) && p.length === 2) { x = p[0]; y = p[1]; }
    else if (isObj(p)) { x = p.x; y = p.y; }
    else return null;
    if (!isFiniteNum(x) || !isFiniteNum(y)) return null;
    if (Math.abs(x) > MAX_ABS_COORD || Math.abs(y) > MAX_ABS_COORD) return null;
    return [x, y];
  }
  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

  function plain(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      var arr = [];
      for (var i = 0; i < v.length; i++) arr.push(plain(v[i]));
      return arr;
    }
    var o = {};
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) {
      if (v[k] === undefined) continue;
      o[k] = plain(v[k]);
    }
    return o;
  }

  /* ============================================================
     1. 坐标参考（CRS）
     ------------------------------------------------------------
     表格只用于「识别 + 合理性判断」，不参与精度：真正的工程坐标由控制点校准确定。
     CGCS2000 高斯-克吕格三套编号按标准系列推导，条目自洽（见 tests 里的自检）：
       6° 带号    EPSG 4491 + (zone-13)   zone 13..23   CM = zone*6-3   FE = zone*1e6+500000
       3° 带号    EPSG 4513 + (zone-25)   zone 25..45   CM = zone*3     FE = zone*1e6+500000
       3° 中央子午线 EPSG 4534 + (zone-25)  zone 25..45   CM = zone*3     FE = 500000
     未收录的真实坐标系请直接用描述对象（parseCrs 支持），不要改表硬塞。
     ============================================================ */

  var CRS_REGISTRY = (function () {
    var table = {};
    function tm(code, zoneWidthDeg, zone, centralMeridianDeg, falseEastingM, datum) {
      table[code] = Object.freeze({
        id: 'EPSG:' + code, epsg: code, datum: datum || 'CGCS2000',
        projection: 'transverse-mercator', units: 'm', planar: true,
        /* 两套轴序必须分开写，别混用（这是本轮评审的 3 号问题）：
           · contractAxisOrder  —— 本模块与阶段 0 契约内部顺序，恒为 (东,北)：
                                   sourceX = 东（easting）、sourceY = 北（northing）。
           · authorityAxisOrder —— EPSG 官方定义顺序。CGCS2000 高斯-克吕格这一整系列
                                   （EPSG:4491..4554）官方是 (北,东)，即先 X=北、后 Y=东。
           所以「照抄测绘文件两列数字」与「本模块要的顺序」是反的；换算口子只有
           fromSurveyPoint/toSurveyPoint（显式声明轴序），不许靠比大小去猜。 */
        axisOrder: ['E', 'N'],
        contractAxisOrder: 'EN',
        authorityAxisOrder: 'NE',
        zone: zone, zoneWidthDeg: zoneWidthDeg,
        centralMeridianDeg: centralMeridianDeg, falseEastingM: falseEastingM,
        falseNorthingM: 0, scaleFactor: 1, registryEntry: true
      });
    }
    var z;
    for (z = 13; z <= 23; z++) tm(4491 + (z - 13), 6, z, z * 6 - 3, z * 1000000 + 500000);
    for (z = 25; z <= 45; z++) tm(4513 + (z - 25), 3, z, z * 3, z * 1000000 + 500000);
    for (z = 25; z <= 45; z++) tm(4534 + (z - 25), 3, z, z * 3, 500000);
    function geo(code, datum) {
      table[code] = Object.freeze({
        id: 'EPSG:' + code, epsg: code, datum: datum,
        projection: 'geographic', units: 'degree', planar: false,
        axisOrder: ['lat', 'lng'],
        contractAxisOrder: 'latlng',
        authorityAxisOrder: 'latlng',
        zone: null, zoneWidthDeg: null,
        centralMeridianDeg: null, falseEastingM: null, falseNorthingM: null,
        scaleFactor: null, registryEntry: true
      });
    }
    geo(4326, 'WGS84');
    geo(4490, 'CGCS2000');
    geo(4214, 'Beijing1954');
    return Object.freeze(table);
  })();

  var LOCAL_TEST_CRS = Object.freeze({
    id: 'LOCAL_TEST_METERS', epsg: null, datum: 'LOCAL', projection: 'local-cartesian',
    units: 'm', planar: true, axisOrder: ['E', 'N'],
    /* 本地测试帧是本模块自己定的，没有外部权威轴序：读写都是 (东,北)。 */
    contractAxisOrder: 'EN', authorityAxisOrder: 'EN',
    zone: null, zoneWidthDeg: null,
    centralMeridianDeg: null, falseEastingM: null, falseNorthingM: null,
    scaleFactor: null, registryEntry: false, testOnly: true
  });

  /* 描述对象的规范串：frame.sourceCrs 在契约里必须是字符串，自定义坐标系只能以
     `CUSTOM:TM:CM=111:FE=500000:...` 的形式落库 —— 这样刷新/回读能原样复原，
     不需要把 EPSG 表扩充成第三方依赖。 */
  function fmtNum(n) { return String(n); }

  function descriptorId(d) {
    if (d.projection === 'geographic') return 'CUSTOM:GEO:DATUM=' + encodeURIComponent(d.datum || 'UNKNOWN');
    var parts = ['CUSTOM:TM', 'CM=' + fmtNum(d.centralMeridianDeg), 'FE=' + fmtNum(d.falseEastingM)];
    if (isFiniteNum(d.falseNorthingM) && d.falseNorthingM !== 0) parts.push('FN=' + fmtNum(d.falseNorthingM));
    if (isFiniteNum(d.scaleFactor) && d.scaleFactor !== 1) parts.push('K=' + fmtNum(d.scaleFactor));
    if (isFiniteNum(d.zone)) parts.push('ZONE=' + fmtNum(d.zone));
    if (isFiniteNum(d.zoneWidthDeg)) parts.push('W=' + fmtNum(d.zoneWidthDeg));
    if (isId(d.datum)) parts.push('DATUM=' + encodeURIComponent(d.datum));
    return parts.join(':');
  }

  function parseDescriptorString(key) {
    var segs = key.split(':');
    if (String(segs[0]).toUpperCase() !== 'CUSTOM') return null;
    var kind = String(segs[1] || '').toUpperCase();
    var opts = {};
    for (var i = 2; i < segs.length; i++) {
      var eq = segs[i].indexOf('=');
      if (eq <= 0) continue;
      opts[segs[i].slice(0, eq).toUpperCase()] = decodeURIComponent(segs[i].slice(eq + 1));
    }
    function numeric(v) {
      if (v === undefined || v === '') return undefined;
      var x = Number(v);
      return isFinite(x) ? x : undefined;
    }
    if (kind === 'GEO') return { projection: 'geographic', datum: opts.DATUM || 'UNKNOWN' };
    if (kind !== 'TM') return null;
    return {
      projection: 'transverse-mercator', datum: opts.DATUM,
      centralMeridianDeg: numeric(opts.CM), falseEastingM: numeric(opts.FE),
      falseNorthingM: numeric(opts.FN), scaleFactor: numeric(opts.K),
      zone: numeric(opts.ZONE), zoneWidthDeg: numeric(opts.W)
    };
  }

  function crsFromDescriptor(value, at) {
    var errors = [], warnings = [];
    var label = isId(value.label) ? value.label : (isId(value.id) ? value.id : null);
    var projection = value.projection;
    var units = value.units || (projection === 'geographic' ? 'degree' : 'm');
    if (projection !== 'transverse-mercator' && projection !== 'geographic') {
      push(errors, 'unknown-crs', at, 'projection 必须是 transverse-mercator 或 geographic');
      return result(errors, warnings, { crs: null });
    }
    if (units !== 'm' && units !== 'degree') {
      push(errors, 'unknown-crs', at, 'units 必须是 m 或 degree');
      return result(errors, warnings, { crs: null });
    }
    if (projection === 'geographic') {
      if (units !== 'degree') {
        push(errors, 'unknown-crs', at, 'geographic 投影的单位必须是 degree');
        return result(errors, warnings, { crs: null });
      }
      var g = { projection: 'geographic', datum: isId(value.datum) ? value.datum : 'UNKNOWN' };
      return result(errors, warnings, {
        crs: Object.freeze({
          id: descriptorId(g), label: label, epsg: null, datum: g.datum, projection: 'geographic',
          units: 'degree', planar: false, axisOrder: ['lat', 'lng'],
          contractAxisOrder: 'latlng', authorityAxisOrder: 'latlng',
          zone: null, zoneWidthDeg: null,
          centralMeridianDeg: null, falseEastingM: null, falseNorthingM: null, scaleFactor: null,
          registryEntry: false
        })
      });
    }

    var cm = value.centralMeridianDeg, fe = value.falseEastingM;
    var fn = value.falseNorthingM === undefined || value.falseNorthingM === null ? 0 : value.falseNorthingM;
    var k0 = value.scaleFactor === undefined || value.scaleFactor === null ? 1 : value.scaleFactor;
    if (!isFiniteNum(cm)) {
      push(errors, 'unknown-crs', at, 'transverse-mercator 描述对象必须给 centralMeridianDeg');
      return result(errors, warnings, { crs: null });
    }
    if (cm < -180 || cm > 180) {
      push(errors, 'unknown-crs', at, 'centralMeridianDeg 必须在 [-180,180]');
      return result(errors, warnings, { crs: null });
    }
    if (!isFiniteNum(fe)) {
      push(errors, 'unknown-crs', at, 'transverse-mercator 描述对象必须给 falseEastingM');
      return result(errors, warnings, { crs: null });
    }
    if (!isFiniteNum(fn)) {
      push(errors, 'unknown-crs', at, 'falseNorthingM 必须是有限数');
      return result(errors, warnings, { crs: null });
    }
    if (!isFiniteNum(k0) || k0 <= 0) {
      push(errors, 'unknown-crs', at, 'scaleFactor 必须是正有限数');
      return result(errors, warnings, { crs: null });
    }
    if (units !== 'm') {
      push(errors, 'unknown-crs', at, 'transverse-mercator 的单位必须是 m');
      return result(errors, warnings, { crs: null });
    }
    var tm = {
      projection: 'transverse-mercator', datum: isId(value.datum) ? value.datum : null,
      centralMeridianDeg: cm, falseEastingM: fe, falseNorthingM: fn, scaleFactor: k0,
      zone: isFiniteNum(value.zone) ? value.zone : undefined,
      zoneWidthDeg: isFiniteNum(value.zoneWidthDeg) ? value.zoneWidthDeg : undefined
    };
    return result(errors, warnings, {
      crs: Object.freeze({
        id: descriptorId(tm), label: label, epsg: null, datum: tm.datum || 'UNKNOWN',
        projection: 'transverse-mercator', units: 'm', planar: true, axisOrder: ['E', 'N'],
        contractAxisOrder: 'EN',
        /* 自定义 TM 串只写了中央子午线/假东，没写轴序 —— 不猜，标 UNKNOWN，
           让上层要求调用方显式声明（见 api.md「轴序」一节）。 */
        authorityAxisOrder: 'UNKNOWN',
        zone: tm.zone === undefined ? null : tm.zone,
        zoneWidthDeg: tm.zoneWidthDeg === undefined ? null : tm.zoneWidthDeg,
        centralMeridianDeg: cm, falseEastingM: fe, falseNorthingM: fn, scaleFactor: k0,
        registryEntry: false
      })
    });
  }

  function parseCrs(value) {
    var errors = [], warnings = [];
    var at = 'frame.sourceCrs';
    if (value === null || value === undefined || value === '') {
      push(errors, 'unknown-crs', at, 'missing');
      return result(errors, warnings, { crs: null });
    }
    if (typeof value === 'string') {
      var key = value.trim();
      if (key === 'LOCAL_TEST_METERS') {
        push(warnings, 'test-only-crs', at, 'LOCAL_TEST_METERS 仅测试用，不得进入工程模式');
        return result(errors, warnings, { crs: LOCAL_TEST_CRS });
      }
      if (/^CUSTOM:/i.test(key)) {
        var d = parseDescriptorString(key);
        if (!d) {
          push(errors, 'unknown-crs', at, 'CUSTOM 串无法解析：' + key);
          return result(errors, warnings, { crs: null });
        }
        var fromString = crsFromDescriptor(d, at);
        if (fromString.crs) fromString.crs = Object.freeze(Object.assign({}, fromString.crs, { registryEntry: false }));
        return fromString;
      }
      var m = /^EPSG\s*:\s*(\d{3,6})$/i.exec(key);
      if (!m) {
        push(errors, 'unknown-crs', at, 'expect LOCAL_TEST_METERS, EPSG:<code> or CUSTOM:TM:... 规范串');
        return result(errors, warnings, { crs: null });
      }
      var code = Number(m[1]);
      if (!Object.prototype.hasOwnProperty.call(CRS_REGISTRY, code)) {
        push(errors, 'unknown-crs', at, 'EPSG:' + code + ' 未收录；请用 EPSG 之外的 CUSTOM:TM:CM=..:FE=.. 规范串或描述对象给出参数');
        return result(errors, warnings, { crs: null });
      }
      return result(errors, warnings, { crs: CRS_REGISTRY[code] });
    }
    if (!isObj(value)) {
      push(errors, 'unknown-crs', at, 'unsupported-type');
      return result(errors, warnings, { crs: null });
    }
    return crsFromDescriptor(value, at);
  }

  /* ============================================================
     1b. 轴序换算（评审 3 号问题的唯一出口）
     ------------------------------------------------------------
     CGCS2000 高斯-克吕格系列（EPSG:4491..4554，含本案用的 4525）官方轴序是 **(北, 东)**：
     测绘/CAD 文件里第一个数是 X=北（northing），第二个是 Y=东（easting，带号前置到 3.75e7）。
     本模块与阶段 0 契约内部一律用 **(东, 北)**：sourceX=东、sourceY=北。
     ⇒ 两列数字**必须换序**，而且不许靠「哪个数大」去猜（带号前置的东坐标恒大于北坐标，
        但 CM 系列（FE=500000）两者量级相同，猜必错）。

     换序本身有两处，漏一处就错位：
       ① 点位：fromSurveyPoint/fromSurveyPoints
       ② 矩阵：transposeSourceAxis —— 输出分量换序，不是把 a/b/c/d 随便对调：
          设原矩阵把局部 (x,y) 映射到测绘序 (N,E)：
              N = a·x + c·y + tx ;  E = b·x + d·y + ty
          换到 (E,N) 后新的 sourceX 取原来的 E、新的 sourceY 取原来的 N：
              sourceX = b·x + d·y + ty → 新 a'=b, c'=d, tx'=ty
              sourceY = a·x + c·y + tx → 新 b'=a, d'=c, ty'=tx
          即 [a,b,c,d,tx,ty] → [b,a,d,c,ty,tx]。
     ============================================================ */

  function normalizeAxisToken(value) {
    if (typeof value !== 'string') return null;
    var k = value.toUpperCase().replace(/[\s_\-,\/]/g, '');
    if (k === 'NE' || k === 'SN' || k === 'NORTHINGEASTING' || k === 'NORTHINGEASTINGS') return 'NE';
    if (k === 'EN' || k === 'EW' || k === 'EASTINGNORTHING' || k === 'EASTINGNORTHINGS') return 'EN';
    return null;
  }

  /**
   * 测绘文件的一对数字 → 本模块的 [东, 北]。
   * @param {Array|Object} point [北,东]（axis='NE'）或 [东,北]（axis='EN'）
   * @param {string} axis 'NE' | 'EN'
   * @returns {Array|null} [东,北]；坐标非法或轴序不识别返回 null（调用方必须报错，不许默认原样）
   */
  function fromSurveyPoint(point, axis) {
    var p = toPoint(point);
    if (!p) return null;
    var a = normalizeAxisToken(axis);
    if (!a) return null;
    return a === 'NE' ? [p[1], p[0]] : [p[0], p[1]];
  }

  /** 批量版；任何一项非法即整体返回 null（不跳过、不补 0）。 */
  function fromSurveyPoints(points, axis) {
    if (!isDenseArray(points)) return null;
    var out = [];
    for (var i = 0; i < points.length; i++) {
      var p = fromSurveyPoint(points[i], axis);
      if (!p) return null;
      out.push(p);
    }
    return out;
  }

  /** 本模块 [东,北] → 测绘文件顺序（导出给 CAD/测绘时用）。换序是对合运算，实现同一份。 */
  function toSurveyPoint(point, axis) { return fromSurveyPoint(point, axis); }

  /** 输出分量换序：[a,b,c,d,tx,ty] → [b,a,d,c,ty,tx]。非法输入返回 null。 */
  function transposeSourceAxis(matrix) {
    if (!isDenseArray(matrix) || matrix.length !== 6) return null;
    for (var i = 0; i < 6; i++) if (!isFiniteNum(matrix[i])) return null;
    return [matrix[1], matrix[0], matrix[3], matrix[2], matrix[5], matrix[4]];
  }

  /** 给 CRS（对象或 id 串）返回官方轴序：'NE' | 'EN' | 'latlng' | 'UNKNOWN'。 */
  function surveyAxisOrderOf(value) {
    var crs = value;
    if (typeof value === 'string') {
      var res = parseCrs(value);
      crs = res.crs;
    }
    if (!isObj(crs)) return 'UNKNOWN';
    return crs.authorityAxisOrder || 'UNKNOWN';
  }

  /* 控制点（frame 模式 local ↔ world）换序：只动源坐标那一侧，设计局部米不动。
     非法点原样返回，好让下游 normalizePairs 报 invalid-calibration —— 这里不替它擦。 */
  function convertSurveyControlPoint(raw) {
    if (!isObj(raw)) return raw;
    var o = {};
    for (var k in raw) if (Object.prototype.hasOwnProperty.call(raw, k)) o[k] = raw[k];
    var worldIn = raw.world !== undefined ? raw.world : raw.to;
    var conv = fromSurveyPoint(worldIn, 'NE');
    if (conv) { o.world = conv; delete o.to; }
    return o;
  }

  /* ============================================================
     2. 矩阵：[a,b,c,d,tx,ty]（契约顺序）
        sourceX = a*x + c*y + tx
        sourceY = b*x + d*y + ty
     ============================================================ */

  function identityMatrix() { return [1, 0, 0, 1, 0, 0]; }

  function matrixDet(m) { return m[0] * m[3] - m[1] * m[2]; }

  function applyMatrix(m, p) {
    var x = p[0], y = p[1];
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  /* 逆矩阵；奇异返回 null（调用方必须报 invalid-frame，不许静默用单位阵顶替）。 */
  function invertMatrix(m) {
    var det = matrixDet(m);
    if (!isFiniteNum(det) || Math.abs(det) < 1e-18) return null;
    var a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  }

  function composeMatrix(outer, inner) {
    var a = outer[0] * inner[0] + outer[2] * inner[1];
    var b = outer[1] * inner[0] + outer[3] * inner[1];
    var c = outer[0] * inner[2] + outer[2] * inner[3];
    var d = outer[1] * inner[2] + outer[3] * inner[3];
    var tx = outer[0] * inner[4] + outer[2] * inner[5] + outer[4];
    var ty = outer[1] * inner[4] + outer[3] * inner[5] + outer[5];
    return [a, b, c, d, tx, ty];
  }

  /* 两个主方向的缩放（单位：to单位/from单位），各向异性比与行列式符号。 */
  function matrixMetrics(m) {
    var sx = Math.hypot(m[0], m[1]);
    var sy = Math.hypot(m[2], m[3]);
    var det = matrixDet(m);
    var anisotropy = Math.min(sx, sy) > 0 ? Math.max(sx, sy) / Math.min(sx, sy) : Infinity;
    return { sx: sx, sy: sy, det: det, anisotropy: anisotropy, flip: det < 0 };
  }

  /* ============================================================
     3. 帧正反变换（契约公式的唯一实现处）
     ============================================================ */

  function readFrameMatrix(frame) {
    if (!isObj(frame)) return { error: issue('invalid-frame', 'frame', 'missing') };
    var m = frame.localToSource;
    if (!isDenseArray(m) || m.length !== 6) return { error: issue('invalid-frame', 'frame.localToSource', '必须为 6 元数组') };
    for (var i = 0; i < 6; i++) if (!isFiniteNum(m[i])) return { error: issue('invalid-frame', 'frame.localToSource', '含非有限数') };
    var met = matrixMetrics(m);
    if (!isFiniteNum(met.det) || Math.abs(met.det) < 1e-18) return { error: issue('invalid-frame', 'frame.localToSource', '矩阵奇异不可逆') };
    return { matrix: [m[0], m[1], m[2], m[3], m[4], m[5]] };
  }

  function fail(code, at, detail) {
    var e = new Error('RyMountainBasemap: ' + code + ' @ ' + at + (detail ? ' — ' + detail : ''));
    e.code = code; e.at = at; if (detail) e.detail = detail;
    return e;
  }

  /** 设计局部米坐标 → 源坐标（sourceCrs 的米）。 */
  function toWorld(point, frame) {
    var p = toPoint(point);
    if (!p) throw fail('invalid-point', 'point', '需要有限 [x,y] 米坐标');
    var r = readFrameMatrix(frame);
    if (r.error) throw fail(r.error.code, r.error.at, r.error.detail);
    return applyMatrix(r.matrix, p);
  }

  /** 源坐标 → 设计局部米坐标；与 toWorld 严格互逆。 */
  function fromWorld(point, frame) {
    var p = toPoint(point);
    if (!p) throw fail('invalid-point', 'point', '需要有限 [x,y] 源坐标');
    var r = readFrameMatrix(frame);
    if (r.error) throw fail(r.error.code, r.error.at, r.error.detail);
    var inv = invertMatrix(r.matrix);
    if (!inv) throw fail('invalid-frame', 'frame.localToSource', '矩阵奇异不可逆');
    return applyMatrix(inv, p);
  }

  function invertFrame(frame) {
    var r = readFrameMatrix(frame);
    if (r.error) throw fail(r.error.code, r.error.at, r.error.detail);
    var inv = invertMatrix(r.matrix);
    if (!inv) throw fail('invalid-frame', 'frame.localToSource', '矩阵奇异不可逆');
    return { id: isId(frame && frame.id) ? frame.id + ':inverse' : 'inverse', units: 'm', localToSource: inv };
  }

  /** 契约容差 0.01 m 的正反往返自检（阶段 1A 验收第 1 条）。 */
  function frameRoundTrip(frame, points, options) {
    var opt = options || {};
    var tol = isFiniteNum(opt.toleranceM) ? opt.toleranceM : 0.01;
    var errors = [], warnings = [];
    if (!isDenseArray(points) || points.length === 0) {
      push(errors, 'invalid-point', 'points', '需要至少 1 个测试点');
      return result(errors, warnings, { toleranceM: tol, maxMeters: null, rmsMeters: null, rows: [] });
    }
    var rows = [], max = 0, sum = 0, ok = 0;
    for (var i = 0; i < points.length; i++) {
      var p = toPoint(points[i]);
      if (!p) { push(errors, 'invalid-point', 'points[' + i + ']'); continue; }
      var world, back;
      try { world = toWorld(p, frame); back = fromWorld(world, frame); }
      catch (e) { push(errors, e.code || 'invalid-frame', 'points[' + i + ']', e.detail); continue; }
      var d = dist(p, back);
      rows.push({ index: i, d: d, world: world, back: back });
      if (d > max) max = d;
      sum += d * d;
      if (d <= tol) ok++;
    }
    var rms = rows.length ? Math.sqrt(sum / rows.length) : null;
    if (!errors.length && ok !== rows.length) {
      push(errors, 'roundtrip-out-of-tolerance', 'points', { toleranceM: tol, maxMeters: max });
    }
    return result(errors, warnings, {
      toleranceM: tol, maxMeters: rows.length ? max : null, rmsMeters: rms,
      withinTolerance: rows.length ? ok : 0, total: rows.length, rows: rows
    });
  }

  /* ============================================================
     4. 控制点拟合
     ------------------------------------------------------------
     pairs: [{from:[u,v], to:[x,y], weight?, id?}]
       · 帧校准（frame）：from=设计局部米，to=源坐标米
       · 图像校准（image）：from=图像像素，to=源坐标米
     ============================================================ */

  function normalizePairs(points, mode, target) {
    var errors = [], warnings = [], pairs = [];
    if (!isDenseArray(points)) {
      push(errors, 'invalid-calibration', 'controlPoints', '必须是数组');
      return { pairs: pairs, errors: errors, warnings: warnings };
    }
    for (var i = 0; i < points.length; i++) {
      var raw = points[i], at = 'controlPoints[' + i + ']';
      if (!isObj(raw)) { push(errors, 'invalid-calibration', at, '控制点必须是对象'); continue; }
      var fromRaw, toRaw;
      if (mode === 'image') {
        fromRaw = raw.image !== undefined ? raw.image : raw.from;
        /* 图像校准有两种落点：'world'（像素↔源坐标，标准测绘流程）与
           'local'（像素↔设计局部米，直接把图摆进设计平面）。两者不能混猜。 */
        if (target === 'local') toRaw = raw.local !== undefined ? raw.local : raw.to;
        else toRaw = raw.world !== undefined ? raw.world : raw.to;
      } else {
        fromRaw = raw.local !== undefined ? raw.local : raw.from;
        toRaw = raw.world !== undefined ? raw.world : raw.to;
      }
      var from = toPoint(fromRaw), to = toPoint(toRaw);
      if (!from || !to) { push(errors, 'invalid-calibration', at, '坐标缺失或非有限（不允许补 0）'); continue; }
      var w = 1;
      if (raw.weight !== undefined && raw.weight !== null) {
        if (!isFiniteNum(raw.weight) || raw.weight <= 0) { push(errors, 'invalid-calibration', at + '.weight', '权重必须是正有限数'); continue; }
        w = raw.weight;
      }
      pairs.push({ id: isId(raw.id) ? raw.id : ('cp' + i), from: from, to: to, weight: w });
    }
    return { pairs: pairs, errors: errors, warnings: warnings };
  }

  /* 统一校准控制点的交换格式（stage2 复审）：
     · basemap.calibration.controlPoints    = 控制点**数量**（A 模块 API 口径，数字）
     · basemap.calibration.controlPointPairs = 控制点**对数组**（{id,local,world,weight}，
       契约东/北序，local 为设计局部米、world 为源坐标米）。
     数量只能用于展示，接收端要独立复核 localToSource 必须拿到真实点对。 calibrate()
     只返回数量，normalizeSource 拿到顶层 controlPoints 后在这里归一成点对并写进
     basemap.calibration，随方案导出；JSON 往返时若没有新点对则透传已有数组。
     坏点在 normalizePairs 里被跳过，不混进证据。 */
  function canonicalControlPairs(points) {
    if (!isDenseArray(points) || !points.length) return null;
    var parsed = normalizePairs(points, 'frame', 'world');
    var out = [];
    for (var i = 0; i < parsed.pairs.length; i++) {
      var p = parsed.pairs[i];
      out.push({ id: p.id, local: [p.from[0], p.from[1]], world: [p.to[0], p.to[1]], weight: p.weight });
    }
    return out.length ? out : null;
  }

  /* 图像定位证据：像素(image) → 设计局部米(local)，与 frame 的 local→world 证据分开保存和复核。 */
  function canonicalImageControlPairs(points) {
    if (!isDenseArray(points)) return null;
    var parsed = normalizePairs(points, 'image', 'local');
    if (parsed.errors.length) return null;
    return parsed.pairs.map(function (p) {
      return { id: p.id, image: [p.from[0], p.from[1]], local: [p.to[0], p.to[1]], weight: p.weight };
    });
  }

  /* 找出重合控制点：两端（from/to）都要查 —— 两个控制点写同一个源坐标同样是坏数据。 */
  function duplicatePair(pairs) {
    var i, j;
    function scaleOf(a, b) {
      return Math.max(1, Math.abs(a[0]), Math.abs(a[1]), Math.abs(b[0]), Math.abs(b[1]));
    }
    for (i = 0; i < pairs.length; i++) {
      for (j = i + 1; j < pairs.length; j++) {
        var fa = pairs[i].from, fb = pairs[j].from;
        if (dist(fa, fb) <= 1e-9 * scaleOf(fa, fb)) return { pair: [i, j], side: 'from' };
        var ta = pairs[i].to, tb = pairs[j].to;
        if (dist(ta, tb) <= 1e-9 * scaleOf(ta, tb)) return { pair: [i, j], side: 'to' };
      }
    }
    return null;
  }

  /* 从点集散布判断退化：重复 / 近共线。用归一化协方差，避免大坐标吃精度。 */  function spreadOf(pairs) {
    var n = pairs.length, i;
    if (!n) return { n: 0, ok: false, reason: 'no-points' };
    var cx = 0, cy = 0, wsum = 0;
    for (i = 0; i < n; i++) { cx += pairs[i].from[0] * pairs[i].weight; cy += pairs[i].from[1] * pairs[i].weight; wsum += pairs[i].weight; }
    cx /= wsum; cy /= wsum;
    var sxx = 0, syy = 0, sxy = 0, maxR = 0;
    for (i = 0; i < n; i++) {
      var dx = pairs[i].from[0] - cx, dy = pairs[i].from[1] - cy, w = pairs[i].weight;
      sxx += w * dx * dx; syy += w * dy * dy; sxy += w * dx * dy;
      var r = Math.hypot(dx, dy);
      if (r > maxR) maxR = r;
    }
    sxx /= wsum; syy /= wsum; sxy /= wsum;
    if (!(maxR > 1e-9)) return { n: n, ok: false, reason: 'duplicate-points', maxR: maxR };
    var tr = sxx + syy;
    var disc = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy));
    var l1 = (tr + disc) / 2, l2 = (tr - disc) / 2;
    if (!(l1 > 0)) return { n: n, ok: false, reason: 'duplicate-points', maxR: maxR, l1: l1, l2: l2 };
    /* 垂直方向散布（标准差）与点集尺度之比：真正的「近共线」判据 */
    var perpendicular = Math.sqrt(Math.max(0, l2));
    return {
      n: n, ok: true, maxR: maxR, l1: l1, l2: l2,
      eigenvalueRatio: l2 / l1, perpendicular, perpendicularRatio: perpendicular / maxR
    };
  }

  /* 加权最小二乘相似变换（4 参数，保向：det = s² > 0，天然不可能镜像） */
  function fitSimilarity(pairs) {
    var n = pairs.length, i, wsum = 0;
    var cu = 0, cv = 0, cx = 0, cy = 0;
    for (i = 0; i < n; i++) {
      var w = pairs[i].weight;
      wsum += w; cu += w * pairs[i].from[0]; cv += w * pairs[i].from[1];
      cx += w * pairs[i].to[0]; cy += w * pairs[i].to[1];
    }
    cu /= wsum; cv /= wsum; cx /= wsum; cy /= wsum;
    var A = 0, B = 0, S = 0;
    for (i = 0; i < n; i++) {
      var du = pairs[i].from[0] - cu, dv = pairs[i].from[1] - cv;
      var dx = pairs[i].to[0] - cx, dy = pairs[i].to[1] - cy;
      var ww = pairs[i].weight;
      A += ww * (du * dx + dv * dy);
      B += ww * (du * dy - dv * dx);
      S += ww * (du * du + dv * dv);
    }
    if (!(S > 0)) return null;
    var a = A / S, b = B / S;
    var tx = cx - (a * cu - b * cv), ty = cy - (b * cu + a * cv);
    return [a, b, -b, a, tx, ty];
  }

  /* 加权最小二乘仿射（6 参数，可含镜像）：同一法方程解两次 */
  function solve3(M, rhs) {
    var m = [[M[0][0], M[0][1], M[0][2], rhs[0]], [M[1][0], M[1][1], M[1][2], rhs[1]], [M[2][0], M[2][1], M[2][2], rhs[2]]];
    var maxAbs = 0, i, j;
    for (i = 0; i < 3; i++) for (j = 0; j < 4; j++) maxAbs = Math.max(maxAbs, Math.abs(m[i][j]));
    if (!(maxAbs > 0)) return null;
    var minPivot = Infinity, maxPivot = 0;
    for (var col = 0; col < 3; col++) {
      var piv = col;
      for (i = col + 1; i < 3; i++) if (Math.abs(m[i][col]) > Math.abs(m[piv][col])) piv = i;
      var p = Math.abs(m[piv][col]);
      if (p <= maxAbs * 1e-12) return null;
      minPivot = Math.min(minPivot, p); maxPivot = Math.max(maxPivot, p);
      if (piv !== col) { var tmp = m[piv]; m[piv] = m[col]; m[col] = tmp; }
      for (i = col + 1; i < 3; i++) {
        var f = m[i][col] / m[col][col];
        for (j = col; j < 4; j++) m[i][j] -= f * m[col][j];
      }
    }
    var out = [0, 0, 0];
    for (i = 2; i >= 0; i--) {
      var s = m[i][3];
      for (j = i + 1; j < 3; j++) s -= m[i][j] * out[j];
      out[i] = s / m[i][i];
    }
    return { solution: out, condition: minPivot > 0 ? maxPivot / minPivot : Infinity };
  }

  function fitAffine(pairs) {
    var M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    var rx = [0, 0, 0], ry = [0, 0, 0];
    var maxAbs = 0, i;
    for (i = 0; i < pairs.length; i++) {
      var u = pairs[i].from[0], v = pairs[i].from[1], w = pairs[i].weight;
      var x = pairs[i].to[0], y = pairs[i].to[1];
      maxAbs = Math.max(maxAbs, Math.abs(u), Math.abs(v));
    }
    if (!(maxAbs > 0)) return null;
    var s = 1 / maxAbs;                   /* 归一化，避免 3.7e7 级坐标吃精度 */
    for (i = 0; i < pairs.length; i++) {
      var uu = pairs[i].from[0] * s, vv = pairs[i].from[1] * s, ww = pairs[i].weight;
      var row = [uu, vv, 1];
      var xx = pairs[i].to[0], yy = pairs[i].to[1];
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) M[r][c] += ww * row[r] * row[c];
        rx[r] += ww * row[r] * xx;
        ry[r] += ww * row[r] * yy;
      }
    }
    var sx = solve3(M, rx), sy = solve3(M, ry);
    if (!sx || !sy) return null;
    /* 反归一化：拟合用的是 uu=u*s，故 x=(p0*s)*u+(p1*s)*v+p2 ⇒ 系数乘 s，平移项不变。
       （这是一处容易写反的地方：写成就除会把 3.75e7 级带号坐标放大成天文数字。） */
    var a = sx.solution[0] * s, c = sx.solution[1] * s, tx = sx.solution[2];
    var b = sy.solution[0] * s, d = sy.solution[1] * s, ty = sy.solution[2];
    return { matrix: [a, b, c, d, tx, ty], condition: Math.max(sx.condition, sy.condition) };
  }

  function residualReport(pairs, matrix) {
    var rows = [], sum = 0, max = 0, wsum = 0;
    for (var i = 0; i < pairs.length; i++) {
      var got = applyMatrix(matrix, pairs[i].from);
      var dx = got[0] - pairs[i].to[0], dy = got[1] - pairs[i].to[1];
      var d = Math.hypot(dx, dy);
      rows.push({ id: pairs[i].id, index: i, dx: dx, dy: dy, d: d });
      sum += pairs[i].weight * d * d;
      wsum += pairs[i].weight;
      if (d > max) max = d;
    }
    return { rows: rows, rms: wsum > 0 ? Math.sqrt(sum / wsum) : null, max: max };
  }

  /**
   * 控制点校准。
   * @param {Array} points 控制点
   * @param {Object} options {mode:'frame'|'image', method:'similarity'|'affine', frame,
   *                          target:'world'|'local'（仅 image）, minPoints,
   *                          scaleRange:[min,max], maxAnisotropy, maxRmsMeters, maxCondition}
   */
  function calibrate(points, options) {
    var opt = options || {};
    var mode = opt.mode === 'image' ? 'image' : 'frame';
    var target = opt.target === 'local' ? 'local' : 'world';
    var method = opt.method === 'affine' ? 'affine' : (opt.method === 'similarity' ? 'similarity' : (mode === 'image' ? 'affine' : 'similarity'));
    var minPoints = isFiniteNum(opt.minPoints) ? opt.minPoints : 3;
    var errors = [], warnings = [];

    var parsed = normalizePairs(points, mode, target);
    errors = errors.concat(parsed.errors);
    var pairs = parsed.pairs;
    if (pairs.length < minPoints) {
      push(errors, 'invalid-calibration', 'controlPoints', { reason: 'control-points-too-few', required: minPoints, actual: pairs.length });
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }

    var spread = spreadOf(pairs);
    if (spread.reason === 'duplicate-points') {
      push(errors, 'invalid-calibration', 'controlPoints', '控制点重合，无法确定比例与方向');
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }
    /* 部分重合比全重合更容易漏：3 个点里两个是同一个点，仿射法方程仍会「解出来」，
       结果是一个看似正常的错矩阵。这里先按相对容差把重合点揪出来。 */
    var dup = duplicatePair(pairs);
    if (dup) {
      push(errors, 'invalid-calibration', 'controlPoints', { reason: 'duplicate-control-points', pair: dup.pair, side: dup.side });
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }
    if (spread.perpendicularRatio < 1e-3 || spread.eigenvalueRatio < 1e-8) {
      push(errors, 'invalid-calibration', 'controlPoints', {
        reason: 'control-points-near-collinear',
        perpendicularRatio: spread.perpendicularRatio,
        eigenvalueRatio: spread.eigenvalueRatio
      });
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }

    var matrix = null, condition = null, flippedY = false;
    if (method === 'similarity') {
      if (mode === 'image') {
        /* 位图行序 Y 向下是常态，不是几何错误：两种朝向各拟一次取残差小者，
           并把「图像被上下翻转」显式记录在 flipY，绝不把它写进权威几何。
           取负后拟合的矩阵 M- 满足 x=a*u-c*v+tx、y=b*u-d*v+ty（因为入参 v→-v），
           还原到原像素坐标即 [a, b, -c, -d, tx, ty]，det 为负 ⇒ 翻转只在这一层。 */
        var mirroredPairs = pairs.map(function (p) { return { id: p.id, from: [p.from[0], -p.from[1]], to: p.to, weight: p.weight }; });
        var plainFit = fitSimilarity(pairs);
        var mirroredFit = fitSimilarity(mirroredPairs);
        var rPlain = plainFit ? residualReport(pairs, plainFit).rms : Infinity;
        var rMirror = mirroredFit ? residualReport(mirroredPairs, mirroredFit).rms : Infinity;
        if (rMirror < rPlain - 1e-9) {
          matrix = [mirroredFit[0], mirroredFit[1], -mirroredFit[2], -mirroredFit[3], mirroredFit[4], mirroredFit[5]];
          flippedY = true;
        } else matrix = plainFit;
      } else {
        matrix = fitSimilarity(pairs);
      }
    } else {
      var affine = fitAffine(pairs);
      if (affine) { matrix = affine.matrix; condition = affine.condition; }
    }

    if (!matrix) {
      push(errors, 'invalid-calibration', 'controlPoints', '法方程病态，控制点不足或分布退化');
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }

    var met = matrixMetrics(matrix);
    /* 图像层的镜像（位图 Y 向下）是常态；仿射拟合会直接把负行列式体现出来，
       相似拟合则在上面的双向试拟合里标好。两条路统一在这里落 flipY。 */
    if (mode === 'image' && met.flip) flippedY = true;
    if (Math.abs(met.det) < 1e-18) {
      push(errors, 'invalid-calibration', 'controlPoints', '变换矩阵奇异');
      return result(errors, warnings, { mode: mode, method: method, matrix: null, localToSource: null, calibration: calibrationOf(false, method, null, null, pairs.length) });
    }
    if (isFiniteNum(condition) && condition > (isFiniteNum(opt.maxCondition) ? opt.maxCondition : 1e10)) {
      push(errors, 'invalid-calibration', 'controlPoints', { reason: 'ill-conditioned', condition: condition });
    }

    /* 帧模式：权威几何不许镜像（Y 翻转只能待在显示层/图像层） */
    if (mode === 'frame' && met.flip) {
      push(errors, 'orientation-flip', 'localToSource', '帧变换含镜像，会把显示层的 Y 翻转写进权威几何');
    }

    /* 单位像度：帧两侧都是米，比例必须在 1 附近；差一个数量级就是「经纬度当米」 */
    if (mode === 'frame') {
      var toSpread = spreadOf(pairs.map(function (p) { return { id: p.id, from: p.to, to: p.from, weight: p.weight }; }));
      var ratio = (spread.maxR > 0 && toSpread.maxR > 0) ? toSpread.maxR / spread.maxR : null;
      /* 米→米的比例应≈1；小于 1/100 只可能是「把度当米」（≈9e-6）或单位写成厘米。
         在 0.01 处设阈值：真正的度当米差 5 个数量级，不会被数值噪声误伤。 */
      if (ratio !== null && ratio < 0.01) {
        push(errors, 'degrees-not-meters', 'controlPoints', { reason: 'source-looks-like-degrees', toFromRatio: ratio });
      }
      var range = isDenseArray(opt.scaleRange) && opt.scaleRange.length === 2 ? opt.scaleRange : [0.9, 1.1];
      if (met.sx < range[0] || met.sx > range[1] || met.sy < range[0] || met.sy > range[1]) {
        push(errors, 'implausible-scale', 'localToSource', { reason: 'frame-scale-not-unit', sx: met.sx, sy: met.sy, expected: range });
      }
      var maxAniso = isFiniteNum(opt.maxAnisotropy) ? opt.maxAnisotropy : 1.05;
      if (met.anisotropy > maxAniso) {
        push(errors, 'implausible-scale', 'localToSource', { reason: 'frame-anisotropy', anisotropy: met.anisotropy, expected: maxAniso });
      }
    } else {
      var maxAnisoImg = isFiniteNum(opt.maxAnisotropy) ? opt.maxAnisotropy : 3;
      if (met.anisotropy > maxAnisoImg) {
        push(errors, 'implausible-scale', 'imageToSource', { reason: 'image-anisotropy', anisotropy: met.anisotropy, expected: maxAnisoImg });
      }
      if (!(met.sx > 0) || !(met.sy > 0)) {
        push(errors, 'invalid-calibration', 'imageToSource', '图像比例必须为正');
      }
      if (flippedY) {
        push(warnings, 'image-y-axis-flipped', 'imageToSource', '图像行序为 Y 向下，已记录 flipY；不得把该翻转写入权威几何');
      }
    }

    var report = residualReport(pairs, matrix);
    var maxRms = isFiniteNum(opt.maxRmsMeters) ? opt.maxRmsMeters : null;
    if (maxRms !== null && report.rms > maxRms) {
      push(errors, 'invalid-calibration', 'controlPoints', { reason: 'rms-exceeds-limit', rmsMeters: report.rms, limit: maxRms });
    }

    var extra = {
      mode: mode, method: method, target: mode === 'image' ? target : null, matrix: matrix,
      localToSource: mode === 'frame' ? matrix : null,
      imageToSource: mode === 'image' && target === 'world' ? matrix : null,
      flippedY: flippedY,
      residuals: report.rows,
      rmsMeters: report.rms,
      maxMeters: report.max,
      controlPointCount: pairs.length,
      det: met.det, scale: { x: met.sx, y: met.sy }, anisotropy: met.anisotropy,
      condition: condition,
      spread: { perpendicularRatio: spread.perpendicularRatio, eigenvalueRatio: spread.eigenvalueRatio, maxRadius: spread.maxR },
      calibration: calibrationOf(errors.length === 0, method, report.rms, report.max, pairs.length)
    };
    if (mode === 'image') {
      var frameMatrix = null;
      if (isObj(opt.frame)) {
        var inv = readFrameMatrix(opt.frame);
        if (inv.error) push(errors, inv.error.code, inv.error.at, inv.error.detail);
        else frameMatrix = inv.matrix;
      }
      if (target === 'local') {
        /* 像素 ↔ 设计局部米：矩阵本身就是 imageToLocal，用来把图摆进设计平面 */
        extra.imageToLocal = matrix;
        if (frameMatrix) extra.imageToSource = composeMatrix(frameMatrix, matrix);
      } else if (frameMatrix) {
        extra.imageToLocal = composeMatrix(invertMatrix(frameMatrix), matrix);
      } else if (!errors.length) {
        push(errors, 'invalid-frame', 'options.frame', '像素→源坐标的校准要落到设计平面，必须给设计帧；否则只能保存 imageToSource');
      }
      if (extra.imageToLocal) {
        var lm = matrixMetrics(extra.imageToLocal);
        extra.imageToLocalMetrics = { sx: lm.sx, sy: lm.sy, flip: lm.flip, anisotropy: lm.anisotropy };
      }
    }
    /* 状态必须在所有错误都落定之后再定格：先算再补错误，会把 invalid 的结果写成 calibrated，
       而这个 calibration 对象是直接被写进 basemap.calibration 的。 */
    extra.calibration = calibrationOf(errors.length === 0, method, report.rms, report.max, pairs.length);
    return result(errors, warnings, extra);
  }

  function calibrationOf(ok, method, rms, max, count) {
    return {
      status: ok ? 'calibrated' : 'invalid',
      method: method,
      controlPoints: count,
      rmsMeters: isFiniteNum(rms) ? rms : null,
      maxMeters: isFiniteNum(max) ? max : null
    };
  }

  /**
   * 用控制点**复核**一个已有矩阵（不重新拟合）。
   *
   * 为什么需要它：测绘成果常常直接给 `localToSource`（或从 CAD 抄来），此时没有拟合过程，
   * 也就没有残差。以前这种情况只会给一条 `control-points-ignored` 警告，残差没人算，
   * 「手填矩阵 + 界面上摆着控制点」看起来就像有证据 —— 评审 1 号问题正是这条。
   * 现在把控制点拿来做「给这矩阵打分」：不改进矩阵，只回答「它到底准不准」。
   *
   * @param {Array} matrix 契约 6 元矩阵
   * @param {Array} points 控制点（frame 模式：local ↔ world）
   * @param {Object} options {minPoints}
   * @returns {{ok, rmsMeters, maxMeters, rows, controlPointCount, errors, warnings}}
   */
  function verifyFrame(matrix, points, options) {
    var opt = options || {};
    var minPoints = isFiniteNum(opt.minPoints) ? opt.minPoints : 3;
    var errors = [], warnings = [];
    if (!isDenseArray(matrix) || matrix.length !== 6) {
      push(errors, 'invalid-frame', 'matrix', '复核需要一个 6 元 localToSource');
      return result(errors, warnings, { rmsMeters: null, maxMeters: null, rows: [], controlPointCount: 0 });
    }
    for (var i = 0; i < 6; i++) if (!isFiniteNum(matrix[i])) {
      push(errors, 'invalid-frame', 'matrix', '含非有限数');
      return result(errors, warnings, { rmsMeters: null, maxMeters: null, rows: [], controlPointCount: 0 });
    }
    var parsed = normalizePairs(points, 'frame', 'world');
    errors = errors.concat(parsed.errors);
    var pairs = parsed.pairs;
    if (pairs.length < minPoints) {
      push(errors, 'invalid-calibration', 'controlPoints', {
        reason: 'control-points-too-few-for-verification', required: minPoints, actual: pairs.length
      });
      return result(errors, warnings, { rmsMeters: null, maxMeters: null, rows: [], controlPointCount: pairs.length });
    }
    var report = residualReport(pairs, matrix);
    return result(errors, warnings, {
      rmsMeters: report.rms, maxMeters: report.max, rows: report.rows, controlPointCount: pairs.length
    });
  }

  /** 复核 imageToLocal：点对格式 {image:[px,py],local:[x,y],weight?}。 */
  function verifyImagePlacement(matrix, points, options) {
    var opt = options || {}, minPoints = isFiniteNum(opt.minPoints) ? opt.minPoints : 3;
    var errors = [], warnings = [];
    if (!isDenseArray(matrix) || matrix.length !== 6 || matrix.some(function (v) { return !isFiniteNum(v); })) {
      push(errors, 'invalid-calibration', 'imageToLocal', '复核需要 6 个有限矩阵值');
      return result(errors, warnings, { rmsMeters: null, maxMeters: null, rows: [], controlPointCount: 0 });
    }
    var parsed = normalizePairs(points, 'image', 'local');
    errors = errors.concat(parsed.errors);
    var pairs = parsed.pairs;
    if (pairs.length < minPoints) push(errors, 'invalid-calibration', 'imageControlPointPairs', { reason: 'control-points-too-few-for-verification', required: minPoints, actual: pairs.length });
    var dup = duplicatePair(pairs);
    if (dup) push(errors, 'invalid-calibration', 'imageControlPointPairs', { reason: 'duplicate-control-points', pair: dup.pair, side: dup.side });
    if (!errors.length && spreadOf(pairs).perpendicularRatio < 1e-3) push(errors, 'invalid-calibration', 'imageControlPointPairs', { reason: 'control-points-near-collinear' });
    var report = residualReport(pairs, matrix);
    var maxRms = isFiniteNum(opt.maxRmsMeters) ? opt.maxRmsMeters : ENGINEERING_RMS_LIMIT_M;
    if (isFiniteNum(report.rms) && report.rms > maxRms) push(errors, 'invalid-calibration', 'imageControlPointPairs', { reason: 'rms-exceeds-limit', rmsMeters: report.rms, limit: maxRms });
    return result(errors, warnings, { rmsMeters: report.rms, maxMeters: report.max, rows: report.rows, controlPointCount: pairs.length });
  }

  /* ============================================================
     5. 平面几何：环校验、面积、点内判定
     ============================================================ */

  function ringPrepared(ring) {
    /* 去掉首尾重复的闭合点与相邻重复点；不改输入 */
    var pts = [], i;
    if (!isDenseArray(ring)) return null;
    for (i = 0; i < ring.length; i++) {
      var p = toPoint(ring[i]);
      if (!p) return null;
      if (pts.length && dist(pts[pts.length - 1], p) <= 1e-9) continue;
      pts.push(p);
    }
    if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= 1e-9) pts.pop();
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
  function onSegment(a, b, p) {
    return Math.abs(orient(a, b, p)) === 0 &&
      p[0] >= Math.min(a[0], b[0]) - 1e-12 && p[0] <= Math.max(a[0], b[0]) + 1e-12 &&
      p[1] >= Math.min(a[1], b[1]) - 1e-12 && p[1] <= Math.max(a[1], b[1]) + 1e-12;
  }
  function segmentsIntersect(a, b, c, d) {
    var o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSegment(a, b, c)) return true;
    if (o2 === 0 && onSegment(a, b, d)) return true;
    if (o3 === 0 && onSegment(c, d, a)) return true;
    if (o4 === 0 && onSegment(c, d, b)) return true;
    return false;
  }

  function selfIntersects(pts) {
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var a = pts[i], b = pts[(i + 1) % n];
      for (var j = i + 1; j < n; j++) {
        if (j === i) continue;
        if (j === (i + 1) % n || i === (j + 1) % n) continue;   /* 相邻边共享端点，允许 */
        if (segmentsIntersect(a, b, pts[j], pts[(j + 1) % n])) return true;
      }
    }
    return false;
  }

  function pointInRing(p, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  function distToSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) return dist(p, a);
    var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  /* 射线法对「正好压在边界上」的点是抛硬币。道路沿园区边界走是完全正常的画法，
     所以先判「贴边」，贴边算在园内，避免把正常要素报成越界。 */
  function pointOnRing(p, pts, eps) {
    for (var i = 0; i < pts.length; i++) {
      if (distToSegment(p, pts[i], pts[(i + 1) % pts.length]) <= eps) return true;
    }
    return false;
  }

  /* ---- 园区有效面（外环减洞）与「边」的关系判定 ------------------------------
     评审 2 号问题：旧实现只对**顶点**做 pointInRing/pointOnRing 采样，于是
     「两个端点都在园内、中间从凹口穿出去」的折线被判成合法。凹园区（G1 那种 L 形）
     这种画法极常见（顺着山脊画的支路），漏判就等于把越界要素当有效场地。

     这里补三件事，任一条命中即判越界：
       ① 顶点：不在有效面上（洞内 / 园外）→ vertex-outside
       ② 边等分采样：两端都在内但中段在外 → edge-outside
       ③ 边与园区外环/洞**真穿越** → edge-crosses-boundary
     贴边仍算合法：正好压在环上的点/边（含与环共线重叠、端点落在环上）都不报，
     因为「道路沿园区边界走」是完全正常的画法。 */

  /* 真穿越：只在两条线段内部交叉时为真。共线重叠与端点接触一律不算 ——
     否则「道路端点落在园区边界上」会被误判成穿出。 */
  function crossesProperly(a, b, c, d) {
    var o1 = orient(a, b, c), o2 = orient(a, b, d);
    var o3 = orient(c, d, a), o4 = orient(c, d, b);
    if (o1 === 0 || o2 === 0 || o3 === 0 || o4 === 0) return false;
    return o1 !== o2 && o3 !== o4;
  }

  function segIntersectionPoint(a, b, c, d) {
    var rx = b[0] - a[0], ry = b[1] - a[1];
    var sx = d[0] - c[0], sy = d[1] - c[1];
    var den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-18) return null;
    var t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
    return [a[0] + t * rx, a[1] + t * ry];
  }

  /* 点是否落在园区有效面内（贴边算在内；洞内不算） */
  function pointOnSite(p, outer, holes, eps) {
    if (pointOnRing(p, outer, eps)) return true;
    if (!pointInRing(p, outer)) return false;
    for (var i = 0; i < holes.length; i++) {
      if (pointOnRing(p, holes[i], eps)) return true;   /* 贴着洞边：仍是园区边界线的合法位置 */
      if (pointInRing(p, holes[i])) return false;       /* 洞内：不是园区 */
    }
    return true;
  }

  /* 几何的所有边（面含洞；折线逐段） */
  function geometryEdges(geom) {
    var edges = [];
    function ringEdges(ring, ringIndex) {
      var n = ring.length;
      for (var i = 0; i < n; i++) {
        edges.push({ a: ring[i], b: ring[(i + 1) % n], ring: ringIndex, segment: i });
      }
    }
    if (geom.type === 'polygon') {
      ringEdges(geom.outer, 0);
      for (var h = 0; h < (geom.holes || []).length; h++) ringEdges(geom.holes[h], h + 1);
    } else {
      for (var i = 1; i < geom.vertices.length; i++) {
        edges.push({ a: geom.vertices[i - 1], b: geom.vertices[i], ring: 0, segment: i - 1 });
      }
    }
    return edges;
  }

  /**
   * 扫描一个几何与园区边界（外环 + 洞）的关系。
   * @returns {{outside:boolean, parts:Array, count:number,
   *            vertexOnSite:number, vertexTotal:number,
   *            sampleOnSite:number, sampleTotal:number}}
   *   parts 每项 {reason, at:[x,y], ring, segment, boundary?, holeIndex?}
   *   reason: 'vertex-outside' | 'edge-outside' | 'edge-crosses-boundary'
   */
  function geometryBoundaryScan(geom, outer, holes, eps, maxExtent) {
    var parts = [];
    var verts = geom.type === 'polygon' ? [geom.outer].concat(geom.holes || []) : [geom.vertices];
    var vi, k, p;
    var vertexOnSite = 0, vertexTotal = 0;
    for (vi = 0; vi < verts.length; vi++) {
      for (k = 0; k < verts[vi].length; k++) {
        p = verts[vi][k];
        vertexTotal++;
        if (pointOnSite(p, outer, holes, eps)) vertexOnSite++;
        else parts.push({ reason: 'vertex-outside', at: [p[0], p[1]], ring: vi, segment: k });
      }
    }

    /* 采样步长：园区尺度的 1/512，最多 256 段/边。
       短边不采样（1 段即可），避免几千次无意义的点内判定。 */
    var step = Math.max(maxExtent / 512, 1e-6);
    var edges = geometryEdges(geom);
    var sampleOnSite = 0, sampleTotal = 0;
    var ei, s, m;
    for (ei = 0; ei < edges.length; ei++) {
      var e = edges[ei];
      var len = dist(e.a, e.b);
      if (!(len > 0)) continue;
      var pieces = Math.max(1, Math.min(256, Math.ceil(len / step)));
      for (s = 0; s < pieces; s++) {
        m = [e.a[0] + (e.b[0] - e.a[0]) * (s + 0.5) / pieces,
             e.a[1] + (e.b[1] - e.a[1]) * (s + 0.5) / pieces];
        sampleTotal++;
        if (pointOnSite(m, outer, holes, eps)) sampleOnSite++;
        else parts.push({ reason: 'edge-outside', at: m, ring: e.ring, segment: e.segment });
      }
    }

    /* 真穿越：几何边 × 园区环（外环 + 每个洞） */
    function scanRingAgainst(ring, boundaryName, holeIndex) {
      var n = ring.length;
      for (var x = 0; x < edges.length; x++) {
        for (var y = 0; y < n; y++) {
          if (!crossesProperly(edges[x].a, edges[x].b, ring[y], ring[(y + 1) % n])) continue;
          parts.push({
            reason: 'edge-crosses-boundary',
            at: segIntersectionPoint(edges[x].a, edges[x].b, ring[y], ring[(y + 1) % n]),
            ring: edges[x].ring, segment: edges[x].segment,
            boundary: boundaryName, holeIndex: holeIndex
          });
        }
      }
    }
    scanRingAgainst(outer, 'outer', null);
    for (var h = 0; h < holes.length; h++) scanRingAgainst(holes[h], 'hole', h);

    return {
      outside: parts.length > 0,
      count: parts.length,
      parts: parts,
      vertexOnSite: vertexOnSite, vertexTotal: vertexTotal,
      sampleOnSite: sampleOnSite, sampleTotal: sampleTotal
    };
  }

  function bbox(pts) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i][0] < minX) minX = pts[i][0];
      if (pts[i][0] > maxX) maxX = pts[i][0];
      if (pts[i][1] < minY) minY = pts[i][1];
      if (pts[i][1] > maxY) maxY = pts[i][1];
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, width: maxX - minX, height: maxY - minY };
  }

  /** 面多边形（{outer,holes} 或裸外环）的净面积；无效输入返回 null，不返回 0 冒充。 */
  function areaM2(polygon) {
    var outerRaw = Array.isArray(polygon) ? polygon : (isObj(polygon) ? polygon.outer : null);
    var outer = ringPrepared(outerRaw);
    if (!outer || outer.length < 3) return null;
    var area = Math.abs(signedArea(outer));
    var holes = isObj(polygon) && isDenseArray(polygon.holes) ? polygon.holes : [];
    for (var i = 0; i < holes.length; i++) {
      var h = ringPrepared(holes[i]);
      if (!h || h.length < 3) return null;
      area -= Math.abs(signedArea(h));
    }
    return area;
  }

  function polylineLength(pts) {
    var s = 0;
    for (var i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
    return s;
  }

  /**
   * 单环校验（内部用；也是 validateSite 的复用点）。
   * @returns {ok, points, area, errors, warnings, normalizedOrientation}
   */
  function validateRing(ring, options) {
    var opt = options || {};
    var at = opt.at || 'ring';
    var errors = [], warnings = [];
    if (!isDenseArray(ring)) { push(errors, 'invalid-ring', at, '必须是数组'); return result(errors, warnings, { points: null, area: null }); }
    var pts = ringPrepared(ring);
    if (!pts) { push(errors, 'invalid-ring', at, '含非有限坐标或非 [x,y] 点'); return result(errors, warnings, { points: null, area: null }); }
    if (pts.length < 3) { push(errors, 'invalid-ring', at, { reason: 'too-few-points', points: pts.length }); return result(errors, warnings, { points: null, area: null }); }
    var area = Math.abs(signedArea(pts));
    /* 先判自交再判面积：8 字交叉环的有符号面积可能正好抵消成 0，
       若先判面积就会把「自交」误报成「退化」，用户照着改也改不对。 */
    if (selfIntersects(pts)) { push(errors, 'invalid-ring', at, '自交或重边'); return result(errors, warnings, { points: null, area: area }); }
    var minArea = isFiniteNum(opt.minAreaM2) ? opt.minAreaM2 : 1e-6;
    if (!(area > minArea)) { push(errors, 'invalid-ring', at, { reason: 'degenerate-area', areaM2: area }); return result(errors, warnings, { points: pts, area: area }); }
    var ccw = signedArea(pts) > 0;
    var wantCcw = opt.orientation === 'cw' ? false : true;
    var normalizedOrientation = false;
    if (ccw !== wantCcw) { pts = pts.slice().reverse(); normalizedOrientation = true; }
    return result(errors, warnings, { points: pts, area: area, normalizedOrientation: normalizedOrientation });
  }

  /* ============================================================
     6. 场地要素（园区 / 道路 / 水体 / 建筑 / 禁布区）
     ============================================================ */

  function featureGeometry(raw, at, errors, warnings) {
    var g = raw;
    /* 允许两种写法：{type:'polygon',outer,holes} 与 {type:'polygon',polygon:{outer,holes}} */
    if (isObj(g) && isObj(g.polygon) && g.type === undefined) g = { type: 'polygon', outer: g.polygon.outer, holes: g.polygon.holes };
    if (!isObj(g)) { push(errors, 'invalid-geometry-type', at, 'geometry 必须是对象且显式标明 type'); return null; }
    if (g.type === 'polygon') {
      var ring = validateRing(g.outer, { at: at + '.outer', orientation: 'ccw', minAreaM2: 1e-6 });
      if (!ring.ok) { errors.push.apply(errors, ring.errors); return null; }
      var holes = [];
      var holesIn = isDenseArray(g.holes) ? g.holes : [];
      if (g.holes !== undefined && !isDenseArray(g.holes)) push(errors, 'invalid-ring', at + '.holes', '必须是数组');
      for (var i = 0; i < holesIn.length; i++) {
        var hole = validateRing(holesIn[i], { at: at + '.holes[' + i + ']', orientation: 'cw', minAreaM2: 1e-6 });
        if (!hole.ok) { errors.push.apply(errors, hole.errors); continue; }
        holes.push(hole.points);
      }
      return { type: 'polygon', outer: ring.points, holes: holes };
    }
    if (g.type === 'polyline') {
      var verts = ringPrepared(g.vertices);
      if (!verts) { push(errors, 'invalid-polyline', at + '.vertices', '含非有限坐标或非 [x,y] 点'); return null; }
      if (verts.length < 2) { push(errors, 'invalid-polyline', at + '.vertices', { reason: 'too-few-points', points: verts.length }); return null; }
      if (verts.length > 1 && dist(verts[0], verts[verts.length - 1]) <= 1e-9) {
        push(warnings, 'closed-polyline', at + '.vertices', '折线首尾重合，按闭合折线保留（不作为面）');
      }
      return { type: 'polyline', vertices: verts };
    }
    push(errors, 'invalid-geometry-type', at, 'type 只接受 polygon | polyline，实际 ' + String(g.type));
    return null;
  }

  function validateSite(site, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    if (!isObj(site)) { push(errors, 'invalid-site', 'site', '必须是对象'); return result(errors, warnings, { site: null, metrics: null }); }
    var boundary = isObj(site.boundary) ? site.boundary : null;
    if (!boundary) { push(errors, 'invalid-site', 'site.boundary'); return result(errors, warnings, { site: null, metrics: null }); }

    var outerRing = validateRing(boundary.outer, { at: 'site.boundary.outer', orientation: 'ccw', minAreaM2: 1 });
    errors.push.apply(errors, outerRing.errors);
    var outer = outerRing.points;
    if (!outer) return result(errors, warnings, { site: null, metrics: null });

    var bb = bbox(outer);
    var maxExtent = Math.max(bb.width, bb.height);
    if (maxExtent > (isFiniteNum(opt.maxExtentM) ? opt.maxExtentM : MAX_SITE_EXTENT_M)) {
      push(errors, 'invalid-extent', 'site.boundary.outer', { reason: 'too-large', extentM: maxExtent, limitM: MAX_SITE_EXTENT_M });
    }
    if (maxExtent < (isFiniteNum(opt.minExtentM) ? opt.minExtentM : MIN_SITE_EXTENT_M)) {
      push(errors, 'invalid-extent', 'site.boundary.outer', { reason: 'too-small', extentM: maxExtent, limitM: MIN_SITE_EXTENT_M });
    }

    var holes = [];
    var holesIn = isDenseArray(boundary.holes) ? boundary.holes : [];
    if (boundary.holes !== undefined && !isDenseArray(boundary.holes)) push(errors, 'invalid-ring', 'site.boundary.holes', '必须是数组');
    for (var i = 0; i < holesIn.length; i++) {
      var at = 'site.boundary.holes[' + i + ']';
      var h = validateRing(holesIn[i], { at: at, orientation: 'cw', minAreaM2: 0.01 });
      if (!h.ok) { errors.push.apply(errors, h.errors); continue; }
      var outside = h.points.some(function (p) { return !pointInRing(p, outer); });
      if (outside) { push(errors, 'invalid-ring', at, '洞越出园区外环'); continue; }
      for (var k = 0; k < holes.length; k++) {
        if (ringsIntersect(h.points, holes[k])) { push(errors, 'invalid-ring', at, '洞与洞相交或相切'); break; }
      }
      holes.push(h.points);
    }

    var boundaryArea = Math.abs(signedArea(outer));
    var holesArea = 0;
    for (i = 0; i < holes.length; i++) holesArea += Math.abs(signedArea(holes[i]));
    var effectiveArea = boundaryArea - holesArea;

    /* ---- 场地要素 ---- */
    var featuresIn = isDenseArray(site.features) ? site.features : [];
    if (site.features !== undefined && !isDenseArray(site.features)) push(errors, 'invalid-site', 'site.features', '必须是数组');
    var features = [], seen = Object.create(null);
    var excludedArea = 0, undeclaredArea = 0;
    var featureMetrics = [], outsideIds = [], partialIds = [], legacyIds = [];
    var excludingCount = 0;
    /* [阶段 2 接入前兼容检查] 旧工程载入模式：只放宽**本次新增**的严格判据
       （geometry-outside-site），旧规则本来就有的 outside-site 该拒还拒。
       放宽 ≠ 放行：几何原样保留不裁剪，只是不许再进工程模式（normalizeSource 里压 false）。 */
    var legacyMode = opt.onInvalidGeometry === 'downgrade' || opt.legacyTolerant === true;

    for (i = 0; i < featuresIn.length; i++) {
      var raw = featuresIn[i], fat = 'site.features[' + i + ']';
      if (!isObj(raw)) { push(errors, 'invalid-site-feature', fat, '必须是对象'); continue; }
      if (!isId(raw.id)) { push(errors, 'invalid-id', fat + '.id'); continue; }
      if (seen[raw.id]) { push(errors, 'duplicate-id', fat + '.id', raw.id); continue; }
      seen[raw.id] = true;
      if (FEATURE_KINDS.indexOf(raw.kind) < 0) { push(errors, 'invalid-feature-kind', fat + '.kind', String(raw.kind) + ' 不在 ' + FEATURE_KINDS.join('|')); continue; }
      if (raw.kind === 'other' && !isId(raw.kindLabel)) { push(errors, 'invalid-feature-kind', fat + '.kindLabel', "kind='other' 必须给 kindLabel"); continue; }
      if (!isBool(raw.locked)) push(errors, 'invalid-lock', fat + '.locked', '必须是布尔');
      var srcIn = isObj(raw.source) ? raw.source : null;
      if (!srcIn || FEATURE_SOURCE_KINDS.indexOf(srcIn.kind) < 0) {
        push(errors, 'invalid-source', fat + '.source', 'source.kind 必须是 ' + FEATURE_SOURCE_KINDS.join('|'));
      }
      var excl = raw.excludeFromIrrigation;
      if (excl !== undefined && excl !== null && !isBool(excl)) push(errors, 'invalid-feature-flag', fat + '.excludeFromIrrigation', '必须是布尔或 null');

      var geom = featureGeometry(raw.geometry, fat + '.geometry', errors, warnings);
      if (!geom) continue;

      var geomMetric = { id: raw.id, kind: raw.kind, areaM2: null, lengthM: null, insideSite: true };
      if (geom.type === 'polygon') geomMetric.areaM2 = areaM2({ outer: geom.outer, holes: geom.holes });
      else geomMetric.lengthM = polylineLength(geom.vertices);

      /* [评审 2 号] 越界判定 = 顶点 + 边采样 + 真穿越（见 geometryBoundaryScan）。
         只查顶点会把「两端在内、中段从凹口穿出」的折线放过去。 */
      var edgeEps = 1e-6 * Math.max(1, maxExtent);
      var scan = geometryBoundaryScan(geom, outer, holes, edgeEps, maxExtent);
      var fullyOutside = scan.vertexOnSite === 0 && scan.sampleOnSite === 0;
      if (fullyOutside) {
        geomMetric.insideSite = false;
        outsideIds.push(raw.id);
        push(errors, 'outside-site', fat + '.geometry', { featureId: raw.id, reason: 'feature-fully-outside-site' });
      } else if (scan.outside) {
        geomMetric.insideSite = false;
        partialIds.push(raw.id);
        /* 越界是**错误**，不是「提醒一下照样算面积」：把越界要素的面积算进排除面积，
           等于用一份几何上不成立的场地出工程数字。detail 给结构化定位，
           界面可以据此把越界那一段画红，而不是只丢一句「部分越界」。 */
        var byReason = { 'vertex-outside': 0, 'edge-outside': 0, 'edge-crosses-boundary': 0 };
        var crossingParts = [], sampleParts = [];
        for (var pi = 0; pi < scan.parts.length; pi++) {
          var pr = scan.parts[pi];
          byReason[pr.reason] = (byReason[pr.reason] || 0) + 1;
          /* 真穿越点最能说明问题（「哪个segment越过了哪条边界、交在哪」），单独放一组；
             采样命中的点可能成百上千，只留前几条做定位示意，不整包回传。 */
          if (pr.reason === 'edge-crosses-boundary') {
            if (crossingParts.length < 6) crossingParts.push(pr);
          } else if (sampleParts.length < 6) sampleParts.push(pr);
        }
        var outsideDetail = {
          featureId: raw.id,
          reason: scan.parts[0].reason,
          count: scan.count,
          byReason: byReason,
          crossings: crossingParts,
          samples: sampleParts
        };
        if (legacyMode) {
          /* **同一条 detail 原样带过去**，界面照样能把越界段画红；
             唯一区别是它不再阻断载入。原始几何未裁剪、未改写，保存时可逐位还原。 */
          legacyIds.push(raw.id);
          outsideDetail.note = '旧工程按原样载入：几何未裁剪，但该工程不得进入工程模式，需人工修边界后重新校验';
          push(warnings, 'geometry-outside-site-downgraded', fat + '.geometry', outsideDetail);
        } else {
          push(errors, 'geometry-outside-site', fat + '.geometry', outsideDetail);
        }
      }

      if (excl === true) {
        excludingCount++;
        if (geomMetric.areaM2 !== null) excludedArea += geomMetric.areaM2;
      } else if (excl === null || excl === undefined) {
        push(warnings, 'missing-exclude-flag', fat + '.excludeFromIrrigation', '未声明是否计入排除面积，不能由颜色推断');
        if (geomMetric.areaM2 !== null) undeclaredArea += geomMetric.areaM2;
      }

      featureMetrics.push(geomMetric);
      features.push({
        id: raw.id, kind: raw.kind,
        kindLabel: raw.kind === 'other' ? raw.kindLabel : null,
        geometry: geom,
        source: { kind: srcIn ? srcIn.kind : null, ref: srcIn && isId(srcIn.ref) ? srcIn.ref : null },
        locked: isBool(raw.locked) ? raw.locked : false,
        excludeFromIrrigation: isBool(excl) ? excl : null
      });
    }

    if (excludingCount > 1) {
      push(warnings, 'exclusion-overlap-unresolved', 'site.features', '多个排除要素面积直接相加可能重复计算重叠部分；并集面积需由几何模块求解');
    }

    var siteOut = {
      boundary: { outer: outer, holes: holes },
      features: features
    };
    var metrics = {
      boundaryAreaM2: boundaryArea,
      holesAreaM2: holesArea,
      effectiveAreaM2: effectiveArea,
      mu: effectiveArea / 666.67,
      excludedAreaM2: excludedArea,
      undeclaredExclusionAreaM2: undeclaredArea,
      exclusionOverlapResolved: false,
      featureAreasM2: featureMetrics,
      outsideFeatureIds: outsideIds,
      partialFeatureIds: partialIds,
      /* 旧工程载入模式下被降级的要素（几何越界但保留原样）；空数组=没有降级发生 */
      legacyDowngradedFeatureIds: legacyIds,
      legacyGeometryTolerant: legacyMode,
      extentM: { width: bb.width, height: bb.height, max: maxExtent }
    };
    return result(errors, warnings, { site: siteOut, metrics: metrics });
  }

  function ringsIntersect(a, b) {
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
      }
    }
    return false;
  }

  /* ============================================================
     7. A 的总入口
     ============================================================ */

  /**
   * 归一化底图/坐标/场地片段。
   * @param {Object} input {frame, basemap, site, controlPoints}
   * @param {Object} options {maxRmsMeters, scaleRange, maxAnisotropy, ...}
   */
  function normalizeSource(input, options) {
    var opt = options || {};
    var errors = [], warnings = [];
    var src = isObj(input) ? input : {};

    /* ---- frame ---- */
    var frameIn = isObj(src.frame) ? src.frame : null;
    if (!frameIn) {
      push(errors, 'invalid-frame', 'frame', '缺少坐标框架');
      return result(errors, warnings, { frame: null, basemap: null, site: null, metrics: null });
    }
    if (!isId(frameIn.id)) push(errors, 'invalid-frame', 'frame.id', '必须有稳定字符串 ID');
    if (frameIn.units !== undefined && frameIn.units !== 'm') {
      push(errors, 'invalid-frame', 'frame.units', "单位必须是 'm'（设计几何统一为米）");
    }

    var crsRes = parseCrs(frameIn.sourceCrs);
    errors.push.apply(errors, crsRes.errors);
    warnings.push.apply(warnings, crsRes.warnings);
    var crs = crsRes.crs;

    if (crs && !crs.planar) {
      push(errors, 'degrees-not-meters', 'frame.sourceCrs', '地理坐标系（度）不能当米用；请给投影后的米制坐标或先做投影');
    }

    var wantEngineering = frameIn.engineeringEligible;
    if (!isBool(wantEngineering)) push(errors, 'invalid-frame', 'frame.engineeringEligible', '必须是布尔');
    var minPointsForEvidence = isFiniteNum(opt.minPoints) ? opt.minPoints : 3;

    /* ---- 轴序声明（评审 3 号）：测绘文件是 (北,东)，本契约是 (东,北) ----
       不猜，只认显式声明：
         · 声明 'NE' ⇒ 本函数把控制点与显式矩阵都换序后再用（输出恒为 (东,北)）；
         · 声明 'EN' ⇒ 原样使用；
         · 未声明且坐标系官方轴序是 (北,东)（EPSG:4491..4554 整系列）⇒ 按 (东,北) 读，
           但必须留一条警告，否则「照抄两列数字」的人永远不知道自己错在哪。 */
    var axisDeclRaw = src.surveyAxisOrder !== undefined && src.surveyAxisOrder !== null
      ? src.surveyAxisOrder : frameIn.surveyAxisOrder;
    var axisDeclared = null;
    if (axisDeclRaw !== undefined && axisDeclRaw !== null && axisDeclRaw !== '') {
      axisDeclared = normalizeAxisToken(axisDeclRaw);
      if (!axisDeclared) {
        push(errors, 'invalid-axis-order', 'frame.surveyAxisOrder', '必须是 "EN"（东,北）或 "NE"（北,东）');
      }
    }
    var convertAxis = axisDeclared === 'NE';
    if (convertAxis) {
      push(warnings, 'axis-order-converted', 'frame.surveyAxisOrder', {
        from: 'NE', to: 'EN',
        note: '控制点与 localToSource 已按测绘（北,东）读入并换序为（东,北）；输出矩阵恒为（东,北）'
      });
    } else if (axisDeclared === null && crs && crs.authorityAxisOrder === 'NE') {
      push(warnings, 'axis-order-undeclared', 'frame.surveyAxisOrder', {
        crs: crs.id, authorityAxisOrder: 'NE', contractAxisOrder: 'EN',
        note: '该坐标系官方轴序是（北,东），本契约用（东,北）。若数据来自按官方轴序导出的测绘文件，' +
          '请先 fromSurveyPoint(点,"NE") / transposeSourceAxis(矩阵) 换序，或声明 surveyAxisOrder:"NE"'
      });
    }
    var cpsIn = (isDenseArray(src.controlPoints) && src.controlPoints.length) ? src.controlPoints : null;
    var cps = cpsIn;
    if (cpsIn && convertAxis) {
      cps = [];
      for (var ci = 0; ci < cpsIn.length; ci++) cps.push(convertSurveyControlPoint(cpsIn[ci]));
    }

    /* ---- 矩阵：显式给 > 控制点算 ---- */
    var matrix = null, calibration = null, calibRes = null, verification = null;
    var matrixIn = frameIn.localToSource;
    if (convertAxis && isDenseArray(matrixIn) && matrixIn.length === 6) {
      var transposed = transposeSourceAxis(matrixIn);
      if (transposed) matrixIn = transposed;
    }
    if (isDenseArray(matrixIn) && matrixIn.length === 6) {
      var read = readFrameMatrix({ localToSource: matrixIn });
      if (read.error) push(errors, read.error.code, read.error.at, read.error.detail);
      else {
        var mm = matrixMetrics(read.matrix);
        if (mm.flip) push(errors, 'orientation-flip', 'frame.localToSource', '矩阵含镜像：显示层 Y 翻转不得写入权威几何');
        if (crs && crs.units === 'm') {
          var range = isDenseArray(opt.scaleRange) && opt.scaleRange.length === 2 ? opt.scaleRange : [0.9, 1.1];
          if (mm.sx < range[0] || mm.sx > range[1] || mm.sy < range[0] || mm.sy > range[1]) {
            push(errors, 'implausible-scale', 'frame.localToSource', { reason: 'frame-scale-not-unit', sx: mm.sx, sy: mm.sy, expected: range });
          }
          var maxAniso = isFiniteNum(opt.maxAnisotropy) ? opt.maxAnisotropy : 1.05;
          if (mm.anisotropy > maxAniso) {
            push(errors, 'implausible-scale', 'frame.localToSource', { reason: 'frame-anisotropy', anisotropy: mm.anisotropy });
          }
        }
        matrix = read.matrix;
        /* 显式矩阵 + 控制点：**不重新拟合，但一定复核**。
           以前这里只留一句「控制点未参与计算」，残差没人算；现在拿控制点给这个矩阵打分。 */
        if (cps && cps.length) {
          verification = verifyFrame(read.matrix, cps, { minPoints: minPointsForEvidence });
          if (verification.ok) {
            push(warnings, 'control-points-verified', 'controlPoints', {
              rmsMeters: verification.rmsMeters,
              maxMeters: verification.maxMeters,
              controlPoints: verification.controlPointCount,
              note: '已给出 localToSource，控制点未参与拟合，仅用于复核该矩阵的残差'
            });
          } else {
            push(warnings, 'control-points-ignored', 'controlPoints',
              '已给出 localToSource，控制点不足以复核残差（需要 ≥' + minPointsForEvidence + ' 个有效点）');
            verification = null;
          }
        }
      }
    } else if (cps && cps.length) {
      calibRes = calibrate(cps, {
        mode: 'frame',
        method: opt.method,
        minPoints: opt.minPoints,
        scaleRange: opt.scaleRange,
        maxAnisotropy: opt.maxAnisotropy,
        maxRmsMeters: opt.maxRmsMeters
      });
      errors.push.apply(errors, calibRes.errors);
      warnings.push.apply(warnings, calibRes.warnings);
      matrix = calibRes.matrix;
      calibration = calibRes.calibration;
    } else {
      push(errors, 'invalid-calibration', 'frame.localToSource', '缺少 localToSource，且没有可用于校准的控制点');
    }

    /* ---- basemap ---- */
    var basemapIn = isObj(src.basemap) ? src.basemap : null;
    var basemapOut = null;
    if (!basemapIn) {
      push(errors, 'invalid-basemap', 'basemap', '缺少底图段（无底图也要写 kind:none）');
    } else if (BASEMAP_KINDS.indexOf(basemapIn.kind) < 0) {
      push(errors, 'invalid-basemap', 'basemap.kind', '必须是 ' + BASEMAP_KINDS.join('|'));
    } else {
      var bmErrorsBefore = errors.length;
      var sourceId = basemapIn.sourceId;
      if (basemapIn.kind !== 'none' && !isId(sourceId)) {
        push(errors, 'invalid-basemap', 'basemap.sourceId', '非 none 底图必须引用资产 ID（不把大图塞进设计 JSON）');
      }
      var bmCrs = null;
      if (basemapIn.crs !== undefined && basemapIn.crs !== null) {
        var bcrs = parseCrs(basemapIn.crs);
        errors.push.apply(errors, bcrs.errors);
        warnings.push.apply(warnings, bcrs.warnings);
        bmCrs = bcrs.crs;
        if (bmCrs && !bmCrs.planar && basemapIn.kind === 'georeferenced-raster') {
          push(errors, 'degrees-not-meters', 'basemap.crs', '带坐标正射影像必须给出投影后的米制坐标系');
        }
      } else if (basemapIn.kind === 'georeferenced-raster' || basemapIn.kind === 'calibrated-image') {
        push(warnings, 'basemap-crs-missing', 'basemap.crs', '未声明底图 CRS，只按校准结果定位');
      }
      var calIn = isObj(basemapIn.calibration) ? basemapIn.calibration : null;
      if (!calIn) {
        push(errors, 'invalid-calibration', 'basemap.calibration', '缺少校准段（未校准时写 status:not-calibrated）');
        calIn = {};
      }
      var calStatus = calIn.status === undefined ? 'not-calibrated' : calIn.status;
      var evidenceSchema = calIn.evidenceSchema || null;
      if (evidenceSchema && evidenceSchema !== 'runye-basemap-calibration/v2') push(errors, 'invalid-calibration', 'basemap.calibration.evidenceSchema', '不支持的校准证据格式');
      if (CALIBRATION_STATUSES.indexOf(calStatus) < 0) {
        push(errors, 'invalid-calibration', 'basemap.calibration.status', '必须是 ' + CALIBRATION_STATUSES.join('|'));
      }
      var rms = calIn.rmsMeters, mx = calIn.maxMeters;
      if (calIn.rmsMeters !== undefined && calIn.rmsMeters !== null && (!isFiniteNum(rms) || rms < 0)) {
        push(errors, 'invalid-calibration', 'basemap.calibration.rmsMeters', '必须是非负有限数');
        rms = null;
      }
      if (calIn.maxMeters !== undefined && calIn.maxMeters !== null && (!isFiniteNum(mx) || mx < 0)) {
        push(errors, 'invalid-calibration', 'basemap.calibration.maxMeters', '必须是非负有限数');
        mx = null;
      }
      if (evidenceSchema === 'runye-basemap-calibration/v2' &&
          (typeof calIn.frameRmsMeters !== 'number' || !isFiniteNum(calIn.frameRmsMeters) || calIn.frameRmsMeters < 0 || calIn.frameRmsMeters > ENGINEERING_RMS_LIMIT_M))
        push(errors, 'invalid-calibration', 'basemap.calibration.frameRmsMeters', 'v2 格式必须提供 0~0.5 m 的帧复核 RMS');
      if (calStatus === 'calibrated' && (!isFiniteNum(rms))) {
        push(errors, 'invalid-calibration', 'basemap.calibration.rmsMeters', 'status=calibrated 必须给 rmsMeters');
      }
      var imageToLocal = null, imageControlPointPairs = null;
      if (isDenseArray(calIn.imageToLocal) && calIn.imageToLocal.length === 6) {
        var readImg = readFrameMatrix({ localToSource: calIn.imageToLocal });
        if (readImg.error) push(errors, 'invalid-calibration', 'basemap.calibration.imageToLocal', readImg.error.detail);
        else imageToLocal = readImg.matrix;
      }
      if (calIn.imageControlPointPairs !== undefined && calIn.imageControlPointPairs !== null) {
        imageControlPointPairs = canonicalImageControlPairs(calIn.imageControlPointPairs);
        if (!imageControlPointPairs || imageControlPointPairs.length !== calIn.imageControlPointPairs.length)
          push(errors, 'invalid-calibration', 'basemap.calibration.imageControlPointPairs', '图像控制点格式非法');
        else if (calStatus === 'calibrated' && imageToLocal) {
          var imageProof = verifyImagePlacement(imageToLocal, imageControlPointPairs, { minPoints: minPointsForEvidence, maxRmsMeters: ENGINEERING_RMS_LIMIT_M });
          if (!imageProof.ok) errors.push.apply(errors, imageProof.errors);
          else if (Math.abs(imageProof.rmsMeters - rms) > IMAGE_RMS_TOLERANCE_M)
            push(errors, 'invalid-calibration', 'basemap.calibration.rmsMeters', { reason: 'image-rms-mismatch', claimed: rms, verified: imageProof.rmsMeters, toleranceM: IMAGE_RMS_TOLERANCE_M });
        }
      }
      if (evidenceSchema === 'runye-basemap-calibration/v2' && calStatus === 'calibrated') {
        if (!imageToLocal || !imageControlPointPairs || imageControlPointPairs.length < minPointsForEvidence)
          push(errors, 'invalid-calibration', 'basemap.calibration', 'v2 图像校准必须有 imageToLocal 和至少 3 对 imageControlPointPairs');
        var framePairsForProof = canonicalControlPairs(cps) || (isDenseArray(calIn.controlPointPairs) ? calIn.controlPointPairs : null);
        var frameProof = matrix && framePairsForProof ? verifyFrame(matrix, framePairsForProof, { minPoints: minPointsForEvidence }) : null;
        if (!frameProof || !frameProof.ok)
          push(errors, 'invalid-calibration', 'basemap.calibration.controlPointPairs', 'v2 校准必须有可复核的帧控制点');
        else if (Math.abs(frameProof.rmsMeters - calIn.frameRmsMeters) > IMAGE_RMS_TOLERANCE_M)
          push(errors, 'invalid-calibration', 'basemap.calibration.frameRmsMeters', { reason: 'frame-rms-mismatch', claimed: calIn.frameRmsMeters, verified: frameProof.rmsMeters, toleranceM: IMAGE_RMS_TOLERANCE_M });
      }
      basemapOut = {
        kind: basemapIn.kind,
        sourceId: isId(sourceId) ? sourceId : null,
        crs: bmCrs ? bmCrs.id : null,
        calibration: {
          status: calStatus,
          method: isId(calIn.method) ? calIn.method : null,
          controlPoints: isFiniteNum(calIn.controlPoints) ? calIn.controlPoints : null,
          /* 拟合/复核用过的真实点对，随计划导出供接收端 verifyFrame 独立复核；
             二次归一化（如 importState 的 JSON 往返）没有新点对时原样透传。 */
          controlPointPairs: canonicalControlPairs(cps) ||
            (isDenseArray(calIn.controlPointPairs) ? plain(calIn.controlPointPairs) : null),
          rmsMeters: isFiniteNum(rms) ? rms : null,
          maxMeters: isFiniteNum(mx) ? mx : null,
          imageToLocal: imageToLocal
        }
      };
      if (evidenceSchema === 'runye-basemap-calibration/v2') {
        basemapOut.calibration.evidenceSchema = evidenceSchema;
        basemapOut.calibration.frameRmsMeters = calIn.frameRmsMeters;
        basemapOut.calibration.imageControlPointPairs = imageControlPointPairs;
      }
      if (basemapIn.kind === 'calibrated-image' && calStatus !== 'calibrated') {
        push(warnings, 'basemap-not-calibrated', 'basemap.calibration', '未校准底图只能做示意，不得据此计算工程面积');
      }
      if (basemapIn.kind !== 'none' && calStatus === 'calibrated' && !imageToLocal) {
        push(warnings, 'image-placement-missing', 'basemap.calibration.imageToLocal', '缺定位矩阵，刷新后底图摆不回原位（工程坐标不受影响）');
      }
      if (basemapIn.kind === 'none' && (calStatus === 'calibrated' || imageToLocal)) {
        push(warnings, 'basemap-none-with-calibration', 'basemap', 'kind=none 但带有校准数据，校准将被忽略');
      }
      if (errors.length === bmErrorsBefore) { /* 结构 OK */ }
    }

    /* ---- engineeringEligible 只认证据，不静默升降 ---- */
    var engineeringEligible = wantEngineering === true;
    var engineeringEvidence = null;
    /* 残差证据解析：按「帧拟合 > 帧复核 > 底图校准」取第一条拿得出 rmsMeters 的。 */
    function resolveResidualEvidence() {
      if (calibration && calibration.status === 'calibrated' && isFiniteNum(calibration.rmsMeters)) {
        return {
          source: 'frame-fit', rmsMeters: calibration.rmsMeters, maxMeters: calibration.maxMeters,
          controlPoints: calibration.controlPoints, method: calibration.method
        };
      }
      if (verification && verification.ok === true && isFiniteNum(verification.rmsMeters)) {
        return {
          source: 'frame-verified', rmsMeters: verification.rmsMeters, maxMeters: verification.maxMeters,
          controlPoints: verification.controlPointCount, method: 'verify-existing-matrix'
        };
      }
      if (basemapOut && basemapOut.kind !== 'none' && basemapOut.calibration &&
          basemapOut.calibration.status === 'calibrated' && isFiniteNum(basemapOut.calibration.rmsMeters)) {
        return {
          source: 'basemap-calibration', rmsMeters: basemapOut.calibration.rmsMeters,
          maxMeters: basemapOut.calibration.maxMeters, controlPoints: basemapOut.calibration.controlPoints,
          method: basemapOut.calibration.method
        };
      }
      return null;
    }
    if (engineeringEligible) {
      if (!crs || !crs.planar || crs.units !== 'm') {
        push(errors, 'unknown-crs', 'frame.sourceCrs', '工程模式必须有可验证的米制投影坐标系');
      } else if (crs.testOnly) {
        push(errors, 'unknown-crs', 'frame.sourceCrs', 'LOCAL_TEST_METERS 不得声明为工程可用');
      }
      if (basemapOut && basemapOut.kind !== 'none' && basemapOut.calibration.status !== 'calibrated') {
        push(errors, 'invalid-calibration', 'basemap.calibration', '底图未校准却声明工程可用');
      }
      var rmsLimit = isFiniteNum(opt.engineeringRmsLimitM) ? opt.engineeringRmsLimitM
        : (isFiniteNum(opt.maxRmsMeters) ? opt.maxRmsMeters : ENGINEERING_RMS_LIMIT_M);
      var rmsValue = basemapOut && basemapOut.calibration.status === 'calibrated' ? basemapOut.calibration.rmsMeters : null;
      if (isFiniteNum(rmsValue) && rmsValue > rmsLimit) {
        push(errors, 'invalid-calibration', 'basemap.calibration.rmsMeters', { reason: 'rms-exceeds-engineering-limit', rmsMeters: rmsValue, limit: rmsLimit });
      }
      /* [评审 1 号] 「工程可用」必须拿得出**可验证的残差证据**，否则硬拒（以前只警告，等于照样放行）。
         可接受的证据（按优先级）：
           ① frame-fit        控制点真的参与了拟合，且本函数拿到了 rmsMeters；
           ② frame-verified   显式矩阵被控制点复核过（不拟合，只打分）；
           ③ basemap-calibration 底图已校准且 rmsMeters 有限。
         「EPSG:4525 + 手填 localToSource + 无控制点 + 无底图校准」一条都不满足 ⇒ 不得进入工程模式。 */
      engineeringEvidence = resolveResidualEvidence();
      if (!engineeringEvidence) {
        push(errors, 'engineering-without-evidence', 'frame.engineeringEligible', {
          reason: 'no-verifiable-residual',
          limitM: rmsLimit,
          gotControlPoints: cps ? cps.length : 0,
          gotBasemapCalibration: !!(basemapOut && basemapOut.kind !== 'none' && basemapOut.calibration.status === 'calibrated'),
          hint: '给 ≥' + minPointsForEvidence + ' 个控制点让本模块算残差，或让控制点复核显式矩阵（verifyFrame），' +
            '或提供已校准底图；仅手填 localToSource 不足以声明工程可用'
        });
      } else if (engineeringEvidence.source !== 'basemap-calibration' &&
                 engineeringEvidence.rmsMeters > rmsLimit) {
        /* 底图那条在上面已经按 invalid-calibration/basemap 报过，这里只处理帧级证据。 */
        push(errors, 'invalid-calibration', 'frame.engineeringEligible', {
          reason: 'rms-exceeds-engineering-limit',
          source: engineeringEvidence.source,
          rmsMeters: engineeringEvidence.rmsMeters,
          limit: rmsLimit
        });
      }
    }

    /* ---- site ---- */
    var siteRes = validateSite(src.site, opt);
    errors.push.apply(errors, siteRes.errors);
    warnings.push.apply(warnings, siteRes.warnings);

    /* [阶段 2 接入前兼容检查] 旧工程载入模式放下了新增的严格判据，但**不能因此变成工程可用**：
       几何本来就不可信，只是允许打开看/改。这里把工程声明压下去并出声，
       避免「能打开」被误读成「能出工程数字」。 */
    var legacyDowngraded = siteRes.metrics && isDenseArray(siteRes.metrics.legacyDowngradedFeatureIds)
      ? siteRes.metrics.legacyDowngradedFeatureIds : [];
    if (legacyDowngraded.length > 0) {
      if (wantEngineering === true) {
        engineeringEligible = false;
        push(warnings, 'engineering-disabled-legacy-geometry', 'frame.engineeringEligible', {
          reason: 'legacy-geometry-outside-site',
          featureIds: legacyDowngraded.slice(),
          note: '旧工程按原样载入，但存在越界要素未修，禁止进入工程模式'
        });
      }
    }

    var frameOut = matrix ? {
      id: frameIn.id,
      units: 'm',
      sourceCrs: crs ? crs.id : String(frameIn.sourceCrs),
      localToSource: matrix,
      engineeringEligible: engineeringEligible && errors.length === 0
    } : null;

    if (wantEngineering === true && engineeringEligible && errors.length) {
      push(warnings, 'engineering-claim-downgraded', 'frame.engineeringEligible', '存在错误项，engineeringEligible 输出为 false（错误修好前不得进入工程模式）');
    }

    var metrics = {
      crs: crs ? {
        id: crs.id, label: crs.label || null, datum: crs.datum, projection: crs.projection, units: crs.units,
        planar: crs.planar, testOnly: !!crs.testOnly, registryEntry: !!crs.registryEntry,
        zone: crs.zone, zoneWidthDeg: crs.zoneWidthDeg, centralMeridianDeg: crs.centralMeridianDeg,
        falseEastingM: crs.falseEastingM,
        /* 评审 3 号：两个轴序分开放出来，界面提示「测绘文件要换序」时不必自己再猜一遍。 */
        authorityAxisOrder: crs.authorityAxisOrder || 'UNKNOWN',
        contractAxisOrder: crs.contractAxisOrder || 'EN'
      } : null,
      axisOrder: {
        declared: axisDeclared,
        converted: convertAxis,
        from: convertAxis ? 'NE' : (axisDeclared || null),
        to: 'EN'
      },
      frameScale: matrix ? (function () { var m = matrixMetrics(matrix); return { x: m.sx, y: m.sy, det: m.det }; })() : null,
      frameCalibration: calibration,
      /* 显式矩阵被控制点复核时的报告（没复核就是 null，不凭空造一个） */
      frameVerification: verification ? {
        rmsMeters: verification.rmsMeters, maxMeters: verification.maxMeters,
        controlPoints: verification.controlPointCount
      } : null,
      /* 工程可用性到底是靠哪一条证据撑起来的：null = 没有证据（此时必有一条错误） */
      engineeringEvidence: engineeringEvidence,
      basemapCalibration: basemapOut ? basemapOut.calibration : null,
      site: siteRes.metrics
    };

    return result(errors, warnings, { frame: frameOut, basemap: basemapOut, site: siteRes.site, metrics: metrics });
  }

  /* ============================================================
     8. 序列化往返（刷新后来源与校准信息可复原）
     ============================================================ */

  function exportState(state) {
    var s = isObj(state) ? state : {};
    return {
      schema: SCHEMA,
      version: VERSION,
      frame: plain(s.frame),
      basemap: plain(s.basemap),
      site: plain(s.site)
    };
  }

  function importState(value, options) {
    var obj = value;
    if (typeof value === 'string') {
      try { obj = JSON.parse(value); }
      catch (e) { return result([issue('invalid-state', '$', 'JSON 解析失败')], [], { frame: null, basemap: null, site: null, metrics: null }); }
    }
    if (!isObj(obj)) return result([issue('invalid-state', '$', '必须是对象或 JSON 字符串')], [], { frame: null, basemap: null, site: null, metrics: null });
    /* 既接受 A 的片段，也接受完整计划对象（frame/basemap/site 就在顶层）——
       集成负责人不必先把片段摘出来再喂。 */
    if (obj.schema !== undefined && obj.schema !== SCHEMA && obj.schema !== PLAN_SCHEMA) {
      return result([issue('invalid-state', 'schema', '期望 ' + SCHEMA + ' 或 ' + PLAN_SCHEMA + '，实际 ' + String(obj.schema))], [], { frame: null, basemap: null, site: null, metrics: null });
    }
    var res = normalizeSource({ frame: obj.frame, basemap: obj.basemap, site: obj.site }, options);
    return res;
  }

  /* ============================================================
     9. 经纬度显示适配（隔离区）
     ------------------------------------------------------------
     与 runye-geo.js 同一套球形等距基准（R=6378137，cos(refLat)），只用于把设计平面
     摆到现有在线地图上做「可识别位置对齐」。**只读展示**：不得用于面积、长度、
     水力或任何工程结论；真实投影正反算不在本工作包范围内（留给集成/后续包）。
     ============================================================ */

  var R = 6378137;
  var MLAT = R * Math.PI / 180;

  function displayBase(base) {
    if (!isObj(base) || !isFiniteNum(base.refLat) || !isFiniteNum(base.refLng)) {
      throw fail('invalid-geo-base', 'geoBase', '需要 {refLat, refLng}');
    }
    return { refLat: base.refLat, refLng: base.refLng, cosLat: Math.cos(base.refLat * Math.PI / 180) };
  }

  /** 设计局部米 → 经纬度（仅显示，与 runye-geo.m2ll 同口径）。 */
  function toDisplayLatLng(point, frame, geoBase) {
    var b = displayBase(geoBase);
    var w = toWorld(point, frame);
    return [b.refLat + w[1] / MLAT, b.refLng + w[0] / (MLAT * b.cosLat)];
  }

  /** 经纬度 → 设计局部米（仅显示）。 */
  function fromDisplayLatLng(latlng, frame, geoBase) {
    var b = displayBase(geoBase);
    var p = toPoint(latlng);
    if (!p) throw fail('invalid-point', 'latlng', '需要 [lat,lng] 或 {lat,lng}');
    if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) throw fail('invalid-point', 'latlng', '纬度/经度越界');
    var y = (p[0] - b.refLat) * MLAT;
    var x = (p[1] - b.refLng) * MLAT * b.cosLat;
    return fromWorld([x, y], frame);
  }

  /* ============================================================ */

  return {
    VERSION: VERSION,
    SCHEMA: SCHEMA,
    BASEMAP_KINDS: BASEMAP_KINDS,
    CALIBRATION_STATUSES: CALIBRATION_STATUSES,
    FEATURE_KINDS: FEATURE_KINDS,
    CRS_REGISTRY: CRS_REGISTRY,
    LOCAL_TEST_CRS: LOCAL_TEST_CRS,

    parseCrs: parseCrs,
    calibrate: calibrate,
    verifyFrame: verifyFrame,
    verifyImagePlacement: verifyImagePlacement,
    fitSimilarity: fitSimilarity,
    fitAffine: fitAffine,

    fromSurveyPoint: fromSurveyPoint,
    fromSurveyPoints: fromSurveyPoints,
    toSurveyPoint: toSurveyPoint,
    transposeSourceAxis: transposeSourceAxis,
    surveyAxisOrderOf: surveyAxisOrderOf,

    identityMatrix: identityMatrix,
    invertMatrix: invertMatrix,
    composeMatrix: composeMatrix,
    applyMatrix: applyMatrix,
    matrixDet: matrixDet,
    matrixMetrics: matrixMetrics,

    toWorld: toWorld,
    fromWorld: fromWorld,
    invertFrame: invertFrame,
    frameRoundTrip: frameRoundTrip,

    areaM2: areaM2,
    validateRing: validateRing,
    validateSite: validateSite,
    normalizeSource: normalizeSource,

    exportState: exportState,
    importState: importState,

    toDisplayLatLng: toDisplayLatLng,
    fromDisplayLatLng: fromDisplayLatLng
  };
});
