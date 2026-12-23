/* =====================================================================
 * tl-auto-edits.js — 自动管线图面编辑层（润野灌溉，2026-09-15 阶段2）
 * ---------------------------------------------------------------------
 * 职责：二级生成的自动管线（window.tlDiagramData 的 frontPipe/mainPipes/
 *       branchPipes）在二维三级设计工作区使用的「图面编辑」数据层：
 *       ① 长度覆盖 lens —— pid → 新总长度（米）。改长策略与手工管线一致：
 *          前段保持不动，末段沿原方向拉伸/收缩到目标总长。
 *       ② 配件 fits —— 三通/阀门/弯头，按沿管弧长 atM（米，基于设计原始几何；
 *          弯头由工作区点击时吸附到管线折点后写入，见 tl-workspace.js 插入模式）
 *          定位；改长后位置随有效几何平移/截断（clamp）。
 *       ③ 管径覆盖 cals —— pid → 外径 od（mm，2026-09-16 阶段2e 图面改径）：
 *          不改原始几何；消费方材料审计与按图面口径的损失复算读取该覆盖；
 *          v145（2026-09-25）起不持久化：不进存档、不从存档恢复，每次打开网页清空。
 * 管线标识 pid：'front' | 'main-<i>' | 'branch-<i>'（下标 = tlDiagramData
 *       数组下标；平面图重生成后下标可能重排 → 几何签名不符时整层清空）。
 * 红线：只增本模块自有状态，不写回 tlDiagramData；原设计口径与图面覆盖分开；
 *       applyTo 仅返回显示用有效几何副本（无编辑时原引用返回）。
 * v162（2026-09-29 用户要求「三级管线页面增加管道遮蔽/隐藏功能，被遮蔽的管道
 *       不计入材料清单」）：新增 hidden —— pid → true「管道遮蔽」。语义 =
 *       ① 图面（三级简图 / 三级工作区）改「灰色虚线」显示；
 *       ② 该管**不计入材料清单**（管长 / 管径加权 / 主管根数派生的三通与阀门件数
 *          / 挂在该管上的节点配件），即「遮蔽 = 该管及其配件不参与材料统计」。
 *       ⇒ 本模块此前的「不进材料清单」红线自此**只对增量状态成立**：cals（改径）
 *         由消费方覆盖材料口径，hidden（遮蔽）影响材料计量；两者不写回 tlDiagramData。
 * v165（2026-09-30「遮蔽遇到总管要能分段遮蔽」）：hidden 的键放宽到 'front-N'
 *       （总管按主管接入点的分段）。语义 = ① 该段图面灰虚线；② 该段长度不计入材料清单
 *       （其余段照常计）。「整管遮蔽」'front' 与「逐段遮蔽」'front-N' 可并存：
 *       读口一侧合并（段遮蔽 = hidden['front-N'] || hidden['front']，见宿主 tlIsPipeSegHidden）。
 *       写入不提供自动展开 —— 展开/收拢由宿主收口 tlPipeHiddenChanged 负责（它才知道段数）。
 * 绑定：geometryKey 与 tl-edit-pipes 同口径（front/main/branch/valves/poly），
 *       几何变化 → 自动清空；同几何 → 保留（localStorage 同签名才恢复）。
 * 通知：notify 带 {action, source, lens, fits}；emitting 防重入。
 * ===================================================================== */
