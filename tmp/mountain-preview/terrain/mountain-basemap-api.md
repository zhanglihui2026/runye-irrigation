# 工作包 A · 底图、坐标与场地要素（接口说明）

状态：**阶段 1A 代码验收通过；浏览器三点对齐待阶段 2 现场验收**。

- 代码验收：用户 2026-11-05 裁决，依据 `2fceca1`（复审三条返工，`mountain_basemap_*` 104 条全绿）。
- **未完成项**：在真实底图上找 ≥3 个可识别位置并肉眼对齐 —— 需要 UI，属阶段 2 现场验收。
  **单元测试全绿不等于该项通过**，不得据此收敛。
- 阶段 2 接入前两条兼容检查已落实（见 `mountain-1A-验收记录.md` §3）：
  ①旧工程载入不被新增几何规则拒载（`onInvalidGeometry:'downgrade'`，§3.7）；
  ②主站对已删警告码零依赖（可执行断言，改动即红）。

分支 `codex/mountain-execution`，模块版本 `a1.1`，首版交付基线 `cba0cb6`。
依据：[分工与阶段验收](../project-planning/山地灌溉图复刻_多Agent分工与阶段验收_2026-11-04.md) §四、
[阶段 0 数据契约 v0.1](../project-planning/山地灌溉图_阶段0数据契约_v0.1_2026-11-04.md) §2.1/§3/§4。
本文件是执行 Agent 交给集成负责人的接口清单，**不含**任何共享页面的改动。

> 三条复审意见的对应实现：工程可用性门禁（§4 口径 1）、凹形园区边界穿越（§4 口径 3）、
> 轴序约定（§3.4）。复现输入与原始输出见 §6.2。

---

## 1. 交付文件

| 文件 | 作用 | 归属 |
|---|---|---|
| `terrain/mountain-basemap.js` | A 的唯一实现：CRS 识别、轴序换算、控制点校准与复核、帧正反变换、场地要素校验、序列化往返 | 独占交付区 |
| `terrain/mountain-basemap-sample-draft.json` | 草稿样例：G2 带洞园区 + 道路/水体/建筑，`LOCAL_TEST_METERS` | 样例 |
| `terrain/mountain-basemap-sample-survey.json` | 测绘样例：`EPSG:4525` + 4 点校准帧 + 0.25 m/px 校准正射图 | 样例 |
| `tests/mountain_basemap_crs.test.cjs` | 坐标参考识别（含 EPSG 表自洽、轴序元数据） | 专用测试 |
| `tests/mountain_basemap_frame.test.cjs` | 契约公式、正反变换、往返容差、经纬度漂移锁 | 专用测试 |
| `tests/mountain_basemap_calibration.test.cjs` | 校准拟合与六类拒绝 | 专用测试 |
| `tests/mountain_basemap_site.test.cjs` | 外环/洞/要素/排除面积 | 专用测试 |
| `tests/mountain_basemap_source.test.cjs` | 总入口、工程可用门槛、序列化往返 | 专用测试 |
| `tests/mountain_basemap_samples.test.cjs` | 把两份样例变成会跑的回归锁 | 专用测试 |
| `tests/mountain_basemap_engineering_gate.test.cjs` | **复审 1 号**：无证据 / 残差超限 / 有效证据三类 | 返工新增 |
| `tests/mountain_basemap_site_edges.test.cjs` | **复审 2 号**：跨凹口折线、穿洞、贴边合法 | 返工新增 |
| `tests/mountain_basemap_axis_order.test.cjs` | **复审 3 号**：权威 (北,东) 与契约 (东,北)、两种换算、照抄反例 | 返工新增 |
| `tests/mountain_compat_stage2.test.cjs` | **阶段 2 接入前兼容检查**：旧工程载入不被拒 + 主站零依赖已删警告码 | 验收后新增 |

模块本身：**无 DOM / 无 localStorage / 无网络 / 无第三方依赖**。浏览器挂 `window.RyMountainBasemap`，Node 直接 `require`（测试就是这么跑的）。

---

## 2. 数据片段（A 的输出形状）

```json
{
  "frame": {
    "id": "frame-epsg4525-nankun",
    "units": "m",
    "sourceCrs": "EPSG:4525",
    "localToSource": [0.99996192, 0.00872654, -0.00872654, 0.99996192, 37499200, 2026400],
    "engineeringEligible": true
  },
  "basemap": {
    "kind": "calibrated-image",
    "sourceId": "asset-ortho-2026-11",
    "crs": "EPSG:4525",
    "calibration": {
      "status": "calibrated", "method": "similarity", "controlPoints": 4,
      "rmsMeters": 0, "maxMeters": 0,
      "imageToLocal": [0.25, 0, 0, -0.25, 2, 3]
    }
  },
  "site": {
    "boundary": { "outer": [[0,0],[300,0],[300,200],[0,200]], "holes": [] },
    "features": [{
      "id": "creek-01", "kind": "water", "kindLabel": null,
      "geometry": { "type": "polygon", "outer": [[210,20],[250,20],[246,60],[206,60]], "holes": [] },
      "source": { "kind": "online-map", "ref": "tile-19-303" },
      "locked": true, "excludeFromIrrigation": true
    }]
  }
}
```

