# 工作包 B · 阶段 2 接入说明（给集成负责人）

状态：工作包 B 已「**代码验收通过，等待阶段 2 接入**」（复审依据：`3b39cfc`，山地全量 192 条）。
本文件不是我做的功能，是**接线说明书 + 最小补丁建议 + 现场验收步骤**。
按分工文件「需要改共享文件时提交最小补丁建议，由我统一落地」——下面所有 diff 都只是建议，落地权在集成方。

一句话结论先说：**B 的纯函数可以直接用，但「刷新后还在」这件事现状是断的**，断点不在 B，在
`sendHome()` 漏了交接编号（§6.2）。不先修这个，阶段 2 验收的「回传后分区仍是可编辑对象」无法通过。

> 修订（本轮）：① 回传载荷从「分区草稿」改为**完整的 `runye-mountain-plan/v0.1`**（契约 §2 的
> 14 字段交换格式），草稿（`state.mountain`）改名带 `draftOf` 标记，明确它不是方案；
> ② `plan.status` 按 §1.4 不跳级——地形阶段顶到 `geometry-valid`，`network-valid`/`hydraulics-verified`
> 是 C 的事；③ 探针扩成六场景，补齐**成功消费 / 失败保留 / 重试**三查（§2.2）。
>
> 修订（复审返工，对应复审三点）：④ 草稿与 plan 增加**独立稳定 `projectId`**——`plotId` 只标地块，
> 两者语义不同，接收端不得互相冒充；`projectId:null` 过不了真实校验器（`invalid-id`）；
> ⑤ `plan.status` 升档条件补上**底图校准状态**——只查 zones+eligible 不够，
> `calibration.status!=='calibrated'`（或 rms 非有限数）一律 `draft`；
> ⑥ 探针正向夹具从 `LOCAL_TEST_METERS + engineeringEligible:true`（契约明令禁止的组合，
> 真实校验器必拒）换成 **A 包测量样本同款的 EPSG:4525 工程帧 + 已校准 basemap**；
> ⑦ 探针用**主树真实校验器**实际验证最终 plan（零错误）并反向验证它的牙；
> ⑧ 新增**回传就绪门槛 `planReadiness`**：缺项目身份 / 缺园区 / 底图未校准 / plan 未到
> `geometry-valid` ⇒ 不随本次回传（草稿继续保存编辑，banner 出原因）。

---

## 1. 接入面清单

| 文件 | 要做的事 | 为什么必须动 |
|---|---|---|
| `terrain/mountain-basemap.js` | 加 `<script>` | A 的底图/坐标能力，B 不含 |
| `terrain/mountain-zone-geometry.js` | 加 `<script>`（必须在 A 之后，虽然两者无依赖） | B 的纯几何核心 |
| `terrain/terrain-core.js` | `loadState`/`saveState` 白名单加 `mountain` 键 | **白名单外的新字段保存时会被静默丢弃**（§6.1） |
| `terrain/terrain-ui.js` | `sendHome()` 带交接编号 + payload 增版本化 `mountainPlan` | 现状回传链断在这里（§6.2） |
| `terrain/index.html` | 上面两个 `<script>`（带 `?v=`） | 未装配前 `window.RyMountainZoneGeometry` 不存在 |
| `core/mountain-plan-contract.js` | **我这条分支没有这个文件**（它只存在于主树 HEAD `8d4f00e`） | 合并主树后才有 `RyMountainPlanContract.validate` 可用 |

两个模块都是 **UMD 风格 IIFE**，浏览器挂 `window.RyMountainBasemap` / `window.RyMountainZoneGeometry`，
Node 走 `module.exports`；**无 DOM / 无 localStorage / 无网络 / 无第三方依赖**。

---

## 2. 三处最小补丁建议

### 2.1 `terrain/terrain-core.js`：白名单加 `mountain`

现状（`loadState` 1078-1088 / `saveState` 1093-1104）只往返 `plots / elevations / mode / _unit / _plotRot`。
**在 state 对象上新增属性不会自动持久化**——阶段 2 会表现为「画完 8 个区，刷新全没了」，而且不报错。

```diff
 function loadState() {
   try {
     var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
     if (s && typeof s === 'object') {
       return {
         plots: Array.isArray(s.plots) ? s.plots : [],
         elevations: Array.isArray(s.elevations) ? s.elevations : [],
         mode: s.mode === 'engineering' ? 'engineering' : 'preview',
         _unit: s._unit === 'mu' ? 'mu' : 'sqm',
+        /* 山地分区：整体缺失时给空骨架，不做 {} 兜底（见 §3 的形状说明） */
+        mountain: normalizeMountain(s.mountain),
         _plotRot: 0
       };
     }
   } catch (e) { /* 损坏则重置 */ }
-  return { plots: [], elevations: [], mode: 'preview', _plotRot: 0 };
+  return { plots: [], elevations: [], mode: 'preview', mountain: normalizeMountain(null), _plotRot: 0 };
 }

 function saveState(state) {
   try {
     var out = {
       plots: (state.plots || []).slice(0, 200),
       …
       _plotRot: 0,
+      mountain: state.mountain || null
     };
     localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
     return { ok: true };
```

