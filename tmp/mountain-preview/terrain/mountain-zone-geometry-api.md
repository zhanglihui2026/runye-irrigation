# 工作包 B · 不规则小区几何核心（接口说明）

状态：**阶段 1B 代码验收通过（复审 2026-11-05），等待阶段 2 接入**。分支 `codex/mountain-execution`，模块 `VERSION='b0.2'`。
阶段 2 的接线说明另见 [`mountain-zone-integration-notes.md`](mountain-zone-integration-notes.md)（含最小补丁建议与验收步骤）。
依据：[分工与阶段验收](../project-planning/山地灌溉图复刻_多Agent分工与阶段验收_2026-11-04.md) §五、
[阶段 0 数据契约 v0.1](../project-planning/山地灌溉图_阶段0数据契约_v0.1_2026-11-04.md) §2.2/§3/§4。

> `b0.2` 相对 `b0.1` 的改动只有复审点名的那几处：锁定区吸附语义（§3.3）、
> 切线沿边 T 形擦过与极密折线两条边界用例（§4，**其中一条是真缺陷，已修**）、
> 并集证据强度的如实降级（§4.1）。接口形状未变，集成方无感。
>
> 阶段 2 接入准备**没有改动模块本体**（仍是 `b0.2`），只加了八区样本、样本漂移锁与接入说明三件东西。

**本文件不含任何共享页面改动。** 交互页与主站模型由集成负责人接入。

---

## 1. 交付文件

| 文件 | 作用 | 归属 |
|---|---|---|
| `terrain/mountain-zone-geometry.js` | B 的唯一实现：环/面校验、面积、折线切割（平面图）、分区校验、相邻边吸附、合并、删除后校验 | 独占交付区 |
| `tests/mountain_zone_split.test.cjs` | 切割：G1/G2 黄金样本、凹面/带洞/折线/穿洞/多块/碎片/自交/不改输入 | 专用测试 |
| `tests/mountain_zone_api.test.cjs` | 分区校验、吸附、合并、删除后校验、**连续 30 区** | 专用测试 |
| `tests/mountain_zone_edge_cases.test.cjs` | 细颈、多洞、相切/重边、临界吸附、失败不丢面、并集初步门槛、门槛相对项 | 专用测试 |
| `tests/mountain_zone_cut_edges.test.cjs` | 切线沿边 T 形擦过（该切/不该切各三例）、顶点间距 < `eps` 的极密折线与极密锯齿 | 专用测试（复审后补） |
| `tests/mountain_zone_g3_sample.test.cjs` | 八区样本与切割算法同步、口径（8 区/60000 m²/零重叠）、不规则性、字段集、4 对可合并相邻 | 阶段 2 接入准备 |
| `terrain/mountain-zone-sample-g3.json` | 300×200 园区 8 个不规则区，可导入浏览器做验收 | 阶段 2 接入准备 |
| `terrain/mountain-zone-integration-notes.md` | 接线说明 + 三处最小补丁建议 + 验收步骤（给集成负责人） | 阶段 2 接入准备 |

模块：**无 DOM / 无 localStorage / 无网络 / 无第三方依赖**。浏览器挂 `window.RyMountainZoneGeometry`，Node 直接 `require`。
与 A 包（`terrain/mountain-basemap.js`）**没有代码依赖**，两者的园区越界口径是对齐的（顶点 + 边采样 + 真穿越），
但不互相 require —— 集成时先加载 A 再加载 B 即可，顺序不影响结果。

---

## 2. 数据形状（B 的输入输出）

```js
// 分区（契约 §2.2）
{ id: 'z-01', name: '东坡', polygon: { outer: [[x,y],…], holes: [[[x,y],…]] },
  targetAreaM2: 666.7, locked: false, valveId: null, status: 'draft' }
```

- 环首尾**不重复存点**（重复点会被无声去掉，不算错）。
- 外环 CCW、洞 CW 由 `normalizePolygon` 规范化；输出恒为该方向。
- 面积一律**未舍入 m²**；`areaMu = m² / 666.67` 只用于显示，不参与任何守恒判断。
- 所有函数**不修改入参**（有测试锁）。

