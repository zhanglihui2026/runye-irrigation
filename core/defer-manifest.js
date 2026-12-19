/* core/defer-manifest.js —— 按需注入登记表（与 docs/first-paint.json 同源）[v1217-l2-lazy-panels]
   来源：TASK_首屏按需_20261219.md §S2（经实测修正后实施）。
   实测修正记录（v1217，推翻任务书两处判定，勿"改回"）：
   ① 只登记 2 个模块——任务书原列 material-table，实测不能延后：inline-09.js:8141
     ready.then(render) 首屏微任务调本文件 getMaterialPipeSpecs（:837），且全局
     TL_PIPE_PRICE_DEF 被 verify_settings.js S7 按 index.html 源码正则匹配（恰好 1 次）
     并被多个内联脚本加载期消费。延后 = 首屏 render ReferenceError + S7 红。故
     material-table.js 保持静态标签（mod/material-table.js?v=…，勿动）。
   ② ready 探针不许用 RyMatFormula（定义方是 mod/material-formulas.js，恒真会导致
     拦截器放行、模块永不加载）。现用各模块自身暴露的全局：RyFilterSystem / RyHydraulicCalc。
   版本串：src 用「*.src = '…?v=…'」赋值形态——scripts/version-hash.cjs 的 REF_RE_DYNAMIC
   正则按此形态统一管理哈希（改模块后 --write 自动刷），禁手写。
   ⚠ 路径形态：以 '../' 开头（manifest 在 core/ 下，version-hash 按文件所在目录解析相对
   引用，'../' 才能落到仓库根）；defer-scripts.js 注入时剥掉 '../' 前缀还原根相对 URL。
   软开关（回滚，任务书 §7）：ENABLED=false → ensure() 立即 resolve、拦截与 IO 兜底
   全部不装，恢复 index.html 中注释掉的同步标签即可回到改前形态。 */
(function (w) {
  'use strict';
  var D = w.RyDeferScripts;
  if (!D) return;                                   /* defer-scripts.js 未到位：静默退出，静态标签路径仍可用 */
  var ENABLED = true;
  if (!ENABLED) {
    D.ensure = function () { return Promise.resolve(); };
    return;                                         /* 不装拦截/IO，回落同步标签路径 */
  }

  /* 过滤系统（filter-system/filter-system.js，raw ≈190KB）
     入口：插件壳补的导航项与 runye-nav 老项都由 makeItem 打 data-target（manifest.json
     legacySel 同口径）；#filterSystemSection 由 IO 兜底（深链 #hash 直达）。 */
  var fs = D.declare('filter-system', {
    ready: function () { return !!w.RyFilterSystem; },
    sel: '[data-ry-defer="filter-system"],[data-target="filterSystemSection"],a[href="#filterSystemSection"]',
    section: 'filterSystemSection'
  });
  fs.src = '../filter-system/filter-system.js?v=8330bb9b';

  /* 水力校核（hydraulic-calc/hydraulic-calc.js，raw ≈47KB）
     入口：runye-nav「水力校核」项（hydraulic-check-legacy → hydraulicsSection）；
     #hydraulicsSection 由 IO 兜底。模块自带 IntersectionObserver 懒挂载（autoMount），
     注入后 readyState 非 loading → autoMount 立即执行，mount 幂等，不会双挂。
     消费方 mod/inline-09.js tlPushToHydraulicCalc 是点击期调用且带空值守卫（空转函数），
     延后不影响其任何时序。 */
  var hc = D.declare('hydraulic-calc', {
    ready: function () { return !!w.RyHydraulicCalc; },
    sel: '[data-ry-defer="hydraulic-calc"],[data-target="hydraulicsSection"],a[href="#hydraulicsSection"]',
    section: 'hydraulicsSection'
  });
  hc.src = '../hydraulic-calc/hydraulic-calc.js?v=4e6694dd';

  /* 预取默认不启用（任务书 §3.2-③：需实测数据证明首屏后有富余带宽才开）。
     要开时：if (!D.isSlow()) D.prefetch(['filter-system','hydraulic-calc']); */

  D.install();
})(window);