- `localToSource=[a,b,c,d,tx,ty]` 严格按契约：`sourceX = a*x + c*y + tx`，`sourceY = b*x + d*y + ty`。
  **输出矩阵恒为 (东,北)**（`sourceX=东`），与数据来源是测绘序还是契约序无关（见 §3.4）。
- `basemap.calibration.imageToLocal` 是**底图重绘**必需项（像素→设计局部米），丢了就只能重新校准。
- `frame` 只写契约那 5 个键。`surveyAxisOrder` 是**输入侧**的声明键，**不回写**：换序在入口就做完了，
  落库矩阵已是 (东,北)，刷新后不需要再声明一次。轴序的来龙去脉记在返回值 `metrics.axisOrder`。
- `kindLabel` 仅在 `kind: "other"` 时有意义，其余为 `null`。

样例文件是**完整的 `runye-mountain-plan/v0.1` 计划对象**（frame/basemap/site 在顶层，其余段为空数组），可直接喂给 `RyMountainPlanContract.validate()`；`importState()` 也接受这种形状。

---

## 3. 公共 API

命名空间：`RyMountainBasemap`（Node：`require('./terrain/mountain-basemap.js')`）。所有函数**不修改入参**。

### 3.1 `parseCrs(value)` → `{ok, crs, errors, warnings}`

接受三种写法：

| 写法 | 例 | 结果 |
|---|---|---|
| 本地米制 | `"LOCAL_TEST_METERS"` | `planar:true, testOnly:true`，附 `test-only-crs` 警告 |
| EPSG 串 | `"EPSG:4525"` | 查内置表；未收录 → `unknown-crs` |
| 规范串 | `"CUSTOM:TM:CM=111:FE=500000:DATUM=CGCS2000"` | 参数明确的自定义坐标系 |
| 描述对象 | `{projection:'transverse-mercator', datum:'CGCS2000', centralMeridianDeg:111, falseEastingM:500000}` | 校验后转成规范串（`crs.id` 即规范串，可回读） |

内置表覆盖 CGCS2000 高斯-克吕格三套编号（6° 带号 13–23、3° 带号 25–45、3° 中央子午线 25–45），
外加 `EPSG:4326 / 4490 / 4214`（度制，`planar:false`）。**该表只用于识别与合理性判断**：
工程精度由控制点校准决定，不依赖它。表外坐标系请用描述对象或规范串，不要去改表。

`crs` 上带两个轴序字段（**不要混用**）：

| 字段 | 含义 | EPSG:4525 | 地理坐标系 | 本地测试帧 | 自定义 TM |
|---|---|---|---|---|---|
| `authorityAxisOrder` | EPSG 官方定义顺序 | `'NE'` | `'latlng'` | `'EN'` | `'UNKNOWN'` |
| `contractAxisOrder` | 本模块与阶段 0 契约内部顺序 | `'EN'` | `'latlng'` | `'EN'` | `'EN'` |
| `axisOrder` | 内部计算用的分量名（兼容旧字段） | `['E','N']` | `['lat','lng']` | `['E','N']` | `['E','N']` |

自定义 TM 的 `authorityAxisOrder` 是 `'UNKNOWN'`：只从参数看不出数据是按哪种顺序导出的，**不猜**。

### 3.2 `calibrate(points, options)` → `{ok, matrix, residuals, rmsMeters, maxMeters, calibration, errors, warnings, …}`

```js
// 帧校准：设计局部米 → 源坐标米
calibrate([{ id:'cp1', local:[0,0], world:[37499200, 2026400] }, …], { mode:'frame', method:'similarity' })

// 图像校准 A：像素 → 源坐标（标准测绘流程，与在线地图/Rtk 取点一致）
calibrate([{ image:[0,0], world:[37499200, 2026400] }, …], { mode:'image', frame: frame })

// 图像校准 B：像素 → 设计局部米（把图直接摆进设计平面）
calibrate([{ image:[0,0], local:[2,3] }, …], { mode:'image', target:'local' })
```

`world` 一律按**契约 (东,北)** 给；来自测绘文件的点请先过 `fromSurveyPoint`（§3.4）。

| 选项 | 默认 | 说明 |
|---|---|---|
| `mode` | `'frame'` | `frame` 或 `image` |
| `method` | 帧 `similarity` / 图像 `affine` | 相似（4 参数，保向）或仿射（6 参数） |
| `target` | `'world'` | 仅 `mode:'image'`：落点选源坐标还是设计局部米 |
| `minPoints` | `3` | 两点不足必须报错，不接受「刚好够解」 |
| `scaleRange` | `[0.9, 1.1]` | 帧两侧都是米，比例必须≈1 |
| `maxAnisotropy` | 帧 `1.05` / 图像 `3` | 各轴比例失衡超过此值即 `implausible-scale` |
| `maxRmsMeters` | `null` | 传了就按残差门槛判 `invalid-calibration` |
| `frame` | – | 图像校准落到设计平面时必需 |