---

## 3. 公共 API

所有几何函数返回 `{ok, …, errors:[{code,at,detail}], warnings:[…]}`；`ok:false` 时 `detail` 一定带
机器可判断的 `reason`，UI 负责翻译，不要只看 `code`。

### 3.1 切割（本包核心）

```js
RyMountainZoneGeometry.splitPreview(polygon, polyline, { areaToleranceM2 })
RyMountainZoneGeometry.splitCommit (polygon, polyline, { areaToleranceM2 })
```

| 参数 | 说明 |
|---|---|
| `polygon` | `{outer, holes}` 或纯外环数组 |
| `polyline` | `[[x,y],…]`，首末点**不必**落在边界上（落在面外的部分自动丢弃） |

返回：

```js
{ ok: true,
  pieces: [ { outer: [...], holes: [[...]], areaM2: 4000 }, { …, areaM2: 2400 } ],   // 按面积降序
  metrics: { areaBeforeM2, areaAfterM2, areaDeltaM2, toleranceM2, pieceCount,
             piecesAreaM2, overlapAreaM2, cutSegments, nodes, edges, faces },
  errors: [], warnings: [] }
```

`splitPreview` 与 `splitCommit` 是**同一套计算**（提交是严格版：额外把 warnings 当阻断项）。
`ok:false` 时 `pieces`/`metrics` **仍然返回**，用于把「切成了几块、差多少面积」显示给用户；
但调用方不得把它们写库。

守恒门槛：`max(0.01 m², 原面积 × 1e-6)`，可用 `areaToleranceM2` 覆盖（契约 §2.2 的初值）。

### 3.2 分区校验

```js
RyMountainZoneGeometry.validateZone(zone, { site, others, lockedOriginal, toleranceM })
```

| 选项 | 说明 |
|---|---|
| `site` | `{boundary:{outer,holes}, features:[…]}` —— 园区有效面 |
| `others` | 已提交的其它分区（重叠检查；同 `id` 自动跳过） |
| `lockedOriginal` | 该区锁定时保存的几何；传了就检查「锁定的区不许改」 |

返回 `{ok, zone, areaM2, metrics, errors, warnings}`。`metrics` 含
`areaM2 / areaMu / targetAreaM2 / targetDeltaM2 / targetDeltaRatio / holes / extentM`。

三条硬规则：
1. **不越出园区有效面**：顶点、边采样、边与环真穿越、**以及「整个盖住园区的洞」**四路都要过。
2. **不与其他已提交区内部重叠**：包含关系也算重叠；共边不算。
3. **锁定区不许改几何**：几何变了报 `zone-locked`。
4. 目标面积只是提示：偏差 >5% 给 `target-area-off` 警告，**绝不移动边界**（测试锁了几何逐点不变）。

### 3.3 相邻边吸附 / 归一

```js
RyMountainZoneGeometry.snapSharedEdges(zones, { toleranceM = 0.05 })
```

把**不同分区之间**距离 ≤ 容差的顶点聚成一类，归一到同一坐标；同区内顶点不吸（那是自己的形状）。
返回 `{ok, zones, moved:[{zoneId, from, to, distanceM}], errors, warnings}`。

- 返回的 `zones` 保留原对象所有字段（name/targetAreaM2/locked/valveId/status），只替换 `polygon` —— 可直接替换原数组。
- **锁定区是锚点，不是旁观者**：锁定区顶点也进聚类表（`movable:false`），可动顶点吸到**锚点的原坐标**
  （不取平均——取平均等于让锁定区也默默让步，等于没锁）。锁定区本身**一个坐标都不动**，且原对象原样返回。
  早先只收非锁定顶点的写法会让「非锁定顶点靠近锁定区」永不吸附，共享边永远留着缝，合并必然报面积不守恒。
- 两个锁定区的相邻顶点位置不同 ⇒ `snap-anchor-conflict`（`detail.reason = 'locked-anchors-differ'`），
  这一簇**谁也不动**并出声，由人决定哪边是权威；不许替用户裁决。
