# 山地规划出图适配器 v0.1（工作包 D）

状态：独立模块代码与样本验收；尚未接入主站。模块入口为 `terrain/mountain-drawing.js`，不读写页面、地块库或原方案。

## 输入与输出

`RyMountainDrawing.build(plan, hydraulics, options)` 接收 `runye-mountain-plan/v0.1`，按 `RyMountainPlanContract.validate` 先检查结构。调用方仍须先完成 A/B 模块的园区、分区几何复验；结构合同不能证明几何有效。`hydraulics` 可为空；只接受 `runye-mountain-hydraulics/v0.1`、同一 `designRevision`、`hydraulics-verified` 且无错误的结果作为管径建议来源。每条所绘管段还须有本方案轮灌组内的计算行，行内流量与实际采用外径为正数；每个分区也须有本组面积及流量行，面积须与当前多边形相符（容差 `max(0.01 m², 区面积×1e-6)`），跨组同一区流量须一致。缺行、缺值或混入未知管段/组时降为示意图并报 `hydraulics-incomplete`，不得仅凭自报状态标成工程图。此检查属于出图完整性门槛，不替代 C 模块的水力复算。

`options`：`paper` 为 `A4`、`A3`（默认）或 `A1`，均为横向；参考的槟榔园 PDF 是横向 A4。`scaleDenominator` 可指定分母，`title` 是图名，`basemapAsset` 必须同时给出匹配的 `sourceId`、`href` 和局部米制包围框 `boundsLocalM:[xmin,ymin,xmax,ymax]`。没有可定位的影像资产时不猜测位置，图纸留白并返回 `basemap-asset-missing`。

输出 `runye-mountain-drawing/v0.1` 包含：`page`（纸张、比例、坐标系、北向）、`layers`（按模型对象分类，保留隐藏图层的实体）、`labels`、`assetManifest`、`legend`、`warnings/errors`、`status`。输出不修改输入。没有同版可信水力结果或工程坐标系时，状态是 `schematic-unverified`；图纸必须显式标注“规划示意图 · 水力未校核”。已校核状态只代表管网 C 模块的结果，末端滴灌带另核。

## 图层与符号

| 图层 | 模型来源 | SVG 视觉 | DXF 实体 |
| --- | --- | --- | --- |
| BASEMAP | `basemapAsset` | 有定位证据才引用影像 | 不嵌入，见资产清单 |
| SITE / ZONE | `site.boundary` / `zones[].polygon` | 园区实线 / 分区细虚线 | 各自独立闭合 LWPOLYLINE，洞另成环 |
| ROAD / WATER / BUILDING / EXCLUDE | `site.features` 的 `kind` | 道路、池塘、建筑、排除区 | 独立折线或闭合环 |
| PIPE_TRUNK / PIPE_MAIN / PIPE_BRANCH / PIPE_LATERAL | `network.segments[].kind` | 黄、红、绿三级及末端管 | 各段独立 LWPOLYLINE |
| DEVICE | `devices` 关联 `network.nodes` | 水源/阀门符号 | 各设备独立 CIRCLE |
| TEXT | 分区面积、总管/主管口径 | 顺分区方向的白底标签 | 各条独立 TEXT |

`drawing.visibleLayers` 控制 SVG 与 DXF 的显示状态，实体仍在 `layers` 中，不能借隐藏层删除工程数据。`drawing.annotations` 可控制目标对象的标签偏移、角度和显示，均只影响出图，不修改几何。自动排布避开其他标签和管线；空间不足返回 `label-omitted` 警告并省去该地图标签，供人工调整，不能画成重叠字。同修订已校核水力结果到来后，分区标签显示真实面积和该区流量；总管、主管、支管标注各自的**最大轮灌组流量**与建议/选定管径，不将不同轮灌组流量简单相加。图面缩写 `Q3.98 建Φ40` 的单位由标题栏说明为 `m³/h` 与外径 `mm`。完整管段清单保存在 `pipeSchedule`，纸面右侧空间足够时全部列出；地图上个别省略的标签仍可从清单查到。

## 导出

`renderSvg(drawing)` 生成纸张尺寸的矢量 SVG；`printHtml(drawing)` 使用明确的毫米尺寸，使浏览器打印得到单页 A4/A3/A1 PDF。`dxf(drawing, plan)` 输出 AC1018、`$INSUNITS=6`（米）的 model space DXF，模型坐标由 `frame.localToSource` 转为东/北 XY；分区、管段、设备与文字保持可分层编辑。DXF 不嵌入影像，也不包含 PDF 的标题栏、图例、北箭头；这些是纸张装饰，`assetManifest` 提供缺失引用。中国字用 DXF `\\U+XXXX` 转义，需在目标 CAD 中以支持中文的文字样式显示。

独立模块只负责图纸表达，不得把 PDF 颜色或线宽反推工程直径。若调用方请求的比例不足以容纳园区，返回 `scale-too-small` 错误并拒绝出图，避免裁掉工程对象；调用方应提示重选比例。

## 本阶段样本与验证

`tests/mountain_drawing.test.cjs` 使用八个彼此共边的不规则分区、道路、水体和水源样本验证结构、分层、标签、可见性、未校核、米制 DXF 与影像清单。`tests/mountain_flow_drawing.test.cjs` 使用完整八区管网，先运行 C 模块再将已校核结果交给 D，核对 17 条管段在 `pipeSchedule` 中逐条列出且地图保留全部八个区名。`tests/evidence/mountain-drawing/` 保存未校核 A3/A1 和已校核 A3 的 SVG、PDF、DXF 样本。浏览器打印的 PDF 经 `pdfinfo` 检查均为单页且纸张尺寸正确；A3 PDF 已渲染为 PNG 人工检查中文和标签位置。

当前样本是合成平地数据，尚非参考 PDF 的真实山地数据。真实 CAD 再导入、正射影像实图拼贴、真实道路/水体拓扑以及 A/B/C/D 完整串联须在后续集成验收；不得把本阶段样本测试记为 4D 产品验收完成。