返回值要点：`residuals:[{id,index,dx,dy,d}]`（`d` 单位=落点单位，米）、`rmsMeters`、`maxMeters`、
`calibration:{status,method,controlPoints,rmsMeters,maxMeters}`（可直接写进 `basemap.calibration`）、
`det`、`scale:{x,y}`、`anisotropy`、`flippedY`。`ok:false` 时 `matrix` 可能仍存在（便于诊断），**但不得使用**。

### 3.3 帧变换

| 函数 | 说明 |
|---|---|
| `toWorld(point, frame)` | 局部米 → 源坐标；帧非法时 `throw`（`err.code`） |
| `fromWorld(point, frame)` | 源坐标 → 局部米；与 `toWorld` 严格互逆 |
| `invertFrame(frame)` | 逆帧对象 |
| `frameRoundTrip(frame, points, {toleranceM=0.01})` | 契约容差往返自检，返回 `maxMeters/rmsMeters/withinTolerance` |
| `applyMatrix / invertMatrix / composeMatrix / matrixMetrics` | 矩阵工具（`[a,b,c,d,tx,ty]` 同一顺序） |

变换函数**抛错而不是返回 null**：静默返回 0 会被下游当成合法坐标。

### 3.4 轴序：测绘文件的 (北,东) → 本模块的 (东,北)

**事实**：CGCS2000 高斯-克吕格整系列（`EPSG:4491..4554`，含本案的 `4525`）官方轴序是 **(北, 东)**。
测绘/CAD 导出的第一个数是 X=北（northing），第二个是 Y=东（easting，带号前置成 3.7e7 量级）。
本模块与阶段 0 契约内部一律 **(东, 北)**：`sourceX=东`、`sourceY=北`。

▶ 照抄两列数字不是「小毛病」，而是把整张图沿 `E=N` 对角线**镜像**（§6.2 有实测）。
▶ **不许靠比大小判断**：带号前置的东坐标恒大于北坐标，但 CM 系列（`FE=500000`）两者同量级，猜必错。

两种合法写法，任选其一：

**写法一（推荐，显式换序）**

```js
// 点：测绘 [北,东] → 契约 [东,北]
RyMountainBasemap.fromSurveyPoint([2026400, 37499200], 'NE');   // → [37499200, 2026400]
RyMountainBasemap.fromSurveyPoints(rawPoints, 'NE');            // 批量；任一项非法 ⇒ 整体 null
// 导出回测绘顺序（给 CAD / 汇报用）
RyMountainBasemap.toSurveyPoint([37499200, 2026400], 'NE');     // → [2026400, 37499200]

// 矩阵：输出分量换序
RyMountainBasemap.transposeSourceAxis([a,b,c,d,tx,ty]);         // → [b,a,d,c,ty,tx]
```

**写法二（声明轴序，入口自动换序）**

```js
normalizeSource({
  surveyAxisOrder: 'NE',            // 顶层或 frame 上都认，顶层优先
  frame: { …, surveyAxisOrder: 'NE', localToSource: surveyMatrix },
  controlPoints: rawPoints,         // world 按测绘 (北,东) 原样给
  basemap, site
});
```

声明 `'NE'` 后：`controlPoints[].world` 与 `localToSource` 都在入口换序，**输出矩阵恒为 (东,北)**，
并留 `axis-order-converted` 警告（`metrics.axisOrder = {declared:'NE', converted:true, from:'NE', to:'EN'}`）。
声明 `'EN'` 表示「已经是契约序」，原样使用。写错（如 `'NE-SW'`）报 `invalid-axis-order`，既不默认 EN 也不默认 NE。

未声明 + 坐标系官方轴序是 NE ⇒ 按 (东,北) 读，但**必给** `axis-order-undeclared` 警告（不静默）。

矩阵换序公式的来历（`[a,b,c,d,tx,ty] → [b,a,d,c,ty,tx]`）：

```
设原矩阵把局部 (x,y) 映射到测绘序 (N,E)：
    N = a·x + c·y + tx        E = b·x + d·y + ty
换到 (E,N) 后：新的 sourceX 取原来的 E，新的 sourceY 取原来的 N
    sourceX = b·x + d·y + ty  ⇒  a'=b, c'=d, tx'=ty
    sourceY = a·x + c·y + tx  ⇒  b'=a, d'=c, ty'=tx
```

注意这是**输出分量**换序，不是把 `a/b/c/d` 随便对调，**也不是转置**（转置对应的是输入分量换序，方向反了就错位）。

