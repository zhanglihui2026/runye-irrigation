/* U4 撤销协调器：复用工程快照与私有状态源，不新增第二套工程模型。
 * 当前范围：大田分区/管路/材料共用同地块时间线；历史组页、面积工具仍保留独立历史域。
 * Ctrl+Z/Ctrl+Y/Ctrl+Shift+Z 在非文本编辑目标生效；地图、独立山地仍由各自历史负责。
 * 快照只构造不归档；采集或恢复失败不移动游标。历史保留最多30条，合计12MiB UTF-8字节。
 * 全工程跨页统一顺序、领域事务捕获尚待按 U4 覆盖矩阵接入，不能声称已经完成。
 */
(function (global) {
  'use strict';

  /* [v1233] areaTool（面积测量工具页）并入目标页：该页此前只有 inline-10 自己的
     Ctrl+Z 弹点（单步、无重做、与全局线互不相通），现经 registerSource 把多边形/
     标定点并入全局快照，Ctrl+Z / Ctrl+Shift+Z 走同一条线。
     onlineMapSection 有意不加：该页已有完整 undo+redo 引擎（见文件头第 6 条）。 */
  var SECS = ['pipePlanSection', 'tlPipePlanSection', 'detailsSection', 'grPipeSection', 'areaTool'];
  var MAX = 30;                 // 栈深（30 步足够，且控制内存）
  var KEY = '__ry_undo_tmp__';  // 临时存档 key（每次用完即删，不污染用户存档）
  var MAX_BYTES = 12 * 1024 * 1024; // 所有页面历史的 UTF-8 序列化字节预算，不是进程内存
  var restoring = false;
  var transactionDepth = 0, gestureOwner = null, gestureCaptured = false;
  var historyClock = 0;
  var INPUT_MERGE_MS = 600;     // 连续输入合并成一步

  /* 大田分区与管路是同一设计模型的两个视图，按地块共用 planning 域。
     面积工具和历史组页仍使用各自域；往返页面不重置已有历史。 */
  var ALL = {};                 // domain::plotId -> 历史与预算元数据
  var timer = 0;
  var pending = false, pendingPre = null, pendingOwner = null, captureEpoch = 0;
  var inputOwner = null, postOwner = null, saveOwner = null;

  function slot(id) {
    if (!ALL[id]) ALL[id] = { stack: [], top: -1, sizes: [], bytes: 0, stamp: ++historyClock };
    return ALL[id];
  }
  function historyKey() {
    var id = activeSec();
    var domain = id === 'pipePlanSection' || id === 'tlPipePlanSection' || id === 'detailsSection' ? 'planning' : id;
    return id && SECS.indexOf(id) >= 0 ? domain + '::' + String(global.currentPlotId || 'unbound') : null;
  }
  function curSlot() { var key = historyKey(); return key ? slot(key) : null; }
  function utf8Bytes(str) {
    var bytes = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 128) bytes++;
      else if (c < 2048) bytes += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length && str.charCodeAt(i + 1) >= 0xdc00 && str.charCodeAt(i + 1) <= 0xdfff) { bytes += 4; i++; }
      else bytes += 3;
    }
    return bytes;
  }
  function totalBytes() { return Object.keys(ALL).reduce(function(n,k){ return n + ALL[k].bytes; },0); }
  function dropAt(S, i) {
    S.bytes -= S.sizes[i]; S.sizes.splice(i,1); S.stack.splice(i,1);
    if (i <= S.top) S.top--;
  }
  function enforceBudget(S) {
    while (S.stack.length > MAX) dropAt(S,0);
    var others = Object.keys(ALL).filter(function(k){return ALL[k] !== S;}).sort(function(a,b){return ALL[a].stamp-ALL[b].stamp;});
    while (totalBytes() > MAX_BYTES && others.length) delete ALL[others.shift()];
    while (totalBytes() > MAX_BYTES && S.stack.length > 1) {
      dropAt(S, S.top > 0 ? 0 : S.stack.length-1);
    }
    // 单条超过预算只保留当前态，绝不删除工程；诊断明确报告实际字节数。
    if (S.bytes > MAX_BYTES) global.__ryUndoBudgetNotice = '当前快照超过撤销预算，仅保留当前态；工程未删除';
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
      var volatileKey = /^(savedAt|updatedAt|createdAt|generatedAt|timestamp|ts|_ts|lastModified)$/.test(k);
      if (volatileKey && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) o[k] = '';
      else if (volatileKey && typeof v === 'number' && v > 1e12 && v < 2e12) o[k] = 0;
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
      if (global.runyeSaveProject(true, KEY, true) !== true) return null; // ★ (silent, key)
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
    var key = historyKey();
    if (key === lastSec) return false;
    lastSec = key;
    if (SECS.indexOf(id) < 0) return false;
    var S = slot(key);
    /* ★ 该页已有基线 ⇒ 原样保留历史（这就是“往返不清空”的关键），只清掉待拍的基线定时器。 */
    if (S.top >= 0) { clearTimeout(resetT); return true; }
    clearTimeout(resetT);
    if (immediate) { var s = snapshotAll(); if (s) pushTo(S, s, 'base'); return true; }
    resetT = setTimeout(function () { if(key !== historyKey() || restoring)return; var s = snapshotAll(); if (s) pushTo(S, s, 'base'); }, 400);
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
    if (!S || !snap || restoring) return false;
    if (S.top >= 0 && S.stack[S.top] === snap) { trace(src || '?', 0, snap); return false; }   // 没变化 → 不入栈
    while(S.stack.length > S.top + 1) dropAt(S,S.stack.length-1);
    var size = utf8Bytes(snap);
    S.stack.push(snap); S.sizes.push(size); S.bytes += size; S.stamp = ++historyClock;
    S.top = S.stack.length - 1;
    enforceBudget(S);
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
        if (v == null) throw new Error('状态源快照不可用：' + r.id);
        regs[r.id] = typeof v === 'string' ? v : JSON.stringify(v);
        if (typeof regs[r.id] !== 'string') throw new Error('状态源不能序列化：' + r.id);
        has = true;
      } catch (e) { global.__ryUndoLastError = String(e && e.message || e); return null; }
    }
    if (!has) return s;
    try { return JSON.stringify({ __composite: 1, p: s, src: regs }); }
    catch (e2) { global.__ryUndoLastError = String(e2 && e2.message || e2); return null; }
  }
  /* 恢复一个栈条目：工程主体 + 全部已登记源（源数据缺失 = 该源当时不活跃，跳过）。 */
  function applySnap(str, expectedCurrent) {
    var o = null;
    try { o = JSON.parse(str); } catch (e) { }
    if (!o) return false;
    if (o.__composite !== 1) o = { p: str, src: {} };
    var expected = null;
    try { expected = expectedCurrent ? JSON.parse(expectedCurrent) : null; } catch (eExpected) { return false; }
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
        var currentSource = sourceString(r);
        if (r.guardHistory && expected && (!expected.src || !historySourceMatches(r,currentSource,expected.src[id])))
          throw new Error('状态源已被其他编辑更新：' + id + '，请刷新后继续');
        sources.push({ source: r, before: currentSource, target: o.src[id] });
      });
      touched = true;
      restoring = true;
      if (!restore(o.p)) throw new Error(global.__ryUndoLastError || '工程快照恢复未确认');
      sources.forEach(function (item) {
        if (item.source.restore(item.target, item.before) === false || sourceString(item.source) !== item.target)
          throw new Error('状态源恢复未确认：' + item.source.id);
      });
      return true;
    } catch (err) {
      var rolledBack = true;
      if (touched) {
        try { rolledBack = restore(before); } catch (e2) { rolledBack = false; }
        sources.forEach(function (item) {
          try {
            var actual = sourceString(item.source);
            if (item.source.guardHistory && actual !== item.target && actual !== item.before) rolledBack = false;
            else if (item.source.restore(item.before, actual) === false || sourceString(item.source) !== item.before) rolledBack = false;
          } catch (e3) { rolledBack = false; }
        });
      }
      global.__ryUndoLastError = String(err && err.message || err) + (rolledBack ? '；原状态已保留' : '；回滚未完整确认，请保留现场，勿继续编辑');
      return false;
    } finally { restoring = false; }
  }

  /* 操作前态与当前项去重入栈；不能覆盖基线而丢掉首次编辑的前态。 */
  function pushPre(snap) { return pushTo(curSlot(), snap, 'mark.pre'); }

  function historySourceMatches(source,actual,expected){
    return source.guardIdentity ? source.guardIdentity(actual)===source.guardIdentity(expected) : actual===expected;
  }

  function guardedHistoryMatches(snap) {
    var S = curSlot();
    if (!S || S.top < 0) return true;
    try {
      var current = JSON.parse(snap || snapshotAll()), expected = JSON.parse(S.stack[S.top]);
      return SOURCES.every(function (r) {
        if (!r.guardHistory || (r.active && !r.active())) return true;
        if (current.src && expected.src && historySourceMatches(r,current.src[r.id],expected.src[r.id])) return true;
        var paths=[];
        try{
          function differences(a,b,path){
            if(paths.length>=12||JSON.stringify(a)===JSON.stringify(b))return;
            if(a&&b&&typeof a==='object'&&typeof b==='object')Object.keys(Object.assign({},a,b)).forEach(function(k){differences(a[k],b[k],path+'.'+k);});
            else paths.push(path);
          }
          differences(JSON.parse(expected.src[r.id]),JSON.parse(current.src[r.id]),r.id);
        }catch(diagnosticError){}
        global.__ryUndoConflict={source:r.id,paths:paths};
        global.__ryUndoLastError = '状态源已被其他编辑更新：' + r.id + '，请重新打开工程后继续';
        return false;
      });
    } catch (e) { return false; }
  }
  function historyControl(e) {
    return !!(e && e.target && e.target.closest && e.target.closest('#ppUndo,[data-ry-undo],[data-ry-redo]'));
  }
  function guardedHistoryReady() {
    if (pending && pendingOwner === historyKey()) return guardedHistoryMatches(pendingPre);
    if (postT && gestureOwner === historyKey() && gestureCaptured) return true;
    return guardedHistoryMatches();
  }

  /* 手势结束 → 下一轮事件循环取快照（此刻本轮处理器的写入已全部落地）。
     pending 保证同一次手势里的 pointerup + click 只跑一次。 */
  function mark(e) {
    if (historyControl(e)) return;
    syncSection(true);                          /* 先保证基线是本页的、且拍在"操作前" */
    if (!isTarget() || pending || restoring || transactionDepth || global.__ryUndoQuiet) return;
    pending = true;
    /* ★ 改成「操作前 / 操作后」双快照：完整回归探针实测同一份代码在两条路径下结论相反
       （最小路径 28→0 通过、完整路径 U1② 停在 28），说明只靠"与栈顶比对"会把
       某一次的"操作后状态"当成基线 ⇒ 那一步就变得不可撤销。
       捕获阶段一定是"操作前"，先入栈它（与栈顶相同会被 push 去重跳过），
       再入栈"操作后" ⇒ 撤销必然回到这一步之前，不再依赖基线时机。
       代价是每次手势多一次序列化；capture 内部已跳过材料重算，实测可接受。 */
    var pre = snapshotAll(), owner = historyKey(), epoch = captureEpoch;
    if (!guardedHistoryMatches(pre)) {
      pending = false;
      if (e && e.type === 'pointerdown') { gestureOwner = owner; gestureCaptured = false; }
      return;
    }
    if (e && e.type === 'pointerdown') { gestureOwner = owner; gestureCaptured = !!pre; }
    pendingPre = pre; pendingOwner = owner;
    setTimeout(function () {
      if(epoch !== captureEpoch)return;
      pending = false; pendingPre = null; pendingOwner = null;
      if(owner !== historyKey() || restoring || !pre)return;
      var post = snapshotAll();
      if (!post) return;
      if (pre) pushPre(pre);
      push(post, 'mark.post');
    }, 0);
  }

  /* 恢复：把快照塞回临时 key，走主站标准恢复路径（静默）。 */
  function restore(snap) {
    var restored = false;
    var previousQuiet = global.__ryUndoQuiet;
    global.__ryUndoQuiet = true;
    try {
      global.localStorage.setItem(KEY, snap);
      if (typeof global.runyeLoadProject === 'function') restored = global.runyeLoadProject(KEY, true) === true;  // ★ (key, silent)
    } catch (e) {
      /* 恢复失败不抛给用户，保持界面可用；但要留下现场，否则"按了没反应"无从查起 */
      try { global.__ryUndoLastError = String((e && e.message) || e); } catch (e4) { }
    } finally {
      global.__ryUndoQuiet = previousQuiet;
      try { global.localStorage.removeItem(KEY); } catch (e2) { }
    }
    if (!restored) {
      try { global.__ryUndoLastError = '工程快照恢复未确认'+(global.__ryProjectRestoreError?'：'+global.__ryProjectRestoreError:''); } catch (e4) { }
      return false;
    }
    /* ★ [v619] 图面改径回写 —— 与 capture 里的 `__undoCals` 成对。
       v145 让改径「不进存档」，因此 runyeLoadProject 恢复后 cals 必然为空；
       撤销要回到上一步，就得把快照里那份改径重新落回去（多退的删掉、少的补上）。
       条数通常只有个位数（用户手动改过几根），逐条 setCaliber 的通知开销可忽略。 */
    try {
      var ae3 = global.RyTlAutoEdits;
      var want = null;
      try { var oo = JSON.parse(snap); want = (oo && oo.__undoCals) || null; } catch (e7) { }
      var w = want || {};
      if (ae3 && typeof ae3.calibersMap === 'function') {
        var curMap = ae3.calibersMap() || {}, pk = Object.keys(curMap);
        for (var a = 0; a < pk.length; a++) {
          if (!(pk[a] in w) && typeof ae3.clearCaliber === 'function') ae3.clearCaliber(pk[a], 'undo');
        }
        var wk = Object.keys(w);
        for (var b = 0; b < wk.length; b++) {
          if (Math.abs((curMap[wk[b]] || 0) - w[wk[b]]) > 1e-6 && typeof ae3.setCaliber === 'function') {
            if(ae3.setCaliber(wk[b], w[wk[b]], global.tlDiagramData, 'undo')===false){
              global.__ryUndoLastError='恢复管径被当前几何拒绝：'+wk[b];return false;
            }
          }
        }
      }
      if (JSON.stringify(ae3 && ae3.calibersMap ? ae3.calibersMap() : {}) !== JSON.stringify(w)) {
        var actual = ae3 && ae3.calibersMap ? ae3.calibersMap() : {};
        if (Object.keys(actual).length !== Object.keys(w).length || Object.keys(w).some(function(k){return actual[k] !== w[k];})) return false;
      }
    } catch (e8) { global.__ryUndoLastError = String(e8 && e8.message || e8); return false; }
    /* ★ 三级页「联合灌溉 1/2/3/4 区」按钮组的高亮是**纯 DOM 状态**，不在工程快照里（快照只有 tlDiagramData.combinedN）。
       撤销后数据回到上一步、按钮却仍停在旧选项，界面与数据不一致
       （实测：点「4 区」→ Ctrl+Z，combinedN 已回 2，按钮仍高亮「4 区」）。
       恢复后按 combinedN 把高亮同步回去；只做这一件事，不重建整条重算链。 */
    try {
      if (activeSec() === 'tlPipePlanSection' || activeSec() === 'pipePlanSection') {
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
      if (activeSec() === 'tlPipePlanSection' || activeSec() === 'pipePlanSection') {
        var ws = global.RyTlWs;
        if (ws && typeof ws.rerenderKeepView === 'function') ws.rerenderKeepView();
        else if (ws && typeof ws.render === 'function') ws.render();
        else if (typeof global.tlAutoGenerate === 'function' && global.tlDiagramData) {
          global.tlAutoGenerate({ scroll: false });
        }
        if (typeof global.tlUpdatePlanBar === 'function') global.tlUpdatePlanBar();
      }
    } catch (e6) { }
    return true;
  }

  function flushPendingHistory() {
    var key = historyKey();
    var needsPost = (pending && pendingOwner === key) || (timer && inputOwner === key) || (postT && postOwner === key) || (saveExitT && saveOwner === key);
    var pre = pending && pendingOwner === key ? pendingPre : null;
    captureEpoch++;
    clearTimeout(timer); clearTimeout(postT); clearTimeout(saveExitT); clearTimeout(resetT);
    timer = postT = saveExitT = 0; pending = false; pendingPre = null; pendingOwner = null;
    gestureOwner = null; gestureCaptured = false;
    if (needsPost) {
      var post = snapshotAll();
      if (!post) return false;
      if (pre) pushPre(pre);
      push(post, 'flush');
    }
    return true;
  }
  /* 同步领域事务：嵌套操作合并；鼠标手势由已有前/后快照收口。
     只接入可恢复的领域操作，不替代持久化出口的 CAS 或失败回滚。 */
  function transact(label, action) {
    if (typeof action !== 'function') return null;
    if (restoring || global.__ryUndoQuiet || transactionDepth || !isTarget()) return action();
    if (!gestureOwner && !guardedHistoryReady()) { tip('工程已被其他编辑更新，未执行操作'); return null; }
    if (gestureOwner === historyKey()) {
      if (!gestureCaptured) { tip('操作前状态采集失败，未修改工程'); return null; }
      return action();
    }
    if (!flushPendingHistory()) { tip('操作前状态采集失败，未修改工程'); return null; }
    var key = historyKey(), pre = snapshotAll(), result, error = null;
    if (!pre) { tip('操作前状态采集失败，未修改工程'); return null; }
    transactionDepth++;
    try { result = action(); } catch (err) { error = err; }
    finally { transactionDepth--; }
    if (key !== historyKey()) {
      global.__ryUndoLastError = '事务中切换了地块或历史域，未将操作记入其他工程';
      if (error) throw error;
      return result;
    }
    var post = snapshotAll();
    if (error || result === false || result === null || (result && result.ok === false) || !post) {
      if (!post || post !== pre) {
        var recovered = applySnap(pre);
        var rolledSlot = curSlot();
        if (recovered && rolledSlot && rolledSlot.stack[rolledSlot.top] === pre) rebaseRestoredEntry(rolledSlot);
        global.__ryUndoLastError = recovered ? '事务未完成，原状态已恢复' : '事务未完成且回滚未确认，请保留现场';
      }
      if (error) throw error;
      return post ? result : null;
    }
    if (post !== pre) { pushTo(curSlot(), pre, 'transaction.pre'); pushTo(curSlot(), post, String(label || 'transaction')); }
    return result;
  }
  function undo() {
    if (!guardedHistoryReady()) { tip('工程已被其他编辑更新，未执行撤销'); return false; }
    if (!flushPendingHistory()) { tip('当前状态采集失败，未执行撤销'); return false; }
    var S = curSlot();
    if (!S || S.top <= 0) { tip('没有可回退的步骤'); return false; }
    /* ★ 向前跳过「与当前状态相同」的快照。
       入栈时机不总能完美命中「操作前」（实测：按钮绑在 pointerdown、程序化 click()
       不产生 pointer 事件……都可能让栈里出现连续两份"操作后"），只做 top-- 就会退到
       一份和现在一模一样的快照 ⇒ 用户看到的就是"按了没反应"。
       改成"退到第一个和现在不同的状态"，撤销语义才稳。 */
    var cur = snapshotAll();
    if (!cur) { tip('当前状态采集失败，未执行撤销'); return false; }
    var i = S.top - 1;
    while (i >= 0 && S.stack[i] === cur) i--;
    if (i < 0) { S.top = 0; tip('没有可回退的步骤'); return false; }
    if (!applySnap(S.stack[i], S.stack[S.top])) {
      tip('撤销恢复失败，历史位置已保留');
      return false;
    }
    S.top = i;
    rebaseRestoredEntry(S);
    refreshTitle();
    tip('已回退上一步（还可回退 ' + S.top + ' 步）');
    return true;
  }

  /* [v1233] 重做：undo 的镜像。游标前移，跳过「与当前状态相同」的快照（同 undo 的
     去重理由），恢复后 tip 报剩余可重做步数。pushTo 的「历史中间做新编辑砍掉重做分支」
     保持不变 —— 这是标准 undo 语义，redo 只在游标 < len-1 时可用。 */
  function redo() {
    if (!guardedHistoryReady()) { tip('工程已被其他编辑更新，未执行重做'); return false; }
    if (!flushPendingHistory()) { tip('当前状态采集失败，未执行重做'); return false; }
    var S = curSlot();
    if (!S || S.top < 0 || S.top >= S.stack.length - 1) { tip('没有可重做的步骤'); return false; }
    var cur = snapshotAll();
    if (!cur) { tip('当前状态采集失败，未执行重做'); return false; }
    var i = S.top + 1;
    var n = S.stack.length;
    while (i < n && S.stack[i] === cur) i++;
    if (i >= n) { S.top = n - 1; tip('没有可重做的步骤'); return false; }
    if (!applySnap(S.stack[i], S.stack[S.top])) {
      tip('重做恢复失败，历史位置已保留');
      return false;
    }
    S.top = i;
    rebaseRestoredEntry(S);
    refreshTitle();
    tip('已重做（还可重做 ' + (S.stack.length - 1 - S.top) + ' 步）');
    return true;
  }

  /* 恢复器会归一化切线缓存/规范修订；以恢复后的实际态对齐当前历史项，
     避免下一次手势把表示差异当成新编辑；前后历史项及 redo 顺序不变。 */
  function rebaseRestoredEntry(S) {
    var actual = snapshotAll();
    if (!actual || S.stack[S.top] === actual) return;
    var bytes = utf8Bytes(actual);
    S.bytes += bytes - (S.sizes[S.top] || 0);
    S.sizes[S.top] = bytes;
    S.stack[S.top] = actual;
    enforceBudget(S);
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
    if (!isTarget() || restoring || transactionDepth) return;
    if (!guardedHistoryReady()) return;
    var owner = historyKey(); inputOwner = owner;
    clearTimeout(timer);
    timer = setTimeout(function () { timer=0; if(owner===historyKey()&&!restoring&&guardedHistoryMatches())push(snapshotAll(), 'input'); }, INPUT_MERGE_MS);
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
  function schedulePost(e) {
    if (historyControl(e)) return;
    if (!isTarget() || restoring || transactionDepth) return;
    if (gestureOwner === historyKey() && !gestureCaptured) { gestureOwner = null; return; }
    var owner = historyKey(); postOwner = owner;
    clearTimeout(postT);
    postT = setTimeout(function () { postT = 0; if(owner===historyKey()&&!restoring)push(snapshotAll(), 'post'); gestureOwner=null;gestureCaptured=false; }, 120);
  }
  ['pointerup', 'mouseup', 'touchend', 'pointercancel'].forEach(function (t) {
    document.addEventListener(t, schedulePost, true);
  });

  /* U4：文本输入保留原生撤销；其余目标页由此协调器消费一次快捷键。 */
  function textTarget(target) {
    return !!(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
      (target.closest && target.closest('[contenteditable="true"],[role="textbox"]'))));
  }
  document.addEventListener('keydown', function (e) {
    var target = e.target || document.activeElement;
    if (e.defaultPrevented || e.isComposing || textTarget(target) ||
        (e.composedPath && e.composedPath().some(textTarget))) return;
    if (global.__ryUndoInjectDisable) return;   /* 仅注入体检用：关掉拦截以证明本探针不是恒绿 */
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    var k = String(e.key).toLowerCase();
    if (k !== 'z' && k !== 'y') return;
    if (!isTarget()) return;              // 非目标页 → 完全不插手
    e.preventDefault();
    e.stopImmediatePropagation();
    if (k === 'y' || e.shiftKey) {
      if (!redo()) { e.preventDefault(); return; }
    } else {
      if (!undo()) { e.preventDefault(); return; }
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }, false); // 让局部绘图工具先消费自己的撤点/取消，避免一次按键被两套历史处理。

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
    var owner = historyKey(); saveOwner = owner;
    clearTimeout(saveExitT);
    saveExitT = setTimeout(function () { saveExitT = 0; if(owner===historyKey()&&!restoring)push(snapshotAll(), 'save.exit'); }, 150);
  }
  (function wrapSaveProject() {
    var f = global.runyeSaveProject;
    if (typeof f !== 'function') { setTimeout(wrapSaveProject, 300); return; }   // 主站脚本在本文件之前，正常一次就位
    if (f.__ryUndoWrapped) return;
    var wrapped = function (silent, key, snapshotOnly) {
      var r = f.apply(this, arguments);
      try {
        if (r === true && !global.__ryUndoQuiet && key !== KEY && isTarget() && !snapshotOnly && !restoring && !transactionDepth) saveExitCapture();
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
    transact: transact,
    undo: undo,
    redo: redo,
    capture: capture,
    push: push,
    registerSource: registerSource,
    budget: function () { var S=curSlot(); return { metric: "utf8-serialized-bytes", limit: MAX_BYTES, total: totalBytes(), current: S ? S.bytes : 0, oversized: !!(S && S.bytes > MAX_BYTES), maxEntries: MAX }; },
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
          out.push({ i: i, pm: m, ppKeys: Object.keys(pp).slice(0, 10), src: srcKeys, size: S.stack[i].length, utf8Bytes: S.sizes[i] });
        } catch (e) { out.push({ i: i, parse: 'fail' }); }
      }
      return out;
    }
  };
  /* 总管存于地块库，主工程快照未包含；按当前地块注册，不能整库回写旧历史。 */
  var trunkRevisionClock = Object.create(null);
  if (global.RyPlotLibraryStore && global.RyTrunkSchema) registerSource({
    id: 'planningTrunk', guardHistory: true,
    active: function () { return !!global.currentPlotId && /^(pipePlanSection|tlPipePlanSection|detailsSection)$/.test(activeSec()); },
    snapshot: function () {
      var state = global.RyPlotLibraryStore.read(), id = String(global.currentPlotId || '');
      var matches = state && state.ok && state.plots.filter(function (p) { return p && String(p.id) === id; });
      if (!matches || matches.length !== 1) throw new Error('总管历史地块绑定不唯一');
      var trunk = matches[0].trunk ? JSON.parse(JSON.stringify(matches[0].trunk)) : null;
      trunkRevisionClock[id] = Math.max(trunkRevisionClock[id] || 0, Number(trunk && trunk.revision) || 0);
      if (trunk) delete trunk.revision; // 存储修订继续单调增加，不是可撤销的工程内容。
      return JSON.stringify({ plotId: id, trunk: trunk });
    },
    restore: function (raw, expectedRaw) {
      var value = JSON.parse(raw), id = String(global.currentPlotId || '');
      if (!value || value.plotId !== id) return false;
      var store = global.RyPlotLibraryStore, state = store.read();
      var matches = state && state.ok && state.plots.filter(function (p) { return p && String(p.id) === id; });
      if (!matches || matches.length !== 1) return false;
      var current = matches[0], trunk = value.trunk && JSON.parse(JSON.stringify(value.trunk));
      var actualTrunk = current.trunk ? JSON.parse(JSON.stringify(current.trunk)) : null;
      if (actualTrunk) delete actualTrunk.revision;
      if (expectedRaw && JSON.stringify({ plotId: id, trunk: actualTrunk }) !== expectedRaw) return false;
      var imported = null, S = global.RyTrunkSchema, G = global.RyTrunkGeo;
      if (trunk) {
        trunk.revision = Math.max(trunkRevisionClock[id] || 0, Number(current.trunk && current.trunk.revision) || 0) + 1;
        if (!S.validate(trunk).ok || !G || !G.autoSign || !G.ll2m) return false;
        var base = global.__runyeGeoBase || current.geo, poly = global.ppGetPolyPts && global.ppGetPolyPts();
        var sign = base && poly && G.autoSign(poly, current.polyLatLng, base);
        var main = S.pickMainTrunk(trunk);
        if (!sign || !sign.ok || !main) return false;
        var points = main.points.map(function (p) { return G.ll2m(p, base, sign.sign); });
        if (points.some(function (p) { return !p || !Number.isFinite(p.x) || !Number.isFinite(p.y); })) return false;
        imported = { plotId: id, revision: trunk.revision, trunkId: main.id, points: points };
      }
      var comparable = current.trunk ? JSON.parse(JSON.stringify(current.trunk)) : null;
      if (comparable) delete comparable.revision;
      if (JSON.stringify(comparable) !== JSON.stringify(value.trunk)) {
        var plots = state.plots.map(function (p) {
          if (!p || String(p.id) !== id) return p;
          var copy = JSON.parse(JSON.stringify(p));
          if (trunk) copy.trunk = trunk; else delete copy.trunk;
          return copy;
        });
        var written = store.replace(plots, state.revision);
        if (!written || !written.ok) return false;
      } else if (imported) imported.revision = Number(current.trunk.revision) || 0;
      trunkRevisionClock[id] = Math.max(trunkRevisionClock[id] || 0, Number(trunk && trunk.revision) || 0);
      global.__runyeImportedTrunk = imported;
      if (typeof global.ppRender === 'function') global.ppRender();
      if (global.RyPpTrunkPanel && global.RyPpTrunkPanel.refreshNow) global.RyPpTrunkPanel.refreshNow();
      return true;
    }
  });
  if (global.RyMaterialTableHistory) registerSource({
    id: 'materialTable',
    active: function () { return /^(pipePlanSection|tlPipePlanSection|detailsSection)$/.test(activeSec()); },
    snapshot: function () { return global.RyMaterialTableHistory.snapshot(); },
    restore: function (raw) { return global.RyMaterialTableHistory.restore(raw); }
  });
  if (typeof global.tlCaptureDrawingView === 'function' && typeof global.tlRestoreDrawingView === 'function') registerSource({
    id: 'outputView',
    active: function () { return /^(pipePlanSection|tlPipePlanSection|detailsSection)$/.test(activeSec()); },
    snapshot: function () { return global.tlCaptureDrawingView(); },
    restore: function (raw) { return global.tlRestoreDrawingView(raw); }
  });
  if (global.RyTlHeaderLayout) registerSource({
    id: 'outputHeader',
    active: function () { return /^(pipePlanSection|tlPipePlanSection|detailsSection)$/.test(activeSec()); },
    snapshot: function () { return global.RyTlHeaderLayout.snapshot(); },
    restore: function (raw) { return global.RyTlHeaderLayout.restore(raw); }
  });
  /* 发布路径/水力快照也属于本次设计；只恢复口径会留下另一版路径，迫使计算退回估算。 */
  var calcStore = global.RyIrrigationDataStore;
  function calculationSnapshot() {
    var id=String(global.currentPlotId||''), network=calcStore.readNetworkLayoutForPlot(id), design=calcStore.readHydraulicDesignForPlot(id);
    var value=JSON.parse(JSON.stringify({plotId:id,network:network,design:design}));
    if(value.design)delete value.design.caliberAppliedAt; // 同一计算结果刷新时间不是外部工程修改。
    if(value.network&&value.network.flowPresentation&&value.network.flowPresentation.trunk)
      delete value.network.flowPresentation.trunk.revision;
    return JSON.stringify(value);
  }
  if(calcStore && calcStore.readNetworkLayoutForPlot && calcStore.readHydraulicDesignForPlot) registerSource({
    id:'planningCalculation',guardHistory:true,
    guardIdentity:function(raw){
      var value=JSON.parse(raw);
      /* pumpHead 是同一设计输入的重绘缓存，恢复源仍完整保存它；
         版本、输入、路由和各管口径继续参与并发检查，不能把重绘当成另一个工程写入。 */
      if(value.design&&value.design.hydraulics)delete value.design.hydraulics.pumpHead;
      return JSON.stringify(value);
    },
    active:function(){return !!global.currentPlotId&&/^(pipePlanSection|tlPipePlanSection|detailsSection)$/.test(activeSec());},
    snapshot:calculationSnapshot,
    restore:function(raw){
      var value=JSON.parse(raw),id=String(global.currentPlotId||'');
      if(!value||value.plotId!==id||!['network','design'].every(function(k){return value[k]===null||value[k]&&String(value[k].plotId)===id;}))return false;
      /* 总管工程内容可回退，存储修订不能倒退；仅内容相同才回绑当前修订。 */
      var p=value.network&&value.network.flowPresentation, library=global.RyPlotLibraryStore;
      if(p&&p.trunk&&library){
        var state=library.read(),matches=state&&state.ok&&state.plots.filter(function(plot){return plot&&String(plot.id)===id;});
        if(!matches||matches.length!==1)return false;
        var current=matches[0].trunk&&JSON.parse(JSON.stringify(matches[0].trunk)),comparable=current&&JSON.parse(JSON.stringify(current));
        if(comparable)delete comparable.revision;
        if(JSON.stringify(comparable)===JSON.stringify(p.trunk))p.trunk=current;
      }
      var channels=[['network','readNetworkLayoutForPlot','writeNetworkLayout'],['design','readHydraulicDesignForPlot','writeHydraulicDesign']],written=[];
      try{
        channels.forEach(function(channel){
          var before=calcStore[channel[1]](id),target=value[channel[0]];
          if(JSON.stringify(before)===JSON.stringify(target))return;
          written.push({channel:channel,before:before,target:target});
          if(calcStore[channel[2]](target,id)!==true)throw new Error('计算快照写入未确认');
        });
        if(calculationSnapshot()!==raw)throw new Error('计算快照读回不一致');
      }catch(writeError){
        written.reverse().forEach(function(item){
          var actual=calcStore[item.channel[1]](id);
          if(JSON.stringify(actual)===JSON.stringify(item.target))calcStore[item.channel[2]](item.before,id);
        });
        return false;
      }
      if(typeof global.tlUpdatePlanBar==='function')global.tlUpdatePlanBar();
      if(global.RyMapFlowDemo&&global.RyMapFlowDemo.refresh)global.RyMapFlowDemo.refresh();
      if(global.RyFlowPublication&&global.RyFlowPublication.refreshPlanning)global.RyFlowPublication.refreshPlanning();
      return true;
    }
  });
})(window);
