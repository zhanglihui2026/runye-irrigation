/* ============================================================
   core/storage-keys.js — 浏览器存储键「单一真相源」清单（2026-11-28 / v1105 本地治理）
   ------------------------------------------------------------
   为什么有这个文件：
     润野是「外层页 + 独立页 + window.open 弹窗 + 同域 iframe」混合架构，
     80+ 个存储键散落在 30+ 文件，命名风格混杂（runye_ / ry_ / tl- / drip-）。
     新增键无登记入口 ⇒ 拼写漂移、重复 owner、一次性槽用完不回收无人发现。
     storage-guard.js 的回收清单（2 精确键 + 3 前缀）与 ci_check_static.cjs 的
     bridgeOwnedKeys（7 键）都是「散落的小清单」，彼此不知道对方存在。

   本文件做什么（只声明，不执行、不读写存储）：
     · 把全部键按三类登记：persistent(持久数据) / bridge(一次性交接) / session(当前 tab)
     · 分槽键（key:<id>）单列 slots，标注 owner
     · UI 布局键族用前缀登记（不逐个列，避免清单膨胀）
     · 一次性槽标注回收方式 reclaimed：
         guard-exact / guard-slot —— 已进 storage-guard 回收清单
         remove                    —— 消费方同步 removeItem
         session                   —— 存 sessionStorage 或由 store 幂等消费
         persistent                —— 跨会话有意保留（如邀请码绑定、预填标记），不回收
     · ciGuarded:true 的键 ∈ ci_check_static.cjs 的 bridgeOwnedKeys（防裸写）

   本文件不进浏览器、不进 Service Worker CORE、不参与版本串同抬。
   它只被 Node 侧消费：ci_check_static.cjs（生成静态断言）与 tests/storage_keys.test.cjs（契约测试）。
   新增/删除存储键时：先改本清单 → 再改业务代码 → 跑 npm run check + npm test。
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RyStorageKeys = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* 持久数据：跨会话保留的用户数据 / 设计 / 配置。key 为精确键名。 */
  var persistent = [
    { key: 'runye_plot_library', owner: 'plot-library-store', purpose: '「我的地块」地块库' },
    { key: 'runye_irrigation_saved_project_v1', owner: 'inline-12', purpose: '最近一次完整工程快照（SAVE_KEY）' },
    { key: 'ry_archive_local_v1', owner: 'data-service', purpose: '未登录时项目档案降级存档' },
    { key: 'runye_network_layout', owner: 'irrigation-data-store', purpose: '管网布局 legacy 全局槽', ciGuarded: true },
    { key: 'runye_hydraulic_design_v1', owner: 'irrigation-data-store', purpose: '水力设计 legacy 全局槽', ciGuarded: true },
    { key: 'runye_hydraulic_overlay_v1', owner: 'irrigation-data-store', purpose: '水力叠加 legacy 全局槽', ciGuarded: true },
    { key: 'runye_tlEconAssum', owner: 'economic-settings-store', purpose: '经济假设' },
    { key: 'runye_tlEconPrices', owner: 'economic-settings-store', purpose: '管材单价覆盖' },
    { key: 'runye_terrain_module_v1', owner: 'terrain-core', purpose: '地形 plots + elevations' },
    { key: 'runye_terrain_sprinkler_v1', owner: 'terrain-ui', purpose: '地形喷灌布置与参数' },
    { key: 'drip-cfg', owner: 'inline-14', purpose: '滴灌带配置（主页）' },
    { key: 'drip-cfg-tl', owner: '三级系统图', purpose: '滴灌带配置（三级 iframe）' },
    { key: 'drip-cfg-l2', owner: '二级系统图', purpose: '滴灌带配置（二级 iframe）' },
    { key: 'runye_filter_system_cfg_v1', owner: 'filter-system', purpose: '过滤器配置' },
    { key: 'runye_filter_system_mode_v1', owner: 'filter-system', purpose: '过滤器模式' },
    { key: 'runye_hydraulic_calc_cfg_v1', owner: 'hydraulic-calc', purpose: '水力计算器配置' },
    { key: 'runye_hydraulics_check_cfg_v1', owner: 'hydraulics-page', purpose: '水力校核配置' },
    { key: 'runye_plan_params_v1', owner: 'inline-28', purpose: '当前生效灌溉参数集' },
    { key: 'runye_irrigation_recipes_v1', owner: 'plot-editor / inline-28', purpose: '命名灌溉配方库' },
    { key: 'runye_design_inputs_v1', owner: 'inline-33', purpose: '设计输入快照（防 v977 回退事故）' },
    { key: 'runye_geo', owner: 'runye-geo', purpose: '项目地理基准 refLat/refLng/proj/ts' },
    { key: 'runye_tlNodes_v1', owner: 'tl-nodes + map-partition', purpose: '手工节点（两模块共读写，重点守护）' },
    { key: 'runye_tlAutoEdits_v1', owner: 'tl-auto-edits', purpose: '三级自动编辑兜底档（几何签名校验）' },
    { key: 'runye_tlEditPipes_v1', owner: 'tl-edit-pipes', purpose: '手工管线兜底档（几何签名校验）' },
    { key: 'runyeMatTable_v1', owner: 'material-table', purpose: '材料表' },
    { key: 'runye_mobile_settings_v1', owner: 'mobile-map-preview', purpose: '移动端预览设置' },
    { key: 'runye_inverse_source_v1', owner: 'inverse-design', purpose: '反算校核水源参数' },
    { key: 'runyeLocalAdminSession', owner: 'entitle / member-ui', purpose: '本地管理员会话标记' },
    { key: 'runyeLocalAdminCredential', owner: 'entitle', purpose: '本地管理员凭据（username+salt+hash）' },
    { key: 'runye_ai_uid', owner: 'ai-plan', purpose: 'AI 统计匿名 uid' },
    { key: 'runye_ai_api_base', owner: 'ai-plan', purpose: 'AI 接口地址' },
    { key: 'runye_ai_plan_provenance_v1', owner: 'ai-plan', purpose: '方案来源标记 ai/manual' },
    { key: 'runye_smart_threads_v1', owner: 'ai-plan', purpose: 'AI 多会话线程列表' },
    { key: 'runye_map_layers', owner: 'map-enhance', purpose: '地图图层勾选（跨会话保留）' },
    { key: 'runye_econRolePrefill', owner: 'inline-07', purpose: '经济角色「已预填过」标记（跨会话保留，见 lifecycleNotes）' },
    { key: 'ry_cloud_plot_id', owner: 'cloud-design-binding-store', purpose: '云地块 ↔ 本地地块绑定 id' }
  ];

  /* 分槽持久数据：键名 = prefix + <id>，按地块/分组分槽。 */
  var slots = [
    { prefix: 'runye_plot_design_v1:', owner: 'inline-13 / plot-editor', purpose: '按地块施工图设计快照' },
    { prefix: 'runye_group_design_v1:', owner: 'inline-12', purpose: '按分组的成组设计' },
    { prefix: 'runye_network_layout_by_plot_v1:', owner: 'irrigation-data-store', purpose: '按地块管网布局', ciGuarded: true },
    { prefix: 'runye_hydraulic_design_by_plot_v1:', owner: 'irrigation-data-store', purpose: '按地块水力设计', ciGuarded: true },
    { prefix: 'runye_hydraulic_overlay_by_plot_v1:', owner: 'irrigation-data-store', purpose: '按地块水力叠加', ciGuarded: true }
  ];

  /* 一次性交接：跨页/跨 iframe/弹窗用完即弃。reclaimed 标明回收方式。 */
  var bridge = [
    { key: 'runyeMeasuredArea', owner: 'measured-area-bridge-store', purpose: '地图/地形 → 主页 面积与轮廓回传', reclaimed: 'guard-slot', ciGuarded: true },
    { key: 'runye_terrain_incoming', owner: 'terrain-bridge-store', purpose: '在线地图 → 地形模块 一次性地块交接', reclaimed: 'remove', ciGuarded: true },
    { key: 'runye_terrain_incoming_tab_token', owner: 'terrain-bridge-store', purpose: '地形交接 tab token（sessionStorage）', reclaimed: 'session', ciGuarded: true },
    { key: 'runye_ai_plot_handoff_v1', owner: 'plot-editor / inline-12', purpose: '主页 → AI 规划弹窗 完整工程快照', reclaimed: 'guard-slot' },
    { key: 'runye_ai_plot_session_v1', owner: 'inline-12', purpose: 'AI 窗口工作槽（projectSaveKey，非一次性交接）', reclaimed: 'guard-slot', note: '按 handoffId 分槽，smart=1 窗口全程读写；窗口关闭后残留由 guard 6h 回收。不可在恢复成功后删——窗口后续 save 仍需要它' },
    { key: 'runye_aiplot_anchor_v1', owner: 'runye-nav / inline-12', purpose: '旧版 AI 规划一次性锚（遗留兼容）', reclaimed: 'remove', note: '导航弹窗写入；inline-12 恢复后 1141/1160 两处 removeItem，生命周期完整' },
    { key: 'ry_plugin_capture_tmp_v1', owner: 'data-service', purpose: '插件 capture/apply 临时快照', reclaimed: 'guard-exact' },
    { key: 'runye_project_restore_rollback_v1', owner: 'inline-12', purpose: '工程恢复回滚临时槽', reclaimed: 'guard-exact' },
    { key: 'runye_inverse_undo_temp', owner: 'inverse-design', purpose: '反算校核撤销临时槽', reclaimed: 'remove' },
    { key: 'runye_ai_plan_rollback_v1', owner: 'ai-plan', purpose: 'AI 规划撤销临时槽', reclaimed: 'remove' },
    { key: 'runyeSprinklerResult', owner: 'sprinkler-bridge-store', purpose: '地形 → 喷灌插件快照桥', reclaimed: 'remove', ciGuarded: true },
    { key: 'ry_cloud_plot_import_context_v1', owner: 'cloud-design-binding-store', purpose: '云地块导入上下文', reclaimed: 'remove' },
    { key: 'ry_cloud_design_binding_v1', owner: 'cloud-design-binding-store', purpose: '云设计绑定（sessionStorage）', reclaimed: 'session' },
    { key: 'runye_ai_plan_v1', owner: 'ai-plan / plot-editor', purpose: 'AI 规划请求/回写信号槽', reclaimed: 'remove' },
    { key: 'runye_ref_code', owner: 'member-ui / invite', purpose: '工具页 ↔ H5 邀请页邀请码（跨会话推荐关系）', reclaimed: 'persistent' },
    { key: 'RY_INVITE_REF', owner: 'member-ui / invite', purpose: '旧 H5 邀请码兼容键', reclaimed: 'persistent' },
    { key: 'runye_map_view', owner: 'online-map', purpose: '工程导出附带的地图视图', reclaimed: 'remove' }
  ];

  /* 会话状态：当前 tab 锚点 / UI 状态 / 开关。 */
  var session = [
    { key: 'runye_current_plot_v1', owner: 'irrigation-data-store', purpose: '当前地块锚点（localStorage 默认值）' },
    { key: 'runye_current_plot_tab_v1', owner: 'irrigation-data-store', purpose: '当前地块锚点（sessionStorage 每 tab 优先）' },
    { key: 'runye_ai_conversation_v1', owner: 'ai-plan', purpose: 'AI 对话会话（sessionStorage）' },
    { key: 'runye_ai_admin_code', owner: 'ai-plan', purpose: 'AI 管理访问码（sessionStorage，不落盘）' },
    { key: 'cloudSmsTicket_', owner: 'cloud-sync', purpose: '短信登录票据（sessionStorage 前缀）' },
    { key: 'cloudSmsAt_', owner: 'cloud-sync', purpose: '发码节流（sessionStorage 前缀）' },
    { key: 'rySmsDiag', owner: 'cloud-sync', purpose: '短信诊断（sessionStorage）' },
    { key: 'qicai_gate', owner: 'qicai-huasheng', purpose: '七彩花生访问门标记（sessionStorage）' }
  ];

  /* UI 布局键族：语义为 UI 状态、可丢、无需回收。按前缀登记，不逐个列。 */
  var uiPrefixes = [
    { prefix: 'tl-', purpose: '三级工作区面板位置/宽度/折叠' },
    { prefix: 'tlOutput', purpose: '输出旋转/平移' },
    { prefix: 'tlSourceMove', purpose: '水源移动' },
    { prefix: 'tl-header', purpose: '表头位置/宽度' },
    { prefix: 'tlFrontNodeDrops', purpose: '三通复位草稿点' },
    { prefix: 'runye_pp_panel_', purpose: '二级面板宽度' },
    { prefix: 'runye_tl_panel_', purpose: '三级面板宽度' },
    { prefix: 'runye_at_side_', purpose: '属性栏宽度' },
    { prefix: 'runye_grHydPanel_', purpose: '水力面板位置/宽度/开关' },
    { prefix: 'runye_map_side_', purpose: '地图侧栏宽度' },
    { prefix: 'ryCad', purpose: 'CAD 工具栏开关/宽度' },
    { prefix: 'ryTrunkPanel', purpose: '总管面板位置/折叠' },
    { prefix: 'runye_tlWs', purpose: '三级工作区浮层位置' },
    { prefix: 'runye_plot_edit_panel_', purpose: '地块编辑面板位置' },
    { prefix: 'runye_aiPanel_', purpose: 'AI 面板位置/尺寸' },
    { prefix: 'runye_smart_cols_', purpose: '智能窗口列数' },
    { prefix: 'pp-calcbook-', purpose: '计算书面板位置/宽度' },
    { prefix: 'pp-plot-pos', purpose: '地块面板位置' },
    { prefix: 'fs_side_', purpose: '过滤器侧栏宽度' },
    { prefix: 'runye_terrain_', purpose: '地形模块 grip 宽度/图例位置' },
    { prefix: 'ryMapGroupCardPos', purpose: '地图轮灌组卡片位置' },
    { prefix: 'runye_pa_panel_', purpose: '参数面板宽度' },
    { prefix: 'runye_tl_sys_aside_', purpose: '三级系统图侧栏宽度' },
    { prefix: 'runye_zone_auto', purpose: '自动划分开关' },
    { prefix: 'gr-labels-off', purpose: '标注关闭开关（已废弃孤儿）' },
    { prefix: 'ppRailOff', purpose: '导轨关闭开关' },
    { prefix: 'ryPwdPromptDismissed', purpose: '密码提示关闭标记' },
    { prefix: 'runye_pwa_install_dismissed', purpose: 'PWA 安装面板关闭标记' }
  ];

  /* 生命周期核实说明：以下几种键「看似泄漏」，逐个读源码核实后确认是有意设计。
     登记在此防止后来者误判为 bug 而「修复」——删掉反而破坏功能。
     每条含 verdict(结论) + evidence(源码证据)。新增说明必须带证据。 */
  var lifecycleNotes = [
    { key: 'runye_ai_plot_session_v1', verdict: '有意保留：AI 窗口工作槽，不是一次性交接槽',
      evidence: 'inline-12.js:420 projectSaveKey() 在 ?smart=1 时返回 aiSessionKey(id)，窗口全程读写；storage-guard SLOT_PREFIXES 已覆盖 6h 回收。恢复成功后不可删，窗口后续 save 需要它' },
    { key: 'runye_aiplot_anchor_v1', verdict: '生命周期完整：同步清理，非泄漏',
      evidence: 'runye-nav.js:245 弹窗点击写入；inline-12.js:1141（已恢复冗余）与 :1160（恢复成功）两处 removeItem' },
    { key: 'runye_ref_code', verdict: '有意保留：跨会话推荐关系绑定',
      evidence: 'invite.html:2991 stashRef 写入保留、:2994 clearRef 仅在注册成功消费后清理；工具页 runye-member-ui 共用，删则丢推荐关系' },
    { key: 'RY_INVITE_REF', verdict: '有意保留：旧 H5 邀请码兼容键，同上',
      evidence: 'invite.html:2958 注释「原 H5 键，保留兼容」，与 runye_ref_code 成对 stash/clear' },
    { key: 'runye_econRolePrefill', verdict: '有意保留：一次性预填标记，必须长期存在',
      evidence: 'inline-07.js:108 读标记则跳过预填、:122 预填后写标记。语义是「已预填过」——删掉会导致每次刷新重填并覆盖用户手改的单价' }
  ];

  function allExactKeys() {
    return persistent.concat(bridge, session).map(function (e) { return e.key; });
  }
  function ciGuardedKeys() {
    return persistent.concat(slots, bridge)
      .filter(function (e) { return e.ciGuarded === true; })
      .map(function (e) { return e.key || e.prefix; });
  }
  /* CI ⑤c 只校验精确键（不带分槽冒号），与历史 7 键行为等价；分槽前缀由契约测试覆盖。 */
  function ciGuardedExact() {
    return ciGuardedKeys().filter(function (k) { return k.indexOf(':') < 0; });
  }

  return {
    version: 1,
    persistent: persistent,
    slots: slots,
    bridge: bridge,
    session: session,
    uiPrefixes: uiPrefixes,
    lifecycleNotes: lifecycleNotes,
    allExactKeys: allExactKeys,
    ciGuardedKeys: ciGuardedKeys,
    ciGuardedExact: ciGuardedExact
  };
});