| 函数 | 说明 |
|---|---|
| `fromSurveyPoint(point, axis)` | 单点换序；`axis∈{'NE','EN'}`（大小写/`northing-easting` 别名宽容），非法返回 `null` |
| `fromSurveyPoints(points, axis)` | 批量版；任何一项非法即整体 `null`（不跳过、不补 0） |
| `toSurveyPoint(point, axis)` | 反方向导出（换序是对合运算） |
| `transposeSourceAxis(matrix)` | 6 元矩阵输出分量换序；非法返回 `null` |
| `surveyAxisOrderOf(crsOrId)` | `'NE' | 'EN' | 'latlng' | 'UNKNOWN'`，给 UI 提示用 |

### 3.5 `verifyFrame(matrix, points, options)` → `{ok, rmsMeters, maxMeters, rows, controlPointCount, errors, warnings}`

用控制点**复核**一个既有矩阵：**不重新拟合，只回答「它准不准」**。

为什么需要它：测绘成果常常直接给 `localToSource`（或从 CAD 抄来），此时没有拟合过程，也就没有残差。
若只给一句「控制点未参与计算」，残差就没人算，「手填矩阵 + 界面上摆着控制点」看起来就像有证据。
现在这类输入会走 `verifyFrame` 得到真实残差，可作为工程证据（`metrics.engineeringEvidence.source = 'frame-verified'`）。

```js
verifyFrame(matrix, controlPoints, { minPoints: 3 });
// 点数不足 → invalid-calibration / reason='control-points-too-few-for-verification'
```

### 3.6 场地要素

| 函数 | 说明 |
|---|---|
| `validateSite(site, options)` | 外环/洞/要素整体校验，返回 `{ok, site, metrics, errors, warnings}` |
| `validateRing(ring, {at, orientation, minAreaM2})` | 单环校验 + 方向规范化（外环 CCW、洞 CW） |
| `areaM2(polygonOrRing)` | 净面积（面减洞）；非法输入返回 `null`，不返回 0 |

`metrics` 关键字段：`boundaryAreaM2`、`holesAreaM2`、`effectiveAreaM2`、`mu`（÷666.67，仅显示）、
`excludedAreaM2`、`undeclaredExclusionAreaM2`、`exclusionOverlapResolved:false`、`featureAreasM2`、
`outsideFeatureIds`（完全在园外）、`partialFeatureIds`（部分越界）、`extentM`。

越界判定是**三判据**（顶点 + 边等分采样 + 边与环真穿越），不是只查顶点：

| 判据 | 做法 | 抓什么 |
|---|---|---|
| 顶点 | 每个顶点做点内判定 | 顶点直接落在园外 |
| 边采样 | 步长 `maxExtent/512`，每边最多 256 段取段中点 | 边中段从凹口/洞穿出 |
| 真穿越 | 几何边 × 外环/每个洞，四向 `orient` 全非 0 且交错 | 「顶点全在内、边却穿出」的隐蔽情形；共线重叠、端点接触**不算**穿越 |

### 3.7 `normalizeSource(input, options)` → `{ok, frame, basemap, site, metrics, errors, warnings}`

A 的总入口。`input = {frame, basemap, site, controlPoints?, surveyAxisOrder?}`；没有 `localToSource` 时会用 `controlPoints` 现算。

`metrics` 里带 `crs`（含 `centralMeridianDeg`/`falseEastingM`/`testOnly`/`authorityAxisOrder`/`contractAxisOrder`）、
`axisOrder`（`{declared, converted, from, to}`）、`frameScale`、`frameCalibration`（拟合报告）、
`frameVerification`（复核报告，未复核为 `null`）、`engineeringEvidence`（哪条证据撑起工程可用，无证据为 `null`）、
`basemapCalibration`、`site`。

工程残差门槛：`options.engineeringRmsLimitM` → `options.maxRmsMeters` → 默认 **0.5 m**，三级取值。

**旧工程载入模式**（阶段 2 接入用，`options.onInvalidGeometry:'downgrade'` 或 `legacyTolerant:true`）：

```js
RyMountainBasemap.importState(savedJson, { onInvalidGeometry: 'downgrade' });
```

只放宽**本次新增**的严格判据 `geometry-outside-site`：同一条 detail 变成警告
`geometry-outside-site-downgraded`（越界段照样能画红），工程可以打开；但 `frame.engineeringEligible`
被强制压成 `false` 并出 `engineering-disabled-legacy-geometry` —— **能打开、能看、能改，不能出工程数字**。
几何**原样保留、不裁剪、不重写**，保存后可逐位还原。旧规则本来就有的 `outside-site`、`invalid-ring`
不放宽（不是万能免死牌）。`metrics.site.legacyDowngradedFeatureIds` 列出被降级的要素，
`legacyGeometryTolerant` 标明本次是否走了载入模式。

### 3.8 序列化往返

