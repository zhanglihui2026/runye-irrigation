/* runye-undo.js —— 三个规划页面通用的「Ctrl+Z 回退上一步」
 *
 * 覆盖页面（用户原话：「地块分区 管路规划 多地块规划 这几个页面要支持 ctrl+z 回退的功能，
 *   不管我做了什么指令，只要 用ctrl+z快捷键就回退到上一步。」）：
 *     · 地块分区   = #pipePlanSection
 *     · 管路规划   = #tlPipePlanSection
 *     · 多地块规划 = #grPipeSection
 *
 * ── 设计要点（三条，都是为了避免踩这个工程已有的坑）──
 *
 * 1) **不写第二份状态序列化**。快照直接复用主站的工程存档构造
 *    （`runyeSaveProject(true, 临时key)` 写进 localStorage 再读回字符串），
 *    恢复复用 `runyeLoadProject(临时key, true)`。
 *    理由：这两个函数已被「💾 导出工程 / 📂 导入工程」长期使用，字段覆盖面最广
 *    （地块库 / 全部输入参数 / 二级管线 / 三级图纸与手工·自动编辑层 / 成组计划 /
 *      地形 / 材料价 / 阶梯覆盖…），且**主站以后新增字段，快照自动跟着覆盖**；
 *    另写一份 clone 必然随时间漏字段 —— 这个工程在 v98 阶段已因「两份记录不同步」
 *    吃过亏（def_version 冻结了、provenance 还写旧值）。
 *    ★ 参数顺序陷阱：`runyeSaveProject(silent, key)` 与 `runyeLoadProject(key, silent)`
 *      **顺序相反**，本文件已在两处分别标注，改的时候不要顺手"统一"。
 *
 * 2) **入栈时机 = 与栈顶比对**，不是"手势前存 pre"。
 *    做法：在目标页激活时监听一次用户手势结束（pointerup / click / change，捕获阶段），
 *    结束后取一次当前快照，与栈顶字符串比对，不同才入栈 ⇒ 一次操作一步。
 *    好处：每次操作只需 1 次快照（而不是 2 次），且天然去重（同一状态不会重复入栈）。
 *
 * 3) **Ctrl+Z 只在目标页拦截**。其余页面（参数预设 / 地块绘制 / 材料清单 / 过滤系统…）
 *    不抢浏览器默认行为，避免把「输入框里退一个字符」这类原生意图吃掉。
 *    ⚠ 但在目标页内是**全局接管**（包括输入框）：这是用户明确要的
 *      「不管我做了什么指令，只要 ctrl+z 就回退上一步」。
 *
 * 对外接口：window.RyUndo.undo() / .redo() / .capture() / .registerSource() / .debug()
 *
 * ── [v1233 2026-12-19 全局一条线]（用户决策：「全局一条线更有利于后续软件发展，时间成本高一点没关系」）──
 * 4) **redo（重做）**：pushTo 在历史中间做新编辑时砍掉重做分支（标准 undo 语义）保留不变；
 *    补上 redo()（游标前移一格 + 恢复）与 Ctrl+Shift+Z / Ctrl+Y 键位，undo/redo 成对闭环。
 *    redo 与 undo 一样「向前/向后跳过与当前状态相同的快照」，语义才稳。
 * 5) **写库出口自动捕获**：包装 window.runyeSaveProject——任何成功的工程写入（含静默自动存档，
 *    即 AI 应用 / 程序化改径 / data-service 等绕过 DOM 手势的写入路径）都落进同一条历史线；
 *    150ms 防抖 + pushTo 字符串去重，与手势双快照天然合并，不会多占步数。
 *    capture/restore 自身的临时 key 写入（__ryUndoQuiet=true 期间）不触发，杜绝自递归。
 * 6) **状态源注册（registerSource）**：工程快照够不着的模块私有状态（如面积工具的
 *    多边形/标定点）经 registerSource({id,active,snapshot,restore}) 并入同一份快照——
 *    一个栈条目 = 工程快照 + 全部活跃状态源，undo/redo 一次恢复整条线。
 *    onlineMapSection 不并入：该页已有完整 undo+redo 引擎（RyTrunkHistory，v834），
 *    且撤销域是 plot.trunk 子树，跨引擎合并风险大于收益，维持独立一条线。
 */