- 若某个聚类归一后会让某块**自交或退化**，该聚类整体放弃并给 `snap-skipped` 警告，不静默改坏几何。
- 容差判定是 `<=`（恰好等于容差会吸）。

### 3.4 合并

```js
RyMountainZoneGeometry.mergeZones(a, b, { newId, newName, toleranceM, areaToleranceM2 })
```

相邻（**共享边端点真的重合**）且都不锁定时合并成一个面，要求面积 = 两者之和（共享边不重复计）。

- 「贴边但没吸附」→ `merge-no-shared-edge / shared-edge-not-snapped`，提示先调 `snapSharedEdges`
  ——**不用宽容差硬缝**：带 3 cm 缝隙去缝，面积必然不守恒，报出来却像数学错误，会误导人。
- 带洞分区合并 → `merge-not-simple / merge-with-holes-unsupported`（本版未实现洞的重新归属，明确拒绝）。

### 3.5 删除后校验

```js
RyMountainZoneGeometry.checkAfterDelete(zones, site)
```

返回 `{ok, assignedAreaM2, unassignedAreaM2, metrics:{siteAreaM2, assignedAreaM2,
unassignedAreaM2, unassignedMu, zoneCount, zoneIds}}`。

- 未分配剩余面**显式给面积**（契约 §2.2「未分配剩余面允许存在，但要显式显示面积」）。
- 已分配面积超过园区 → `zone-overlap / assigned-exceeds-site`（重叠的账不能靠相加糊过去）。
- 几何不合法的区跳过并给 `zone-skipped` 警告，不会让整次校验炸掉。

### 3.6 底层工具

| 函数 | 说明 |
|---|---|
| `validateRing(ring, {at, orientation})` | 环校验 + 方向规范化；返回 `{ok, ring, areaM2}` |
| `normalizePolygon(polygon, {at})` | 外环 + 洞校验、方向规范化、洞归属检查；返回 `{ok, polygon, areaM2, metrics}` |
| `areaM2(polygon)` | 净面积（外环 − 洞）；不合法返回 `null`（**不返回 0**） |
| `pointInPolygon(p, polygon)` | 边界算在内 |
| `ringSelfIntersect(ring)` | 自交/共线重叠/折返尖刺 |

---

## 4. 切割为什么用平面图（不是半平面裁剪）

契约 §2.2 明确禁止「逐段半平面裁剪冒充任意折线切割」。凹面和带洞面用一条折线切时，
切线可能多次进出边界，洞还会把切线**断开**——半平面裁剪在这两种情况下会算出面积不对的"假两块"。

本模块的做法：

1. **求交打断**：折线与边界的每个交点处，把边界边和折线都切成子段。
2. **只留面内段**：折线段的中点严格落在面内才参与分割（洞内、面外的段丢弃——洞会自然把切线断开）。
3. **按角排边**：每个节点把邻边按方位角排序，沿半边遍历（顺时针下一条）走出全部面。
4. **归类**：正面积环是块的外边界，负面积环是洞或外部无限面；外部面用「包含**所有**有界面」认出来，
   洞归属到「包含它且面积更大的最小正环」。

判据（任一不满足即 `ok:false`）：恰好 2 块、两块面积都高于门槛、面积和守恒、两块无面积重叠。

> 这几条是**初步门槛**，不等于「并集与原面严格相等」的证明 —— 见 §4.1 的如实说明。

两条复审点名、且**实测确实失败过**的边界（现已修 + 有用例锁）：

- **切线沿边擦过 / 切点落在边中点**：共线时 `segIntersect` 的 `den≈0` 直接返回 `null`，
  边界边不会在那个点被打断 ⇒ 拐进内部的那段切线悬在边上、闭环连不成，明明该切成两块却报
  `cut-does-not-divide`。修法：边界边除了真穿越，还额外按「切线端点落在该边内部」打断
  （`paramOnSeg`，共线重叠与 T 交汇一并覆盖）。