```js
const text = JSON.stringify(RyMountainBasemap.exportState(state)); // {schema:'runye-mountain-basemap', version, frame, basemap, site}
const back = RyMountainBasemap.importState(text);                  // 也接受完整 runye-mountain-plan 对象
```

契约里没有矩阵以外的「来源」字段，所以 `sourceId` + `sourceCrs` + `calibration`（含 `imageToLocal`）
就是复原所需的全部信息；测试验证 JSON 一圈后矩阵**逐位相等**。

### 3.9 经纬度显示适配（隔离区）

`toDisplayLatLng(point, frame, geoBase)` / `fromDisplayLatLng(latlng, frame, geoBase)`：
与 `runye-geo.js` **同一套球形基准**（R=6378137、`cos(refLat)`），误差随距离线性增长
（≤2 km 约 2 cm，10 km 约 0.5 m）。**只用于把设计平面摆到现有在线地图上做位置对齐**，
不得用于面积、长度、水力或任何工程结论；真实投影正反算不在本工作包范围。
`tests/mountain_basemap_frame.test.cjs` 有一条**漂移锁**：与 `runye-geo.js` 的 `ll2m/m2ll` 逐位比较，
一边改公式另一边没跟上就立刻红。

---

## 4. 硬规则与拒绝项

| 情形 | 错误码 | 行为 |
|---|---|---|
| 未知 CRS / 未收录 EPSG / 描述对象缺参数 | `unknown-crs` | 拒绝工程写入；草稿仍可编辑 |
| `LOCAL_TEST_METERS` 声明工程可用 | `unknown-crs` | 拒绝 |
| 地理坐标系（度）当帧 | `degrees-not-meters` | 拒绝 |
| **声明工程可用但拿不出可验证残差证据** | `engineering-without-evidence` | **拒绝**（`ok:false`，输出恒 `false`）；`detail.reason='no-verifiable-residual'` |
| 有证据但残差超门槛 | `invalid-calibration` `reason='rms-exceeds-engineering-limit'` | 拒绝；`detail` 带 `source/rmsMeters/limit` |
| 轴序声明写错 | `invalid-axis-order` | 拒绝（不默认 EN 也不默认 NE） |
| 控制点 <3 个 | `invalid-calibration` `reason='control-points-too-few'` | 拒绝，不硬解 |
| 控制点 <3 个却要做复核 | `invalid-calibration` `reason='control-points-too-few-for-verification'` | 拒绝复核 |
| 控制点近共线 | `invalid-calibration` `reason='control-points-near-collinear'` | 拒绝 |
| 控制点重合（含只有两个不同点） | `invalid-calibration` `reason='duplicate-control-points'` | 拒绝 |
| 控制点数值像度数 | `degrees-not-meters` `reason='source-looks-like-degrees'` | 拒绝 |
| 帧比例不是 1 / 各向异性过大 | `implausible-scale` | 拒绝 |
| 帧含镜像（`det<0`） | `orientation-flip` | 拒绝；Y 翻转只许留在 `imageToLocal`/显示层。**照抄 (北,东) 当 (东,北) 也落在这里** |
| 图像各轴比例失衡 >3 倍 | `implausible-scale` `reason='image-anisotropy'` | 拒绝 |
| 环自交/重边/退化/点太少/非有限 | `invalid-ring` | 拒绝该面 |
| 园区范围 <0.5 m 或 >50 km | `invalid-extent` | 拒绝 |
| 要素完全在园区外 | `outside-site` | 拒绝，并列入 `outsideFeatureIds` |
| **要素部分越界（含跨凹口、穿洞）** | `geometry-outside-site` | **拒绝**；`detail` 见下 |
| 底图段结构不合法 | `invalid-basemap` | 拒绝 |

`geometry-outside-site` 的 `detail` 是结构化定位，界面可直接据此把越界段画红：

```json
{ "featureId": "pipe-x", "reason": "edge-crosses-boundary", "count": 130,
  "byReason": { "vertex-outside": 0, "edge-outside": 128, "edge-crosses-boundary": 2 },
  "crossings": [{ "reason": "edge-crosses-boundary", "at": [70,90], "ring": 0, "segment": 0, "boundary": "outer", "holeIndex": null }],
  "samples":   [{ "reason": "edge-outside", "at": [88.6,90], "ring": 0, "segment": 0 }] }
```

`crossings` 只放真穿越点（≤6 条），`samples` 放采样命中（≤6 条），完整计数在 `byReason`/`count`。

**不报错但必须出声的警告**：`test-only-crs`、`basemap-not-calibrated`、`basemap-crs-missing`、
`basemap-none-with-calibration`、`image-placement-missing`、`closed-polyline`、
`control-points-ignored`、`control-points-verified`、`axis-order-converted`、`axis-order-undeclared`、
`missing-exclude-flag`、`exclusion-overlap-unresolved`、`image-y-axis-flipped`、`engineering-claim-downgraded`、
`geometry-outside-site-downgraded`、`engineering-disabled-legacy-geometry`（后两个只在旧工程载入模式出现）。

