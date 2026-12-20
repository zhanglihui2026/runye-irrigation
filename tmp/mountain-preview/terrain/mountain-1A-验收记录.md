# 工作包 A · 阶段 1A 验收记录

日期：2026-11-05；分支 `codex/mountain-execution`；模块 `terrain/mountain-basemap.js` `VERSION='a1.1'`。

## 1. 裁决

**阶段 1A：代码验收通过；浏览器三点对齐待阶段 2 现场验收。**

用户 2026-11-05 裁决原文要点：允许进入工作包 B，但阶段 1A 只能标记为
「代码验收通过、浏览器对齐待阶段 2 验收」；阶段 2 接入前应落实两条兼容检查
（旧工程打开不因新几何规则被拒；主站不存在对已删除警告码的依赖）。

## 2. 通过了什么（可复核证据）

| 复审项 | 落点 | 证据 |
|---|---|---|
| 1 号 工程可用性门禁 | `resolveResidualEvidence()`、`verifyFrame()` | 无证据 ⇒ `engineering-without-evidence` 硬拒；三类证据各自可通过；`mountain_basemap_engineering_gate` 10/10 |
| 2 号 凹形边界穿越 | `geometryBoundaryScan()`（顶点 + 边采样 + 真穿越） | 跨凹口折线 `vertex-outside:0` 仍被抓；穿洞标 `boundary:'hole'`；贴边 5 种合法；`mountain_basemap_site_edges` 10/10 |
| 3 号 轴序 | `authorityAxisOrder`/`contractAxisOrder` + 换算五函数 | 照抄两列 ⇒ `det≈-1` 被 `orientation-flip` 拦；`mountain_basemap_axis_order` 21/21 |

测试：`node --test tests/mountain_basemap_*.test.cjs tests/mountain_compat_stage2.test.cjs` → **114 / 114 通过**。

## 3. 阶段 2 接入前的两条兼容检查

### 检查 1 · 旧工程打开不因新几何规则被拒

复审 2 号把「要素部分越界」由警告改成了硬拒 `geometry-outside-site`。旧工程里贴着凹口画的折线，
在新规则下会被判越界 —— 改严不该导致连打开都做不到。

做法（`normalizeSource` / `validateSite` / `importState` 三层，选项 `onInvalidGeometry:'downgrade'`）：

- 只放宽**本次新增**的判据：`geometry-outside-site` → 警告 `geometry-outside-site-downgraded`，
  同一条 detail（`byReason`/`crossings`/`samples`）原样带过去，界面照旧能把越界段画红。
- 几何**原样保留**：不裁剪、不重写、不吸附；保存后可逐位还原。
- 但 `frame.engineeringEligible` 强制 `false`，并出 `engineering-disabled-legacy-geometry`
  （带被降级要素 ID 列表）——**能打开、能看、能改，不能出工程数字**。
- 旧规则本来就有的 `outside-site`、`invalid-ring` **不放宽**（不是万能免死牌）。
- `metrics.site.legacyDowngradedFeatureIds` / `legacyGeometryTolerant` 标明本次降级情况。

复现（U 形园区 7200 m²，折线 `[[10,90],[90,90]]` 横穿凹口）：

```
严格模式          → ok:false  ["geometry-outside-site"]
onInvalidGeometry:'downgrade'
                  → ok:true   errors:[]  warnings:["geometry-outside-site-downgraded",
                                                      "engineering-disabled-legacy-geometry"]
                    site.features[0].geometry.vertices = [[10,90],[90,90]]   （原样）
                    frame.engineeringEligible = false
                    metrics.site.legacyDowngradedFeatureIds = ["creek-legacy"]
```

测试：`mountain_compat_stage2` 检查 1①~⑦（含「完全在园外/自交面在载入模式下仍拒」、
「干净数据不多说一句话」、「`importState` 透传」）。

### 检查 2 · 主站不存在对已删警告码的依赖

本次删除 `frame-without-residual-evidence`（改硬拒）、`feature-partially-outside`（改硬拒）。
若集成侧已有中文文案映射，会静默漏翻。

做法：把「仓库源码零引用」写成断言（扫 `.js/.cjs/.mjs/.html/.css/.json`，跳过
`node_modules/.git` 与本模块文档），并加一条**反向自检**（断言新码确实存在），
防止因为拼错或空扫描而永远绿。

结果：全仓库零命中（当前主站尚未接入 A，属预期；该断言用于集成后回归）。
测试：`mountain_compat_stage2` 检查 2 与「检查 2 反向」。

## 4. 没有通过什么（不得据此收敛）

**浏览器三点对齐未做。** 「在真实底图上找 ≥3 个可识别位置并肉眼对齐」需要 UI，属阶段 2 现场验收。
现有证据只到数学层：`toDisplayLatLng` 与 `runye-geo.js` 逐位相同（漂移锁）。
**单元测试全绿 ≠ 三点对齐验收通过。**

## 5. 待集成方同步的一件事

验收台账 `project-planning/山地灌溉图复刻_多Agent分工与阶段验收_2026-11-04.md`
在主树工作区是**未跟踪文件**（不在任何 commit 里），本分支没有它，故未改动。
建议在主 agent 侧给 §四 加一行：

> **阶段 1A 状态（2026-11-05）**：代码验收通过（`2fceca1` + 兼容检查）；浏览器三点对齐待阶段 2 现场验收。

## 6. 回退方式

- 载入模式是**显式选项**，不传即保持严格行为；集成出问题可先撤掉该选项，退回「旧工程拒载但数据不被改」。
- A 模块无 DOM / 无存储 / 无网络；整包回退只需在 `index.html` 摘掉 `mountain-basemap.js` 引用。
