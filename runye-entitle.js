/* ============================================================
   runye-entitle.js —— 润野灌溉 · 会员权益层（工具端）
   ------------------------------------------------------------
   职责：把云端权益包装成工具端可用的判定接口，
        供功能门控与 UI 展示使用。不依赖 DOM，可单独加载。

   依赖：window.CloudSync（cloud-sync.js，v360c 起提供 rdb/authSub）
   加载：<script src="runye-entitle.js"></script>（放在 cloud-sync.js 之后）

   [v360d 2026-10-10] 数据层迁移：ryEntitle 云函数 → app.rdb() 直连 PG。
   背景：本环境把所有浏览器直连云函数一刀切拦死（EXCEED_AUTHORITY），
        rdb 通道实测放行（探针实证）。业务逻辑（发奖/冷静期）在前端计算
        —— 已知取舍：RLS 防跨用户篡改，防不了用户改自己的权益行；
        规模上来后须升级服务端边界（已立案，每次权益架构讨论须提醒用户）。

   [v371 2026-10-11] 方案二落地：服务端权威写（取舍就此闭合）。
   共享型 PG 集群无 TCP 直连能力 ⇒ 云函数 v2b 改走数据网关 REST + API Key
   （服务端身份，越过 RLS）；前端 init/get/bindRef/grant/claim/heartbeat
   全部优先走 HTTP 访问服务通道 /entitle（Bearer JWT，云函数反查 uid），
   通道不可用（无 token / 网络失败）才降级 v370 原 rdb 逻辑（*Rdb 函数）。
   服务端返回完整状态包（packState），applyServerState 统一落 state。
   ⚠️ 降级路径的写操作在 RLS 收紧后会被拒 —— 届时降级仅保证可读。

   表（sql/route_c_migration_v1.sql + v2.sql，RLS 全开）：
     ry_entitle(_id=JWT sub, plan, expires_at, member_days, activated_at, history…)
     ry_invite (_id=JWT sub, code, inviter, reward_claimed, claims, rewards…)
     ry_bind   (code pk, uid)                     —— 公开可读（反查邀请人）
     ry_links  (inviter_uid, invited_uid, status…) —— 双方可读，仅被邀请人可写

   ⚠️ 身份纪律（42501 实测教训）：DB 侧 auth.uid() = JWT sub（登录后为数字串），
     与 SDK uid（kzcRk 串）不同。凡落库的 _id / 归属一律用 CloudSync.authSub()；
     SDK uid 仅作展示。匿名 trial 不落库（换设备即换身份，无法计时担责）。

   等级（本期两级）：
     L1 注册会员（限时 30 天）：地块分区 / AI 智能规划 / 管路规划 / 在线地图
     L2 高级会员：L1 + 出图、导出清单、水利校验

   [v621 2026-10-20] 裂变奖励改为「升级 L2 + 顺延 30 天」。
   原实现取 `ent.plan`（当前等级）再按 `member_days` 续期 ⇒ 邀满 3 人只是
   L1 再续 30 天、等级不变，与公告/面板「即可升级高级会员」的承诺不符
   （实测见 _probe_invite_reward.cjs）。现固定：等级 → L2，天数 → 30，
   有效期在当前到期日基础上顺延；服务端 actGrant 同口径（两处必须同步改）。
   ============================================================ */