> 已删除的两个码：`frame-without-residual-evidence`（改为硬拒 `engineering-without-evidence`）、
> `feature-partially-outside`（改为硬拒 `geometry-outside-site`）。集成侧若已映射中文文案，请同步删掉这两条。

四条容易踩的口径：

1. **`engineeringEligible` 只认证据，缺证据就报错**：三条证据任一成立才算数 ——
   ①`frame-fit`（控制点参与拟合，本模块算出 rms）；②`frame-verified`（显式矩阵 + 控制点复核，`verifyFrame`）；
   ③`basemap-calibration`（底图已校准且 rms 有限）。三条都没有 ⇒ `engineering-without-evidence` **错误**，
   输出压成 `false` 并出 `engineering-claim-downgraded` 警告。**不再有「警告一下照样通过」这条路**。
   反过来绝不会因为「看起来没问题」自动升成 `true`。
2. **排除面积不猜**：只认对象上的 `excludeFromIrrigation`（`true/false/null`）。`null` 单独进
   `undeclaredExclusionAreaM2`，不并入 `excludedAreaM2`，也不看颜色。多个排除要素的**并集**未求解，
   直接相加会重复计重叠，因此 `exclusionOverlapResolved:false` 并给警告——真并集留给 B 的几何模块。
3. **贴边不算越界，穿出凹口算越界**：先判「距边/距洞边 ≤ 1e-6×范围」⇒ 贴边、贴洞边合法（射线法对压线点是抛硬币，
   不能交给它）。但只要几何**边**穿出外环或穿进洞，即使所有顶点都在园内，也报 `geometry-outside-site`。
4. **轴序不靠猜**：默认按契约 (东,北) 读；数据来自测绘文件时用 `fromSurveyPoint`/`transposeSourceAxis`
   换序，或声明 `surveyAxisOrder:'NE'` 让入口代劳。既没换序也没声明 ⇒ 留 `axis-order-undeclared` 警告；
   照抄两列的后果见 §6.2 的 A2/A4。
5. **能打开 ≠ 能用**：旧工程载入模式只解决「别把人挡在门外」，不解决「数据对不对」。
   降级过的工程一律 `engineeringEligible:false`，必须人工修边界后重新严格校验才可能回到工程模式。

---

## 5. 集成最小补丁建议（**未改动共享文件，等你落地**）

### 5.1 `terrain/index.html`

在 `terrain/terrain-core.js` 之后、`terrain/terrain-ui.js` 之前加一行（同步经典脚本，不要 `defer`/`module`）：

```html
<script src="mountain-basemap.js?v=1-a1"></script>
```

版本串按你们的三处同抬纪律走；模块当前 `VERSION='a1.1'`，上面的 `?v=1-a1` 只是占位。

### 5.2 `sw.js`

`mountain-basemap.js` 与 `terrain/index.html` 属同一张离线图，需进 `CORE`；否则离线打开地形页会 404。
（版本号按你们的三处同抬纪律走，我不动 `sw.js`。）

### 5.3 `terrain/terrain-core.js`

`loadState/saveState` 现在是白名单，新字段不会自动落盘。建议新增一个**独立键**而不是塞进旧 `plots`：

```js
// loadState 里
state.mountainBasemap = store.get(STORAGE_KEY_MOUNTAIN_BASEMAP) || null;   // 读失败即 null
// saveState 里
if (state.mountainBasemap) store.set(STORAGE_KEY_MOUNTAIN_BASEMAP, state.mountainBasemap);
```

写入前务必过一遍 `RyMountainBasemap.importState(saved)`：`ok:false` 时**保留原值不覆盖**，
把 `errors[].code` 原样交给 UI 翻译（契约 §1.3「不能修复的错误返回结构化错误，原工程保持原样」）。

### 5.4 `terrain/terrain-ui.js`

三处接入点，都不需要改本模块：

- 底图上图后取 3 点以上控制点 → `calibrate(...)` → 把 `calibration` 写进 `basemap.calibration`、
  `imageToLocal` 用于把图摆到画布上；控制点来自测绘文件时先 `fromSurveyPoint(p,'NE')`。
- 画园区/道路/水体时，每次提交先 `validateRing`/`validateSite`，错误码直接映射中文提示
  （`geometry-outside-site` 可读 `detail.crossings` 把越界段高亮）。
- 与主站交接时只回传 `frame + basemap + site`，**不要**把设计局部米当经纬度发给在线地图
  （要显示位置用 `toDisplayLatLng`，且只用于显示）。

---

## 6. 测试与结果

### 6.1 命令与总数

```bash
cd /c/Users/AHS/runye-irrigation-wt-a
node --test tests/mountain_basemap_*.test.cjs
```

实测：**114 条全部通过 / 0 失败**（10 个文件）。