- **极密折线**：切割线的自交检测原先用**闭环**判据 `ringSelfIntersect`，一条「一路直走带共线顶点」
  的直线闭环后首尾边与自身重叠 ⇒ 报 `self-intersect`；顶点越密越必然踩中。
  修法：改用**开折线**判据 `polylineSelfIntersect`（只比较真实存在的 `n-1` 条边，
  保留「折返尖刺」判据，放宽「共线平角」）。`ringSelfIntersect` 对环的语义不变。

几个实测结论（都在测试里锁着）：

| 情形 | 结果 |
|---|---|
| G1 凹面竖切 | 2400 + 4000，**右块仍是凹面**（凹口两个拐点还在顶点里） |
| G2 水平切（不碰洞） | 2000 + 7600（上块**保留洞**），总 9600 不是 10000 |
| G2 竖切（穿过洞） | 4800 + 4800，洞被切缝吸收成简单面 |
| 一条折线切三块 | `split-not-two-faces / cut-produces-more-than-two`，并给出三块面积 |
| 切出 0.005 m² 碎条 | `split-produces-sliver`；0.05 m² 合法（门槛是「碎片」不是「我觉得太窄」） |
| 切线贴着边界走 | `invalid-split-line / no-segment-inside-polygon` |
| 切线终点落在凹口拐点 | 合法：4800 + 1600 |
| 细颈面竖切（只有 10 m 在面内） | 合法：3300 + 3300（正好把颈切开） |
| **切线沿底边共线一段，再在底边中点拐上去（T 形擦过）** | 合法：20000 + 20000（`b0.1` 在这里报 `cut-does-not-divide`，见下） |
| **切线只在底边中点蹭一下就走 / 整段贴边** | `invalid-split-line / no-segment-inside-polygon`（不误切） |
| **极密折线：顶点间距 1e-8（< `eps`≈2e-7）** | 合法：20000 + 20000，节点被容差合并到 20 个 |
| **极密折线：2001 个顶点（间距 0.1）** | 合法：20000 + 20000，`faces=3`，约 350 ms |
| **极密锯齿：振幅 1e-10（< `eps`）/ 1e-5（> `eps`）** | 都只出两块，不产生伪子面，总面积守恒 |

### 4.1 「子面并集 = 原面」这件事，证据只到「初步门槛」

**如实降级（复审第 3 条）**：本版用来兜底的只有三条 —— **面积守恒** + **两块无面积重叠** + **子面顶点 ⊆ 原面**。
这三条是**必要条件，不是充分条件**，因此本文件**不宣称**「已严格证明子面并集与原面完全相等」：

- 面积守恒 + 无重叠能挡住「丢了一块/多了一块/两块打架」，但挡不住「一边鼓出去、另一边凹进来，
  面积刚好抵平」这种情形 —— 理论上存在，只是本版的构造方式（只由边界边 + 面内切线段搭图）
  不会产出这种边，**但这是构造上的信心，不是证明**。
- 顶点包含只检查顶点，不检查**边**（两块都无中点采样），也检查不了洞的归属是否恰好等价。
- 严格的判据只能是布尔求交（`union(pieces) == polygon`）或高密度栅格化比对，本版都没做。

所以口径定为：**这三条是发版前的初步门槛**，真正的并集等价性留给阶段 2 用真实画区数据验证
（集成方拿到真实分区后跑一轮栅格化面积比对：把并集按 0.5 m 网格离散化，统计「在原面内但不在并集内」
与「在并集内但在原面外」两块面积，都应为 0）。在此之前，UI 侧对切割结果保留撤销入口。

---

## 5. 错误码与警告码

错误码（`code / detail.reason`）：