配套的一个小函数（放 `terrain-core.js` 内，20 行内）：

```js
function normalizeMountain(m) {
  /* 草稿骨架：**不是** runye-mountain-plan/v0.1（那是契约 §2 的完整工程方案，
     只有 sendHome 组装时才存在）。draftOf 只声明「这份草稿喂给哪个 schema」，
     免得有人把它当 plan 用。frame/basemap 由 A 接入后写进来，没有就保持 null。 */
  if (!m || typeof m !== 'object') return {
    draftOf: 'runye-mountain-plan/v0.1', projectId: genProjectId(),
    revision: 0, site: null, zones: [], frame: null, basemap: null
  };
  return {
    draftOf: 'runye-mountain-plan/v0.1',
    projectId: (typeof m.projectId === 'string' && m.projectId) ? m.projectId : genProjectId(),
    revision: Number.isFinite(m.revision) ? m.revision : 0,
    site: (m.site && typeof m.site === 'object') ? m.site : null,
    zones: Array.isArray(m.zones) ? m.zones : [],
    frame: (m.frame && typeof m.frame === 'object') ? m.frame : null,       // A 接入后写：localToSource/engineeringEligible
    basemap: (m.basemap && typeof m.basemap === 'object') ? m.basemap : null // A 接入后写：kind/crs/calibration
  };
}
```

关于 `projectId`（复审第 1 点）：

- **它是独立于 `plotId` 的稳定项目身份**。`plotId` 标「这份分区长在哪块地上」（如 `st0`），
  `projectId` 标「这是哪个项目」——两者语义不同，接收端不得互相冒充：
  把 `plotId` 填进 `projectId`（或反过来）都是身份混淆；`projectId:null` 则直接过不了
  真实校验器（`core/mountain-plan-contract.js:58` 要求非空字符串，报 `invalid-id@projectId`）。
- **生成一次，永不改**：集成方在初始化草稿时生成（建议 `crypto.randomUUID()`，
  或由主站在打开地形页时分配），之后随草稿保存，任何编辑/撤销/回传都不改写它。
- 上面 `genProjectId()` 是占位名——集成方按自己项目的身份来源实现；若最终由主站分配，
  建议主站在跳转地形页的 URL（或地块数据）里带上，`normalizeMountain` 首次见到就固定下来。

两点提醒：

- **容量**：8 个区、每区 4-6 个顶点，序列化后约 3-5 KB，远低于配额；但 `saveState` 现在整体 `try/catch`
  返回 `{ok:false,error}`，调用方（`terrain-ui.js:82/152/200/730/1290`）**大多没有检查返回值**。
  分区写入失败必须让用户看见（否则是静默丢数据），建议在这几处补 `if (!r.ok) banner('danger', …)`。
- **revision**：`loadState` 读、`saveState` 写，同一个 key 多标签页会互相覆盖。契约 §5 要求
  「回传必须带地块身份与预期修订」。本阶段最小做法：`saveState` 前比对内存 `revision` 与库中 `revision`，
  不一致就拒绝写并提示刷新（`revision-conflict`），别直接覆盖。

### 2.2 `terrain/terrain-ui.js`：`sendHome()` 带交接编号 + 分区进 payload

**这是现状缺陷，不是我引入的**（§6.2 有完整证据链）。落地前先跑一次探针，别只听我说：

```bash
cd /c/Users/AHS/runye-irrigation-wt-a
node tests/mountain_zone_handoff_probe.cjs
```

探针场景覆盖：现状断链（A）→ 带编号读到完整 plan（B）→ **回传就绪门槛**（R）→
**真实校验器实跑 + 反向用例**（B+）→ 成功消费（C）→ 失败保留 + 重试（D）→
坏载荷（E）→ 草稿原样（F），共 **12 项判定**。实测输出原文（校验器来源显示为主树路径，
说明用的不是镜像而是主树 HEAD `8d4f00e` 的真实文件）：