| 文件 | 条数 | 覆盖 |
|---|---|---|
| `mountain_basemap_crs` | 7 | 表自洽（带号↔中央子午线↔假东）、海南常用带号、未收录拒绝、度制识别、规范串幂等、缺参拒绝 |
| `mountain_basemap_frame` | 8 | 契约公式字面值（`[2,3,4,5,7,11]` 手算）、互逆、1e5 米往返、容差 0 判超差、奇异矩阵、逆帧复合、det 符号、**runye-geo 漂移锁** |
| `mountain_basemap_calibration` | 12 | 精确恢复、比例门槛、3.75e7 假东精度、残差自洽（2×2 设计残差 = e/4 解析值）、权重、两点、重合、近共线、度当米、镜像、图像翻转、图像各向异性、缺帧（含状态改判 invalid） |
| `mountain_basemap_site` | 13 | G1 凹面 6400、G2 带洞 9600（不是 10000）、自交、退化、洞越界/相交、越界要素、排除面积口径、几何类型必填、重复 ID/未知类型、线与面度量、范围异常、`areaM2` 返回 null |
| `mountain_basemap_source` | 18 | 草稿可用不可工程、谎报拒绝、度当米、缺矩阵/两点、工程四条件、残差超限、未校准底图、底图结构错、镜像/比例、序列化逐位往返、`imageToLocal` 往返、坏 JSON、不修改入参、自定义 CRS 往返、定位矩阵缺项警告、显式矩阵控制点复核、无残差证据硬拒、输出键集 |
| `mountain_basemap_samples` | 5 | 两份样例导入即合法、正射图矩阵 0.25 m/px、样例帧往返、刷新往返、`target:'local'` |
| `mountain_basemap_engineering_gate` | 10 | **无证据**3 例（手填矩阵 / `kind:none` 谎称已校准 / 只有两点）、**残差超限**3 例（拟合超限、显式矩阵复核 1.2 m 超限、门槛收紧与放宽）、**有效证据**3 例（frame-fit / frame-verified / basemap-calibration）+ 底线 1 例 |
| `mountain_basemap_site_edges` | 10 | U 形园区跨凹口折线（`vertex-outside` 计 0 仍被抓）、面要素跨凹口、穿洞（`boundary:'hole'`、`holeIndex:0`）、沿洞边合法、整条在洞里、贴边 5 种合法、完全在园外不重复报 |
| `mountain_basemap_axis_order` | 21 | 轴序元数据、`fromSurveyPoint`/`toSurveyPoint`/`transposeSourceAxis` 字面值与对合、`'NE'` 声明与手工换序等价、未声明警告、非法声明拒绝、**4 个照抄反例**、正确路径闭环 |
| `mountain_compat_stage2` | 10 | 旧工程载入降级（不拒载 / 几何逐位保留 / 工程模式被压 / 旧规则仍拒 / `importState` 透传）、主站零依赖已删警告码（含反向自检，防拼错假绿） |

### 6.2 三条复审意见的复现输入与原始输出

以下命令都在 `C:/Users/AHS/runye-irrigation-wt-a` 下执行，公共前置：

```js
const M = require('./terrain/mountain-basemap.js');
const EN = [0.999961923, 0.008726535, -0.008726535, 0.999961923, 37499200, 2026400]; // 契约 (东,北)
const NE = M.transposeSourceAxis(EN);                                                  // 测绘 (北,东)
const SITE = { boundary: { outer: [[0,0],[300,0],[300,200],[0,200]], holes: [] }, features: [] };
const BM = { kind: 'none', sourceId: null, crs: null, calibration: { status: 'not-calibrated' } };
```

**A1 — 复审 1 号：EPSG:4525 + 手填矩阵 + 无控制点 + 无底图残差**

输入：`normalizeSource({frame:{id:'f',units:'m',sourceCrs:'EPSG:4525',engineeringEligible:true,localToSource:EN},basemap:BM,site:SITE})`

```
{"ok":false,"errorCodes":["engineering-without-evidence"],"reason":"no-verifiable-residual","limit":0.5,"eligible":false,"evidence":null}
```

（返工前这里是 `ok:true` + 一条 `frame-without-residual-evidence` 警告。）

**A2 — 复审 3 号：把测绘矩阵 `NE` 当契约 `EN` 照抄（无控制点）**

输入：同上，`localToSource: NE`

```
{"ok":false,"errorCodes":["orientation-flip","engineering-without-evidence"],"det":-0.9999999998629641}
```

比例 `sx≈1`、`det≈-1`：**不是量纲问题，是镜像**。同一条数据若拿照抄的控制点去 `verifyFrame`，残差是 **0** ——
所以「残差为零」证明不了轴序对，必须看行列式。

**A3 — 复审 3 号：声明 `surveyAxisOrder:'NE'` 后的正确路径**

输入：`frame.localToSource = NE`、`frame.surveyAxisOrder='NE'`、`controlPoints` 的 `world` 按测绘 (北,东) 原样给