| code | reason | 触发 |
|---|---|---|
| `invalid-ring` | `bad-point-list` / `too-few-points` / `degenerate-area` / `self-intersect` / `hole-outside-outer` / `holes-intersect` / `holes-consume-polygon` / `not-a-polygon` / `not-an-array` | 面或洞不合法 |
| `invalid-split-line` | `too-few-points` / `self-intersect` / `no-segment-inside-polygon` | 切线本身不合法 |
| `split-not-two-faces` | `cut-does-not-divide` / `cut-produces-more-than-two` | 没切或切多块 |
| `split-produces-sliver` | `piece-below-area-tolerance` | 出现低于门槛的碎片 |
| `area-not-conserved` | `sum-mismatch` / `pieces-overlap` / `merge-area-mismatch` | 面积对不上 |
| `outside-site` | `vertex-outside` / `edge-crosses-boundary` / `edge-outside` / `covers-hole` | 越出园区有效面 |
| `zone-overlap` | `interior-overlap` / `assigned-exceeds-site` | 分区内部重叠 |
| `zone-locked` | `locked-geometry-changed` / `locked-zone-cannot-merge` | 动了锁定区 |
| `merge-no-shared-edge` | `shared-edge-not-snapped` / `zones-not-adjacent` | 合并不相邻 |
| `merge-not-simple` | `stitched-ring-invalid` / `merge-with-holes-unsupported` | 合并后不是单个简单面 |
| `invalid-zone` | `not-an-object` / `missing-id` / `not-an-array` | 对象形状不对 |
| `split-has-warnings` | — | 提交时仍有警告 |

警告码：`target-area-off`（目标偏差 >5%）、`snap-skipped`（吸附会弄坏几何）、
`snap-anchor-conflict`（两个锁定区相邻顶点位置不同，无法同时满足，需人工定权威）、
`zone-skipped`（删除后校验时跳过的不合法区）。

---

## 6. 测试与结果

```bash
cd /c/Users/AHS/runye-irrigation-wt-a
node --test tests/mountain_zone_*.test.cjs
```

实测：**78 条全部通过 / 0 失败**（5 个文件）。加上 A 包与兼容检查，山地全量 **192 条全绿**（A 114 + B 78）。

| 文件 | 条数 | 覆盖 |
|---|---|---|
| `mountain_zone_split` | 18 | G1 凹面（2400/4000）、子面仍是凹面、反向切、折线切、G2 水平/竖切/穿洞、半切拒、三块拒、碎片拒、窄条放行、切线自交、洞内线、面外线、面自交、预览不改输入、结果不污染入参、提交与预览同判据 |
| `mountain_zone_api` | 27 | 合法区/亩换算、顶点越界、盖洞、跨凹口、十字搭接重叠、共边不重叠、锁定改动、目标偏差提示（几何不动）、吸附归一/超容差不吸/**锁定区当锚点（可动区吸向它原坐标，逐位相等）**/**两锁定区错开 ⇒ `snap-anchor-conflict` 且谁也不动**/字段保留、合并 10000/未吸附拒/不相邻拒/锁定拒/带洞拒、**连续 30 区无丢失无重叠**、删除后剩余 400、超分拒、环与多边形底层口径 |
| `mountain_zone_edge_cases` | 13 | 工字细颈 6600、横切 3300×2、竖切只切颈 3300×2、多洞 9200→4600×2、共线重边拒、终点落拐点、退化切线、临界吸附 `<=`、失败不丢面、合并失败不改入参、并集初步门槛（子面顶点都在原面内）、包含关系算重叠、门槛相对项 1 m² |
| `mountain_zone_cut_edges` | 13 | T 形擦过该切的 3 例（共线擦边/另一端沿边/正 T 交汇，含节点边数面数）、不该切的 2 例、极密折线 4 例（间距 1e-8、180° 平角、2001 点、锯齿振幅 <`eps`/>`eps`）、折返尖刺与真穿越自交仍拒、遍历上限随图规模走的源码门禁 |
| `mountain_zone_g3_sample` | 7 | 样本 deepEqual 重建、8 区/60000/零未分配、非规整四边形、逐区合法且互不重叠、字段集等于契约 §2.2、4 对可合并相邻、序列化往返 |

### 阶段 1B 验收对照（分工文档 §五）