```
== 地形页写完 ==========================================
  write() 返回值                           mw33jv1t-b4pdxgna9…（非空 ⇒ 已写成功）
  mountainPlan 体积（UTF-8）                1032 字节（完整 plan：14 个顶层字段）
== A 现状：主站 URL 只有 #pipePlanSection ==============
  readRaw() 结果                          null  ← 读不到（缺陷复现）
== B 修法：URL 带 ?ryPlotTransfer=<id> ================
  readRaw()                             1315 字符
  plan 顶层字段                             14 个，与契约 §2 一致
  plan.projectId / plotId               proj-nankun-2026 / st0（身份分开，不冒充）
  plan.status（校准+eligible+全valid）       geometry-valid（允许升档）
== R 就绪门槛（写入前拒绝）=============================
  底图未校准                                 blocked: basemap-not-calibrated，plan.status=draft
  缺项目身份                                 blocked: missing-project-id
  缺园区                                   blocked: missing-site
== B+ 真实校验器 =======================================
  校验器来源                                 C:/Users/AHS/runye-irrigation/core/mountain-plan-contract.js
  最终 plan                               零错误
  校验器的牙                                 projectId 空串 ⇒ invalid-id；LOCAL+eligible ⇒ unknown-crs（复审第 1、3 点正是它拦的）
== C 成功消费 ==========================================
  consume() 结果                          ok（落库成功）
  槽位 runyeMeasuredArea:<id>             已删除
  再读一次                                  null（一次性语义成立）
  URL 上的 ryPlotTransfer                 已被 clearUrlTransferId 抹掉
== D 失败保留 + 重试 ===================================
  主站落库抛错                                runyePersistMeasuredPlot 失败（模拟修订冲突/存储满）
  失败后槽位                                 还在（原数据不丢）
  同一 id 重试消费                            成功（可重试）
  重试成功后槽位                               已删除
== E 无效载荷（缺 sqm）=================================
  consume() 结果                          fail:invalid-payload（消费端按 inline-16:79 主动丢弃）
  槽位                                    已删除（坏数据该丢，与 D 的「失败保留」不同）
== F 地形页草稿 ========================================
  runye_terrain_module_v1               逐字节不变（回传成功/失败都不碰草稿）
== 判定 ===============================================
  [✓] A 现状读不到
  [✓] B 带编号读得到
  [✓] plan 形状与契约 §2 一致
  [✓] projectId 与 plotId 身份分开
  [✓] plan.status 升档条件齐（含校准）
  [✓] 就绪门槛：未校准/缺项目/缺园区被拦
  [✓] 真实校验器对最终 plan 零错误
  [✓] 校验器的牙（反向用例）
  [✓] C 成功消费清干净
  [✓] D 失败保留且可重试
  [✓] E 坏载荷被丢弃
  [✓] F 草稿原样
  PASS  断链存在、修法有效、契约核对与消费语义三查全过
```

改法（**两段连续替换，别漏第 1 段**——`plotId` 要用到 `bestIdx`）：

```js
/* ① 617-621 行 */
    var best = null, bestA = -1, bestIdx = 0;
    state.plots.forEach(function (p, i) {
      var a = D.polygonAreaM2(p.poly);
      if (a > bestA) { bestA = a; best = p; bestIdx = i; }
    });
```

```js
/* ② 646 行 `source: 'terrain'` 起到 catch 结束，整段换掉 */
      source: 'terrain', coordinateSystem: csList[0] || 'unknown',
      terrainProfile: { source: 'rtk_xyz', plots: elevationProfiles() }
    };
    /* 有分区才组 mountainPlan：从没画过区的用户回传字节不变，旧消费方零影响。
       mountainPlan 必须是**完整的 runye-mountain-plan/v0.1**（契约 §2），
       不能把草稿对象直接塞进去 —— 草稿只有 site/zones，缺 frame/basemap/status 等 12 个字段。
       回传写入前过就绪门槛（复审要求）：缺项目身份 / 缺园区 / 底图未校准 /
       plan 没到 geometry-valid ⇒ 不随本次回传（草稿继续保存编辑，banner 出原因）。 */
    var mZones = (state.mountain && Array.isArray(state.mountain.zones)) ? state.mountain.zones : [];
    if (mZones.length) {
      var ready = planReadiness(state.mountain, best.id || ('st' + bestIdx));
      if (!ready.ok) {
        banner('danger', '⚠ 分区未随本次回传：' + ready.blockers.join(' / ')
          + '。分区草稿已保留，可继续编辑；未校准的示意底图不得产出工程分区。');
      } else {
        payload.mountainPlan = ready.plan;
      }
    }
    try {
      var transferStore = window.RyMeasuredAreaBridgeStore;
      var transferId = (transferStore && typeof transferStore.write === 'function') ? transferStore.write(payload) : null;
      /* write() 返回的交接编号必须带回去：消费端 readRaw() 无参时按 URL 上的
         ryPlotTransfer 取值，取不到就 return null（measured-area-bridge-store.js:28-31,65-69）。
         现状丢掉返回值、只跳 #hash ⇒ 主站读不到这一次交接。 */
      if (!transferId) throw new Error('地块回传交接数据写入失败（本机存储已满或服务未加载）');
      banner('ok', '✓ 已回传主页（' + fmtArea(total) + '）。正在跳转 index.html#pipePlanSection …');
      setTimeout(function () {
        /* 同页（地形页嵌在主页里）：直接调接收端并传编号 —— 与 online-map.js:3085 同一种调法。
           只改 hash 不传编号，接收端照样读不到。 */
        if (document.getElementById('pipePlanSection')) {
          if (typeof window.runyeApplyMapPayload === 'function' && window.runyeApplyMapPayload(transferId)) return;
          banner('danger', '✕ 回传数据已写入，但主站接收端未能消费（交接编号 ' + esc(transferId) + '）。刷新页面可重试。');
          return;
        }
        window.location.href = '../index.html?ryPlotTransfer=' + encodeURIComponent(transferId) + '#pipePlanSection';
      }, 900);
    } catch (e) {
      banner('danger', '✕ 回传失败：' + esc(e.message));
    }
```