```
{"ok":true,
 "matrix":[0.999961923,0.008726535,-0.008726535,0.999961923,37499200,2026400],
 "axisOrder":{"declared":"NE","converted":true,"from":"NE","to":"EN"},
 "evidence":{"source":"frame-verified","rmsMeters":0,"maxMeters":0,"controlPoints":4,"method":"verify-existing-matrix"},
 "verify":{"rmsMeters":0,"maxMeters":0,"controlPoints":4},
 "warn":["axis-order-converted","control-points-verified"]}
```

输出矩阵与 `EN` 逐位相等；`fromSurveyPoint([2026400,37499200],'NE')` → `[37499200,2026400]`。

**B1 — 复审 2 号：U 形园区（有效面积 7200 m²）+ 一条横穿凹口的折线**

输入：`outer = [[0,0],[100,0],[100,100],[70,100],[70,30],[30,30],[30,100],[0,100]]`，
要素 `geometry:{type:'polyline',vertices:[[10,90],[90,90]]}`

```
{"ok":false,
 "errorCodes":["geometry-outside-site"],
 "byReason":{"vertex-outside":0,"edge-outside":128,"edge-crosses-boundary":2},
 "crossings":[{"at":[70,90],"boundary":"outer","segment":0},{"at":[30,90],"boundary":"outer","segment":0}],
 "effective":7200}
```

两个端点都在园内（`vertex-outside:0`）——这正是复审指出的漏网情形；两个交点在 `x=70`、`x=30`，
就是凹口那两条边。穿洞用例另有 `boundary:'hole'`、`holeIndex:0`、交点 y=50 的断言。

### 6.3 阶段 1A 五条的对应证据

1. 同一组测试点正反变换在契约容差内 → `frameRoundTrip`（`maxMeters < 0.01`，实测 <1e-8）。
2. 两点不足 / 近共线 / 坐标系未知 / 经纬度当米 / 比例异常 → 各自有明确错误码（见 §4 表）。
3. 校准图像与现有地图至少 3 个可识别位置对齐 → **数学层证据**：`toDisplayLatLng` 与 `runye-geo.js`
   逐位相同（漂移锁）。
4. 刷新后来源与校准信息可由契约序列化数据复原 → `exportState → JSON → importState` 矩阵逐位相等。
5. 图像显示正确但无法说明坐标误差 ⇒ 不通过 → 因此 `calibration.rmsMeters/maxMeters` 是必填项，
   未校准时 `status:'not-calibrated'` 且禁止声明工程可用。

> **第 3 条只做到数学层，浏览器三点对齐没有做，也不算通过。**
> 本次返工只跑单元测试；「在真实底图上找到 3 个可识别位置并肉眼对齐」需要 UI，属主站阶段 2 现场验收，
> 由集成时用真实底图完成。**单元测试全绿 ≠ 三点对齐验收通过**，请勿据此结论收敛该项。

---

## 7. 未覆盖 / 未解决（请裁决）

1. **真实投影正反算不在本包**：`CGCS2000 高斯投影 → 经纬度` 需要投影库或自写级数。
   现在的经纬度适配是球形等距近似（与全站现有口径一致），只保证「和现有在线地图对得上」，
   不保证与测绘成果的绝对经纬度一致。若阶段 2 需要「输入经纬度直接落图」，建议：
   (a) 仍走控制点校准（推荐，代价小且误差可报）；或 (b) 由你决定引入投影依赖（需先过许可证/体积/离线审核）。
2. **EPSG 表是便利表不是权威库**：三套编号按标准系列推导，条目内部自洽（有测试），但未与官方 EPSG 库逐条比对。
   轴序是按「整系列统一 NE」推导的（`4491..4554` 抽样有锁），若你们 EPSG 库与表冲突，请用描述对象/规范串，或告诉我改表。
3. **排除面积并集未求解**：只给「逐要素面积 + 求和 + 未解析标记」。真并集（重叠扣除）需要多边形布尔，
   属 B 的范围；在此之前不要把这个和当「净可种面积」。
4. **要素类型是封闭词表**（`road/water/building/exclude/other`）：`fence` 之类会被拒，需走 `other + kindLabel`。
   如果产品要更多类型，现在改成本最低（还没落库）。
5. **多边形自交检测是 O(n²)**：园区级（几百个顶点）没问题；如果将来单环上万点，需要换扫描线。
   边界穿越检查是「几何边 × 边界边」，同量级。
6. **未做浏览器端实现**：契约 §2.1 提到的「图像只有像素位置时不得计算工程面积」已由
   `engineeringEligible` 门槛挡住，但 UI 上的「示意/工程」切换由你接入。
7. **轴序声明不落库**：`surveyAxisOrder` 只在入口生效，输出矩阵恒为 (东,北)，因此 `frame` 不多一个键。
   若你们希望把「这帧数据原本是测绘序」长期记住（便于回传 CAD 时自动回转），需要在契约里加一个字段 —— 请裁决。