| 验收要求 | 对应证据 |
|---|---|
| 矩形 / 凹面 / 细颈面 / 带洞面 | 30 区格子、G1、工字 6600、G2 9600 |
| 沿道路弯折切线 | L 形折线切 G1（2400/4000）；「沿道路」的真实折线由集成方喂坐标，算法不吃直线假设 |
| 临界吸附 | 距离 = 容差时吸附、略超不吸；吸附后字段保留 |
| 相切 / 重边 | 沿边界共线拒；终点落凹口拐点合法；共边不算重叠 |
| 自交 | 蝴蝶结环、折返尖刺、自交切线各有断言；**平角不误判** |
| 切出碎片 | 0.005 m² 拒，0.05 m² 放行 |
| 多部件结果 | 一条折线切三块 → `cut-produces-more-than-two` 并列出三块面积 |
| 连续 30 个小区无面积丢失或重叠 | 5×6=30 块逐个体检 + 合计 12000 等于园区面积 |
| 每次失败保留原始面 | 切割失败/合并失败后入参逐位不变（JSON 深比较） |
| 测试既检查面积也检查并集与重叠 | `areaDeltaM2`、`overlapAreaM2`、子面顶点 ⊆ 原面 三路都有 —— 但这是**初步门槛**，不是并集相等的证明，见 §4.1 |
| 外部几何库许可证 | **未使用任何外部库**，全部自写 |

> 这些是**数学层**证据。真实画区（在底图上用手画、拖动顶点、连续切十几次）需要 UI，
> 属阶段 2 现场验收；**纯函数通过不等于产品能力完成**。

---

## 7. 限制与未覆盖（请裁决）

1. **带洞分区不能合并**：并集后洞可能落到内部或被合并边切掉，本版没做洞的重新归属，明确报
   `merge-with-holes-unsupported`。若产品需要，下一版补（工作量约半天）。
2. **重叠面积只判存在、不求解**：判定重叠靠顶点+边采样+真穿越，能回答「有没有」；
   精确重叠面积需要布尔求交，`metrics.overlapAreaM2` 在重叠时给 `null`（不是 0，0 会被误读成「算过了」）。
3. **剩余面只给面积、不给几何**：`checkAfterDelete` 返回「未分配多少 m²」，不返回剩余面的多边形
   （真差集需要布尔运算）。若阶段 2 要「未分配区域高亮」，需要补一个 `remainderPolygons()`。
4. **切割一条线只产生两个子面**：这是设计约束（契约要求「恰好两个有效子区」）。
   要切三块就切两次；一次切出三块会被拒绝并给出面积，让用户改线。
5. **吸附是顶点聚类，不是「吸附到边」**：只处理端点重合（共享边的前提）。若产品要「拖顶点吸到对面边上」，
   属于交互层的捕捉逻辑（阶段 2 的 UI 行为），不在纯函数范围。
6. **O(n²) 自交/重叠/节点去重**：单环几百点没问题（园区级）。实测切割一条 200 m 的直线（本机）：

   | 切线顶点数 | 耗时 | 结果 |
   |---|---|---|
   | 301（间距 1e-8，被容差合并成 20 节点） | 5 ms | 20000 / 20000 |
   | 2001 | 360 ms | 20000 / 20000 |
   | 5001 | 2.0 s | 20000 / 20000 |
   | 10001 | 16 s | 20000 / 20000 |
   | 20001 | 68 s | 20000 / 20000 |

   结论：**集成方必须先在交互层抽稀自由手绘折线**（Douglas–Peucker，或按 2 px 像素抽稀），
   把切线控制在 **2000 点以内**再调本模块。这条属"接入准备"，不是算法缺陷（换扫描线/网格哈希是另一件事）。
   附带修了一处静默错误：半边遍历的上限原先是写死的 `20000` 步，节点规模超过它时会把面**截断成半圈**、
   产出假面（面积守恒能兜住 `ok:false`，但报出来的是"切成了五块"而不是"图太大"）；
   现改为 `2×边数+8`，随图规模走。
7. **未做浏览器端**：不画、不拖、不存。所有交互与持久化由集成方接入。
8. **子面并集等价性没有严格证明**：见 §4.1。面积守恒 + 无重叠 + 顶点包含只是初步门槛，
   阶段 2 需要用真实分区的栅格化比对补齐，在此之前 UI 保留撤销入口。
9. **`remainderPolygons()` 未实现**：`checkAfterDelete` 只给未分配面积，不给剩余面几何（复审确认不阻塞本阶段）。