(function () {
  'use strict';

  var DAY = 86400000;
  var HB_INTERVAL = 10 * 60 * 1000;   // heartbeat 节流：10 分钟
  var CAP = 3;                        // 邀请注册 + 群裂变 共享上限
  var COOL_MS = 3 * DAY;              // 冷静期 3 天（v367 起废弃，仅保留常量兼容旧引用）
  var TRIAL_DAYS = 30;                // L1 注册会员初始天数
  /* [v621] 裂变奖励口径：邀满 CAP 人 → 直接升到 L2，并顺延 30 天。
     与 cloudfn/ryEntitle-v2/index.js 的 INVITE_REWARD_* 必须一致。 */
  var INVITE_REWARD_PLAN = 'L2';
  var INVITE_REWARD_DAYS = 30;

  /* 功能 key → 显示名 */
  var FEATURES = {
    'zone-split': '地块分区',
    'ai-plan': 'AI 智能规划',
    'pipe-layout': '管路规划',
    'online-map': '在线地图',
    'drawing-export': '出图',
    'bom-export': '导出清单',
    'hydraulic-check': '水利校验',
    'pro-others': '其余高级功能'
  };
  var PRO_ALL_KEY = 'pro-others';
  var L1_FEATURE_KEYS = ['zone-split', 'ai-plan', 'pipe-layout', 'online-map'];
  var L1_BLOCKED_FEATURES = ['drawing-export', 'bom-export', 'hydraulic-check', PRO_ALL_KEY];
  var PLAN_FEATURES = {
    L1: L1_FEATURE_KEYS.slice(),
    L2: ['zone-split', 'ai-plan', 'pipe-layout', 'online-map', 'drawing-export', 'bom-export', 'hydraulic-check', 'pro-others']
  };
  var PLAN_NAMES = { L1: '注册会员', L2: '高级会员' };
  var PLAN_DAYS = { L1: 30, L2: 365 };
  var LOCAL_ADMIN_KEY = 'runyeLocalAdminSession';
  var localAdminSession = false;

  function isLocalTestHost() {
    try {
      var h = String(location.hostname || '').toLowerCase();
      return location.protocol === 'file:' || h === 'localhost' || h === '127.0.0.1' || h === '::1';
    } catch (e) { return false; }
  }

  function restoreLocalAdminSession() {
    if (!isLocalTestHost()) return;
    try { localAdminSession = localStorage.getItem(LOCAL_ADMIN_KEY) === '1'; } catch (e) {}
  }
  restoreLocalAdminSession();

  /* [2026-10-13] 启用 L1/L2 功能门控；具体权限由 PLAN_FEATURES 与 can() 判定。 */
  var ALL_FEATURES_OPEN = false;

  /* ============================================================
     [v1099 2026-11-16 用户要求「先把会员限制摘除，等软件成熟了再把功能加回来」
      —— 只把门控脱开，不删任何代码与逻辑]
     ------------------------------------------------------------
     总闸只有这一处：MEMBER_GATE_ENABLED = false ⇒ 功能门控整体旁路：
       · can(feat)     恒 true       —— 导航/插件/导出/水力/地形一律放行；
       · access(feat)  恒 'allowed'  —— 不再出现「正在同步会员权益」的 pending 死等
                                       （离线时它会让所有按钮点了没反应），
                                       也不再出现「高级会员功能」的 denied 拦截；
       · ready()       恒 true       —— 各插件 gate() 里 `!ready() ⇒ 放行/拦截` 的分叉归一。
     等级表 PLAN_FEATURES / L1_BLOCKED_FEATURES / canWith()、匿名试用计时、邀请裂变、
     服务端权益读写（心跳/发奖/invite.html）**一行未动**：它们照常在跑，只是不再拦人。
     ⇒ 恢复会员限制：把下面这行 false 改回 true 即可，无需改任何其它文件、无需动云端。
     ⇒ memberGateOpen() 是唯一判定出口，新增门控请一律走 can()/access()，别再直读开关。
     ============================================================ */
  var MEMBER_GATE_ENABLED = false;
  function memberGateOpen() { return !MEMBER_GATE_ENABLED; }

  /* ============================================================
     [v1371 2026-12-24 用户拍板「会员按方案收口加开关」：门控已恒开（v1099），
      但云端网络层仍在跑 —— syncMemberConfig/callServer 两处 fetch(ENT_URL)
      每次启动都请求腾讯云 CloudBase，结果不影响任何界面。]
     ------------------------------------------------------------
     网络闸 MEMBER_NET_ENABLED = false ⇒ entFetchAllowed() 恒 false：
       · syncMemberConfig / callServer 直接短路，不再发任何云端请求；
       · MEMBER_GATE_ENABLED=false 已让 can()/access() 恒放行，短路零副作用。
     ⇒ 恢复会员：本行与 MEMBER_GATE_ENABLED 都改回 true，并在 plugins.json
       把 memberEnabled 改回 true（loader 的插件控制请求同闸）。
     ============================================================ */
  var MEMBER_NET_ENABLED = false;

  /* [v408] 云端规则配置（管理员在 plugin-admin 后台调整，存 ry_kv global:member-config）：
     trialDays / plans{L1,L2 → name,days,features} 拉取成功即覆盖上面内置默认值；
     拉取失败静默（fail-open 沿用内置默认），不影响任何判定。 */
  function applyMemberConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    var changed = false;
    var td = Number(cfg.trialDays);
    if (isFinite(td) && td >= 1 && td <= 3650 && Math.floor(td) !== TRIAL_DAYS) { TRIAL_DAYS = Math.floor(td); changed = true; }
    var plans = cfg.plans || {};
    ['L1', 'L2'].forEach(function (k) {
      var p = plans[k];
      if (!p || typeof p !== 'object') return;
      if (typeof p.name === 'string' && p.name.trim() && PLAN_NAMES[k] !== p.name.trim()) { PLAN_NAMES[k] = p.name.trim().slice(0, 20); changed = true; }
      var dd = Number(p.days);
      if (isFinite(dd) && dd >= 1 && dd <= 3650 && Math.floor(dd) !== PLAN_DAYS[k]) { PLAN_DAYS[k] = Math.floor(dd); changed = true; }
      if (Array.isArray(p.features)) {
        var allowed = k === 'L1' ? L1_FEATURE_KEYS : Object.keys(FEATURES);
        var fs = p.features.filter(function (x) { return allowed.indexOf(x) >= 0; });
        if (fs.length && JSON.stringify(fs) !== JSON.stringify(PLAN_FEATURES[k])) { PLAN_FEATURES[k] = fs; changed = true; }
      }
    });
    return changed;
  }
  var configSynced = false;
  function syncMemberConfig() {
    if (configSynced || !entFetchAllowed()) return;
    configSynced = true;
    var direct = fetch(ENT_URL, {
      method: 'POST', cache: 'no-store',
      headers: (function () {
        var h = { 'Content-Type': 'application/json' };
        var t = entToken(); if (t) h['Authorization'] = 'Bearer ' + t;
        return h;
      })(),
      body: JSON.stringify({ action: 'configGet' })
    }).then(function (res) { return res.json(); }).catch(function () { return null; });
    direct.then(function (j) {
      if (j && j.code === 0 && j.data && j.data.config) {
        if (applyMemberConfig(j.data.config)) { try { emit(); } catch (_e) {} }
      }
    }).catch(function () {});
  }

  var state = null;
  /* [v512 安全] 联调开关改为「闭包变量 + 只读访问器」：
     原先 RyEntitle.mockPlan 是个普通可写属性 —— 线上任意用户一行
     `RyEntitle.mockPlan='L2'` 就能让 can()/access() 全部放行（实测见
     _sec_audit.mjs 向量 B）。访问器另把 isLocalTestHost() 算进去 ⇒ 线上恒为 null。 */
  var mockPlanVar = null;
  /* [v512 安全] state 交出前先深冻结：
     原先 getter 返回的是活对象，用户可 `RyEntitle.state.entitle={plan:'L2'};
     RyEntitle.state.trial=false` 就地提权（实测向量 C2，等级直接变「高级会员」）。
     内部一律「换新对象」赋值、从不就地改，故冻结对本模块无副作用。 */
  function freezeState(o) {
    if (!o || typeof o !== 'object') return o;
    try {
      if (o.entitle && typeof o.entitle === 'object') Object.freeze(o.entitle);
      if (o.progress && typeof o.progress === 'object') Object.freeze(o.progress);
      var arrs = [o.invites, o.claims, o.rewards];
      for (var a = 0; a < arrs.length; a++) {
        if (!Array.isArray(arrs[a])) continue;
        for (var i = 0; i < arrs[a].length; i++) { if (arrs[a][i] && typeof arrs[a][i] === 'object') Object.freeze(arrs[a][i]); }
      }
      Object.freeze(o);
    } catch (e) { }
    return o;
  }
  var lastHb = 0;
  var listeners = [];
  var loading = null;

  function emit() { for (var i = 0; i < listeners.length; i++) { try { listeners[i](state); } catch (e) {} } }
  function fmtDate(ts) {
    if (!ts) return '—';
    var d = new Date(ts), p = function (x) { return x < 10 ? '0' + x : '' + x; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------- rdb 基础 ---------- */
  var T_ENT = 'ry_entitle', T_INV = 'ry_invite', T_BIND = 'ry_bind', T_LINKS = 'ry_links';

  function db() {
    return (window.CloudSync && typeof window.CloudSync.rdb === 'function') ? window.CloudSync.rdb() : null;
  }
  /* DB 身份：JWT sub（登录后为数字串）。拿不到时退回 SDK uid（匿名态二者一致）。 */
  function sub() {
    try { return window.CloudSync.authSub() || window.CloudSync.uid || null; } catch (e) { return null; }
  }
  /* 是否实名：手机号在（cloud-sync.js 登录/恢复路径都会带 phone） */
  function isAnon() { return !(window.CloudSync && window.CloudSync.phone); }
  function setErr(tag, e) {
    try {
      window._cloudLastError = { code: (e && (e.code || e.error_code)) || (tag + '_failed'),
        msg: (e && (e.message || e.error_description || e.details)) || String(e || 'unknown'), raw: e };
    } catch (_e) {}
  }
  function iso(ms) { return new Date(ms).toISOString(); }
  function ms(v) { return v ? Date.parse(v) || 0 : 0; }
  function makeCode(seed) {
    var s = String(seed || '') + '|' + Date.now() + '|' + Math.random();
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    var body = h.toString(36).toUpperCase();
    while (body.length < 6) body = '0' + body;
    return 'RY' + body.slice(0, 8);
  }
  /* [v621+] 与云函数同口径：客户端可能拿到 '+86 19979431296'，
     统一成 11 位再脱敏，避免整串明文或空值 */
  function normPhone(p) {
    var d = String(p == null ? '' : p).replace(/[^0-9]/g, '');
    return (d.length === 13 && d.slice(0, 2) === '86') ? d.slice(2) : d;
  }
  function maskPhone(p) {
    var raw = String(p == null ? '' : p).trim();
    if (!raw) return '';
    var d = normPhone(raw);
    if (d.length === 11) return d.slice(0, 3) + '****' + d.slice(7);
    if (d.length > 7) return d.slice(0, 3) + '****' + d.slice(-4);
    return raw;
  }

  function readOne(table, id) {
    return db().from(table).select('*').eq('_id', id).then(function (r) {
      if (r && r.error) { setErr('read_' + table, r.error); return null; }
      return (r && r.data && r.data[0]) || null;
    });
  }

  /* ---------- [v371] HTTP 访问服务通道（方案二：服务端权威写）----------
     写操作与状态拉取改走 /entitle（HTTP 网关 → ryEntitle 云函数）。
     云函数持有 API Key（服务端身份）直写 PG —— RLS 防跨用户，服务端写防
     「用户改自己的权益行」，原已知取舍就此闭合。
     鉴权：Bearer JWT（localStorage credentials_，云函数用同一 token 反查 uid）。
     网关域名 2026-10-11 实测：{envId}-1e50596164.{region}.app.tcloudbase.com。
     降级策略：通道不可用（无 token / 网络失败，callServer 返回 null）时
     回落旧 rdb 直连逻辑；业务级失败（code≠0）原样透传给调用方。 */
  var ENT_URL = (typeof window !== 'undefined' && window.RY_ENTITLE_URL) ||
    'https://runye-irrigation-d3e8xef4540bae5-1e50596164.ap-shanghai.app.tcloudbase.com/entitle';
  /* [v1355] file:// 下 origin=null，跨域 POST + application/json 必触发预检且被
     CloudBase 网关拒（实测 2 条 CORS 报错）；本地直开直接跳过远端通道，
     交由既有本地/降级口径处理，HTTP/HTTPS 行为完全不变。 */
  function entFetchAllowed() {
    /* [v1371] 会员网络闸：MEMBER_NET_ENABLED=false 时整体短路（恢复方法见上方声明注释） */
    if (!MEMBER_NET_ENABLED) return false;
    return typeof fetch === 'function' && !(typeof location !== 'undefined' && location.protocol === 'file:');
  }

  function entToken() {
    try {
      return (window.CloudSync && typeof window.CloudSync.authToken === 'function')
        ? window.CloudSync.authToken() : null;
    } catch (e) { return null; }
  }
  function callServer(action, params) {
    var token = entToken();
    if (!token || !entFetchAllowed()) return Promise.resolve(null);
    var body = Object.assign({ action: action }, params || {});
    return fetch(ENT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(body)
    }).then(function (res) { return res.json(); }).then(function (j) {
      if (!j || typeof j.code !== 'number') return { ok: false, code: -97, message: '服务响应格式异常' };
      if (j.code !== 0) return { ok: false, code: j.code, message: j.message || '服务处理失败' };
      return { ok: true, data: j.data || null, message: j.message || '' };
    }).catch(function () { return null; /* 网络失败 → 调用方降级 */ });
  }
  /* 服务端状态包（packState）→ 前端 state（补 trial/anonPolicy 两个前端字段） */
  function applyServerState(pack) {
    state = freezeState(Object.assign({}, pack, { trial: false, anonPolicy: 'trial' }));
    emit();
    return state;
  }
  function entPhone() {
    try { return (window.CloudSync && window.CloudSync.phone) || ''; } catch (e) { return ''; }
  }

  /* 默认权益行：L1 注册会员，从现在起 30 天 */
  function newEntRow(now) {
    return { _id: sub(), plan: 'L1', expires_at: iso(now + TRIAL_DAYS * DAY),
      phone: normPhone(entPhone()) || null,
      member_days: TRIAL_DAYS, activated_at: null,
      history: [{ at: now, days: TRIAL_DAYS, plan: 'L1', planName: '注册会员', from: now, to: now + TRIAL_DAYS * DAY, src: 'register' }] };
  }

  /* ---------- 进度计算 ----------
     [v367 规则改版] 注册即激活、取消 3 天冷静期：
     valid / cooling / registered 一律立即计入（cooling/registered 为存量行，兼容读）。 */
  function computeProgress(links, now) {
    var fromInvite = 0, fromGroup = 0;
    for (var i = 0; i < links.length; i++) {
      var it = links[i];
      if (it.status === 'valid' || it.status === 'cooling' || it.status === 'registered') fromInvite++;
    }
    var total = fromInvite + fromGroup;
    var capped = Math.min(total, CAP);
    return { fromInvite: fromInvite, fromGroup: fromGroup, total: total, capped: capped,
      cooling: 0, pending: 0, remain: Math.max(0, CAP - capped), reached: capped >= CAP };
  }
  function loadLinks(mySub) {
    return db().from(T_LINKS).select('*').eq('inviter_uid', mySub).then(function (r) {
      if (r && r.error) { setErr('load_links', r.error); return []; }
      return (r && r.data) || [];
    });
  }

  /* ---------- 匿名 trial 态（不落库，纯本地 shape，与云函数版一致） ---------- */
  function anonState() {
    return { code: '', entitle: null, trial: true, anonPolicy: 'trial',
      progress: { capped: 0, fromInvite: 0, fromGroup: 0, cooling: 0, pending: 0, remain: CAP, reached: false } };
  }

  /* ---------- 拉取（实名）：权益 + 邀请档案 + 进度 ----------
     [v371] 服务端优先：init/get 一次调用返回全量状态（建行/算进度都在服务端），
     通道不可用才降级 rdb 直连（pullAuthRdb，旧行为原样保留）。 */
  function pullAuth(create) {
    var mySub = sub(); if (!mySub) return Promise.resolve(null);
    return callServer(create ? 'init' : 'get', { phone: entPhone() }).then(function (r) {
      if (r && r.ok && r.data && r.data.progress) return applyServerState(r.data);
      return pullAuthRdb(create);
    });
  }
  function pullAuthRdb(create) {
    var mySub = sub(); if (!mySub || !db()) return Promise.resolve(null);
    var now = Date.now();
    var invP = readOne(T_INV, mySub);
    var entP = readOne(T_ENT, mySub);
    return Promise.all([invP, entP]).then(function (arr) {
      var inv = arr[0], ent = arr[1];
      var needInv = create && !inv, needEnt = create && !ent;
      var w1 = needInv ? (function () {
        var c = makeCode(mySub);
        inv = { _id: mySub, code: c, inviter: '', reward_claimed: false, claims: [], rewards: [] };
        return db().from(T_INV).insert(inv).then(function (r) {
          if (r && r.error) { setErr('init_invite', r.error); inv = null; return null; }
          return db().from(T_BIND).insert({ code: c, uid: mySub }).then(function (r2) {
            if (r2 && r2.error) setErr('init_bind', r2.error);
            return inv;
          });
        });
      })() : Promise.resolve(inv);
      var w2 = needEnt ? db().from(T_ENT).insert(newEntRow(now)).then(function (r) {
        if (r && r.error) { setErr('init_ent', r.error); return null; }
        return readOne(T_ENT, mySub);
      }) : Promise.resolve(ent);
      return Promise.all([w1, w2]).then(function (a2) {
        inv = a2[0]; ent = a2[1];
        return loadLinks(mySub).then(function (links) {
          var progress = computeProgress(links, now);
          state = freezeState({
            code: (inv && inv.code) || '',
            entitle: ent ? { plan: ent.plan, expireAt: ms(ent.expires_at),
              memberDays: ent.member_days, activatedAt: ms(ent.activated_at) } : null,
            trial: false, anonPolicy: 'trial',
            progress: progress,
            invites: links, claims: (inv && inv.claims) || [],
            rewards: (inv && inv.rewards) || [],
            rewardClaimed: !!(inv && inv.reward_claimed)
          });
          emit();
          return state;
        });
      });
    }).catch(function (e) { setErr('pull_throw', e); return null; });
  }

  var RyEntitle = {
    /* 登录态变化（匿名转正 / 换账号 / 重新登录）后必须调用：
       清掉本地缓存的权益快照，重新拉取。
       [v360d 注] DB 侧身份在登录后实际切换（auth.uid() = JWT sub，与匿名不同），
       匿名期落库的数据对新身份不可见 —— 「先用后登不丢数据」在 DB 层不成立，
       匿名 trial 不落库因此无损失；后续如需匿名数据接力另行设计。 */
    reset: function () { state = null; lastHb = 0; loading = null; emit(); },
    onLogin: function () { this.reset(); return this.init(); },

    /* 登录后初始化（分配邀请码、建 L1 权益） */
    init: function (force) {
      if (force) this.reset();
      if (loading) return loading;
      loading = (isAnon() ? Promise.resolve(anonState()).then(function (s) { state = freezeState(s); emit(); return s; })
                          : pullAuth(true))
        .then(function (s) { loading = null; return s; });
      return loading;
    },
    /* 刷新权益与进度 */
    refresh: function () {
      return isAnon() ? Promise.resolve(anonState()).then(function (s) { state = freezeState(s); emit(); return s; })
                      : pullAuth(false);
    },

    get state() { return state; },
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.push(fn);
      return function () { var i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    },

    /* 给直接操作按钮提供一致的权益状态提示；实际操作仍须在处理函数中二次校验。 */
    bindControl: function (el, feature, label) {
      if (!el || !feature) return;
      var key = feature + ':' + label;
      if (el.getAttribute('data-ry-entitle-bound') === key) return;
      el.setAttribute('data-ry-entitle-bound', key);
      var baseTitle = el.getAttribute('title') || '';
      var baseLabel = el.getAttribute('aria-label') || (el.textContent || '').trim() || label || feature;
      function sync() {
        var status = RyEntitle.access(feature);
        el.classList.add('ry-entitle-control');
        el.classList.toggle('fn-pending', status === 'pending');
        el.classList.toggle('fn-locked', status === 'denied');
        el.setAttribute('data-ry-pending', status === 'pending' ? 'true' : 'false');
        el.setAttribute('data-ry-locked', status === 'denied' ? 'true' : 'false');
        el.setAttribute('aria-disabled', status === 'allowed' ? 'false' : 'true');
        if (status === 'pending') {
          el.setAttribute('title', (baseTitle ? baseTitle + ' · ' : '') + '正在同步会员权益');
          el.setAttribute('aria-label', baseLabel + '，正在同步会员权益');
        } else if (status === 'denied') {
          el.setAttribute('title', (baseTitle ? baseTitle + ' · ' : '') + '高级会员功能');
          el.setAttribute('aria-label', baseLabel + '，高级会员功能');
        } else {
          if (baseTitle) el.setAttribute('title', baseTitle); else el.removeAttribute('title');
          el.setAttribute('aria-label', baseLabel);
        }
      }
      sync();
      return RyEntitle.onChange(sync);
    },

    /* ---------- 身份与匿名策略 ---------- */
    DEFAULT_ANON_POLICY: 'trial',
    isTrial: function () { return !this.localAdminActive() && !!(state && state.trial); },
    /* [v1099] 总闸关闭 ⇒ 视为已就绪（各插件 gate() 的 `!ready() ⇒ 拦截` 分支不再触发） */
    ready: function () { return memberGateOpen() || !!state || localAdminSession; },
    localAdminAvailable: isLocalTestHost,
    localAdminActive: function () { return isLocalTestHost() && localAdminSession; },
    activateLocalAdmin: function () {
      if (!isLocalTestHost()) return false;
      localAdminSession = true;
      try { localStorage.setItem(LOCAL_ADMIN_KEY, '1'); } catch (e) { localAdminSession = false; return false; }
      emit();
      return true;
    },
    logoutLocalAdmin: function () {
      localAdminSession = false;
      try { localStorage.removeItem(LOCAL_ADMIN_KEY); } catch (e) {}
      emit();
    },
    /* 权益门控三态：未取得服务端状态时必须等待，不能伪装成允许或无权。
       [v1099] 总闸关闭时先短路：'allowed' 恒成立（会员限制已脱钩，见文件内 MEMBER_GATE_ENABLED）。 */
    access: function (feature) {
      if (!feature) return 'allowed';
      if (memberGateOpen()) return 'allowed';
      if (this.mockPlan) return this.can(feature) ? 'allowed' : 'denied';
      if (!state) return 'pending';
      return this.can(feature) ? 'allowed' : 'denied';
    },
    anonPolicy: function () { return (state && state.anonPolicy) || this.DEFAULT_ANON_POLICY; },

    /* ---------- 判定（与云函数版语义一致，原样保留） ---------- */
    plan: function () { return this.localAdminActive() ? 'L2' : ((state && state.entitle && state.entitle.plan) || 'L1'); },
    planName: function () { return this.localAdminActive() ? '本地管理员（高级会员）' : (PLAN_NAMES[this.plan()] || '注册会员'); },
    expireAt: function () { return this.localAdminActive() ? Number.MAX_SAFE_INTEGER : ((state && state.entitle && state.entitle.expireAt) || 0); },
    expireText: function () { return this.localAdminActive() ? '本地测试 · 不限期' : (this.isTrial() ? '未开通' : fmtDate(this.expireAt())); },
    daysLeft: function () {
      if (this.isTrial()) return 0;
      var e = this.expireAt(); if (!e) return 0;
      return Math.max(0, Math.ceil((e - Date.now()) / DAY));
    },
    isActive: function () { return this.localAdminActive() || (!this.isTrial() && this.expireAt() > Date.now()); },
    allFeaturesOpen: function () { return memberGateOpen() || ALL_FEATURES_OPEN; },
    /* [v1099] 会员限制当前是否仍在生效（false=已脱钩）。给 UI/探针一个只读出口。 */
    gateEnabled: function () { return MEMBER_GATE_ENABLED; },
    can: function (feature) {
      if (memberGateOpen()) return true;
      if (ALL_FEATURES_OPEN) return true;
      if (this.mockPlan) return this.canWith(this.mockPlan, feature);
      if (this.isActive()) return this.canWith(this.plan(), feature);
      if (this.isTrial() && this.anonPolicy() === 'trial') return this.canWith('L1', feature);
      return false;
    },
    canWith: function (plan, feature) {
      if (plan === 'locked') return false;
      if (plan === 'L1' && L1_BLOCKED_FEATURES.indexOf(feature) >= 0) return false;
      if (plan === 'trial') return PLAN_FEATURES.L1.indexOf(feature) >= 0;
      var list = PLAN_FEATURES[plan] || PLAN_FEATURES.L1;
      if (plan === 'L1' && list.indexOf(PRO_ALL_KEY) >= 0) return false;
      return list.indexOf(feature) >= 0 || list.indexOf(PRO_ALL_KEY) >= 0;
    },
    statusText: function () {
      /* [v1099] 总闸关闭：胶囊说真话——不再显示「未登录 · 试用中 / 会员已到期」 */
      if (memberGateOpen()) return '全功能开放';
      if (this.localAdminActive()) return '本地管理员 · 高级会员';
      if (!state) return '会员 · 未同步';
      if (this.isTrial()) return '未登录 · 试用中';
      if (!this.isActive()) return '会员已到期';
      return this.planName() + ' · ' + this.daysLeft() + ' 天';
    },
    features: function () {
      var list = this.allFeaturesOpen() ? Object.keys(FEATURES) : (PLAN_FEATURES[this.plan()] || PLAN_FEATURES.L1);
      return list.map(function (k) { return FEATURES[k] || k; });
    },
    featureKeys: function () { return (this.allFeaturesOpen() ? Object.keys(FEATURES) : (PLAN_FEATURES[this.plan()] || PLAN_FEATURES.L1)).slice(); },

    /* ---------- 邀请 ---------- */
    /* [v621] 奖励口径单一来源：UI 文案与判定都读这里，避免「面板说升级、规则页说续期」 */
    INVITE_REWARD: { plan: INVITE_REWARD_PLAN, planName: PLAN_NAMES[INVITE_REWARD_PLAN] || '高级会员',
      days: INVITE_REWARD_DAYS, cap: CAP },
    myCode: function () { return (state && state.code) || ''; },
    progress: function () {
      return (state && state.progress) || { capped: 0, fromInvite: 0, fromGroup: 0, cooling: 0, pending: 0, remain: 3, reached: false };
    },
    /* [v371] 提交邀请码：服务端判自邀/重复/不存在（-4/-2/-3），注册即激活（直写 valid）。
       通道不可用（无 token / 网络失败）降级 rdb 直连 bindRefRdb。 */
    bindRef: function (ref, viaGroup) {
      var self = this;
      return callServer('bindRef', { ref: String(ref || '').trim(), phone: entPhone(), viaGroup: !!viaGroup })
        .then(function (r) {
          if (!r) return bindRefRdb(ref, viaGroup);
          if (!r.ok) return { ok: false, code: r.code, message: r.message };
          if (r.data && r.data.progress) applyServerState(r.data);
          else return self.refresh();
          return { ok: true, repaired: /修复半程态/.test(r.message || ''), existed: /修复半程态/.test(r.message || '') };
        });
    },
    /* [v371] 满 3 人发奖：服务端算进度 + reward_claimed 幂等 + 服务端写等级/到期。 */
    grant: function () {
      var self = this;
      return callServer('grant', { phone: entPhone() }).then(function (r) {
        if (!r) return grantRdb();
        if (!r.ok) return { ok: false, message: r.message || '发放失败' };
        var d = r.data || {};
        if (d.state && d.state.progress) applyServerState(d.state);
        else return self.refresh();
        return { ok: true, granted: d.granted || 0, planName: d.planName || '' };
      });
    },
    /* [v371] 漏计核销工单（1-20 人；pending<3 限制在服务端）。 */
    claim: function (count, names) {
      var self = this;
      var n = Number(count);
      if (!isFinite(n) || n !== Math.floor(n) || n < 1 || n > 20)
        return Promise.resolve({ ok: false, message: '人数需为 1-20 的整数' });
      return callServer('claim', { count: n, names: names }).then(function (r) {
        if (!r) return claimRdb(count, names);
        if (!r.ok) return { ok: false, message: r.message };
        return self.refresh().then(function () { return { ok: true }; });
      });
    },

    /* ---------- 激活判定 ----------
       [v367] 注册即激活；[v371] 心跳走服务端（激活权益行 + 存量行迁移），失败静默降级 rdb。 */
    onSaved: function () {
      var now = Date.now();
      if (now - lastHb < HB_INTERVAL) return;
      lastHb = now;
      if (!sub()) return;
      callServer('heartbeat', {}).then(function (r) {
        if (r && r.ok) return;
        onSavedRdb();
      }).catch(function () { try { onSavedRdb(); } catch (_e) {} });
    },

    /* ---------- 展示用 ---------- */
    inviteUrl: function (base) {
      var b = String(base || (location && location.href) || '').split('#')[0].split('?')[0];
      return b + '?ref=' + encodeURIComponent(this.myCode());
    },
    FEATURES: FEATURES,
    PLAN_FEATURES: PLAN_FEATURES,
    PLAN_NAMES: PLAN_NAMES
  };

  /* [v512 安全] 把 mockPlan / state 钉死为**不可重定义**的只读访问器：
     只在对象字面量里写 getter 还不够 —— 控制台仍可用 Object.defineProperty
     把它覆盖成 {value:'L2'} 绕过去。这里以 configurable:false 重定义，
     彻底关掉「提权写入口」；内部读写一律走闭包变量，不受影响。 */
  try {
    Object.defineProperty(RyEntitle, 'mockPlan', {
      get: function () { return (mockPlanVar && isLocalTestHost()) ? mockPlanVar : null; },
      enumerable: true, configurable: false
    });
    Object.defineProperty(RyEntitle, 'state', {
      get: function () { return state; },
      enumerable: true, configurable: false
    });
  } catch (e) { }

  /* ---------- [v371] rdb 降级路径（通道不可用时兜底，逻辑为 v370 原版） ---------- */
  function bindRefRdb(ref, viaGroup) {
    var self = RyEntitle;
    var mySub = sub(), d = db();
    if (!mySub || !d) return Promise.resolve({ ok: false, code: -99, message: '请先手机号登录' });
    ref = String(ref || '').trim();
    if (ref.indexOf('RY') !== 0) return Promise.resolve({ ok: false, code: -1, message: '邀请码格式不正确' });
      return d.from(T_BIND).select('uid').eq('code', ref).then(function (r) {
        if (r && r.error) { setErr('bind_lookup', r.error); return { ok: false, code: -3, message: '邀请码不存在或已失效' }; }
        var bind = r && r.data && r.data[0];
        if (!bind || !bind.uid) return { ok: false, code: -3, message: '邀请码不存在或已失效' };
        if (bind.uid === mySub) return { ok: false, code: -4, message: '不能绑定自己为邀请人' };
        return readOne(T_INV, mySub).then(function (inv) {
          /* 两步写入必须可重试：旧版先写 ry_invite.inviter，随后 ry_links 若失败，
             下次会直接返回 -2 并清掉邀请码，造成“账号已登录但邀请进度永远 0”。 */
          function ensureLink(repaired) {
            return d.from(T_LINKS).select('id,inviter_uid,code,status').eq('invited_uid', mySub).then(function (lr) {
              if (lr && lr.error) { setErr('bind_link_lookup', lr.error); return { ok: false, code: -98, message: '邀请关系核对失败，请重试' }; }
              var rows = (lr && lr.data) || [];
              var same = rows.filter(function (x) { return x.inviter_uid === bind.uid || x.code === ref; })[0];
              if (same) return self.refresh().then(function () { return { ok: true, existed: true, repaired: !!repaired }; });
              if (rows.length) return { ok: false, code: -2, message: '已绑定其他邀请人，不可变更' };
              /* [v367 规则改版] 注册即激活：links 行直接写 valid（原 registered→cooling→valid 三段已废） */
              return d.from(T_LINKS).insert({
                inviter_uid: bind.uid, invited_uid: mySub, code: ref, status: 'valid', activated_at: iso(Date.now()),
                nick: maskPhone(window.CloudSync && window.CloudSync.phone) || ('用户' + mySub.slice(-4)),
                via_group: !!viaGroup
              }).then(function (r3) {
                if (r3 && r3.error) { setErr('bind_link', r3.error); return { ok: false, code: -98, message: '邀请关系写入失败，请重试' }; }
                return self.refresh().then(function () { return { ok: true, repaired: !!repaired }; });
              });
            });
          }
          if (inv && inv.inviter) {
            if (inv.inviter !== ref) return { ok: false, code: -2, message: '已绑定其他邀请人，不可变更' };
            return ensureLink(true);
          }
          var wInv = inv
            ? d.from(T_INV).update({ inviter: ref }).eq('_id', mySub)
            : d.from(T_INV).insert({ _id: mySub, code: makeCode(mySub), inviter: ref, reward_claimed: false, claims: [], rewards: [] });
          return wInv.then(function (r2) {
            if (r2 && r2.error) { setErr('bind_inv', r2.error); return { ok: false, code: -98, message: '邀请人写入失败，请重试' }; }
            return ensureLink(false);
          });
        });
      }).catch(function (e) { setErr('bind_throw', e); return { ok: false, code: -99, message: '网络异常' }; });
  }

  /* [v371] 满 3 人发奖（rdb 降级版，v370 原逻辑） */
  function grantRdb() {
    var self = RyEntitle;
    var mySub = sub(), d = db();
    if (!mySub || !d) return Promise.resolve({ ok: false, message: '请先手机号登录' });
    var now = Date.now();
    return readOne(T_INV, mySub).then(function (inv) {
      if (!inv) return self.refresh().then(function () { return { ok: true, granted: 0, planName: '' }; });
      return loadLinks(mySub).then(function (links) {
        var p = computeProgress(links, now);
        if (!p.reached || inv.reward_claimed)
          return self.refresh().then(function () { return { ok: true, granted: 0, planName: '' }; });
        return readOne(T_ENT, mySub).then(function (ent) {
          /* [v621] 固定升级口径，不再沿用当前等级续期 */
          var plan = INVITE_REWARD_PLAN;
          var days = INVITE_REWARD_DAYS;
          var planName = PLAN_NAMES[plan] || '高级会员';
          var from = (ent && ms(ent.expires_at) > now) ? ms(ent.expires_at) : now;
          var to = from + days * DAY;
          var hist = (ent && ent.history) || [];
          hist.unshift({ at: now, days: days, plan: plan, planName: planName, from: from, to: to, src: 'invite' });
          /* plan 必须一起写回：只改到期时间就会出现「页面说升级、判定仍 L1」 */
          return d.from(T_ENT).update({ plan: plan, expires_at: iso(to), member_days: days, history: hist }).eq('_id', mySub)
            .then(function (r1) {
              if (r1 && r1.error) { setErr('grant_ent', r1.error); return { ok: false, message: '发放失败' }; }
              var rewards = (inv.rewards) || [];
              rewards.unshift({ at: now, days: days, plan: plan, planName: planName, from: from, to: to, src: 'invite' });
              return d.from(T_INV).update({ reward_claimed: true, rewards: rewards }).eq('_id', mySub)
                .then(function (r2) {
                  if (r2 && r2.error) setErr('grant_inv', r2.error);
                  return self.refresh().then(function () { return { ok: true, granted: days, planName: planName }; });
                });
            });
        });
      });
    }).catch(function (e) { setErr('grant_throw', e); return { ok: false, message: '网络异常' }; });
  }

  /* [v371] 漏计核销工单（rdb 降级版，v370 原逻辑） */
  function claimRdb(count, names) {
    var self = RyEntitle;
    var mySub = sub(), d = db();
    var n = Number(count);
    if (!isFinite(n) || n !== Math.floor(n) || n < 1 || n > 20)
      return Promise.resolve({ ok: false, message: '人数需为 1-20 的整数' });
    if (!mySub || !d) return Promise.resolve({ ok: false, message: '请先手机号登录' });
    return readOne(T_INV, mySub).then(function (inv) {
      if (!inv) return { ok: false, message: '请先初始化权益' };
      var claims = inv.claims || [];
      var pendingCount = claims.filter(function (c) { return c.status === 'pending'; }).length;
      if (pendingCount >= 3) return { ok: false, message: '待审核工单过多，请等待处理' };
      claims.unshift({ id: 'c' + Date.now() + Math.floor(Math.random() * 1000),
        count: n, names: String(names || '').slice(0, 200), status: 'pending', approvedCount: 0, at: Date.now() });
      return d.from(T_INV).update({ claims: claims }).eq('_id', mySub).then(function (r) {
        if (r && r.error) { setErr('claim', r.error); return { ok: false, message: '提交失败' }; }
        return self.refresh().then(function () { return { ok: true }; });
      });
    }).catch(function (e) { setErr('claim_throw', e); return { ok: false, message: '网络异常' }; });
  }

  /* [v371] 心跳（rdb 降级版，v370 原逻辑：激活权益行 + 存量行迁移） */
  function onSavedRdb() {
    var now = Date.now();
    var mySub = sub(), d = db();
    if (!mySub || !d) return;
    readOne(T_ENT, mySub).then(function (ent) {
      var w1 = ent
        ? (ent.activated_at ? Promise.resolve(true)
            : d.from(T_ENT).update({ activated_at: iso(now) }).eq('_id', mySub))
        : Promise.resolve(false);
      return w1.then(function () {
        return d.from(T_LINKS).select('id,status').eq('invited_uid', mySub).then(function (r) {
          if (r && r.error) return;
          var updates = ((r && r.data) || []).filter(function (x) { return x.status !== 'valid'; });
          return updates.reduce(function (p, x) {
            return p.then(function () {
              return d.from(T_LINKS).update({ status: 'valid', activated_at: iso(now) }).eq('id', x.id)
                .catch(function () {});
            });
          }, Promise.resolve());
        });
      });
    }).catch(function (e) { setErr('hb_throw', e); /* 静默，失败不影响保存流程 */ });
  }

  window.RyEntitle = RyEntitle;
  /* [v408] 页面加载即同步一次云端会员规则（失败静默，沿内置默认） */
  try { syncMemberConfig(); } catch (_eCfg) {}

  /* [v358] 本地联调钩子：?rymock=L1|trial|locked；L2 需通过本地测试账号登录
     只允许在 file:// / localhost / 127.0.0.1 生效 —— 线上域名一律忽略，
     避免「加个 URL 参数就绕过付费墙」。 */
  (function () {
    try {
      var m = /[?&]rymock=(L1|L2|trial|locked)\b/.exec(String(location.search || ''));
      if (!m) return;
      var h = String(location.hostname || '');
      var local = location.protocol === 'file:' || !h || h === 'localhost' || h === '127.0.0.1';
      if (!local) return;
      if (m[1] === 'L2' && !localAdminSession) return;
      mockPlanVar = m[1];   /* [v512] 改为写闭包变量，不再写公开属性 */
    } catch (e) { /* 无 location（Node 单测）时忽略 */ }
  })();
})();