配套的组装函数（放 `terrain-ui.js` 顶部工具区，约 40 行；探针里有一份逐字镜像做形状核对）：

```js
function mountainPlanFromDraft(draft, plotId) {
  var zones = (draft && Array.isArray(draft.zones)) ? draft.zones : [];
  /* frame/basemap 来自 A 包（集成后写进草稿）；A 没接时给「无底图」兜底 ——
     这也决定了 plan.status 只能是 draft（示意底图不得产出工程方案）。 */
  var frame = (draft && draft.frame) || {
    id: 'terrain-local', units: 'm', sourceCrs: 'LOCAL_TEST_METERS',
    localToSource: [1, 0, 0, 1, 0, 0], engineeringEligible: false
  };
  var basemap = (draft && draft.basemap) || {
    kind: 'none', sourceId: null, crs: null,
    calibration: { status: 'not-calibrated', rmsMeters: null, maxMeters: null }
  };
  /* 底图校准必须「声明 calibrated 且给出有限 rms」才算数 —— 只有声明没有证据不算。 */
  var calibrated = !!(basemap.calibration && basemap.calibration.status === 'calibrated'
    && typeof basemap.calibration.rmsMeters === 'number' && isFinite(basemap.calibration.rmsMeters));
  var allValid = zones.length > 0 && zones.every(function (z) { return z.status === 'geometry-valid'; });
  return {
    schema: 'runye-mountain-plan', version: '0.1',
    /* 项目身份来自草稿的独立字段，**不是** plotId —— 两者语义不同，接收端不得互相冒充。
       草稿还没生成项目身份时给空串，让校验器报 invalid-id（组装函数不撒谎）。 */
    projectId: (draft && typeof draft.projectId === 'string') ? draft.projectId : '',
    plotId: plotId, revision: (draft && draft.revision) || 0,
    /* 契约 §1.4 不跳级：全区分区 geometry-valid + frame 声明工程可用 + 底图已校准（有证据）
       三者齐才允许 geometry-valid；未校准/缺证据一律 draft，且会被 planReadiness 拦在回传前。 */
    status: (allValid && frame.engineeringEligible === true && calibrated) ? 'geometry-valid' : 'draft',
    frame: frame, basemap: basemap,
    site: (draft && draft.site) || null, zones: zones,
    devices: [], network: { nodes: [], segments: [], zoneInlets: [] },
    operation: { groups: [], agronomy: null, designLimits: null },
    drawing: { annotations: [], visibleLayers: [] }
  };
}

/* 回传就绪门槛（sendHome 写入前调用，见替换块②）：缺项目身份/园区、底图未校准或校准无效、
   plan 没到 geometry-valid ⇒ 拒绝随本次回传，banner 出原因；草稿本身继续保存编辑。 */
function planReadiness(draft, plotId) {
  var plan = mountainPlanFromDraft(draft, plotId);
  var blockers = [];
  if (!plan.projectId) blockers.push('missing-project-id');
  if (!plan.site || !plan.site.boundary || !Array.isArray(plan.site.boundary.outer)
    || plan.site.boundary.outer.length < 3) blockers.push('missing-site');
  var cal = plan.basemap && plan.basemap.calibration;
  if (!cal || cal.status !== 'calibrated' || typeof cal.rmsMeters !== 'number' || !isFinite(cal.rmsMeters)) {
    blockers.push('basemap-not-calibrated');
  }
  if (plan.status !== 'geometry-valid') blockers.push('plan-not-geometry-valid');
  return { plan: plan, ok: blockers.length === 0, blockers: blockers };
}
```

**字段映射（草稿 → plan）**，一个不多一个不少（探针按契约 §2 的 14 个顶层字段核对）：

| plan 字段 | 来源 | 说明 |
|---|---|---|
| `schema` / `version` | 恒 `'runye-mountain-plan'` / `'0.1'` | 契约 §2 的交换格式名，**不是** `runye-mountain-zone` |
| `projectId` | `state.mountain.projectId`，缺失给 `''` | **独立的项目身份，≠`plotId`**；生成一次永不改（见 §2.1）；`''` 会被真实校验器拒（`invalid-id`），就绪门槛在回传前先拦 |
| `plotId` | `best.id \|\| 'st'+bestIdx` | 分区归属的地块身份，防漂移靠它 |
| `revision` | `state.mountain.revision` | 每次几何变更 +1（§5 撤销那节） |
| `status` | `draft` \| `geometry-valid` | 全部区 `geometry-valid` **且** `frame.engineeringEligible===true` **且底图已校准（calibrated + 有限 rms）** 三者齐才升档；**地形阶段永远到不了 `network-valid`/`hydraulics-verified`** |
| `frame` | `state.mountain.frame`，无则 `LOCAL_TEST_METERS` 兜底（eligible=false） | A 接入后写入；`localToSource=[a,b,c,d,tx,ty]` 顺序见契约 §2.1；**`LOCAL_TEST_METERS` 不得声明 eligible**（契约明令，校验器报 `unknown-crs`） |
| `basemap` | `state.mountain.basemap`，无则 `kind:'none'` + `not-calibrated` | `not-calibrated` ⇒ status 钉死 draft **且回传被 `planReadiness` 拦下** |
| `site` | `state.mountain.site` | 园区有效面 |
| `zones` | `state.mountain.zones` | 7 字段不变；**面积由主站读入后重算核验**（契约 §2.2「不得直接相信保存的缓存」） |
| `devices` / `network` / `operation` / `drawing` | 空骨架 | C/D 的工作区，本阶段必须存在但为空，消费方才知道往哪挂 |