(function (global) {
  'use strict';

  /* [v1233] areaTool（面积测量工具页）并入目标页：该页此前只有 inline-10 自己的
     Ctrl+Z 弹点（单步、无重做、与全局线互不相通），现经 registerSource 把多边形/
     标定点并入全局快照，Ctrl+Z / Ctrl+Shift+Z 走同一条线。
     onlineMapSection 有意不加：该页已有完整 undo+redo 引擎（见文件头第 6 条）。 */
  var SECS = ['pipePlanSection', 'tlPipePlanSection', 'grPipeSection', 'areaTool'];
  var MAX = 30;                 // 栈深（30 步足够，且控制内存）
  var KEY = '__ry_undo_tmp__';  // 临时存档 key（每次用完即删，不污染用户存档）
  var INPUT_MERGE_MS = 600;     // 连续输入合并成一步

  /* ★ 每页一个独立的撤销栈（v284c 实测修正）：
     原实现是「一个全局栈 + 每次进入目标页就 stack=[] 重设基线」，
     后果是**中途去别的页（哪怕只是去材料清单看一眼）再回来，历史全被清空**
     （实测：布管后栈深 1 → 往返一次 → 栈深 0，Ctrl+Z 提示「没有可回退的步骤」），
     这与「不管做了什么指令，只要 Ctrl+Z 就回退上一步」不符。
     改成 ALL[secId] = {stack, top}：首次进入某页时建立该页基线与栈，
     之后再进出只切换当前栈、原样保留历史；撤销也只在本页栈内回退，
     天然不会把别页的状态撤到当前页来。 */
  var ALL = {};                 // secId -> {stack: [], top: -1}
  var timer = 0;
  var pending = false;

  function slot(id) {
    if (!ALL[id]) ALL[id] = { stack: [], top: -1 };
    return ALL[id];
  }
  function curSlot() {
    var id = activeSec();
    return (id && SECS.indexOf(id) >= 0) ? slot(id) : null;
  }

  function activeSec() {
    var s = document.querySelector('main > .ry-sec.ry-active');
    return s ? s.id : null;
  }
  function isTarget() {
    var id = activeSec();
    return !!id && SECS.indexOf(id) >= 0;
  }

  /* 快照里凡是「时间戳」都要抹平：runyeSaveProject 每次都写 savedAt，
     isoDiagram.editor / terrain / constructionNet 等子对象里也可能带自己的时间字段。
     只要有一处时间戳，两份内容完全相同的快照字符串就永不相等
     ⇒ push 去重、undo 的「跳过相同项」双双失效 ⇒ 按 Ctrl+Z 看起来没反应。
     恢复时这些字段无人读取，抹平无副作用。 */
  function stripVolatile(o, depth) {
    depth = depth || 0;
    if (!o || typeof o !== 'object' || depth > 8) return o;
    if (Object.prototype.toString.call(o) === '[object Array]') {
      for (var i = 0; i < o.length; i++) {
        if (o[i] && typeof o[i] === 'object') stripVolatile(o[i], depth + 1);
      }
      return o;
    }
    for (var k in o) {
      var v = o[k];
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) o[k] = '';
      else if (typeof v === 'number' && v > 1e12 && v < 2e12) o[k] = 0;   // 毫秒级时间戳
      else if (v && typeof v === 'object') stripVolatile(v, depth + 1);
    }
    return o;
  }

  /* 快照：借用主站工程序列化（静默、走临时 key、立即清理）。
     __ryUndoQuiet 让主站跳过与"存档"无关的材料量重算副作用，避免每次快照都全量重算材料清单。 */
  function capture() {
    if (typeof global.runyeSaveProject !== 'function') return null;
    var prev = global.__ryUndoQuiet;
    global.__ryUndoQuiet = true;
    try {
      /* A prior interrupted run may leave the temporary key behind. Never treat it as
         this capture when canonical group export or project serialization now fails. */
      try { global.localStorage.removeItem(KEY); } catch (e0) { }
      if (global.runyeSaveProject(true, KEY) !== true) return null; // ★ (silent, key)
      var s = global.localStorage.getItem(KEY);
      /* ★ 归一化 savedAt 后才能当快照用：runyeSaveProject 每次都写
         `savedAt:new Date().toISOString()`，两次相隔 1ms 的快照字符串也永不相等
         ⇒ push 的去重彻底失效 ⇒ 同一状态被反复入栈 ⇒ 按一次 Ctrl+Z 只是退到
         "同一状态的另一份副本"，表现就是"按了没反应"（本轮 M2 实测抓到）。
         恢复时 savedAt 无人读取，置空无副作用。 */
      if (s) {
        try { s = JSON.stringify(stripVolatile(JSON.parse(s))); }
        catch (e5) { /* 解析不动就原样用 */ }
      }
      /* ★ [v619] 图面改径（RyTlAutoEdits.cals）补进快照。
         v145 有明确用户约定：「改径不进任何存档，每次打开网页都清空」——
         所以它**不能**进工程 payload（否则导出工程/跨会话都会带上）。
         但撤销是会话内的行为，改错管径按 Ctrl+Z 必须能退回，这一层只能补。
         做法：只在**快照字符串**上挂一个 `__undoCals` 字段（runyeSaveProject 写盘的那份没有它，
         盘上/导出文件逐字节不变）；没有改径时不挂 ⇒ 快照字符串保持原样，去重不受影响。 */
      try {
        var ae = global.RyTlAutoEdits;
        if (s && ae && typeof ae.calibersMap === 'function') {
          var cm = ae.calibersMap(), ks = cm ? Object.keys(cm) : [];
          if (ks.length) {
            var o = JSON.parse(s), bag = {};
            for (var i2 = 0; i2 < ks.length; i2++) bag[ks[i2]] = cm[ks[i2]];
            o.__undoCals = bag;
            s = JSON.stringify(o);
          }
        }
      } catch (e6) { }
      return s || null;
    } catch (e) {
      return null;
    } finally {
      global.__ryUndoQuiet = prev;
      try { global.localStorage.removeItem(KEY); } catch (e2) { }
    }
  }

  /* ★ 基线必须**按页**建立（本轮实测踩到）：快照是整站级的，但**页面上下文**是分页的。
     若基线拍在"成组页还没进入（__runyeGroupEdit 尚未建立）"的时刻，
     用户在成组页布完管按 Ctrl+Z 会退到"整页空掉"—— 那不是他要的"上一步"。
     ⇒ 首次进入某目标页时，为该页单独建栈并把"进入这一页时的状态"作为它的 stack[0]；
       再次进出**不重设**（否则去趟一趟杠料清单就丢光全部历史）。
     （定时器 + 手势钩子双保险：程序化切页不会产生 click，只靠手势钩子会漏。） */
  var lastSec = null, resetT = 0;
  /* immediate=true 时**同步**拍基线（必须用于手势钩子：那里正处在"操作前"，
     延迟拍会把"操作后"当成基线 ⇒ 该次操作变得不可撤销——本轮实测踩到、U1② 直接失败）。
     定时器路径传 false：切页那一刻页面正在做自己的同步重算（三级页尤其重），
     晚 0.4s 拍基线不改变语义，但切页手感好得多。 */
  function syncSection(immediate) {
    var id = activeSec();
    if (id === lastSec) return false;
    lastSec = id;
    if (SECS.indexOf(id) < 0) return false;
    var S = slot(id);
    /* ★ 该页已有基线 ⇒ 原样保留历史（这就是“往返不清空”的关键），只清掉待拍的基线定时器。 */
    if (S.top >= 0) { clearTimeout(resetT); return true; }
    clearTimeout(resetT);
    if (immediate) { var s = capture(); if (s) pushTo(S, s, 'base'); return true; }
    resetT = setTimeout(function () { var s = capture(); if (s) pushTo(S, s, 'base'); }, 400);
    return true;
  }
  setInterval(function () { syncSection(false); }, 1000);

  /* 入栈追踪环（诊断用）：一次手势到底入了几档、每档是谁拍的 —— 排查「按一次 Ctrl+Z 退两步」时第一手要看的东西。
     只在内存里留最近 60 条，不落盘；正常使用零开销（就是一次 push 数组）。 */
  var TRACE = [];
  function sig(s) {
    if (!s) return 'null';
    var h = 5381;
    for (var i = 0; i < s.length; i += 7) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return s.length + '#' + h.toString(36);
  }
  function trace(src, added, snap) {
    var S = curSlot();
    TRACE.push({ src: src, added: added, top: S ? S.top : -1, len: S ? S.stack.length : 0, sig: sig(snap), t: Date.now() % 100000 });
    if (TRACE.length > 60) TRACE.shift();
  }

  function pushTo(S, snap, src) {
    if (!S || !snap) return false;
    if (S.top >= 0 && S.stack[S.top] === snap) { trace(src || '?', 0, snap); return false; }   // 没变化 → 不入栈
    S.stack = S.stack.slice(0, S.top + 1);
    S.stack.push(snap);
    if (S.stack.length > MAX) S.stack.shift();
    S.top = S.stack.length - 1;
    trace(src || '?', 1, snap);
    refreshTitle();
    return true;
  }
  function push(snap, src) { return pushTo(curSlot(), snap, src); }

  /* —— [v1233] 状态源（registerSource）：模块私有状态并入全局快照 ——
     一个栈条目 = 工程快照字符串 + 全部「活跃」状态源的快照。
     无活跃源时条目保持纯工程快照字符串（与 v619 前格式逐字节一致，dump/探针不受影响）；
     有源时条目为 {"__composite":1,"p":<工程快照>,"src":{<id>:<源快照>}}。
     源快照一律转成字符串存（对象源由 registerSource 调用方自己 JSON.stringify，
     restore 收到原字符串自行 parse），比较与去重全部走整条字符串，语义不变。 */
  var SOURCES = [];   // [{id, active, snapshot, restore}]
  function registerSource(def) {
    if (!def || !def.id || typeof def.snapshot !== 'function' || typeof def.restore !== 'function') return false;
    for (var i = 0; i < SOURCES.length; i++) {
      if (SOURCES[i].id === def.id) { SOURCES[i] = def; return true; }
    }
    SOURCES.push(def);
    return true;
  }
  function snapshotAll() {
    var s = capture();
    if (!s) return null;
    var regs = {}, has = false;
    for (var i = 0; i < SOURCES.length; i++) {
      try {
        var r = SOURCES[i];
        if (typeof r.active === 'function' && !r.active()) continue;
        var v = r.snapshot();
        if (v == null) continue;
        regs[r.id] = typeof v === 'string' ? v : JSON.stringify(v);
        has = true;
      } catch (e) { /* 单个源挂了不拖累整条线 */ }
    }
    if (!has) return s;
    try { return JSON.stringify({ __composite: 1, p: s, src: regs }); }
    catch (e2) { return s; }
  }
  /* 恢复一个栈条目：工程主体 + 全部已登记源（源数据缺失 = 该源当时不活跃，跳过）。 */
  function applySnap(str) {
    var o = null;
    try { o = JSON.parse(str); } catch (e) { }
    if (!o || o.__composite !== 1) return restore(str);
    var before = capture(), sources = [], touched = false;
    if (!before || !o.src || typeof o.src !== 'object') return false;
    function sourceString(r) {
      var value = r.snapshot();
      if (value == null) throw new Error('状态源快照不可用：' + r.id);
      return typeof value === 'string' ? value : JSON.stringify(value);
    }
    try {
      Object.keys(o.src).forEach(function (id) {
        var r = SOURCES.find(function (s) { return s.id === id; });
        if (!r || typeof r.restore !== 'function') throw new Error('状态源未就绪：' + id);
        sources.push({ source: r, before: sourceString(r), target: o.src[id] });
      });
      touched = true;
      if (!restore(o.p)) throw new Error('工程快照恢复未确认');
      sources.forEach(function (item) {
        if (item.source.restore(item.target) === false || sourceString(item.source) !== item.target)
          throw new Error('状态源恢复未确认：' + item.source.id);
      });
      return true;
    } catch (err) {
      var rolledBack = true;
      if (touched) {
        try { rolledBack = restore(before); } catch (e2) { rolledBack = false; }
        sources.forEach(function (item) {
          try {
            if (item.source.restore(item.before) === false || sourceString(item.source) !== item.before) rolledBack = false;
          } catch (e3) { rolledBack = false; }
        });
      }
      global.__ryUndoLastError = String(err && err.message || err) + (rolledBack ? '；原状态已保留' : '；回滚未完整确认，请保留现场，勿继续编辑');
      return false;
    }
  }

  /* 「操作前」入栈：栈里还没有历史时，它是**基线**，不是新的一步。
     ★ 为什么单独一条路径（v619 探针 run3 抓到）：stack[0] 是进入本页时由 syncSection
       拍的，三级页的简图生成是异步的（切页 400ms 后才拍，生成往往还没完），
       基线可能停在「简图还没画」的状态。此时直接 push 出手前状态，就会在
       "基线 → 操作后" 之间**凭空多出一档**（实测栈深 0→2）⇒ 用户按一次 Ctrl+Z
       只退回"还没重算完"的样子、图反而空掉，再按一次才到他要的上一步。
       还没有历史时，「出手前的状态」才是真正的上一步 ⇒ 直接覆盖 stack[0]，并把
       它之后的 redo 尾巴丢掉（语义等同"从这里重新开始记"）。 */
  function pushPre(snap) {
    var S = curSlot();
    if (!S || !snap) return false;
    if (S.top === 0) {
      if (S.stack[0] === snap) { trace('mark.pre', 0, snap); return false; }
      S.stack = [snap]; S.top = 0;
      trace('mark.pre=base', 1, snap); refreshTitle();
      return true;
    }
    return pushTo(S, snap, 'mark.pre');
  }

  /* 手势结束 → 下一轮事件循环取快照（此刻本轮处理器的写入已全部落地）。
     pending 保证同一次手势里的 pointerup + click 只跑一次。 */
  function mark() {
    syncSection(true);                          /* 先保证基线是本页的、且拍在"操作前" */
    if (!isTarget() || pending) return;
    pending = true;
    /* ★ 改成「操作前 / 操作后」双快照：完整回归探针实测同一份代码在两条路径下结论相反
       （最小路径 28→0 通过、完整路径 U1② 停在 28），说明只靠"与栈顶比对"会把
       某一次的"操作后状态"当成基线 ⇒ 那一步就变得不可撤销。
       捕获阶段一定是"操作前"，先入栈它（与栈顶相同会被 push 去重跳过），
       再入栈"操作后" ⇒ 撤销必然回到这一步之前，不再依赖基线时机。
       代价是每次手势多一次序列化；capture 内部已跳过材料重算，实测可接受。 */
    var pre = snapshotAll();
    setTimeout(function () {
      pending = false;
      if (pre) pushPre(pre);
      push(snapshotAll(), 'mark.post');
    }, 0);
  }

  /* 恢复：把快照塞回临时 key，走主站标准恢复路径（静默）。 */
  function restore(snap) {
    var restored = false;
    global.__ryUndoQuiet = true;
    try {
      global.localStorage.setItem(KEY, snap);
      if (typeof global.runyeLoadProject === 'function') restored = global.runyeLoadProject(KEY, true) === true;  // ★ (key, silent)
    } catch (e) {
      /* 恢复失败不抛给用户，保持界面可用；但要留下现场，否则"按了没反应"无从查起 */
      try { global.__ryUndoLastError = String((e && e.message) || e); } catch (e4) { }
    } finally {
      global.__ryUndoQuiet = false;
      try { global.localStorage.removeItem(KEY); } catch (e2) { }
    }
    if (!restored) {
      try { global.__ryUndoLastError = '工程快照恢复未确认'; } catch (e4) { }
      return false;
    }
    /* ★ [v619] 图面改径回写 —— 与 capture 里的 `__undoCals` 成对。
       v145 让改径「不进存档」，因此 runyeLoadProject 恢复后 cals 必然为空；
       撤销要回到上一步，就得把快照里那份改径重新落回去（多退的删掉、少的补上）。
       条数通常只有个位数（用户手动改过几根），逐条 setCaliber 的通知开销可忽略。 */
    try {
      var ae3 = global.RyTlAutoEdits;
      if (ae3 && typeof ae3.calibersMap === 'function') {
        var want = null;
        try { var oo = JSON.parse(snap); want = (oo && oo.__undoCals) || null; } catch (e7) { }
        var w = want || {}, curMap = ae3.calibersMap() || {}, pk = Object.keys(curMap);
        for (var a = 0; a < pk.length; a++) {
          if (!(pk[a] in w) && typeof ae3.clearCaliber === 'function') ae3.clearCaliber(pk[a], 'undo');
        }
        var wk = Object.keys(w);
        for (var b = 0; b < wk.length; b++) {
          if (Math.abs((curMap[wk[b]] || 0) - w[wk[b]]) > 1e-6 && typeof ae3.setCaliber === 'function') {
            ae3.setCaliber(wk[b], w[wk[b]], null, 'undo');
          }
        }
      }
    } catch (e8) { }
    /* ★ 三级页「联合灌溉 1/2/3/4 区」按钮组的高亮是**纯 DOM 状态**，不在工程快照里（快照只有 tlDiagramData.combinedN）。
       撤销后数据回到上一步、按钮却仍停在旧选项，界面与数据不一致
       （实测：点「4 区」→ Ctrl+Z，combinedN 已回 2，按钮仍高亮「4 区」）。
       恢复后按 combinedN 把高亮同步回去；只做这一件事，不重建整条重算链。 */
    try {
      if (activeSec() === 'tlPipePlanSection') {
        var zcn = global.tlDiagramData ? global.tlDiagramData.combinedN : null;
        if (typeof zcn === 'number' && isFinite(zcn)) {
          var zcg = document.getElementById('tlZoneCountGroup');
          if (zcg) {
            zcg.querySelectorAll('button').forEach(function (b) {
              b.classList.toggle('selected', String(b.getAttribute('data-n')) === String(zcn));
            });
          }
        }
      }
    } catch (e5) { }
    /* 成组页的画布是自绘的，恢复后要让它重画一次（其余两页由 runyeLoadProject 内部刷新）。 */
    try {
      if (activeSec() === 'grPipeSection' && typeof global.grRefreshGroupPage === 'function') {
        global.grRefreshGroupPage();
      }
    } catch (e3) { }
    /* ★ [v619 2026-10-20] 三级图面重绘 —— 「数据回去了、画面没回去」的根因。
       runyeLoadProject 的恢复尾段只重算结果条（renderThreeLevel / tlUpdatePlanBar），
       而简图 SVG（管道、三通、阀门、节点圆点、尺寸标注线、整图平移）是**渲染时按状态画**的，
       不重绘就会出现：数据已回到上一步，图上还是拖动后的样子。
       优先用工作区的轻量重绘（只按现有几何重画，不重新生成管网）；
       工作区没起来（例如只在化简图态）才退回 tlAutoGenerate。 */
    try {
      if (activeSec() === 'tlPipePlanSection') {
        var ws = global.RyTlWs;
        if (ws && typeof ws.render === 'function') ws.render();
        else if (typeof global.tlAutoGenerate === 'function' && global.tlDiagramData) {
          global.tlAutoGenerate({ scroll: false });
        }
        if (typeof global.tlUpdatePlanBar === 'function') global.tlUpdatePlanBar();
      }
    } catch (e6) { }
    return true;
  }

  function undo() {
    var S = curSlot();
    if (!S || S.top <= 0) { tip('没有可回退的步骤'); return false; }
    /* ★ 向前跳过「与当前状态相同」的快照。
       入栈时机不总能完美命中「操作前」（实测：按钮绑在 pointerdown、程序化 click()
       不产生 pointer 事件……都可能让栈里出现连续两份"操作后"），只做 top-- 就会退到
       一份和现在一模一样的快照 ⇒ 用户看到的就是"按了没反应"。
       改成"退到第一个和现在不同的状态"，撤销语义才稳。 */
    var cur = snapshotAll();
    var i = S.top - 1;
    while (i >= 0 && S.stack[i] === cur) i--;
    if (i < 0) { S.top = 0; tip('没有可回退的步骤'); return false; }
    if (!applySnap(S.stack[i])) {
      tip('撤销恢复失败，历史位置已保留');
      return false;
    }
    S.top = i;
    tip('已回退上一步（还可回退 ' + S.top + ' 步）');
    return true;
  }

  /* [v1233] 重做：undo 的镜像。游标前移，跳过「与当前状态相同」的快照（同 undo 的
     去重理由），恢复后 tip 报剩余可重做步数。pushTo 的「历史中间做新编辑砍掉重做分支」
     保持不变 —— 这是标准 undo 语义，redo 只在游标 < len-1 时可用。 */
  function redo() {
    var S = curSlot();
    if (!S || S.top < 0 || S.top >= S.stack.length - 1) { tip('没有可重做的步骤'); return false; }
    var cur = snapshotAll();
    var i = S.top + 1;
    var n = S.stack.length;
    while (i < n && S.stack[i] === cur) i++;
    if (i >= n) { S.top = n - 1; tip('没有可重做的步骤'); return false; }
    if (!applySnap(S.stack[i])) {
      tip('重做恢复失败，历史位置已保留');
      return false;
    }
    S.top = i;
    tip('已重做（还可重做 ' + (S.stack.length - 1 - S.top) + ' 步）');
    return true;
  }

  /* —— 轻量提示条（自建，1.2s 自动消失；不依赖主站 toast，避免跨 IIFE 调用）—— */
  var tipEl = null, tipT = 0;
  function tip(msg) {
    try {
      if (!tipEl) {
        tipEl = document.createElement('div');
        tipEl.id = 'ryUndoTip';
        tipEl.style.cssText = 'position:fixed;left:50%;bottom:52px;transform:translateX(-50%);' +
          'background:rgba(15,23,42,.86);color:#fff;padding:7px 14px;border-radius:4px;' +
          'font-size:12px;line-height:1.3;z-index:99999;pointer-events:none;' +
          'opacity:0;transition:opacity .16s';
        document.body.appendChild(tipEl);
      }
      tipEl.textContent = msg;
      tipEl.style.opacity = '1';
      clearTimeout(tipT);
      tipT = setTimeout(function () { if (tipEl) tipEl.style.opacity = '0'; }, 1200);
    } catch (e) { }
  }

  /* —— 事件挂接 —— */
  /* ★ 必须是 pointerdown，不能是 pointerup：本工程不少按钮（含 #ppAutoPipe 自动管路）
     把动作绑在 **pointerdown / mousedown** 上，等 pointerup 冒泡到 document 时
     动作早已执行完 ⇒ "操作前"快照拍到的其实是"操作后"（dump 实测：
     栈里第二项 pm 就已经是 28 根）⇒ 按一次 Ctrl+Z 退到它，表现就是"没反应"。
     捕获阶段的 pointerdown 一定早于元素上的任何处理器。 */
  ['pointerdown', 'click', 'change'].forEach(function (t) {
    document.addEventListener(t, mark, true);
  });
  /* 输入类：连续敲键合并成一步（否则每敲一个字符都算一步） */
  document.addEventListener('input', function () {
    if (!isTarget()) return;
    clearTimeout(timer);
    timer = setTimeout(function () { push(snapshotAll(), 'input'); }, INPUT_MERGE_MS);
  }, true);

  /* ★ [v619 2026-10-20] 拖动也要产生「操作后」快照 —— 这是「误操作拖了标识/管道却退不回去」的根因。
     原来只在 pointerdown/click/change 上拍快照：pointerdown 拍的是「操作前」，拖动过程在
     pointermove/up 里写数据，而 pointerdown 之后那个 setTimeout(0) 早已执行完
     ⇒ 这次拖动永远没有「操作后」快照入栈。而拖动结束后 click 常常**根本不到**
     （工作区命中管线后会 setPointerCapture + preventDefault，工程注释里有实测：3 次 pointerdown / 0 次 click）
     ⇒ 后果一：栈顶停在拖动前，再按 Ctrl+Z 退的是"上一步再上一步"；后果二：拖完第一次按 Ctrl+Z 直接
     提示「没有可回退的步骤」。
     修法：抬手时（pointerup / mouseup / touchend / pointercancel）延后 120ms 补拍一次。
     延后是必须的 —— 本工程不少拖动把落盘写在 **mouseup**（如简图的 _tlDragUp / _tlNodeDragUp），
     而 pointerup 早于 mouseup 派发，立刻拍会拍到"还没落盘"的中间态。
     120ms 内的多次抬手由 clearTimeout 合并，pushTo 自身还会按字符串去重。 */
  var postT = 0;
  function schedulePost() {
    if (!isTarget()) return;
    clearTimeout(postT);
    postT = setTimeout(function () { postT = 0; push(snapshotAll(), 'post'); }, 120);
  }
  ['pointerup', 'mouseup', 'touchend', 'pointercancel'].forEach(function (t) {
    document.addEventListener(t, schedulePost, true);
  });

  /* [v1233] Ctrl+Z = 撤销；Ctrl+Shift+Z / Ctrl+Y = 重做。目标页内全局接管（含输入框，
     用户明确要求）。非目标页完全不插手，浏览器原生行为保持。 */
  document.addEventListener('keydown', function (e) {
    if (global.__ryUndoInjectDisable) return;   /* 仅注入体检用：关掉拦截以证明本探针不是恒绿 */
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    var k = String(e.key).toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (!isTarget()) return;              // 非目标页 → 完全不插手
    if (k === 'y' || e.shiftKey) {
      if (!redo()) { e.preventDefault(); return; }
    } else {
      if (!undo()) { e.preventDefault(); return; }
    }
    e.preventDefault();
  }, true);

  /* 状态栏右侧角标：显示当前可回退步数（元素不存在就静默跳过） */
  function refreshTitle() {
    try {
      var b = document.getElementById('ryUndoBadge');
      if (!b) {
        var host = document.querySelector('.ry-statusbar');
        if (!host) return;
        b = document.createElement('span');
        b.id = 'ryUndoBadge';
        b.style.cssText = 'font-size:11px;opacity:.72;margin-left:6px';
        host.appendChild(b);
      }
      var S = curSlot();
      var n = S ? S.top : -1;
      var m = S ? (S.stack.length - 1 - S.top) : 0;
      b.textContent = (n > 0 ? '↩ 可回退 ' + n + ' 步' : '') + (m > 0 ? ' ⇧ 可重做 ' + m + ' 步' : '');
    } catch (e) { }
  }

  /* —— [v1233] 写库出口自动捕获：包装 window.runyeSaveProject ——
     主站所有工程写入（含 AI 应用、程序化改径、data-service 等绕过 DOM 手势的路径）
     最终都汇到这里；包装后在写入成功且本页是目标页时防抖补拍一次快照。
     三重防误触：①__ryUndoQuiet（capture/restore 自己的临时 key 写入，杜绝自递归）；
     ②key===KEY（本模块临时 key 兜底）；③isTarget()（非目标页写入不入本页栈——
     各页栈是独立的，别页写入由该页下次手势的 mark() 差异捕获）。
     inline-12 的 RESTORE_ROLLBACK_KEY / runye-ai-plan 的 AI_UNDO_KEY 等临时 key 写入
     只是"拍当前状态"不是"改状态"，快照与栈顶相同会被 pushTo 去重跳过，零副作用。 */
  var saveExitT = 0;
  function saveExitCapture() {
    clearTimeout(saveExitT);
    saveExitT = setTimeout(function () { saveExitT = 0; push(snapshotAll(), 'save.exit'); }, 150);
  }
  (function wrapSaveProject() {
    var f = global.runyeSaveProject;
    if (typeof f !== 'function') { setTimeout(wrapSaveProject, 300); return; }   // 主站脚本在本文件之前，正常一次就位
    if (f.__ryUndoWrapped) return;
    var wrapped = function (silent, key, snapshotOnly) {
      var r = f.apply(this, arguments);
      try {
        if (r === true && !global.__ryUndoQuiet && key !== KEY && isTarget()) saveExitCapture();
      } catch (e) { /* 出口钩子绝不影响保存主链路 */ }
      return r;
    };
    wrapped.__ryUndoWrapped = true;
    global.runyeSaveProject = wrapped;
  })();

  /* 预热：等主站初始化完成（能取到快照）即可；基线不再在这里压 ——
     每页的基线由 syncSection 在**首次进入该页**时建立（否则会把别的页的状态当成本页基线）。 */
  (function boot() {
    var tries = 0;
    (function step() {
      tries++;
      var s = capture();
      if (s) return;
      if (tries < 40) setTimeout(step, 300);
    })();
  })();

  global.RyUndo = {
    undo: undo,
    redo: redo,
    capture: capture,
    push: push,
    registerSource: registerSource,
    depth: function () { var S = curSlot(); return S ? S.top : -1; },
    redoDepth: function () { var S = curSlot(); return S ? (S.stack.length - 1 - S.top) : 0; },
    debug: function () { var S = curSlot(); return { top: S ? S.top : -1, len: S ? S.stack.length : 0, target: isTarget(), sec: activeSec(), pages: Object.keys(ALL), sources: SOURCES.map(function (r) { return r.id; }) }; },
    /* 诊断用：最近 60 次入栈尝试（谁拍的 / 有没有真入栈 / 入栈前后的栈深与内容指纹） */
    trace: function (n) { return TRACE.slice(-(n || 20)); },
    traceClear: function () { TRACE.length = 0; },
    /* 诊断用：把栈里每一份快照的关键字段摊开（"按了没反应"时第一手要看的东西） */
    dump: function () {
      var S = curSlot(); if (!S) return [];
      var out = [];
      for (var i = 0; i <= S.top && i < S.stack.length; i++) {
        try {
          var d = JSON.parse(S.stack[i]);
          var srcKeys = null;
          if (d && d.__composite === 1) { srcKeys = Object.keys(d.src || {}); d = JSON.parse(d.p); }
          var pp = d.pipePlan || {};
          var m = pp.mainPipes ? pp.mainPipes.length : null;
          if (m === null && pp.mains) m = pp.mains.length;
          out.push({ i: i, pm: m, ppKeys: Object.keys(pp).slice(0, 10), src: srcKeys, size: S.stack[i].length });
        } catch (e) { out.push({ i: i, parse: 'fail' }); }
      }
      return out;
    }
  };
})(window);
