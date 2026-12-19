/* core/defer-scripts.js —— 按需脚本注入（无构建、无依赖、失败必降级）[v1217-l2-lazy-panels]
   来源：TASK_首屏按需_20261219.md §3（首屏按需加载 L2，经实测修正后实施）。
   设计要点（每条对应一个坑）：
   ① s.async=false：动态插入的经典脚本只有显式设 async=false 才保证按插入顺序执行；
   ② Promise 复用：连点两次导航项只发一次请求（_p[name] 命中即复用，失败时置 null 允许重试）；
   ③ isSlow() 门：2G/3G 弱网不做预取（prefetch 目前无人调用——需实测数据支撑才启用）；
   ④ 版本串：src 由 core/defer-manifest.js 提供、含 ?v=，由 scripts/version-hash.cjs
     （REF_RE_DYNAMIC 的 *.src = '…?v=…' 形态）统一管理，禁手写；
   ⑤ 失败降级：加载失败 alert 提示，绝不跳到空区块（模块未到时区块是空壳，
     用户会以为工具坏了）；RyRuntimeGuard 是防御式调用（仓库当前无此机制，缺失即 no-op）；
   ⑥ 点击拦截在捕获阶段（runye-nav / 插件壳的 click 处理都在冒泡层，preventDefault+
     stopPropagation 后重放 el.click()，原逻辑照走）；已就绪一律放行。
   回滚：core/defer-manifest.js 顶部 ENABLED=false（任务书 §7 软开关）。 */
(function (w) {
  'use strict';
  var doc = w.document;
  var D = w.RyDeferScripts = { _reg: Object.create(null), _p: Object.create(null) };

  D.declare = function (name, info) {
    D._reg[name] = info || {};
    return D._reg[name];
  };

  D.isReady = function (name) {
    var i = D._reg[name];
    return !!(i && (!i.ready || i.ready()));
  };

  D.ensure = function (name) {
    if (D._p[name]) return D._p[name];              /* 同名只注入一次，Promise 复用 */
    var i = D._reg[name];
    if (!i) return Promise.reject(new Error('[defer] 未登记: ' + name));
    if (!i.src) return Promise.reject(new Error('[defer] 未配置 src: ' + name));
    D._p[name] = new Promise(function (res, rej) {
      var s = doc.createElement('script');
      /* ★ manifest 的 src 以 '../' 开头（version-hash 从 core/ 目录解析相对引用），
         注入时剥掉前缀还原成页面根相对 URL（index.html 在根目录）。 */
      s.src = i.src.replace(/^(\.\.\/)+/, '');
      s.async = false;                              /* ★ 保持注入顺序（经典脚本有效） */
      s.onload = function () { try { i.after && i.after(); } catch (e) {} res(); };
      s.onerror = function () { D._p[name] = null; rej(new Error('[defer] 加载失败: ' + i.src)); };
      doc.head.appendChild(s);
    });
    return D._p[name];
  };

  /* 弱网不预取：2G/3G 下预取会和首屏抢带宽 */
  D.isSlow = function () {
    var c = w.navigator && w.navigator.connection;
    return !!c && /(^|-)(2g|3g)$/.test(c.effectiveType || '');
  };
  D.prefetch = function (names) {
    if (D.isSlow()) return;                         /* ★ 弱网直接放弃预取 */
    var run = function () { names.forEach(function (n) { D.ensure(n).catch(function () {}); }); };
    (w.requestIdleCallback || function (f) { setTimeout(f, 2000); })(run, { timeout: 8000 });
  };

  /* 点击拦截（捕获阶段）+ 区块可见兜底。defer-manifest.js 加载后调用。 */
  D.install = function () {
    if (D._installed) return;
    D._installed = true;

    /* 主触发：点击拦截。登记项的 sel 命中即拦（未就绪时），重放前防重入。 */
    doc.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target : null;
      if (!el) return;
      for (var name in D._reg) {
        var i = D._reg[name];
        var hit = el.closest && el.closest(i.sel);
        if (!hit) continue;
        if (D.isReady(name)) return;                /* 已就绪 → 放行原逻辑 */
        if (hit.dataset.ryLoading === '1') { e.preventDefault(); return; }  /* 防重入 */
        e.preventDefault(); e.stopPropagation();
        hit.dataset.ryLoading = '1';
        D.ensure(name).then(function () {
          hit.dataset.ryLoading = '0';
          hit.click();                              /* 重放：原导航/切区逻辑照走 */
        }).catch(function (err) {
          hit.dataset.ryLoading = '0';
          try {
            w.RyRuntimeGuard && w.RyRuntimeGuard.reportError
              && w.RyRuntimeGuard.reportError('defer:' + name, err, 'load');
          } catch (e2) {}
          w.alert('模块加载失败，请检查网络后重试');   /* ★ 绝不跳空白区块 */
        });
        return;
      }
    }, true);

    /* 兜底触发：目标区块首次进入视口 → ensure（深链 #hash、程序化切区也覆盖）。
       区块默认 display:none（.ry-sec 无 .ry-active），首屏不会误触发。 */
    var init = function () {
      for (var n in D._reg) {
        (function (name) {
          var i = D._reg[name];
          if (!i.section || !w.IntersectionObserver) return;
          var sec = doc.getElementById(i.section);
          if (!sec || sec.dataset.ryDeferIo === '1') return;
          sec.dataset.ryDeferIo = '1';
          var io = new w.IntersectionObserver(function (es) {
            for (var k = 0; k < es.length; k++) {
              if (es[k].isIntersecting) {
                io.disconnect();
                if (!D.isReady(name)) D.ensure(name).catch(function () {});
                return;
              }
            }
          });
          io.observe(sec);
        })(n);
      }
    };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
    else init();
  };
})(window);