五点说明：

- **被就绪门槛拦下 ≠ 报错**：未校准草稿**允许继续保存和编辑**（契约 §5「未知 CRS 的草稿与
  工程模式分离」），只是**不伪装成完整有效方案回传**——`payload.mountainPlan` 不带、
  banner 告诉用户缺什么（`missing-project-id` / `missing-site` / `basemap-not-calibrated` /
  `plan-not-geometry-valid`）。用户校准底图或补齐身份后再点一次「回传」即可。
- **为什么编号只能靠 URL 带**：`write()` 把数据存到 `runyeMeasuredArea:<id>`（一次性、按标签页），
  返回的 `id` 就是唯一钥匙；`readRaw()` 无参时等价于 `readRaw(currentTransferId())`，
  而 `currentTransferId()` 只读 URL。没有别的传递通道（localStorage 里那串 key 无法反查）。
- **成功后会自动收尾**：主站 `inline-16.js:252` 会 `transferStore.remove(transferId)`，
  它同时删槽位并把 URL 上的 `ryPlotTransfer` 抹掉（`clearUrlTransferId`），所以地址栏不会一直挂着编号。
- **`isXY:true` 同样适用于分区**：地形页坐标是平面米（画布 y 向下），主站读到分区后不得再走
  经纬度投影、也不得做 v217 垂直镜像，否则 8 个区整体上下翻。
- **消费语义三查**（探针场景 C/D/E，可复现）：
  1. **成功消费**：读 → 解析 → 落库 → `remove(id)` ⇒ 槽位消失、URL 参数被清、再读为 `null`（一次性）；
  2. **失败保留**：落库中途抛错（修订冲突/存储满）而**没走到 remove** ⇒ 槽位还在 ⇒ 同一 id 重试消费成功
     —— 这就是「失败保存原数据不丢」在桥接层的形状；地形页自己的草稿（`runye_terrain_module_v1`）
     全程不被回传流程触碰，失败后用户改完直接再点一次「回传」；
  3. **坏载荷丢弃**：缺 `sqm` 的载荷，消费端按 `inline-16.js:79` 主动 `remove` —— 那是「坏数据该丢」，
     别和「失败保留」混为一谈；所以 sendHome 写入前**必须保证 payload 完整**（写一半崩了宁可整个不写）。

**落地后请顺手加这把锁**（否则下次重构又会把编号丢掉，而且只有真机点「回传」才发现）：

```js
/* tests/terrain_handoff_id.test.cjs */
test('sendHome 必须把交接编号带回地址（丢了主站就读不到这次交接）', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'terrain', 'terrain-ui.js'), 'utf8');
  assert.match(src, /var transferId = .*\.write\(payload\)/, 'write() 的返回值必须接住');
  assert.match(src, /ryPlotTransfer=' \+ encodeURIComponent\(transferId\)/, '跨页跳转必须带编号');
  assert.match(src, /runyeApplyMapPayload\(transferId\)/, '同页必须把编号传给接收端');
});
```

### 2.3 `terrain/index.html` + `sw.js`：装配（放在 terrain-core 之前）

```html
<script src="mountain-basemap.js?v=1-mountain-a"></script>
<script src="mountain-zone-geometry.js?v=1-mountain-b"></script>
```

放 `terrain-core.js`（266 行）之前——`terrain-ui.js` 的 `init()` 在 DOMContentLoaded 里就会读
`state.mountain` 并画已经存在的区，晚于它加载会出现「第一次刷新有区、第二次没有」这类时序问题。

**⚠️ 这不是「子页改动可以随便发」**：`sw.js` 的 CORE 名单（`sw.js:1499-1502`）里有
`terrain/index.html`、`terrain/terrain-core.js`、`terrain/terrain-ui.js`、`terrain/terrain.css` 四项。
所以本次接入**改了三个 CORE 文件**，按项目发布纪律必须：

1. **抬主 `VERSION`**（三处同抬：`sw.js` 的 `VERSION` 去 `v` = `index.html` 的 `style-01.css?v=` 逐字相等）；
2. **把两个新模块登记进 CORE**（`"terrain/mountain-basemap.js"`、`"terrain/mountain-zone-geometry.js"`），
   否则 PWA 离线态取不到（在线仍可用，SW 是 network-first，问题只会在断网时冒出来）；
3. `terrain/index.html` 里的 `?v=` 改成新版本串（它不在主 `index.html` 的 12 处 `?v=` 里，要单独改）；
4. 跑 `scripts/check.cjs` + `check_publish_refs.cjs`，确认 CORE 新增项与引用一致。

---

## 3. 数据样例

