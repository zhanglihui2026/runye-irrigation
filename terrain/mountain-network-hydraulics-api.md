# 山地管网与水力计算 C · 独立接口草案

`mountain-network-hydraulics.js` 是无 DOM、无存储的纯计算模块。Node 用
`require('./terrain/mountain-network-hydraulics.js')`；浏览器先装载
`hydraulic-calc/hc-core.js`、`hydraulic-calc/design-core.js`，再装载本模块，
从 `window.RyMountainNetworkHydraulics` 调用。

```js
const result = RyMountainNetworkHydraulics.analyze(plan, {
  currentRevision: plan.revision
});
```

模块只读 `runye-mountain-plan/v0.1`，不更新方案、人工口径或旧管网字段。
输出 `schema='runye-mountain-hydraulics'`、`version='0.1'`、`designRevision`、
`status`、`missingInputs`、`errors`、`zoneRows`、`segmentRows`、`groupRows`、
`requiredHeadM` 和 `method`。结果修订与当前方案修订不一致时返回 `stale`，
不返回旧流量或旧扬程。调用方显示旧结果前仍应比较两者的修订号。
区、段、组每行带 `units` 和 `inputEvidence`，记录单位与输入字段来源；
段行还带 `missingInputs`。整体 `missingInputs` 汇总缺项，组行只列本组相关缺项。

## 连接模型

只承认相同节点 ID 的连接。恰好一个 `reservoir` 设备给出水源节点；
每区恰好一个 `zoneInlet` 指向 `valve` 设备和从阀门节点出发的 `branch`/`lateral`
管段。上游路径须按水源→`trunk`→`main`→阀门→支管的方向建立。
端点与所引节点相差超过 0.01 m 的管段不进入拓扑。图上相交、坐标接近但
节点 ID 不同，不会被自动连通；近乎重合的不同节点另报 `duplicate-junction`。
断路、重接、逆向或循环以结构化错误返回，并在 `zoneRows` 标出受影响区。
校验覆盖全部有效管段；即使尚未挂到分区，孤立环路、孤岛段及重复接入同一节点也会报错。

## 明确的计算输入

`operation.agronomy` 需要 `confirmed:true`、`plantingDensityPerM2`、
`emittersPerPlant` 和 `emitterFlowLph`。区流量按有效多边形面积（扣洞）乘这三项
并除以 1000 得到 m³/h。参数缺失时保留拓扑结果，流量为 `null`。
这些字段是 C 的明确输入约定，阶段 0 契约只冻结了 `agronomy` 对象的位置；
真实项目接入前须由用户确认种植与滴头参数来源，不可从图面像素猜测。

`operation.designLimits` 需要 `pipeSeriesMm`（外径数组）、`sdr`、`hazenC`、
`targetVelocityMps`、`maxVelocityMps`、`requiredInletPressureM`、
`sourceElevationM`、`zoneElevationMById`、`localLossMBySegmentId` 和
`safetyFactor`。SDR 必须大于 2，否则内径会成为零或负值，不能计算候选管径与扬程。
每段的局部损失必须显式给出，已确认无局部损失可填 0。
建议规格在已给标准系列中以流速不超过上限为硬条件，选最接近目标流速的
外径；同列保留候选流速、内径和沿程损失。计算委托 `RyDesignCore.pipes`、
`RyHcCore.hazen` 与 `RyHcCore.head`，不复制另一套公式。

显式的 `chosenOuterDiameterMm` 与 `manualOverrideReason` 保留在结果里，
不被建议值覆盖。人工值无理由、规格不在已给系列或超过流速上限时，
保留原输入并报告错误，不能宣称水力已校核。

`frame.engineeringEligible=true` 且 `basemap.calibration` 已校准、RMS 为
0–0.5 m，水力输入完整且拓扑通过，才可能返回 `hydraulics-verified`。
缺高程、入口压力、局部损失或校准依据时，`requiredHeadM=null`，
不得以 0 充当已知值。一个轮灌组断路不抹掉另一组已能计算的行结果，
但整体状态仍不能宣称全部校核。

## 与现行引擎的关系及限制

`operation.designLimits.groupFlowCapM3h` 为可选的单组供水流量上限；设置时须为正数。
逐组流量超限报告 `group-flow-exceeds-cap`，不能返回 `hydraulics-verified`；等于上限允许通过。

管路中途节点可登记实测 `elevationM`。除显式平地模式外，计算沿路径累计损失，
将已登记中间节点保持非负剩余压头所需的供水压头纳入选泵工况。
组结果 `knownHighPoints` 给出节点、高程、累计损失和供水后的剩余压头。
位置变化后待复核的沿路高程会阻断校核；重新确认后才恢复使用。
这只覆盖已登记节点，不证明整条管线的地形剖面已经完整测量；高点应先作为管路节点登记。

`segmentRows.lengthM` 使用与供水试算共用的管长算法：两端节点高程有效时，
按平面折线弧长与端点高差计算均匀坡度斜长，并返回 `horizontalLengthM` 和 `lengthBasis`。
端点高程不全时标记为平面长度假设；端点斜长估算并不代表中途起伏已完整测量。
T 接分段时可沿原坡段按距离比例产生接点高程，来源为 `interpolated-from-endpoints`，
并保存 `elevationInterpolation` 依据；这不是新的实测点。原依据被移动或重新登记后，
相关插值转为待复核，不能继续当作有效高程。
有管件清单的管段被拆分时，清单暂存原段、新段不重复复制，两段均标记
`fittingsNeedsReview`；分别核对归属并确认前，不认定正式水力校核通过。

本模块只复用现有水力数值原语；主程序 v1100 起的“扬程上限双向改径”
还在业务编排层，本模块没有复制该优化流程。因此当前建议是目标流速与
最大流速下的候选，不声称等同主程序的费用最优或扬程上限反推结果。
待水力引擎稳定后，应以同一输入对照主程序逐段流量、内径、沿程损失、
路径总损失，并明确采用哪一个建议管径策略，再进行页面接入。

可比的单区、单条支管场景（branchCount=1、branchF=1、局部损失为 0）已与
`RyPipePathLoss.calculate` 的路径损失数值对齐。当前每个分区入口的支管段按
承载该区全部流量的进水管计算；并联滴灌支管及滴灌带的分流与
Christiansen 系数尚未进入山地网络模型，不属于本结果的校核范围。

阶段 3C 的 G3 八区样本在专用测试中使用合成参数；这些值仅验证方向与
拓扑，不作为槟榔园真实设计依据。当前模块没有导入或绘制管线的 UI，
没有校验园区分区几何自身的合法性，调用前需由 A/B 和阶段 0 结构契约
完成相应检查。