(function (global) {
  'use strict';

  var VERSION = 1;
  var LS_KEY = 'runye_tlAutoEdits_v1';
  var KINDS = { tee: '三通', valve: '阀门', elbow: '弯头' };   // elbow：2026-09-18 第十八轮新增（工具轨三按钮）
  var PID_RE = /^(front|main-\d+|branch-\d+)$/;
  /* [v1345 2026-12-23 阶段2 第一增量] 段级改径 pid：'main-<i>:<k>' —— 主管 i 上
   * 第 k 个「节点区间」（相邻路由切分组之间的物理管段，k=0 起，见 map-flow-demo
   * buildFlowRoutes 边构建处 segK）。口径：只放宽「管径覆盖」这一路，且先只放行
   * main 段级（主管是区际扬程差的主导链路；branch 段级需沿程出流模型、front 段级
   * 需 frontLoss 循环重构，各自单独增量，登记在 TASK_分区扬程均衡 §5）。
   * ★ 几何类接口（effPts / applyTo / locate / pointAt / setLen / movePipe / allPids /
   *   pipePts / addFitting 的存在性判据）**继续用严格 PID_RE** —— 段级 pid 拿不到
   *   整管几何以外的任何几何身份，落空即拒绝（与 v165 'front-N' 同款红线）。 */
  var CAL_PID_RE = /^(front|main-\d+|branch-\d+|main-\d+:\d+)$/;
  /* 段级写入闸门（fail-closed 机制）：宿主可注入 guard(basePid, segIndex) → boolean。
   * guard 未注入 ⇒ 段级写入只过格式校验（CAL_PID_RE）；guard 已注入 ⇒ 段级写入必须
   * 过 guard，返回 false 即拒绝（防「段号越界 / 几何重排后段身份漂移」的静默失效覆盖
   * —— 段级键写错号时水力查不到该键会回落整管口径，覆盖层与图面分叉且无报错，
   * 所以宁可写入时 fail-closed）。宿主真实 guard（按路由切分组数校验）在均衡引擎
   * 增量接入；本增量只建机制 + 测试假 guard 验证拦截。 */
  var segGuardFn = null;
  /* v165（2026-09-30 用户要求「这个遮蔽功能遇到总管，不能分段遮蔽，要改下，可以分段遮蔽」）：
     遮蔽状态额外允许「总管分段 pid」'front-N'（段号 = 总管按主管接入点切出的第 N 段）。
     ★ 只放宽遮蔽这一路。几何类接口（effPts / applyTo / locate / pointAt / setLen / setCaliber /
       movePipe / allPids / pipePts 的存在性判据）**继续用严格 PID_RE**，让 'front-N' 在那里一律
       落空 —— 否则「拿整管几何冒充段几何」会把段长 / 段径 / 加权口径全部算错
       （v163 踩过同款：多选 totalLen 曾把每一段按整管长度累加）。 */
  var HID_PID_RE = /^(front|front-\d+|main-\d+|branch-\d+)$/;
  /* 段 pid → 整管 pid（'front-N' 与 'main-<i>:<k>' 都有归并；其余原样返回） */
  function basePid(pid) {
    var s = String(pid);
    if (/^front-\d+$/.test(s)) return 'front';
    var m = /^(main-\d+):\d+$/.exec(s);
    return m ? m[1] : s;
  }
  /* [v1345] 段级改径 pid 判定（仅管径覆盖路使用） */
  function validCalPid(pid) { return typeof pid === 'string' && CAL_PID_RE.test(pid); }
  var FIT_ID_RE = /^A-F\d+$/;

  /* ---------- 状态 ---------- */
  var lens = {};                        // { pid: 新总长度(米) }
  var fits = [];                        // [{id, kind:'tee'|'valve'|'elbow', pid, atM}]
  var cals = {};                        // { pid: 外径 od(mm) }（阶段2e 改径，显示标注）
  var moves = {};                       // { pid: {dx,dy} } 图面平移覆盖（米，2026-09-16；不改管长，红线安全）
  var hidden = {};                      // v162：{ pid: true } 管道遮蔽 —— 图面灰虚线 + 不计入材料清单
  var seq = { n: 0 };                   // 配件全局单计数器（A-F 前缀，禁分计数防撞号）
  var geoKey = '';                      // 当前绑定的平面几何签名
  var subs = [];
  var emitting = false;
  /* v141 批处理：批量写入（如经济面板「应用到图面」逐段 setCaliber）期间不逐次广播/落盘，
     最外层 endBatch 合并为一次 notify('batch')。手工单段编辑不走批，行为不变。 */
  var batchDepth = 0, batchDirty = false, batchActions = {};
  var savedLS = null;                   // localStorage 兜底存档（init 时读一次）

  /* ---------- 基础 ---------- */
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function polylineLen(pts) {
    var L = 0;
    for (var i = 0; i + 1 < pts.length; i++) L += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    return L;
  }
  function geometryKey(data) {
    if (!data) return '';
    return JSON.stringify([data.frontPipe, data.mainPipes, data.branchPipes, data.valves, data.poly]);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validPid(pid) { return typeof pid === 'string' && PID_RE.test(pid); }

  function persist() {
    if (typeof localStorage === 'undefined') return;
    try { localStorage.setItem(LS_KEY, JSON.stringify(serialize())); } catch (e) {}
  }
  function notify(action, source, actions) {
    if (emitting) return;
    if (batchDepth > 0) { batchDirty = true; batchActions[action] = true; return; }   /* v141：批处理期间只记脏标记 */
    emitting = true;
    try {
      var detail = { action: action, source: source || '', actions: actions || null, lens: Object.keys(lens).length, fits: fits.length, cals: Object.keys(cals).length, moves: Object.keys(moves).length, hidden: Object.keys(hidden).length };
      for (var i = 0; i < subs.length; i++) { try { subs[i](detail); } catch (e) {} }
    } finally { emitting = false; }
    persist();
  }

  /* ---------- 管线几何 ---------- */
  /* 设计原始几何：pid → 折线（米）；无此管线返回 null */
  function pipePts(pid, data) {
    if (!validPid(pid) || !data) return null;
    if (pid === 'front') return (data.frontPipe && data.frontPipe.length >= 2) ? data.frontPipe : null;
    var m = /^(main|branch)-(\d+)$/.exec(pid);
    var arr = m[1] === 'main' ? data.mainPipes : data.branchPipes;
    var line = arr && arr[Number(m[2])];
    return (line && line.length >= 2) ? line : null;
  }
  function pipeName(pid) {
    if (pid === 'front') return '总管';
    var m = /^(main|branch)-(\d+)$/.exec(pid);
    if (!m) return pid;
    return (m[1] === 'main' ? '主管#' : '支管#') + (Number(m[2]) + 1);
  }
  /* 全部 pid（渲染/拾取枚举用）：front + main-0.. + branch-0..（仅存在的） */
  function allPids(data) {
    if (!data) return [];
    var out = [];
    if (pipePts('front', data)) out.push('front');
    var i;
    if (data.mainPipes) for (i = 0; i < data.mainPipes.length; i++) if (pipePts('main-' + i, data)) out.push('main-' + i);
    if (data.branchPipes) for (i = 0; i < data.branchPipes.length; i++) if (pipePts('branch-' + i, data)) out.push('branch-' + i);
    return out;
  }
  /* 前段固定长度：除末段外的段长和（改长策略约束） */
  function fixedLen(pts) {
    var f = 0;
    for (var i = 0; i + 2 < pts.length; i++) f += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    return f;
  }
  /* 末段沿原方向拉伸/收缩到目标总长 L（不修改入参，返回新折线） */
  function stretch(pts, L) {
    var p = copy(pts);
    var fixed = fixedLen(p);
    var seg = Math.max(0.05, L - fixed);
    var dx = p[p.length - 1].x - p[p.length - 2].x, dy = p[p.length - 1].y - p[p.length - 2].y;
    var dl = Math.hypot(dx, dy) || 1;
    p[p.length - 1] = { x: p[p.length - 2].x + dx / dl * seg, y: p[p.length - 2].y + dy / dl * seg };
    return p;
  }
  /* 有效几何（应用长度覆盖后）：无覆盖 → 设计原始折线（原引用）；有 → 拉伸副本 */
  function effPts(pid, data) {
    var base = pipePts(pid, data);
    if (!base) return null;
    var p = lens[pid] ? stretch(base, lens[pid]) : base;
    var mv = moves[pid];
    if (mv) p = p.map(function (q) { return { x: q.x + mv.dx, y: q.y + mv.dy }; });   // 图面平移（2026-09-16）
    return p;
  }
  /* 显示用平面数据副本：应用改长 + 平移覆盖（无编辑时原引用返回，零成本）。
   * 单管线变换顺序：先改长（沿原设计几何拉伸）→ 再平移（整体刚性移动）。 */
  function applyTo(data) {
    if (!data || data.version !== 1) return data;
    var hasLens = Object.keys(lens).length, hasMoves = Object.keys(moves).length;
    if (!hasLens && !hasMoves) return data;
    var need = {};
    Object.keys(lens).forEach(function (pid) { if (pipePts(pid, data)) need[pid] = 1; });
    Object.keys(moves).forEach(function (pid) { if (pipePts(pid, data)) need[pid] = 1; });
    if (!Object.keys(need).length) return data;
    function xf(pid, pts) {
      var p = lens[pid] ? stretch(pts, lens[pid]) : pts;
      var mv = moves[pid];
      if (mv) p = p.map(function (q) { return { x: q.x + mv.dx, y: q.y + mv.dy }; });
      return p;
    }
    var out = Object.assign({}, data);
    if (need['front']) out.frontPipe = xf('front', data.frontPipe);
    ['mainPipes', 'branchPipes'].forEach(function (key) {
      var prefix = key === 'mainPipes' ? 'main-' : 'branch-';
      var arr = data[key];
      if (!arr) return;
      var touched = false, i;
      for (i = 0; i < arr.length; i++) if (need[prefix + i]) { touched = true; break; }
      if (!touched) return;
      var n = arr.slice();
      for (i = 0; i < arr.length; i++) if (need[prefix + i]) n[i] = xf(prefix + i, arr[i]);
      out[key] = n;
    });
    return out;
  }

  /* ---------- 沿管弧长定位 ---------- */
  /* 点 → 最近点沿管弧长（基于有效几何）：{along, dist, len}；无管线返回 null */
  function locate(pid, data, pt) {
    var pts = effPts(pid, data);
    if (!pts || !pt) return null;
    var total = 0, best = Infinity, along = 0;
    for (var i = 0; i + 1 < pts.length; i++) {
      var a = pts[i], b = pts[i + 1];
      var dx = b.x - a.x, dy = b.y - a.y;
      var c = dx * dx + dy * dy;
      var t = c === 0 ? 0 : ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / c;
      t = t < 0 ? 0 : (t > 1 ? 1 : t);
      var qx = a.x + dx * t, qy = a.y + dy * t;
      var d = Math.hypot(qx - pt.x, qy - pt.y);
      if (d < best) { best = d; along = total + Math.hypot(qx - a.x, qy - a.y); }
      total += Math.hypot(dx, dy);
    }
    return { along: along, dist: best, len: total };
  }
  /* 沿管弧长 → 点（基于有效几何，atM 超长时 clamp 到末端）：{x, y, along, len} */
  function pointAt(pid, data, atM) {
    var pts = effPts(pid, data);
    if (!pts || !isFinite(atM)) return null;
    var len = polylineLen(pts);
    var left = Math.max(0, Math.min(atM, len));
    for (var i = 0; i + 1 < pts.length; i++) {
      var seg = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (seg > 0 && left <= seg) {
        var t = left / seg;
        return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t, along: left, len: len };
      }
      left -= seg;
    }
    var e = pts[pts.length - 1];
    return { x: e.x, y: e.y, along: len, len: len };
  }

  /* 沿管弧长处的切线方向（平面单位向量，基于有效几何）：图面三通第三口旋转的宿管轴用（2026-09-16） */
  function tangentAt(pid, data, atM) {
    var pts = effPts(pid, data);
    if (!pts || !isFinite(atM) || pts.length < 2) return null;
    var len = polylineLen(pts);
    var left = Math.max(0, Math.min(atM, len));
    for (var i = 0; i + 1 < pts.length; i++) {
      var seg = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (seg > 0 && left <= seg) return { x: (pts[i + 1].x - pts[i].x) / seg, y: (pts[i + 1].y - pts[i].y) / seg };
      left -= seg;
    }
    var a = pts[pts.length - 2], b = pts[pts.length - 1], dd = Math.hypot(b.x - a.x, b.y - a.y);
    return dd > 0 ? { x: (b.x - a.x) / dd, y: (b.y - a.y) / dd } : null;
  }

  /* ---------- 对外 API ---------- */
  function lensMap() { return lens; }
  function fitsList() { return fits; }

  /* 改长（覆盖式）：目标总长须 > 前段固定和 + 0.05m；成功后广播 */
  function setLen(pid, len, data, source) {
    if (!validPid(pid) || !isFinite(len) || len <= 0) return false;
    var base = pipePts(pid, data);
    if (!base) return false;
    if (len <= fixedLen(base) + 0.05) return false;
    lens[pid] = Math.round(len * 100) / 100;
    notify('len', source);
    return true;
  }
  function clearLen(pid, source) {
    if (!lens[pid]) return false;
    delete lens[pid];
    notify('len', source);
    return true;
  }

  /* ---------- 管径覆盖（2026-09-16 阶段2e 图面改径）---------- */
  function calibersMap() { return cals; }
  function caliberOf(pid) { return (pid && cals[pid]) ? cals[pid] : null; }
  /* 改径（覆盖式）：pid 须为现有管线（v1345：或主管段级 'main-<i>:<k>'，整管须存在
   * 且段号过 segGuardFn——已注入时）；od 为 PE 外径 mm（0<od≤2000） */
  function setCaliber(pid, od, data, source) {
    if (!validCalPid(pid) || !isFinite(od) || od <= 0 || od > 2000) return false;
    var bp = basePid(pid);
    if (!pipePts(bp, data)) return false;
    /* [v1345] 段级写入闸门：guard 已注入时必须过（fail-closed）；未注入只过格式校验。
     * 整管 pid 与 guard 无关（guard 只约束段级键）。 */
    if (!PID_RE.test(pid) && segGuardFn) {
      var m = /^(main-\d+):(\d+)$/.exec(pid);
      if (!m || segGuardFn(m[1], Number(m[2])) !== true) return false;
    }
    cals[pid] = Math.round(od * 10) / 10;
    notify('caliber', source);
    return true;
  }
  function clearCaliber(pid, source) {
    if (!validCalPid(pid) || !cals[pid]) return false;
    delete cals[pid];
    notify('caliber', source);
    return true;
  }
  /* [v1345] 段级写入闸门注入：fn(basePid, segIndex) → true 放行 / false 拒绝。
   * 传非函数即卸载。返回注入前的 guard（便于测试恢复）。 */
  function setCaliberSegGuard(fn) {
    var prev = segGuardFn;
    segGuardFn = (typeof fn === 'function') ? fn : null;
    return prev || null;
  }

  /* ---------- 图面平移（2026-09-16）：整条自动管线刚性移动 ---------- */
  function movesMap() { return moves; }
  function moveOf(pid) { return (pid && moves[pid]) ? moves[pid] : null; }
  /* 累加式平移：拖动中每帧调一次，dx/dy 为相对增量（米）。不改管长 → 水力口径不变。 */
  function movePipe(pid, dx, dy, data, source) {
    if (!validPid(pid) || !isFinite(dx) || !isFinite(dy) || !pipePts(pid, data)) return false;
    var cur = moves[pid] || { dx: 0, dy: 0 };
    moves[pid] = { dx: Math.round((cur.dx + dx) * 1000) / 1000, dy: Math.round((cur.dy + dy) * 1000) / 1000 };
    notify('move', source);
    return true;
  }
  function clearMove(pid, source) {
    if (!moves[pid]) return false;
    delete moves[pid];
    notify('move', source);
    return true;
  }

  /* ---------- 管道遮蔽（v162，2026-09-29 用户要求）----------
   * 状态：hidden[pid]=true。与 lens/moves 同为「图面状态」，随几何签名变化清空、
   * 随存档（主方案 tlAutoEdits 字段 / localStorage 兜底）持久化。
   * 消费方：三级简图与三级工作区绘制处（灰虚线）、
   *        材料清单口径（tlFigParamLines 的 plotLen/figOd + 主管根数派生件数）。
   * 红线：不改几何（effPts/applyTo 不看 hidden）、不改水力、不写回 tlDiagramData。 */
  function hiddenMap() { return hidden; }
  function isHidden(pid) { return !!(pid && hidden[pid]); }
  /* 显式设置：pid 须为现有管线（或现有总管的分段 'front-N'）；on 为真值 → 置遮蔽，否则清除
     （无变化不广播）。v165：段 pid 的存在性按整管判（'front-N' → 'front'）。 */
  function setHidden(pid, on, data, source) {
    if (!(typeof pid === 'string' && HID_PID_RE.test(pid))) return false;
    if (data && !pipePts(basePid(pid), data)) return false;
    var want = !!on;
    if (want === !!hidden[pid]) return true;      /* 幂等：状态未变 → 不广播（防冗余重渲染） */
    if (want) hidden[pid] = true; else delete hidden[pid];
    notify('hidden', source);
    return true;
  }
  function toggleHidden(pid, data, source) {
    return setHidden(pid, !hidden[pid], data, source);
  }
  /* 全部恢复显示（不删管线、不动其它编辑层状态） */
  function clearHidden(source) {
    if (!Object.keys(hidden).length) return false;
    hidden = {};
    notify('hidden', source);
    return true;
  }
  /* 遮蔽条数（宿主材料清单/hint 用；不广播、只读） */
  function hiddenCount() { return Object.keys(hidden).length; }

  /* 插入配件：atM 为沿设计原始几何的弧长（米，越界 clamp 到管长内 0.01m） */
  function addFitting(kind, pid, atM, data, source) {
    if (!KINDS[kind] || !validPid(pid) || !isFinite(atM)) return null;
    var base = pipePts(pid, data);
    if (!base) return null;
    var L = polylineLen(base);
    var a = Math.max(0, Math.min(atM, Math.max(0, L - 0.01)));
    seq.n++;
    var f = { id: 'A-F' + pad2(seq.n), kind: kind, pid: pid, atM: Math.round(a * 100) / 100 };
    fits.push(f);
    notify('addFit', source);
    return f;
  }
  function removeFitting(id, source) {
    for (var i = 0; i < fits.length; i++) {
      if (fits[i].id === id) { fits.splice(i, 1); notify('removeFit', source); return true; }
    }
    return false;
  }
  /* 沿管拖动/输入定位（阶段2b）：把配件移到沿有效几何的弧长 atM（米，clamp 到 [0, 管长]）。
   * 两侧距离 = atM 与 管长−atM（和恒等于当前有效管长）。成功后广播 moveFit（两视图订阅重渲染）。 */
  function moveFitting(id, atM, data, source) {
    var f = null;
    for (var i = 0; i < fits.length; i++) if (fits[i].id === id) { f = fits[i]; break; }
    if (!f || !isFinite(atM)) return false;
    var pts = effPts(f.pid, data);
    if (!pts) return false;
    var L = polylineLen(pts);
    f.atM = Math.round(Math.max(0, Math.min(atM, L)) * 100) / 100;
    notify('moveFit', source);
    return true;
  }
  function fitCount() { return fits.length; }

  /* 图面三通第三口旋转（2026-09-16）：spin = 绕宿管中心轴累计旋转角（度，0/缺省=垂直管道）。
   * 仅作工作区示意，不进水力计算/材料清单；随配件序列化、随几何变化清空。 */
  function fitSpinOf(id) {
    for (var i = 0; i < fits.length; i++) {
      if (fits[i].id === id) return (fits[i].kind === 'tee' && isFinite(fits[i].spin)) ? fits[i].spin : 0;
    }
    return 0;
  }
  /* 图面三通第三口口径（2026-09-24 任务⑨）：branchSpec 仅标注第三口外径（mm，字符串），
   * 空串=随管（删键，序列化与未设置一致）；不进水力计算/材料清单（同 spin 口径）。 */
  function fitBranchSpecOf(id) {
    for (var i = 0; i < fits.length; i++) {
      if (fits[i].id === id) return (fits[i].kind === 'tee' && fits[i].branchSpec) ? String(fits[i].branchSpec) : '';
    }
    return '';
  }
  function setFitBranchSpec(id, spec, source) {
    for (var i = 0; i < fits.length; i++) {
      if (fits[i].id !== id) continue;
      if (fits[i].kind !== 'tee') return false;
      var v = String(spec == null ? '' : spec).trim();
      if (v === '') delete fits[i].branchSpec; else fits[i].branchSpec = v.slice(0, 40);
      notify('fitSpec', source);
      return true;
    }
    return false;
  }
  function setFitSpin(id, ang, source) {
    for (var i = 0; i < fits.length; i++) {
      if (fits[i].id !== id) continue;
      if (fits[i].kind !== 'tee') return false;   /* 阀门无第三口 */
      var v = Math.round(Number(ang) * 10) / 10;
      if (!isFinite(v)) return false;
      if (v === 0) delete fits[i].spin; else fits[i].spin = v;   /* 0=复位：不写键，序列化与未转一致 */
      notify('fitSpin', source);
      return true;
    }
    return false;
  }

  /* 静默清空（不广播；换方案/几何失配由渲染方整体重绘），仍持久化 */
  function reset() {
    if (!Object.keys(lens).length && !fits.length && !Object.keys(cals).length && !Object.keys(moves).length && !Object.keys(hidden).length && !seq.n) return false;
    lens = {}; fits = []; cals = {}; moves = {}; hidden = {}; seq = { n: 0 };
    persist();
    return true;
  }
  /* 作废 localStorage 兜底档（内存 savedLS + 磁盘）：防同几何签名的旧存档幽灵恢复 */
  function discardSaved() {
    savedLS = null;
    if (typeof localStorage !== 'undefined') {
      try { localStorage.removeItem(LS_KEY); } catch (e) {}
    }
  }

  /* 平面几何绑定：渲染平面数据前调用。几何签名变化 → 清空（同几何保留）。
   * 返回 'kept' | 'changed'。 */
  function syncGeometry(data) {
    var k = geometryKey(data);
    if (!k) return 'kept';
    if (k === geoKey) return 'kept';
    /* [v579] 原 v167 特例（几何变化时保留 moves['front']，让总管不弹回）已随「总管整体平移」
       一并取消 —— 现在改总管靠拖三通（v564/v568，真改几何并落 frontNodes），没有需要跨
       几何签名保留的图面位移。其余编辑（改长/配件/改径/遮蔽/其他管平移）照旧清空。 */
    lens = {}; fits = []; cals = {}; moves = {}; hidden = {}; seq = { n: 0 };
    geoKey = k;
    if (savedLS && savedLS.geoKey === k) {
      restore(savedLS, true);
      return 'changed';
    }
    persist();
    return 'changed';
  }

  /* v145（2026-09-25 用户约定）：改径（cals）不进任何存档 —— 「调整管径之后才跳出，
     每次打开网页都应清空」。持久化快照只含几何类编辑（改长/配件/平移）；改径仅会话内有效，
     恢复端一律置空（见 restore）。 */
  function serialize() {
    return { version: VERSION, geoKey: geoKey, lens: copy(lens), fits: copy(fits), cals: {}, moves: copy(moves), hidden: copy(hidden), seq: copy(seq) };
  }
  /* 恢复（主方案存档 / localStorage）。几何签名不符 → 拒绝（返回 false）。
   * silent=true 供 syncGeometry 内部恢复用（不广播）。 */
  function restore(state, silent) {
    if (!state || state.version !== VERSION) return false;
    if (state.geoKey && geoKey && state.geoKey !== geoKey) return false;
    if (!state.lens || typeof state.lens !== 'object' || Array.isArray(state.lens)) return false;
    if (state.cals != null && (typeof state.cals !== 'object' || Array.isArray(state.cals))) return false;
    if (state.moves != null && (typeof state.moves !== 'object' || Array.isArray(state.moves))) return false;
    if (!Array.isArray(state.fits) || state.fits.length > 2000) return false;
    if (!state.seq || !Number.isInteger(state.seq.n) || state.seq.n < 0) return false;
    var pids = Object.keys(state.lens), i;
    for (i = 0; i < pids.length; i++) {
      if (!validPid(pids[i]) || !isFinite(state.lens[pids[i]]) || state.lens[pids[i]] <= 0) return false;
    }
    var cids = state.cals ? Object.keys(state.cals) : [], ci;
    for (ci = 0; ci < cids.length; ci++) {
      /* [v1345] 校验放宽到段级改径 pid（CAL_PID_RE）；cals 本身不持久化（serialize
       * 强制置空），此校验只为拒收带非法键的旧档，与写入闸门无关。 */
      if (!validCalPid(cids[ci]) || !isFinite(state.cals[cids[ci]]) || state.cals[cids[ci]] <= 0 || state.cals[cids[ci]] > 2000) return false;
    }
    var mids = state.moves ? Object.keys(state.moves) : [], mi;
    for (mi = 0; mi < mids.length; mi++) {
      var mv = state.moves[mids[mi]];
      if (!validPid(mids[mi]) || !mv || !isFinite(mv.dx) || !isFinite(mv.dy)) return false;
    }
    /* v162：hidden 为可选新增字段 —— 旧档（无此键）一律视为「无遮蔽」，不得因此拒收。
       给了就必须是合法 pid → 真值 的对象；任何非法项直接拒收整档（与 lens 同严）。 */
    var hids = (state.hidden && typeof state.hidden === 'object' && !Array.isArray(state.hidden)) ? Object.keys(state.hidden) : [];
    for (var hidx = 0; hidx < hids.length; hidx++) {
      if (!(typeof hids[hidx] === 'string' && HID_PID_RE.test(hids[hidx]))) return false;   /* v165：允许 front-N */
    }
    if (state.hidden != null && (typeof state.hidden !== 'object' || Array.isArray(state.hidden))) return false;
    var seen = {}, maxN = 0;
    for (i = 0; i < state.fits.length; i++) {
      var f = state.fits[i];
      if (!FIT_ID_RE.test(f.id) || !KINDS[f.kind] || !validPid(f.pid) || !isFinite(f.atM) || f.atM < 0) return false;
      if (f.spin != null && !isFinite(f.spin)) return false;   /* 可选字段：第三口旋转角（旧档无此键） */
      if (seen[f.id]) return false;
      seen[f.id] = 1;
      maxN = Math.max(maxN, parseInt(f.id.slice(3), 10) || 0);
    }
    lens = copy(state.lens);
    fits = copy(state.fits);
    /* v145：改径不从存档恢复（旧档可能带 cals，忽略之）——仅会话内由 setCaliber 产生 */
    cals = {};
    moves = state.moves ? copy(state.moves) : {};
    hidden = {};
    if (state.hidden) hids.forEach(function (hp) { if (state.hidden[hp]) hidden[hp] = true; });   /* v162 */
    seq = { n: Math.max(state.seq.n, maxN) };
    if (state.geoKey) geoKey = state.geoKey;
    if (!silent) notify('restore', 'project');
    return true;
  }

  /* v141 批处理：begin/end 必须成对（可嵌套，最外层收口）；endBatch 时若有脏变更
     合并为一次 notify('batch')（含 persist）。 */
  function beginBatch() { batchDepth++; }
  function endBatch() {
    if (batchDepth > 0) batchDepth--;
    if (batchDepth === 0 && batchDirty) {
      batchDirty = false;
      var actions = Object.keys(batchActions); batchActions = {};
      notify('batch', 'endBatch', actions);
    }
  }

  /* 订阅：fn({action, source, lens, fits})；返回退订函数 */
  function onChange(fn) {
    if (typeof fn !== 'function') return function () {};
    subs.push(fn);
    return function () {
      for (var i = 0; i < subs.length; i++) if (subs[i] === fn) { subs.splice(i, 1); break; }
    };
  }

  /* ---------- 导出 ---------- */
  var api = {
    version: VERSION, KINDS: KINDS, geometryKey: geometryKey, polylineLen: polylineLen, fixedLen: fixedLen,
    pipePts: pipePts, pipeName: pipeName, allPids: allPids, effPts: effPts, applyTo: applyTo,
    locate: locate, pointAt: pointAt,
    lensMap: lensMap, setLen: setLen, clearLen: clearLen,
    calibersMap: calibersMap, caliberOf: caliberOf, setCaliber: setCaliber, clearCaliber: clearCaliber,
    setCaliberSegGuard: setCaliberSegGuard,   /* [v1345] 段级写入闸门注入（fail-closed 机制） */
    movesMap: movesMap, moveOf: moveOf, movePipe: movePipe, clearMove: clearMove,
    hiddenMap: hiddenMap, isHidden: isHidden, setHidden: setHidden, toggleHidden: toggleHidden, clearHidden: clearHidden, hiddenCount: hiddenCount,
    fitsList: fitsList, addFitting: addFitting, removeFitting: removeFitting, moveFitting: moveFitting, fitCount: fitCount,
    fitSpinOf: fitSpinOf, setFitSpin: setFitSpin, fitBranchSpecOf: fitBranchSpecOf, setFitBranchSpec: setFitBranchSpec, tangentAt: tangentAt,
    reset: reset, discardSaved: discardSaved, syncGeometry: syncGeometry,
    serialize: serialize, restore: restore, onChange: onChange,
    beginBatch: beginBatch, endBatch: endBatch,   /* v141 批处理（见 applySel / 性能探针 _perf_e2e.cjs） */
    _state: function () { return { lens: lens, fits: fits, cals: cals, moves: moves, hidden: hidden, seq: seq, geoKey: geoKey, subs: subs.length }; }
  };
  global.RyTlAutoEdits = api;

  /* 浏览器端：读 localStorage 兜底存档（syncGeometry 同几何签名时恢复） */
  if (typeof localStorage !== 'undefined') {
    try { savedLS = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { savedLS = null; }
    if (savedLS) { delete savedLS.cals; }   /* v145：旧兜底档剥改径（防同几何签名幽灵恢复） */
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