`state.mountain`（`terrain-core.js` 里存的**草稿**，不是完整方案）：

```json
{
  "draftOf": "runye-mountain-plan/v0.1",
  "projectId": "proj-nankun-2026",
  "revision": 7,
  "site": {
    "boundary": { "outer": [[0,0],[300,0],[300,200],[0,200]], "holes": [] },
    "features": []
  },
  "zones": [
    { "id": "z-01", "name": "西坡一", "polygon": { "outer": [[0,0],[141.6,0],[140.4,99.6],[0,105.3]], "holes": [] },
      "targetAreaM2": 9961, "locked": false, "valveId": null, "status": "geometry-valid" }
  ],
  "frame": {
    "id": "frame-epsg4525-nankun", "units": "m", "sourceCrs": "EPSG:4525",
    "localToSource": [0.9996119230641769, 0.00862653550476982,
                      -0.00862653550476982, 0.9996119230641769,
                      37499200.0365, 2026400.0559999992],
    "engineeringEligible": true
  },
  "basemap": {
    "kind": "calibrated-image", "sourceId": "asset-ortho-2026-11", "crs": "EPSG:4525",
    "calibration": { "status": "calibrated", "method": "similarity",
                     "controlPoints": 4, "rmsMeters": 0.18, "maxMeters": 0.4 }
  }
}
```

- `draftOf` 只声明「这份草稿喂给 `runye-mountain-plan/v0.1`」，**它本身不是 plan**；
  完整的 14 字段方案由 `mountainPlanFromDraft()` 在 sendHome 时组装（见 §2.2）。
- `projectId` 是独立的项目身份（≠`plotId`），初始化草稿时生成一次、永不改（见 §2.1）。
- `frame`/`basemap` 样例取 A 包测量样本同款（`terrain/mountain-basemap-sample-survey.json`）：
  EPSG:4525 工程帧 + 已校准底图。**`LOCAL_TEST_METERS` 不得声明 `engineeringEligible:true`**
  ——契约明令禁止该组合，真实校验器报 `unknown-crs`（探针反向用例验过这颗牙）；
  A 未接入时两字段为 `null`，组装函数兜底为「无底图」，plan.status 钉死 `draft`。
- 区字段集**必须**严格是 `{id,name,polygon,targetAreaM2,locked,valveId,status}`（契约 §2.2）。
  `mountain_zone_g3_sample` 测试会卡这一条：多一个字段就红。

组装出来的完整 plan（sendHome 回传的就是这个形状，探针按契约 §2 核对 14 个顶层字段）：

```json
{
  "schema": "runye-mountain-plan", "version": "0.1",
  "projectId": "proj-nankun-2026", "plotId": "st0", "revision": 7, "status": "geometry-valid",
  "frame": { "id": "frame-epsg4525-nankun", "units": "m", "sourceCrs": "EPSG:4525",
             "localToSource": [0.9996119230641769, 0.00862653550476982,
                               -0.00862653550476982, 0.9996119230641769,
                               37499200.0365, 2026400.0559999992],
             "engineeringEligible": true },
  "basemap": { "kind": "calibrated-image", "sourceId": "asset-ortho-2026-11", "crs": "EPSG:4525",
               "calibration": { "status": "calibrated", "method": "similarity",
                                "controlPoints": 4, "rmsMeters": 0.18, "maxMeters": 0.4 } },
  "site": { "boundary": { "outer": [[0,0],[300,0],[300,200],[0,200]], "holes": [] }, "features": [] },
  "zones": [ "…同草稿里的区，7 字段不变…" ],
  "devices": [],
  "network": { "nodes": [], "segments": [], "zoneInlets": [] },
  "operation": { "groups": [], "agronomy": null, "designLimits": null },
  "drawing": { "annotations": [], "visibleLayers": [] }
}
```

这个形状就是探针实测「主树真实校验器零错误」的那份 plan（`projectId:'proj-nankun-2026'` 与
`plotId:'st0'` 身份分开，不冒充）。

现成样本：**`terrain/mountain-zone-sample-g3.json`** —— 300×200 园区、8 个不规则区、
合计 60000 m²（90.00 亩）、零重叠、4 对可合并相邻。由 B 的真实 `splitCommit` 递归切出（不是手算坐标），
`tests/mountain_zone_g3_sample.test.cjs` 用同一配方重跑并 `deepEqual` 比对，样本与算法不会各走一边。

用法：阶段 2 浏览器验收时先「导入样本」，从「拖动/切割/刷新」开始验，不要从零手画 8 个区——
画歪一次就分不清是集成坏了还是手抖了。

---

## 4. 交互 → 函数调用表

| 用户动作 | 调用 | 成功写什么 | 失败呈现（`code / reason`） |
|---|---|---|---|
| 手画一个闭合区 | `validateZone(zone, {site, others, lockedOriginal})` | 入 `zones[]`，`status:'geometry-valid'` | `invalid-ring` / `outside-site`(vertex-outside/edge-crosses-boundary/covers-hole) / `zone-overlap` |
| 拉一条折线切 | `splitPreview(poly, line)` 拖动中实时、`splitCommit(poly, line)` 松手时 | 用返回的两块替换原区（**新 id**） | `split-not-two-faces`(cut-does-not-divide / cut-produces-more-than-two) / `split-produces-sliver` / `area-not-conserved` |
| 拖顶点靠近邻区 | 松手后 `snapSharedEdges(zones, {toleranceM:0.05})` | 用返回的 `zones` 整体替换 | 不阻断；看 `warnings`：`snap-skipped` / `snap-anchor-conflict` |
| 合并两个区 | `mergeZones(a, b, {newId})` | 用 `res.zone` 替换两个，`areaM2` 从 `res.areaM2` 取 | `merge-no-shared-edge`(shared-edge-not-snapped → 先吸附) / `merge-not-simple` / `zone-locked` |
| 删除一个区 | 从数组移除后 `checkAfterDelete(zones, site)` | 面板显示「未分配 X m²」 | `zone-overlap`(assigned-exceeds-site) |
| 锁定/解锁 | 只改 `locked` 字段，几何不动 | `locked:true` 后**所有改几何的调用都必须传 `lockedOriginal`** | `zone-locked`(locked-geometry-changed) |
| 改区名 | 只改 `name` | — | 不涉及几何 |
| 撤销/重做 | 见 §5 | — | — |

三条必须守住的规则：

1. **`splitPreview` 的 `pieces` 在 `ok:false` 时也会返回**，用于把「切成了几块、差多少面积」显示给用户；
   **不得写库**。
2. 切割产物没有 id/name，集成方自己造（建议 `z-<递增序号>`，同一次会话内不复用已删 id）。
3. `validateZone` 的 `others` 传**全部已提交区**即可，内部按 `id` 自动跳过自己。

---

## 5. 撤销/重做：必须存快照，不能从返回值反推

B 的所有函数**不改入参**（有测试锁），但返回值也**不是可逆命令**——
`splitCommit` 给的是两个新面，**原面已经不在返回值里了**，靠它反推不回去（面积能凑、顶点顺序和 id 回不来）。

最小可靠做法（一次操作一条快照，压栈上限 30 条就足够验收）：

```js
var undoStack = [], redoStack = [];
function commit(label, nextZones) {                   /* 所有改几何的调用都从这里过 */
  undoStack.push({ label: label, zones: deepClone(state.mountain.zones) });
  if (undoStack.length > 30) undoStack.shift();
  state.mountain.zones = nextZones;
  state.mountain.revision++;                          /* 契约：设计变更必须抬 revision */
  redoStack.length = 0;
  D.saveState(state);
}
```

`deepClone` 用 `JSON.parse(JSON.stringify(…))` 就够（纯数据，无函数无 Date）。
**不要**只存 `moved`/`pieces` 之类的增量——撤销要求「几何与名称一致」，
名称、锁定态、`valveId` 都得一起回来。

---

## 6. 已核实的三个地雷（都带证据行号）

### 6.1 白名单：新增字段不会自动持久化

`terrain/terrain-core.js:1074-1110` —— `loadState` 只挑 5 个键、`saveState` 只写 5 个键。
`STORAGE_KEY = 'runye_terrain_module_v1'`（41 行）。
**症状**：画完刷新全没，且没有任何报错。这也是契约 §5 第 1 行点名要求处理的事。

### 6.2 跨页回传漏了交接编号 —— 现状读不到

三条链路对上了才看得到问题：

1. `core/measured-area-bridge-store.js:50-64` `write(payload)` 把数据存到 `runyeMeasuredArea:<随机 id>`，
   **返回 id**；
2. `core/measured-area-bridge-store.js:28-31,65-69` `readRaw(id)` → `transferKey(id || currentTransferId())`
   → 两者都没有就返回 `null`；`currentTransferId()` 只认 URL 上的 `ryPlotTransfer`；
3. `terrain/terrain-ui.js:650-653` `sendHome()` 调 `write(payload)` 但**丢弃返回值**，
   然后只跳到 `../index.html#pipePlanSection`（不带 query）。

⇒ 主站启动时 `inline-16.js:290` 无参调 `applyMapMeasuredArea()` → `readRaw()` → `null` → `return false`。
**地形页现在的「回传主页」写进去了但没人能读到**（同页路径 `online-map.js:3085` 是显式传 id 的，所以地图那条链是好的）。

两条可复现证据（都不需要开浏览器）：

1. `node tests/mountain_zone_handoff_probe.cjs` —— 用真实 store 代码 + 真实校验器跑 **12 项判定**：
   A 现状断链 / B 带编号读到完整 plan（含 projectId/plotId 身份分开）/
   R 就绪门槛三向拦截 / B+ 主树校验器实跑（最终 plan 零错误 + 反向用例）/ C 成功消费清干净 /
   D 失败保留且可重试 / E 坏载荷被丢弃 / F 草稿逐字节不变（输出原文见 §2.2）；
2. 同页分支同样断：`terrain-ui.js:653` 在 `#pipePlanSection` 存在时只改 `window.location.hash`，
   既不传编号也不调 `runyeApplyMapPayload(id)` ⇒ 嵌入态也读不到（§2.2 的替换块一并修了）。

修法见 §2.2。这一条不修，阶段 2 的「回传后分区仍是可编辑对象」无法验收。

### 6.3 坐标基准混用会被拦，这是好事，别绕

`terrain/terrain-ui.js:626-630` 现状：`_cs` 不一致直接 `banner('danger')` 拒绝回传。
分区接入后这条**要保留**，并加一条：分区坐标必须与所选地块同基准——
A 的 `frame.engineeringEligible=false`（示意底图/未校准）时，**允许画区、允许存草稿，
但不得回传成工程分区**（契约 §5「未知 CRS 的草稿与工程模式分离」）。

---

## 7. 阶段 2 浏览器验收步骤（建议照这个顺序跑，每步留截图）

1. 打开地形页 → 导入底图（A 的点位校准）→ 显示 `rmsMeters` 与来源；
2. 「导入样本」8 区 → 8 个区都在、名称/亩数互不串（合计 90.00 亩）；
3. 拖一个顶点 → 该区亩数实时变，其余 7 区不变；松手后与邻区**不留缝**（吸附生效）；
4. 拉一条折线切一个区 → 得到两块，合计面积等于原区；切出 0.005 m² 碎条时**明确拒绝**；
5. 合并同坡上下两块 → 面积 = 两者之和，形状一条边到底；
6. 锁定一个区 → 再拖它，提示「锁定区不可修改」；删除另一个区 → 面板显示「未分配 X m²」；
7. **刷新页面** → 8 个区、名称、亩数、锁定态全在（这一步现在会失败，先修 §2.2/2.1）；
8. 切工程模式 → 回传主页 → 主站分区仍是可编辑对象、地块身份与坐标不漂移；
9. 打开一个**旧工程** → 能正常打开，不因新几何规则被拒（A 的 `geometry-outside-site-downgraded` 路径已验）。

第 3、4、7、8 步是这次接入的真正风险点，其余是回归。

---

## 8. 我这边仍未做 / 回退

| 项 | 状态 |
|---|---|
| 页面交互（画、拖、撤销按钮） | **不做**，属集成方；本文件只给接线说明 |
| 适配器（主站分区模型 ↔ B 契约） | **不做**，契约 §5 明确由集成方承担 |
| 写共享文件 | **不做**，只提最小补丁建议 |
| `remainderPolygons()`（未分配区高亮） | 未实现，复审确认不阻塞；需要时补，约半天 |
| 带洞分区合并 | 明确拒绝（`merge-with-holes-unsupported`） |
| 切线上万点 | 未优化，接入侧抽稀到 2000 点内（实测 2001 点 0.36 s） |
| 子面并集严格等价 | 只有初步门槛（面积守恒 + 无重叠 + 顶点包含），见 api.md §4.1 |

### 探针没有覆盖、只能靠浏览器验的行为

| 行为 | 为什么探针覆盖不了 | 建议验收动作 |
|---|---|---|
| 真实 DOM 跳转后 hash/query 的最终形态 | 探针用假 `location`，`history.replaceState` 只捕获参数 | 第 8 步：回传后看地址栏编号是否已被抹掉 |
| `runyeApplyMapPayload` 全流程（`resolvePlotRef` → `runyePersistMeasuredPlot` → 地块库写入 → revision 冲突分支） | 主站消费链 400+ 行，含地块库 CAS，超出桥接层 | 第 8 步：故意开两个标签页改同一地块制造 `revision-conflict`，确认原数据不丢 |
| `mountainPlan` 被主站 `RyMountainPlanContract.validate` 核验 | 校验器在主树 `core/mountain-plan-contract.js`，本分支没有该文件——但**探针已装载主树文件实跑**：最终 plan 零错误、反向用例（空 projectId ⇒ `invalid-id`；LOCAL+eligible ⇒ `unknown-crs`）全命中（§2.2 输出原文）。浏览器接入后建议首跑再核对一次 | 第 8 步：主站消费链上如仍走 validate，确认日志无 `invalid-id`/`unknown-crs` |
| saveState 写满（QuotaExceeded）时分区半截写入 | 探针的 localStorage 是内存 Map，不会满 | 用 200 个大地块把配额挤满再画区，确认 `ok:false` 有 banner |
| 多标签页并发编辑同一 `runye_terrain_module_v1` | 探针单线程 | 开两个标签页各画几笔，确认 revision 冲突提示（§2.1 提醒第 2 条） |
| `mountainPlan` 里 8 区在主站画布上的显示口径（`isXY` 不二次镜像） | 纯视觉，探针没有画面 | 第 8 步：对照地形页截图逐区比对位置与亩数 |

**回退**：删掉 `terrain/mountain-*` 两处 `<script>`、`sw.js` CORE 里对应两行、并把 `VERSION` 抬回，
即恢复原状。工作包 B 自身**没有改动任何既有文件**（`git diff 8ab9751..3b39cfc --stat` 只有
`terrain/mountain-zone-geometry*` 与它自己的测试）。
`state.mountain` 留在 localStorage 里不影响旧逻辑（旧代码不读这个键）。
