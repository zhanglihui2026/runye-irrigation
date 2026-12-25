/* Runye PWA v1. Increment VERSION when changing the offline shell. */
/* v1068-node-display-snap（生成施工图发布节点时同步显示层坐标，保证地图标记和主管显示/捕捉位置一致。） */
/* v1061-zone-edge-pipes-center-valves（自动主管/支管延伸至分区边缘以接续相邻分区；移除二次端点缩进并将边界策略纳入管线生成代际签名，旧几何自动重建；阀门保持分区实际几何中心，显示错位只作用于管线副本。） */
/* v1060-single-node-source（接驳点统一为三级 N-xx：地图吸附与轮灌连通只消费 RyTlNodes；旧二级 couplerNodes 仅保留存档兼容并移除入口/重复渲染。工作区底图克隆剥离简图中的节点与连线层，避免实时覆盖层重复绘制。） */
/* v553-network-owner-required: reject network snapshots without an explicit active-plot binding. */
/* v555-plot-scoped-bridge: keep network, hydraulic design, and overlay snapshots isolated by plot ID. */
/* v557-legacy-owner-read-guard: reject legacy snapshot fallbacks whose plot ID does not match. */
/* v558-map-projection-owner: bind main-page map projection reads/writes to the in-memory plot ID. */
/* v559-tab-plot-anchor: keep the active plot identity scoped to each browser tab. */
/* v546-terrain-transfer-tab-binding: reject terrain handoffs overwritten by another tab. */
/* v541-hydraulic-snapshot-binding: bind hydraulic designs to their source network and reject stale snapshots. */
/* v531-data-service-plot-store: resolve plugin plot references through the shared plot-library adapter. */
/* v427-archive-3d-iso: detach 3D preview and axonometric UI while retaining shared 2D pipe workspace and data. */
'use strict';
/* v1071-map-physical-truth（用户实测「手绘总管捕捉点精度有问题」：046ba7a 把 v1059 显示偏移副本搬上地图（runye-map-enhance 画 displayLatLng、节点标记画 displayLat、节点捕捉按 displayLat 命中）——可见管线/标记整体偏离真实位置 ±gap/2≈1m，而手绘总管落点、白色捕捉圈、轮灌演示寻路全按物理坐标算，两套口径混用 ⇒ 捕捉吸偏、画线贴不上标记、0.5m 接驳门禁挂。修复=地图回归「所见即物理」：管段画 sLL、节点标记画 n.lat/n.lng、捕捉命中物理坐标；设计画布偏移看图不变。 */
/* v1072-trunk-entry-restore（用户实测「总管-节点-主管-阀门-支管链路已成型仍提示尚未覆盖所有分区支管管路」：43158da 重写构图时删掉 v988→v989 总管↔主管贴近直连补边块、接驳全收紧 0.5m ⇒ 主管唯一入图口=施工节点 0.5m 双贴，12 主管 3 节点的真实地块预检放行而图断。恢复线体 2m 扫描 ≤5m 垂足补边（与 validateConnection 同口径），图语义=预检语义；v988 回归锁由红转绿。 */
/* v1073-design-view-map（用户拍板「直接把分区与管路的图传递过来」：主/支管物理重合的布局在真实坐标上必然叠成一条线——v1071 改回物理渲染后重叠重现。发布快照 routeGeometry 整体升级为设计页同款显示世界（管线/阀门锚点/施工节点全取 ppGetPipeDisplayGeometry 显示几何，平移不改线长）；地图线体/节点标记/捕捉命中/白圈/演示寻路自此单一坐标世界，命中=白圈=标记=所见=落点。trunk-snap 点命中返回命中位（修 v1064 时代白圈在物理位的错位残留）；map-flow-demo 补支管端点直连（带状布局跨行连接，主↔主管端点直连不覆盖）。network.segments.latLng 仍为物理（水力/裁剪口径不变）。 */
/* v1075-strict-node-link（用户实测「还是不行，是不是捕捉的容差小了？手绘总管没有捕捉到节点」：SNAP_PX 10→14px；节点类目标（main/seg-coupler）双倍半径 28px——节点是设计落点宁可多吸；进入绘制若捕捉未开启必须明说（snapOn 每次刷新回默认关闭，用户不知道要手动开）；演示拦截提示补可执行指引（删旧总管→开捕捉→沿图上管线重画）。 */
/* v1070-node-publish-bridge（v1069 弹窗暴露真实报错「施工节点未能与管线组成同一发布快照：p2ll is not defined」：破案——p2ll/toFrame/ln2ll 声明在管网反投 IIFE（if(publishToMap) try{(function(){...})()}）内部，而今日新加的发布块（routeGeometry/publishedNodes 冻结，同函数级作用域）直接引用 p2ll ⇒ ReferenceError ⇒ 发布必然失败、节点永远回传不了地图（此前 console.warn 静默所以无人看见）。修复：tlAutoGenerate 函数级 tlPublishP2ll 变量桥接（IIFE 内 p2ll 定义后赋值），发布块入口 var p2ll=tlPublishP2ll 并做空值校验（未就绪=基准/框线缺失，发布本就不该继续）。同函数级无其它 p2ll 引用点，var 提升无冲突。）→
/* v1069-node-resync（用户实测「② 分区与布管页面的节点不能回传给在线地图」：破案——几何签名变化时三处 RyTlNodes.reset() 把用户节点整表清空（inline-09 tlAutoGenerate 几何绑定块 / runye-map-partition capture 提交后 / ensureRestored 旧签名丢弃），而 live-sync 与「生成施工图」发布都从 RyTlNodes.list() 取节点 ⇒ publishedNodes 恒为空 ⇒ 地图永远没有节点，且用户节点在每次重新生成后无声消失。修复：①tl-nodes.js 新增 resyncGeometry()——节点按 pid+atM 参数迁移（M13「重算后重新投影」拍板口径）：atM 夹到所在管线新长度、pid 失效才剔除、persist 以新签名落盘（canonical 适配器 level3-node-signature-mismatch 校验照常通过而非靠清空绕开）；②inline-09 几何绑定块与 capture 提交后改调 resyncGeometry（reset 仅作兜底）；③tlGenerateDiagramToMap 发布失败不再静默 console.warn → alert 带原因；④tlPublishCurrentNodesToMapSnapshot 暴露 __tlNodesPublishState，地图端切页时对 network-stale 给一次性 tip 指引「点生成施工图同步」。）→
/* v1059-node-display-shift（用户实测「节点要捕捉到主管、可在主管上移动——现在实现不了了」：M13 偏移假象显示后，主管可见线体是 ppGetPipeDisplayGeometry 偏移副本（±gap/2），而三级叠加层（RyTlNodes 节点/连线/配件标记/改径套壳/标注/选中高亮）与二级接驳节点全部基于设计几何定位 → 节点整体悬空偏移量，拾取/拖拽投影也按设计线算 → 点不到、拖不中。修复=显示偏移统一口径：tl-workspace.js 增 dispShift 辅助层（dispShiftMap 取各管刚体平移向量并缓存、dispPts/dispPointAt 输出显示位、dispShiftUndo 鼠标显示位反算），节点/连线/配件/套壳/标注/高亮渲染与 pickAutoPipe/pickAutoFit/pickAnyPipe 命中、nodeDrag/fitDrag 拖拽全部换显示口径（缓存随 render 数据换代置 null）；plot-editor.js 二级接驳节点同口径——ppCouplerShiftMap（与 __ppDisplayGeometry 同链）+ ppCouplerProjectDisp（先按主管偏移反算再投影设计线求 s，s 弧长口径不变），2D 画布与 SVG 简图节点渲染加偏移向量贴显示线。刚体平移不改弧长，数据/水力/材料口径零改动）→
/* v1058-main-branch-offset-relax（用户实测「主管跟支管叠加显示」：像素扫描定位——部分列主管与支管完全重叠（配对偏移未生效）、部分列正常错开 20m。根因=ppGetPipeDisplayGeometry 配对/避让阈值过严：①平行叉积 0.02(≈1.15°)/横向重合 0.5m 过严，近似共线的主支管对漏配→双方都不偏移；②「相邻支管避让」把横向差 1~3m 的支管误判为邻管（异形地块边缘列形心逐分区微移），safeGap 被压到 1~3m→偏移量被吃掉。修复：配对阈值放宽（0.06≈3.4°、2.0m）+ 避让只对轴向投影真正并排的支管生效；node 探针验证形心漂移列恢复 20m 全间距、30m 独立管不动、1.8m 共沟管正常配对。纯渲染层，水力/材料口径零改动）→
/* v1057-m13-single-pipe-layer（主线任务 M13「自动管线单一可见绘制层与节点维护位置」：二级平面画布=自动管线线体唯一可见绘制层——取消 v875 同代抑制（二级恒画），二级渲染消费三级图面编辑覆盖（改长 effPts 几何/遮蔽 hiddenMap 灰虚线，渲染口径）；三级叠加 SVG 线体透明化（pipeBaseSVG 克隆 main-/branch- stroke 透明、阀门 data-tlvalve 组 opacity0、autoSVG 改长管线体透明只留长度标注、兜底自绘同口径）；简图阀门+连接管打 data-tlvalve 标记（简图本身不变）；接驳节点入口回归二级页（v982 下线后 M13 拍板恢复，pipeKey+桩号绑定+重算重投影不变）；失败不显旧版——v892 空结果保护与自动重算失败分支反转为清空自动管线+提示）→
/* [v1173-zone-handle-pick] 2026-12-13 用户反馈「点击拖住点附近就变成+点了」。根因＝顶点/中点 SVG 手柄同层渲染，事件只打到最上层元素，靠近顶点时常被中点抢走。修＝terrain-ui.js 新增 mountainPickZoneHandle(e)：对全部 [data-mtn-vertex]/[data-mtn-mid] 做 getBoundingClientRect 像素距离仲裁，视觉半径外 6px 内仍算命中，并给顶点 5px 优先分；pointerdown 按手柄属性分流为顶点拖动/中点插点。tests/v1173_zone_handle_pick 8 条锁仲裁契约与语法。 */

/* [v1172-keep-zone-resplit] 2026-12-13 用户反馈「分区之后能再次对分出来的区进行分区，但是不能对分区之后留下来的那个区进行分区」，并怀疑页面仍是旧拖画。真机+几何双向定位：v1171 把「点目标分区」同时当成折线第 1 个顶点，二次切留下来的区时先点它选目标、再从外侧起笔，折线形成「区内点→外侧点→回到区内→穿出」的折返尖刺，被 mountain-zone-geometry 的 polylineSelfIntersect 正确判 self-intersect，UI 只显示 invalid-split-line；同一区用单调线 splitCommit 成功，排除几何核心。修＝terrain/terrain-ui.js 新增 mountainSplitTargetPicked 事务：折线模式第 1 下点分区只选目标不落点，之后落点固定切该目标（首点落在相邻分区/空白也不跳目标）；进入/退出/取消/提交/撤空/重建都清状态，入口提示讲明两步。tests/v1172_keep_zone_resplit 12 条（含单调线成功 vs 折返线 self-intersect 根因锁）；真机 1→2→3 区成功、0 pageerror。 */

/* [v1171-zoneline-edit] 2026-12-13 用户拍板两项：①折线分区改成跟多边形一样的「逐点点击」（原为按住拖画、松开提交），逐点落线、双击/Enter 提交，首末两点穿出分区边界与地块边线形成交叉闭环 → splitCommit 切两块（几何算法未改）；②「分区线可编辑、移动点」对齐在线地图——选中任一分区显示全部边界顶点手柄（拖动改边界、共享点联动相邻区、拖到邻点合并删点）+ 每条边中点 ⊕ 手柄（拖/点即插点，落点投影吸附到边）。实现：terrain-ui.js 把 split 从拖画改逐点（pointerdown 落点、pointermove 只更橡皮筋、pointerup 不提交、Enter/Backspace 复用）、放开旧 pointerdown 重入守卫（旧守卫把 mountainCut 拦死→只落1点，同 v1166 多边形坑）、dblclick 加 pendingDbl 门控（避免浏览器把快速点两个不同点判成双击提前提交）、新增中点插点事务 mountainFinishMidInsert + 顶点拖到邻点合并；mountain-zone-geometry.js 新增 insertSharedVertex/removeSharedVertex/projectOnSegment（共享边联动、locked/洞点拒绝、逐区 validateZone + 面积守恒，与 moveSharedVertex 同口径）；terrain.css 补 .t-mountain-cut-pt/.t-mountain-mid 样式。★真机踩坑记录：逐点折线首版只落1点＝pointerdown 顶层旧守卫拦重入（v1166 同坑）；双击提交被「快速点不同点」误触发＝改 pendingDbl 只在原地重复落点才提交；单分区占满园区时拖角点被 area-not-conserved 拒＝几何层正确约束（共享边内部顶点拖动/插点则两区联动守恒通过）。tests/v1171_polyline_click_edit 29 条（含两个真 bug 回归锁 + 几何行为 + 语法门）；真机（msedge）4 点 Enter 切 1→2 区、中点插点两区 6→7 联动、共享边顶点拖动成功，0 pageerror。 */
/* [v1170-cut-hint] 2026-12-13 用户问「折线切分的逻辑是怎么样的，怎么样才生效？点击按钮后一直画虚线，也没有确认键」——答疑确认交互认知差：折线切分是「按住左键拖画、松开左键＝提交」（与多边形的逐点点击模式不同），用户逐点单击只会得到 1 个点被报「折线至少需要两个点」，表现即「一直画虚线、没有确认键」。补拖画中实时反馈（terrain-ui.js 两处 pointermove：svg + document fallback）：mountainCut 拖画时状态栏显示「折线切分：已画 N 点 · 松开左键提交（两端要画出分区边界外）· Esc 取消」，road/pipe 不受影响。切分算法语义（答疑口径，不改码）：切线两端穿出分区边界 → splitCommit 沿边界与切线遍历产出恰好 2 块闭合分区，原区保名、新区「分区X-2」自动选中、面积守恒；起点在分区内/没穿界/自交 → split-not-two-faces 等错误码并保持原分区。tests/v1170_cut_hint 4 条（两处提示串/mountainCut 门控/pointerup 提交语义锁/node --check）；全量 1042/1044（2 skipped，0 fail）。真机（8768+playwright msedge）：拖画中「已画 9 点/25 点 · 松开左键提交」→ 松开「分区切割完成 · 草稿修订 2」zones 1→2，0 pageerror；截图 tmp/_v1170_cut_hint.png。★探针两坑：起笔点在分区 bbox 上方 0.1h 会落到 SVG 外的工具轨上（pointerdown 不触发，状态栏停在入口提示）——起笔改用 bbox 左/右外侧的 SVG 空白区；起笔在分区内不穿界 → split-not-two-faces（正好当失败路径演示）。 */
/* [v1169-draw-ease] 2026-12-13 用户反馈「画多边形、任意线切分地块都不太好用，想办法让它更好用」。交互短板盘点＋六项改进（全在 terrain-ui.js/terrain.css，不动几何算法）：①Esc 取消任何绘制状态——此前 keydown 只绑了 Enter，mountainCancelDrawing 只在 pointercancel/blur/visibilitychange 触发，用户画错没有任何键盘逃生途径（grep Escape 零命中）；②Backspace/Delete 撤销上一个点（多边形逐点模式），撤空自动取消——画错一个点不再被迫全部重来；③实时面积预览（主线「先面积再定灌溉方式」）：多边形 ≥3 点时画布光标旁直接显示「≈ X.XX 亩」（MountainG.areaM2(已有点+cursor) 现算，面积与地图标注同源），画的时候就知道围出多大，不用提交后才发现面积不合适；④光标出界红警示：cursor 不在目标分区内（MountainG.pointInPolygon 判定）橡皮筋转红 + 状态栏「（光标在分区外，会被拒绝）」——合法预览绿（#047857 与分区色一致）、出界红（#dc2626），绿=能提交、红=会被拒，提前到落点前就看见；⑤状态栏实时进度：多边形绘制中 pointermove 显示「N 点 · 当前围出 ≈X.XX 亩 · 双击/Enter/点回起点闭合 · Backspace 撤销上一点 · Esc 取消」，操作方式随手可见；⑥起点闭合圈半径从硬编码 r=3（世界坐标，缩放后不可见/成大圆）改随 canvasView.w×0.008 自适应（min 3），模式入口提示讲清楚规则（折线「两端要画出分区边界之外」/多边形含 Backspace/Esc）。折线切割预览保持红色（切割=危险动作视觉）。tests/v1169_draw_ease 14 条（Esc/Backspace 绑定、出界判定 pointInPolygon、面积预览渲染口径、CSS 无 border-radius、node --check 语法门、geometry 行为锁：areaM2 接受裸环 + pointInPolygon 洞内=false——初版测试把洞外点 [50,50] 误当洞内期望 false，白失败一轮，构造点语义样例先核对坐标在哪个环里）；v1167 ⑧文案断言口径移交 v1169 新串；全量 1041/1043（2 skipped，0 fail）。⑦并发用户指令：地形模块左栏步骤导航按钮去掉「① ② ③ ④」圈号前缀（「没什么用，又不好看」）——只删按钮可见文本圈号，data-mtn-goto 编号属性与切换逻辑不动；tests/v1169 第⑧b 条锁按钮文本无圈号。真机（8768+playwright msedge）：入口文案含 Backspace/Esc → 界外移动 badLine=true+状态栏出界警告 → 界内 okLine=true 绿 → 3 点时 areaTip「≈ 0.91 亩」+状态栏实时面积 → Backspace「剩 2 点」→ Esc「多边形分区取消」zones 1 → 重画 3 点+Enter → zones 2 完成，0 pageerror；截图 tmp/_v1169_draw_ease.png。 */
/* [v1168-zone-first] 2026-12-13 用户定主线：山地模块「刚开始不要自动布置喷淋，初始时就是一个地块，我画任意曲线对地块进行划分，先把分区划分完、每个分区有面积了，再根据分区面积设定喷灌/滴灌，然后才算流量」。修＝①terrain/index.html 的 spOverlay（图上显示喷灌布置）去掉默认 checked——它勾着时 drawCanvas 会按全局默认参数（12×12、R=8.5）把整个地块铺满喷头+支管+干管+立管+辐射圆（v289 独立喷灌估算叠加层，与分区无关却抢了第一眼画面）；现在初始画布只有地块与分区，布置只在用户进第④步喷灌估算卡显式勾选才绘制（sprinklerLayout 门控未动，功能不退役）。②第②步「分区灌溉参数」每区行头部加面积徽标 .t-zp-area（分区名 · X.XX 亩），面积与地图标注同源（MountainG.areaM2(z.polygon)/666.67 现算），主线「先面积 → 再按面积定灌溉方式」在参数表里接通；terrain.css 补徽标样式（margin-left:auto 靠右、10px、无 border-radius）。③第②步状态提示改「第②步：先看各分区面积，再逐区定灌溉方式（滴灌/喷灌）并填参数；留空的滴灌区用全局默认值」。灌溉方式仍为滴灌/喷灌二选一（「其他灌溉方式」待用户给出参数口径后另立模式）。测试 tests/v1168_zone_first 9 条（spOverlay 无默认 checked / sprinklerLayout 门控仍在 / t-zp-area 渲染口径 / 提示文案 / CSS 无 border-radius / terrain-ui.js node --check 语法门——开发中曾把字符串拼接处截断出语法错误，pageerror 兜住才发现）；全量 1040/1042（2 skipped，0 fail）。真机（8768+playwright msedge）：注入 100×100 地块 → 设园区 → 初始画布 0 喷头/0 干管/0 支管/0 辐射圆 + spOverlay 未勾选；画内部三角形分区 → 真实点击导航切第②步 → 两行面积徽标「分区1 · 14.33 亩」「分区1-2 · 0.67 亩」（和=15.00 亩守恒）、cardHidden=false、状态栏主线文案，0 pageerror；截图 tmp/_v1168_zone_first.png。 */
/* [v1167-edge-hug] 2026-12-13 用户实测「多边形分区 遇到与地块线重合的边线怎么解决」（并确认「折线分区跟多边形分区都可以，只要能达到我想要的结果」）。v1164~v1166 的 splitByRing 要求环的所有顶点严格在父区内部、任何边不许碰边界——山地分区一边贴地块线（山脊线往往就是地块边）这个常态场景整个被堵死。修＝splitByRing 新增贴边路径：①顶点距父区边界 ≤ hugToleranceM（默认 HUG_TOL_M=3m，可 opt 覆盖）投影吸附到边界上（手画沿边线的米级抖动一并吸收，偏出边线 1m 也吸附回来）；②「两端都落在父区同一条边界段上」的边视为贴边共线段放行（跳过边采样与真交叉检查，projOnSeg 投影判定）；③余区不再一律以洞表达——把父区边界（在接触点处打断）与吸附环的无向边放进同一个边袋（pkey 1e-6 取整配对）、成对抵消后 count==1 剩余边按端点缝合成闭环，最大环为余区外环、落在其内的环作洞；不贴边时仍走 v1166 洞路径（行为不变）。余区与新分区来自同一份吸附坐标、互为精确补集，面积守恒天然成立（pieces 和 vs 父区面积显式校验保留）。④捏点拒绝：接触顶点若没有任何贴边共线边相连（只碰边界一点），余区在该点被捏成非简单面——边袋会把这种退化当成「外环+洞」放行，必须显式拦（ring-hug-failed/boundary-kiss）。⑤整圈贴边（吃光父区）、越界超容差、自交仍拒绝。UI 模式提示改「贴着地块边线画会自动吸附，画在分区外会被拒绝」。测试 tests/v1167_edge_hug 8 条（切角 L 形余区 6 顶点/抖动吸附/半岛环/内部环仍走洞/捏点拒绝/吃光与越界仍拒/两块都过 validateZone/UI 口径）；v1164 ②第三例（顶点压边）口径移交为合法贴边切割；全量 1039/1041（2 skipped，0 fail）。真机（8768+playwright msedge）沿地块角部带手抖贴边 4 点 + Enter → 「多边形分区完成」，余区 8 顶点 L 形实心环（7 顶点贴边、0 洞）+ 新分区 4 顶点（3 顶点贴边），0 pageerror；截图 tmp/_v1167_edge_hug.png。 */
/* [v1166-polygon-guide] 2026-12-12 修用户实测「我点击多边形分区没用呀，一点反应都没有怎么回事，具体应该怎么操作，我要对在线地图传过来的地块进行分区」。三层病根全修：①★真凶（v1164 潜伏）：多边形是「逐点点击」，但 pointerdown 入口守卫 `if (mountainCut || mountainPolygon || …) return` 在第一个点落库后把后续所有 pointerdown 拦死——第二个点永远加不上，画多边形分区根本画不出来（v1164 探针只验按钮接线没验真实画图，漏网）；修＝守卫放行 mountainPolygon && mountainMode==='polygon'。②★几何层（v1164 潜伏）：切出的三角形新分区外环＝余区洞环（同一条切割边界的共边形态），polygonOverlap 的包含检查（顶点落在对方外环内）先于洞检查，把「整体在余区洞里」误判成 interior-overlap ⇒ 多边形分区永远过不了 validateZone；修＝包含型命中先 ringsProperlyCross 排除真交叉，再用 ringSamplesInArea（顶点+边采样，locate 的洞语义：洞内='outside'、洞边界='boundary' 都不算实体命中）重判，整块住在洞里/与洞共边贴合不算重叠，大环套小环仍算重叠。③交互引导（弱反馈）：mtnPolygonMode 激活守卫（没建园区/没选分区）只往 11px 状态栏写小字＝用户视角「一点反应都没有」；修＝无园区时提示并闪光「当前地块设为园区」按钮（mountainFlashBtn）、多分区未选中时闪光状态栏（mountainFlashStatus）、单分区未选中自动选中（建立园区后必然只有 1 个初始分区，用户不知道还要先点一下地块）。操作路径：在线地图传地块 → 山地①步「当前地块设为园区」→「画多边形分区」（单分区自动选中）→ 在分区内逐点点击 → 双击/Enter/点回起点闭合。测试 tests/v1166_polygon_guide 8 条（守卫放行/闪光引导/单分区自动选中/geometry 层真实 UMD 三态：共边不重叠/洞外真重叠拦截/大环套小环仍重叠）；全量 1031/1033（2 skipped，0 fail）；真机（8768+playwright msedge）A 未建园区闪光指路、B 建园区后自动选中进模式、C 分区内 3 点+Enter → 「多边形分区完成」zones 1→2（分区1-2 · 1.0 亩高亮），0 pageerror；截图 tmp/_v1166_polygon_result.png。 */
/* [v1165-main-edit-icon] 2026-12-12 用户指令「主管编辑的按钮图标换下」：顶部工具轨「手绘主管」与「主管编辑」两钮并排，原先都按 BY_LABEL /主管/ 落到 main（直管+箭头）——并排两个同图标等于没有图标。修：mod/ry-icons.js 的 P 新增 mainedit（折线+四个顶点小圆，正是主管编辑态顶点手柄的样子；24×24 网格 / 1.7px 圆头描边 / currentColor，与全站图标同一支笔画），BY_ID 精确表登记 ppMainEditBtn:'mainedit'（BY_ID 优先于标签正则，decorate 幂等）；「手绘主管」仍走标签规则拿 main，不受影响。测试 tests/v1165_main_edit_icon 3 条（mainedit 存在且与 main 不同笔 / BY_ID 精确表登记 / 手绘主管仍拿 main 且 index.html 两钮结构未动）。 */
/* [v1164-mountain-workflow] 2026-12-12 用户实测「山地模块不对，我想实现的是在在线地图取得地块之后传递给山地规划，然后在山地规划中对地块进行多边形划分……我会告诉你每个分区的喷灌/滴灌的参数，这样你就可以计算分区流量了，然后再进一步算水力……左侧参数一大堆，感觉把好多参数混到一起了，乱」。三项拍板：自由画多边形 / 分步向导 / 每区可选灌溉方式。①左栏四步向导（①地块/分区 ②灌溉参数 ③画管路 ④水力计算）：只显示当前步骤的卡片，老 id 全部保留；独立喷灌估算与严格工程校核收进第④步，不再与基础参数同屏。②自由多边形分区：工具轨新增「画多边形分区」，逐点点击、双击/点起点/Enter 闭合；几何层新增 splitByRing()——闭合环内是新分区，原区变「外环+环作洞」的剩余区，越界/压边/自交/吃光父区全部拒绝；复用 validateZone + 保存/撤销/轮灌继承，原折线切割保留。★坑：开折线 cut() 的半边遍历会把内环吞成洞只返回 1 块（实测 100×100 内画 40×40 闭合环 pieces=1），所以必须单独走这条路径。③逐区灌溉参数：operation.zoneParams 按 zoneId 存 {mode:'drip'|'sprinkler',…}；mountain-flow-demand 按区算流量（喷灌＝面积/(S² 或 0.866S²)×单喷头流量），老全局 agronomy 无 zoneParams 时逐字节兼容；network-flow / 汇总 / 水力全部消费新口径。④顺手修 v1163 抬号坑：资源 ?v= 只换了数字留下 -terrain-panel-font，而 sw VERSION 是 -node-cross-fitting，36 条版本一致性闸门红；本版起构造脚本 OLD/NEW 一律用完整串。⑤测试 tests/v1164_mountain_workflow 5 条（闭合环切区/越界拒绝/滴喷混合流量/老口径兼容/四步与逐区控件接线），npm test 1020/1022（2 skipped，0 fail）；真机（8768 + Edge CDP）四步切换、2 区逐区表、滴灌→喷灌切换并应用、水路未连通提示均正常，0 页面异常；截图 tmp/_v1164_terrain_step2.png、step3.png。 */
/* [v1163-node-cross-fitting] 2026-12-12 用户实测「节点点击右键除了三通阀门这些配件以外，还要增加四通」。四通按三通同级的**工程量标记**处理：只进材料清单与工程量汇总，不进水力计算、不参与轮灌演示连通判定。①单一数据源 tl-workspace/tl-nodes.js 的 FITS 增 {k:'cross',label:'四通'}（放在三通之后）——节点面板勾选框/数量输入/节点角标/fitTotal()/bom()/bomText()/localStorage 持久化全部随 FITS 遍历自动涵盖，老快照缺 cross 键按 0 处理。②在线地图 mod/online-map.js 节点下拉增「四通」，可插入带 cross 标记的节点；放置成功提示与地图节点气泡配件摘要同步。③材料表两处真源同步：mod/inline-09.js 的 ndOrder 增 cross、ndBump('cross','四通（节点）',规格同三通)；runye-material-audit.js 的 nodeFittingBuckets() 同步读 fittings.cross（这是材料表第二真源，漏改就会出现两个入口数量打架）。④mod/material-table.js 的 nodeFit-* 单价兼容正则纳入 cross，避免价格输入丢值。⑤回归：新增 tests/v1163_node_cross 5 条（真实 UMD 跑 addAt/bom/bomText/持久化/面板 DOM 渲染、第二真源显计数、地图下拉与提示、材料表两处同步）；同步 v1131「阀门节点 bom 零值集合」与 v1143「地图配件摘要顺序」两条旧断言的键集合；npm test 1015/1017（2 skipped，0 fail）。 */
/* [v1162-terrain-panel-font] 2026-12-12 修用户实测「山地规划左侧面板的文字格式不对，按照分区与管路左侧面板的格式改到位，比如说计算分区流量 设置组别 这些按钮 怎么能比其他文字大呢，那是不对的，看起来不整体」。实测（真机 computed style）：本栏正文（#mtnDesignCard .t-sprow / 其中 label / .t-spgroup 分组条 / #mtnFlowSummary / #mtnHydraulicSummary / 卡片 summary）全是 11px，而 #mtnFlowApply（计算分区流量）/ #mtnGroupApply（设置组别）/ #mtnSizeApply（初选管径）/ #mtnHeadApply（试算供水压头）/ #mtnHydraulicVerify（水力校核）/ #btnSendHome（回传主页）/ #btnClear（清空）全是 **13px** —— 断层来源是 runye-typography.css 的 `button:where(:not(.topbar *)){font-size:13px!important}` 把 .t-btn 的字号顶回去，而 terrain.css 里 `#mtnDesignCard .t-btnrow .t-btn{font-size:11px}`（无 !important）压根斗不过它；.t-btncol 之所以正常（11px），是因为 v535 时期就给它写了 `font-size:11px!important` 的专门规则。修：terrain.css 在 .t-btnrow 定义之后新增一条统一规则 —— `body.t-page .t-side .t-btn` / `#terrainSection .t-side .t-btn` / 两者的 `.t-btnrow .t-btn` 变体，统一 `font-size:11px!important` + `min-height:26px` + `padding:4px 10px` + `line-height:1.35`，口径直接对齐「② 分区与布管」左栏（那里按钮实测就是 11px / 高 26px，正文也是 11px）；禁用态透明度补一条只为保持原有视觉。真机复测：左栏 24 个按钮全部 11px（除 ㎡/亩 单位切换与 RTK/DTM/DSM 分段选项，那两类是 12px、与主程序同名控件一致，属控件而非按钮），被点名的五个按钮全部 11px / 高 26，与「滴带距」「分区流量」等同号，整栏无断层；0 页面异常。测试 tests/v1162_terrain_panel_font 4 条（11px 且必须 !important / 正文基准三处仍 11px / 五个按钮确实在 .t-side 内 / 左栏任何 .t-btn 规则不许再出现 13px）＝全量 1010/1012（2 skipped，0 fail）；lint 仅既有 4 处。截图 tmp/_fs_mtn_before.png（改后实机）、tmp/_fs_pipe_ref.png（分区与管路左栏参照）。 */
/* [v1161-apply-refresh] 2026-12-12 两条用户实测收口。①「管径反推面板打开之后 选择一个管径之后点击应用，动画演示面板应该切换，现在不切换」——根因连锁三层：a) tlApplyEconCombo 在「一处都不需要改」时直接 return「这一组与当前管径相同，无需应用」⇒ 水泵与演示一个都没重算，用户点的恰好是等于当前图面口径的那行（蓝行），于是看到「点了没反应」；b) 同一次应用成功后**没有把基线同步到现场**——手绘总管 revision 已 +1、各 pid 的 from 也变了，而 advice 里仍是反推那一刻的旧值 ⇒ 用户「这行点用、那行点用」连着比时，第二次被修订校验误判成「手绘总管已变化，请重新比选后再应用」（这正是本面板的核心用法）；c) 界面侧应用成功后调 reset() 把 advice 置空 ⇒ 第二次点「用」静默什么都不做。修：口径相同也重算（tlPumpUpdateRun + RyMapFlowDemo.refresh，回执 ok:true/unchanged:true/changes:[]）；成功后 syncAdviceBaseline() 就地同步 baseCalibers / trunkRevision / design；界面不再清 advice，只同步 chosen 与按钮态，并对 unchanged 单独出一句「当前已是 Ø…，口径无需改动；水泵扬程与演示已按它重算」。②「经济比选那个功能取消吧，现在看没啥用」——左栏比选块（比选按钮 / 应用推荐 / 结果区 / 标题）整块下线，setupEcon 里 pct/money/lineOf/render + 两个按钮绑定 + 逐区表分支全部删除，右缘明细卡只剩「管径反推」组合表；mod/econ-balance.js 与 tlEconBalanceAdvice / tlApplyEconCombo 保留（反推仍在用 combos/rank/apply，钱口径只是没有界面入口）。③测试：新增 tests/v1161_apply_refresh 4 条（口径相同必须重算不许 return 失败 / 演示卡现算 + refresh 重画 + unchanged 回执 / 比选四处不许残留而引擎能力必须保留 / 标签与标题只剩管径反推）+ v1157 ②⑥⑦⑧ 与 v1160 ⑦ 口径移交（比选 UI 下线、表头改组合表、比选文案禁止残留）＝全量 1006/1008（2 skipped，0 fail）；lint 仅既有 4 处（bootstrap.js 解析、tl-workspace.js 三处不可达）。④真机 e2e（8768）：反推 16 组 → 右缘点「200/160/140 用」= 已应用改了 6 处，演示卡从「总管 Ø110 · 需求扬程 40.29 m」变为「总管 Ø200 · 需求扬程 30.58 m」（cardChanged=true）、水泵 36.12→33.51 m → 再点「160/140/90 用」= 后验失败「已全部回滚」（不再被修订校验拦下，连续比成立）→ 再点左栏「应用这组」（当前已是该口径）=「当前已是 Ø200/Ø160/Ø140，口径无需改动；水泵扬程与演示已按它重算」→ 50/50/50 强应用 = 整笔回滚且口径复原（restored=true）；右缘标签「管径反推」16 行、6 列、0 页面异常。截图 tmp/v1161_apply_demo.png。 */
/* [v1160-od-head-probe] 2026-12-12 主线换向：「管径 → 反推扬程」（用户原话：「比选最好是分几档……经济比选虽然重要，但是受材料价格影响，我用 PE 管道 PVC 管道得到的结果可能都不一样，所以这种经济比选意义不大，我实际想要的就是通过管道数值反推扬程。现在我们的逻辑是限定扬程之后可以反推管道直径，但是想反推完之后，我还可以通过进一步的改变管道的直径来再次测算扬程，比如支管我可能选在 110 125 140 或者 90 做实际对比，主管同样我可能选择几个直径做对比」）。①纯计算层 mod/econ-balance.js 升 0.2（向后兼容，默认行为即 v1157）：新增 explicitTiers(档位去重/升序/越界剔除) + combos 支持 options.tiers（用户点名哪几档就算哪几档，不再机械 ±N）+ rank 支持 orderBy='head'（按扬程升序、并列取功率更小；不筛 annual、不给节省额——没有共同的钱口径就不编一个）；econ-balance 的 schema 仍 runye-econ-balance。②引擎 mod/inline-09.js 的 tlEconBalanceAdvice 加两个开关（不给即 v1157 原行为）：opt.tiers / opt.orderBy==='head'；反推模式下**不扩档**（用户点名的对比不许被污染）、**不按流速剔榜**（超 2 m/s 是事实，行上仍带 maxFrontMainV 供界面标橙）、显式档位不参与「离设计最近」截断（上限 240→1000）；返回值新增 orderBy / systemHead（= 各组最不利 head，即全系统所需扬程，含提升高度/滴灌带压力/过滤/余量/安全系数，直接可比对水泵扬程）/ tierLists（实际参与的三档，界面回填用）。★修一处 v1157 遗留误报：机械窗口是从「当前口径」往外取的，当前口径违反 支≤主≤总 时（实测 手绘总管 Ø110 / 图面主管 Ø160）总管窗口全落在主管档之下 ⇒ 组合为空 ⇒ 界面报「所有组合的分区路径都缺失（未知区）」，真凶是层级不匹配；现在机械档为空时先把基准口径按层级抬正（总≥主≥支）再取一次窗口，并新增空组合专属文案「这几档凑不出「总管 ≥ 主管 ≥ 支管」的组合」。③界面 mod/map-flow-demo.js：左栏在比选块**上面**新增「管径 → 反推扬程」（三行档位输入 总管/主管/支管，逗号分隔；#mapOdProbeRun 反推扬程 + #mapOdProbeApply 应用这组）；留空＝引擎按当前口径上下各取一档（3 档/层，因为 6 档会出上百组、左栏与明细表都装不下），算完把实际档位回填到输入框（用户下次在真值上改，不用对空白猜）；结果区写「扬程最低 + 档位 + 共 N 组 + 与当前口径差多少 + 超速组数」；原比选块标题改「经济比选（参考）」并整体降位（钱受 PE/PVC 单价影响，用户明说意义不大）。右缘第三张卡由「比选明细」改「管径反推」（mod/map-right-drawer.js 的 DEFS label），同一张卡按 result.orderBy 分支：反推 → **组合表**（口径/扬程/总损/总·主流速/kW + 每行「用」，扬程升序，超速行橙、当前口径行蓝，最多列 60 行并注明），比选 → 原逐区表；表格每行的「用」走面板级事件委托（表每次整块重建，逐行绑必漏）→ 直接调 tlApplyEconCombo，应用后水泵扬程随之重算（用户要的「回写水泵」就是这条既有链路，含修订校验与整笔回滚，不新写第二套写库逻辑）。④测试 tests/v1160_od_head_probe 8 条（显式档位与层级/按扬程排不筛 annual/引擎默认不变/反推不扩档不剔榜/字段齐全可复用 tlApplyEconCombo/扬程口径单一出处/界面三输入与组合表与事件委托/档位无上限但过层级筛）+ v1157 ③ 排序口径移交（比选=只在可行组排、反推=全量按扬程）；全量 1002/1004（2 skipped，0 fail）；lint 仅既有 4 处（bootstrap.js 解析、tl-workspace.js 三处不可达）。⑤真机 e2e（8768 本地）：按真实顺序种地块→手绘主管→生成施工图→写手绘总管→回地图（gate=pass/connected，5 组 5 区）→ 留空直接点「反推扬程」=18 组，档位自动回填「总140/160/180 · 主140/160/180 · 支110/125/140」，扬程最低 Ø180/180/140 · 33.4 m（管损 3.2 m）· 12.33 kW，9 组超 2 m/s 标橙 → 改输入为 总160/200 · 主140/160 · 支90/110/125/140 再点 = 16 组（2×2×4 全过层级），最低 Ø200/160/140 · 33.5 m · 12.36 kW → 右缘「管径反推 · 16 组」302×559、表头 口径/扬程/总损/总·主流速/kW、16 行 → 点首行「用」= 已应用 Ø200/Ø160/Ø140（改了 6 处口径），手绘总管 dn 110→200、水泵扬程 36.12→33.51 m（★回写水泵成立）→ 再拿 50/50/50 强应用 = 后验失败「已全部回滚」且 dn/manualCals 双双复原（restored=true）、0 页面异常。截图 tmp/v1160_od_probe_bar.png、tmp/v1160_od_probe_panel.png。 */
/* [v1159-econ-panel-empty] 2026-12-12 修用户实测「刚才试了一下 怎么这个面板怎么无法打开？」（比选明细，v1158 新加的右缘第三张卡）。①根因：v1158 的 toggle 把「未选中总管」那道守卫照抄了一份到 econ —— data-ry-has-data !== '1' 就 flash 提示 + return。但两张卡的空态性质相反：trunk 的空态会被宿主（online-map 的 syncTrunkPanel）立刻 hide，弹出来闪一下就没，所以必须先拦住；比选明细的空态是一张**稳定的提示卡**（写着该去哪点、带一个入口按钮），拦下只让用户看到「点了没反应」（提示文案还藏在 hover 才出现的 title 里）。②修法：删掉 econ 守卫，允许展开空态卡（改在 mod/map-right-drawer.js 的 toggle，附注释说明两卡空态为何不能同一套）；标签加 is-empty 弱化态（sync 里读 data-ry-has-data），用户一眼看出「还没算」；MutationObserver 的 attributeFilter 由 ['hidden'] 扩到 ['hidden','data-ry-has-data','data-ry-has-trunk']（否则比选完成后标签停在弱化态）；reanchor 改无条件 sync(d)（收起态也要刷标签表现），但位置仍只在展开态动（免得下次展开前先闪一帧）。③宿主侧（mod/map-flow-demo.js）：空态卡多加「去点『比选』」按钮（#mapEconJump）—— 点它把左栏 #mapEconRun 滚进视野（scrollIntoView block:'center'）+ is-flash 高亮 1.6s，因为左栏比选按钮在地图页底部、常在视口外，让用户自己翻找不靠谱；文案统一为「先点左栏「比选」」。④测试：tests/v1157_map_econ_balance ⑧ 三条口径移交（不再断言拦下 → 断言不许拦下、is-empty toggle、observer 白名单、reanchor 只在展开态 anchor）+ 新增空态入口三条；tests/map_right_drawer ③ 的 attributeFilter 断言口径移交给 v1159（原「只监听 hidden 即可」已不成立）＝8 条 + 原有全绿；全量 994/996（2 skipped，0 fail）；lint 仅既有 4 处（bootstrap.js 解析、tl-workspace.js 三处不可达）。⑤真机 e2e（8768 本地）：未点过比选直接点右缘「比选明细」→ panelHidden=false、display=block、rect{1262,89,302×122}、tabOpen=true、正文「还没有明细。先点左栏「比选」…去点「比选」」、标签带 is-empty；点「去点『比选』」→ flashed=true、runRect{81,834,44×26} 已滚进视口；随后正常比选 → 面板 302×300、5 行、应用「已应用 Ø160/Ø160/Ø90（改了 6 处口径）」、is-empty 撤销；0 页面异常。截图 tmp/v1158_panel_empty_crop.png。 */
/* [v1158-econ-detail] 2026-12-11 v1157 管径经济比选的「明细」上屏：用户要求「放在右侧面板，总管参数下面，跟总管参数面板、图层面板处理方式一样」。①右缘抽屉登记第三张卡：mod/map-right-drawer.js 的 DEFS 追加 { key:'econ', label:'比选明细', sel:'#mapEconDetailPanel', inMap:false }，顺序排在 trunk 之后（右缘标签自上而下＝图层 / 总管参数 / 比选明细），复用同一套语义：默认 hidden、点竖排标签展开再点收起、展开态深绿底、贴标签左侧 right:36、与另两张卡互斥（open 时 closeOther 同步刷标签）、内容变化后用新增的 RyMapRightDrawer.reanchor(key) 重锚回右缘（只在展开态动位置，收起态不碰以免下次展开前闪一帧）。②守卫沿用「未选中总管」那条：data-ry-has-data 不为 '1' 时点标签只 flash 提示「先点地图左栏「比选」，再打开明细面板」，不硬弹空面板（空面板比不弹更让人迷惑）。③面板本体由 mod/map-flow-demo.js 的 setupEcon() 建（#mapEconDetailPanel，.ry-econ-panel，挂在 #onlineMapSection .map-wrap，与总管参数面板同一坐标系），一进页面就建好并给执行提示「先点左侧「比选」——算完把推荐组合的逐区流量/扬程/三段损失列在这里」，比选成功后再 fill。④表内容：推荐行（Ø/Ø/Ø · 扬程（管损）· kW · 年均）+ 逐区表（区 / 流量 m³/h / 扬程 / 总损 / 总管 / 主管 / 支管，总损＝三段之和，扬程并列不混淆）+ 脚注（最不利区、参评 X/Y 组、超 2 m/s 未参评数、是否扩档），最不利区整行橙色；面板宽度 302px、紧凑 10~11px，不写 border-radius（全站方角兜底会压掉）。⑤测试：tests/v1157_map_econ_balance ⑧ 新增（标签顺序在 trunk 之后 / 选择器一致 / 未比选拦截文案 / reanchor / 面板默认收起与 data-ry-has-data 0→1 / 七列表头 / 最不利标记 / 关闭接线 / 收起彻底隐藏 / right:36 / 禁 border-radius）＝8 条；全量 994/996（2 skipped，0 fail）；lint 仅既有 4 处。⑥真机 e2e（8768）：右缘标签 ['layer','trunk','econ']，点「比选明细」展开 rect{302×300}、5 行（5 区 88.00 / 36.83 / 6.28 = 3.48+1.99+0.80，橙色），标题「比选明细 · 5 区」，脚注「最不利 5 区（36.83 m）· 参评 70/140 组（70 组超 2 m/s 未参评）· 已扩上档 6 档」；点「总管参数」（本场景未选中总管）只闪提示、明细保持展开；0 页面异常。截图 tmp/v1158_econ_detail.png。 */
/* [v1157-econ-balance] 2026-12-11 大田水力细化的第一件：「把动画演示里每区的扬程/流量在水力校核里再处理，改总管/主管/支管直径，找到管道经济 + 扬程损失小的平衡点用于施工」。★边界与山地无关：C（terrain/mountain-network-hydraulics.js）是山地自有管网模型、本版一行未动；本版只在**大田主链路**上加比选，两件事各是各的。①新模块 mod/econ-balance.js（纯计算 UMD，唯一口径来源）：tierCandidates(设计档下 3 + 自身 + 上 2，minOd/maxOd 硬边界)、combos(三层笛卡尔 + 强制 支≤主≤总)、materialCost(逐档长度×单价，缺长度/缺单价点名)、annualCost(mat/折旧年限 + kW×小时×电价)、rank(年均升序、并列取管材更省，附 designRow/saving/savingPct)、label(Ø/Ø/Ø)。②引擎 mod/inline-09.js：tlEconBalanceAdvice(groups) 吃 computeThreeLevel + tlMapGroupHydraulicsOf（与轮灌演示同源路径，不另写估算），pid 全集含段总管切片 main:<n>⇒main-<n>、材料只算图面实管、支管材料长走 tlFigParamLines、功率走 RyHcCore.power + 设计侧 efficiency、单价 tlPipePriceByOd（覆盖层优先）、假设读 runye_tlEconAssum；★可行性口径：统一手口径的 2.0 m/s 硬上限（与应用后验同一条不等式）**先出榜**再排序 —— 否则会推荐一个点「应用」就被回滚的组合；一组都不可行时才把上档扩到 6 档重算（widened 留痕，界面说清），全扩完仍不可行则如实 noFeasible；★当前口径违反「支≤主≤总」时它压根不在候选集内 ⇒ designOrderViolation 点名「不作比较基准」而不是静默无比较；试算阶段零写入。tlApplyEconCombo(advice, combo)：geometryKey/areasKey 双校验 ⇒ 总管（手绘实物）走 RyMapHost.setTrunkOd（带 projectId/revision 校验，无手绘总管时落 tlManualCals.front）⇒ 主管/支管 AE.beginBatch/setCaliber 批量 ⇒ 后验各组扬程 + 总管/主管流速 ≤2.001 ⇒ 任一不过整笔回滚（clearCaliber 清脏值、setTrunkOd(trunkBefore.dnById,true) 逐段复原、manualCals 还原）⇒ 成功 tlPumpUpdateRun + RyMapFlowDemo.refresh。③界面 mod/map-flow-demo.js：抽取 demoGroups(d) 供「分区扬程上限」与比选共用同一份分组；setupEcon() 幂等绑定 #mapEconRun/#mapEconApply/#mapEconResult，result 用 pre-line 分行，文案压到「一句结论 + 一句比较 + 一句流速/参评数」以适配左栏 ≈200px。④测试 tests/econ_balance 6 条（单层候选/组合层级/管材费缺项/年均式/排序并列/label）+ tests/v1157_map_econ_balance 7 条（装载顺序与 CORE/界面三控件/数据源与钱/诚实不写库/应用回滚/界面接线/流速可行性与扩档与层级违规）＝13 条；全量 993/995（2 skipped，0 fail）；lint 仅既有 4 处（bootstrap.js 解析、tl-workspace 三处不可达）。⑤真机 e2e（8768 本地）：按真实顺序种地块→地图选中（currentMapPlotId 是闭包变量，只有点「进入」才赋值）→手绘主管→生成施工图→按主管端点写手绘总管→再生成→whyNot()=pass/connected（总管 330 m）→点「比选」=推荐 Ø160/Ø160/Ø90 · 扬程 36.8 m · 13.59 kW · 管材 31890 元 · 年均 14583 元（原窗口不可行 ⇒ 已扩上档 6 档；参评 70/140 组，70 组超 2 m/s 未参评；当前 Ø110/Ø160/Ø125 违反支≤主≤总、不作基准）→点「应用推荐」=已应用（改了 6 处口径），trunkRevision 2、dn 160、manualCals.front 160→再拿 50/50/50 强行应用=后验失败「已全部回滚」且 front/dn 双双复原（restored=true）、0 页面异常。★三个踩过的坑：__runyeGeoBase 必须是 {refLat,refLng}（写成 {lat,lng} 会让反投整段抛「地图坐标基准缺失」，表现为「没有可核验的管路快照」）；RyMapHost.projectDesignPointForPlot 返回 [lat,lng] **数组**（写 .lat/.lng 会静默得到 null，总管整条被 schema 判废 ⇒ no-trunk）；RyPlotLibraryStore 只认唯一 id 匹配，auto-current:<id> 副本会让投影静默返回 null。 */
/* [v1156-mountain-hydraulics] 2026-12-11 接工作包 C（管网水力），完成「先接 D、再接 C」的第二步：terrain/mountain-network-hydraulics.js 逐字取回（不改其计算与表达语义）——analyze(plan,{currentRevision}) 出 runye-mountain-hydraulics/v0.1，status 四态 hydraulics-verified / network-valid / unverified / stale，附 zoneRows / segmentRows / groupRows / requiredHeadM / missingInputs / errors。接线四处：①terrain/index.html 在 hc-core / design-core 之后、terrain-ui.js 之前加载（复用 RyHcCore.hazen 与 RyDesignCore.pipes，不复制第二套公式）并收编进 SW CORE；②参数卡「山地分区与管网参数」新增「管网水力校核（C）」组：种植密度、每株滴头数、种植与滴头参数已核实（勾选才置 confirmed:true）、外径系列（逗号分隔 mm）、SDR、Hazen-C、最大流速、安全系数、水源高程、逐段局部损失，加「水力校核」按钮与结果区（#mtnHydraulicSummary）；③terrain/terrain-ui.js 以「先存输入（抬 revision）→ 再在新修订上 analyze」为顺序，plan 走 RyMountainPlanAssembly.planReadiness，status / 缺项 / 错误 / 分区 / 管段 / 轮灌组逐行上屏，requiredHeadM 为 null 一律写「未知（缺输入或存在错误，不能以 0 计）」；④出图升级：D 只在「同修订 + hydraulics-verified + designRevision 一致」时拿到水力 ⇒ status=engineering-network（工程图），否则仍 build(plan,null) ⇒ schematic-unverified 并强制标注「规划示意图 · 水力未校核」。★口径：高程只取节点实测——水源=唯一 reservoir 设备节点、分区=zoneInlet 阀门节点（与 mountain-head-loss 的 withElevation 同口径），没录高程就是缺项，绝不拿 0 顶替；逐段局部损失按段显式写入（统一值逐段展开，0 表示该段确无），空白=未填不写键；confirmed 只能由人工勾选置 true，不默认。★红线：缺项或报错时绝不宣称已校核；方案修订一变，面板即标「水力结果已过期」且过期结果不被出图采用（派生读数，不改结果本身）；「种植密度×每株滴头数」与「滴带距/滴头距」折算值相差 >10% 只提示不改数。测试：C 自带 21 条 + v1156 接线 8 条（装载顺序/CORE、控件与不预填 0、装配口径、先存后算、四态与未知、出图三条件、过期、功能 verified→engineering-network 与去 confirmed→network-valid 且 requiredHeadM=null）；v1155 第④条口径移交（固定 build(plan,null) → 「同修订已校核门槛 + 降级分支仍在」）；全量 980/982（2 skipped）；lint 仅既有 4 处（bootstrap.js 解析、tl-workspace.js 三处不可达）。★待办：C 的真实工程输入（种植密度/每株滴头数/滴头流量/管系列-SDR-Hazen-C）须用户按项目实际确认后才会出「已校核」结果；未确认前一律 network-valid + 缺项清单。
/* [v1155-mountain-drawing] 2026-12-10 山地模块接入核查后的收口：主链路（导航→山地页→9 个山地模块→工具轨→回传→主页接收）本已完整可用（v1147 起），未接入的是另一会话按设计隔离的三项成果（网络水力 C、出图 D、独立演示页）。按用户「先接 D、再接 C」推进，本版只接工作包 D：terrain/mountain-drawing.js 逐字取回（未改其计算与表达语义）——build(plan,hydraulics,options) 出 runye-mountain-drawing/v0.1，renderSvg / printHtml（单页纸张 PDF）/ dxf（AC1018、$INSUNITS=6 米、东-北 XY）。接线三处：terrain/index.html 在契约校验器之后加载该模块（UMD 依赖 RyMountainPlanContract）并收编进 SW CORE；工具轨新增「出图」组（纸张 A4/A3/A1 + 出图预览 + 导出 DXF）；terrain/terrain-ui.js 以 RyMountainPlanAssembly.planReadiness（项目身份 + 园区 + 底图校准证据 + 几何有效）为唯一门槛，缺项如实报缺、不出半成品。★红线：C（管网水力）尚未接线，一律 build(plan,null) ⇒ status=schematic-unverified，图纸强制标注「规划示意图 · 水力未校核」，绝不冒充工程图；DXF 修订与方案不一致时适配器返回 null，拒绝导出旧图。测试：mountain_drawing 6 条（模块自带）+ v1155 接线 5 条（装载顺序/CORE、工具轨三控件、门槛有牙、无水力必降级且图上标注、导出与修订拒绝）；v1147_mountain_toolbar 分组数口径移交（恰好 3 组 → ≥3 组且出图组必须在）；真机 e2e：出图 A3 横向 1:1000（@page 420×297mm，含未校核标注）、DXF 4605 字节 / 15 条 LWPOLYLINE / 21 条 TEXT / AC1018 / $INSUNITS=6；全量 951/953（2 skipped）。 */
/* [v1154-main-snap] 2026-12-10 手绘主管吸附对齐手绘总管参数（用户「手绘主管的捕捉似乎不那么灵敏，按照手绘总管的相关参数来要求手绘主管的节点参数吧」）：旧口径 ppSnapValveAt(p,2) 是固定 2 米、只吸阀门，本项目比例尺 0.598~1.5 m/px 下只有 1.3~3.3px，点不准就不吸；总管同一块地是 RyTrunkSnap 的屏幕像素 SNAP_PX=14、节点类 ×2=28px、PRIORITY 表。改为 ppSnapPxToM(按 transform 把像素折成米，横竖取几何平均) + ppArcPointAt + ppSnapMainAt：容差直接读 RyTrunkSnap.SNAP_PX/COUPLER_PX_MULT，优先级读 PRIORITY(main-coupler 0 < trunk-vertex 3 < valve-node 5 < branch-start 6)，打分 score=prio*1e6+d；目标四类=N-xx 施工节点(pid+atM 在设计/显示折线同一弧长，旧存档自动主管上的节点跳过)/已绘主管端点拐点/分区阀门(带 vi)/支管起点；落点、hover 预览、拖顶点三处同函数(v852 原则)。落点写设计位、返回 dx/dy 供渲染：白圈与 hover 高亮环改贴显示位(阀门有 gap/2≈10m 避让)，段长/总长按真实落点算并显示「吸附「阀门/施工节点/…」」；manualMeta 只收阀门吸附(收线 + ppMainEditCommit)，否则重锚查不到 valves[vi] 判 stale 弹「不跟随」；ppSnapValveAt 删除。测试 tests/v1154_main_snap 7 条 + 口径移交 v1133/v1135/v1136/v1138/v1143；真机探针 mpp=0.598/14px=8.37m/28px=16.74m、hover 环蓝色像素 0→125、10px(≈6m)落点精确等于阀门设计位、40px(≈24m)不吸。全量 940/942。 */
/* [v1153-canonical-legacy-mains] 2026-12-08 修用户截图弹窗「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」——改任一分区参数（角度/面积/数量）就弹一次并清空全部管线。根因：v1138 主管手绘化后 network.mainPipes 只有「用户手绘（运行时 manualMeta 有注册）」与「旧版自动生成（无注册，v1150 起 ppSetState/ppApplySlot 入口即洗，同时重建 pipeIds.main、清 hiddenPipes.main）」两种来源，而旧存档的**规范设计 canonical** 里仍留着那批自动主管（adapter 只建模 mainPipes、不建模 manualMeta）⇒ L2 提交的 preimage 校验里运行时（已洗）与 canonical（未洗）在 network 上恒不一致 ⇒ fail-closed 拦下 ⇒ ppAutoGeneratePipes 走失败分支清空管线并 alert。修法：comparable(plot) 重构为 normalized(plot,metaKeys)，canonical 与 preimage 两侧都先按运行时注册表（beforePlan.manualMeta）剔除无注册/已 stale 主管，并同步剔 pipeIds.main 与 hiddenPipes.main 键：旧存档垃圾两侧剔光后自然相等（事务继续，canonical 随本次提交自我修复）；手绘主管两侧都有注册仍参与比对（并发防线不松）。console.warn 增补 network 差异子键便于定位。测试 tests/v1153_canonical_legacy_mains 5 条；pipe_to_map ⑨ 口径移交（漂移改用已注册 m1）；全量 935/933 pass（2 skipped）。 */
/* [v1152-fit-menu] 2026-12-08 用户要求「把阀门弯头之类的按钮整合到一个可以起名配件，点击之后向下展开，插入相应的配件」——三级工具轨原有「三通/弯头/节点」三个常驻按钮（阀门 v824 因与分区组重复删除），改为一个「配件 ▾」主按钮 + 向下展开浮层菜单四项：三通/弯头/阀门/节点（配件组合）。四个菜单项保留原 id（tlWsFitTee/Elbow/Valve/Node），FIT_BTNS 接线与 RyTlWs.setFitMode(k) 通路零改动；阀门随整合回归（v824 当年取消的是并排重复的独立常驻按钮，不是阀门能力）。★坑一：主按钮被 inline-18 写上 data-ry-icon 后受 v802 的 font-size:0!important 支配，ry-icons BY_ID 没登记就不插 SVG ⇒ 空白方块，故双登记（BY_ID + P.fitmenu）。★坑二：菜单容器必须挂 document.body——留在 #ryDrawingHost 内既被工具轨 32×32!important 压成图标方块，又被 body 直属的 #ppStatusPanel（z 9998）盖住、点菜单项被状态面板拦走。交互：toggle 开合/选中项 aria-pressed 高亮/主按钮换成当前配件 glyph（文字被 font-size:0 隐藏，只能靠图标+aria-label 表达）/外部点击·滚动·缩放·Esc 收起/工具轨不可见不展开。tests/v1152_fit_menu 6 条；全量 930/928 pass（2 skipped）。 */
/* [v1151-clear-main-nodes] 2026-12-08 用户要求「点击清空主管按钮之后，主管上的节点也应同步清除」——清空主管只清了管线与管道接驳节点（couplerNodes m*），挂在主管上的三级节点（RyTlNodes，含 v1131 自动阀门节点）与图面配件（AE.fits）仍按 main-N 挂载，管线消失后成为「无主符号」。修复：ppClearManualMainsAll 内接 ppClearMainAttachedNodes——RyTlNodes 里 pid=main-N 全部 removeNode（级联删关联连线 links）、AE.fits 里 pid=main-N 全部 removeFitting；front/branch 不受影响。ppClearAllMainsNow 改走 ppRefreshTLAfterCuts 完整刷新（简图+tlAutoGenerate 按有效集重建 dd.mainPipes+结果栏），回执带「挂管节点 N 个、配件 M 个」。tests/v1151_clear_main_nodes 4 条；全量 924/922 pass（2 skipped）。 */
/* [v1150-main-sanitize] 2026-12-08 用户「不懂你是怎么改的，一直没改对」收口——v1138 退役自动主管此前只落到「生成不产（out.main=[]）+ 绘制/水位/材料消费过滤」，存档加载（ppSetState）、块应用（ppApplySlot）与组态 canonical 投影仍把旧自动主管原样载入 ppState（画面蓝线/回执「主管 4」/材料水力残留的真实入口），消费端逐处拦截治不干净。修复=数据入口统一洗：ppSanitizeLegacyMains 在存档/块应用尾部调用，mainPipes 只留 manualMeta 注册条目（无注册=旧自动主管丢弃），pipeIds.main 重建、meta 按新 id 重挂、主管遮蔽键清空、m* 挂管节点过滤，全合规幂等 return 0。另加「清空主管」维护按钮（#ppClearAllMains → window.ppClearAllMainsNow，可撤销）供用户一键清净。tests/v1150_main_sanitize 4 条（含四场景行为模拟）；全量 920/918 pass（2 skipped）。 */
/* [v1149-group-main-filter] 2026-12-08 用户实测「重排回执仍报主管 4/支管 16/三级 0/阀门 16」——组态合并视图 ppCollectGroupAllPipes 无条件收 slot.mainPipes：v1138 前旧存档自动主管与 canonical 投影回潮的「无主」主管（drawing-design-group-adapter 双向建模 mainPipes 但不建模 manualMeta，往返一轮手绘注册即丢）全部进入合并视图显示/统计/发布。防线：主管收集按 slot.manualMeta[pipeId]（非 stale）过滤，slot.manualMeta 缺失（旧存档）⇒ 该块主管整块不收；支管/滴灌带不受影响。下次「更新管路」后主管归零（无手绘时），画面不再出现来源不明主管段。tests/v1149_group_main_filter 3 条；全量 916/914 pass（2 skipped）。 */
/* [v1148-front-display-retire] 2026-12-08 用户拍板「先退役显示层」：主管手绘化（v1138）+ 总管手绘（地图页 plot.trunk）后，三级 front 自动寻路路线与段总管在图面上已无存在意义（用户「已经隐藏的自动总管是不是没意义了」）。tl-workspace.js drawFrontSegsEx 恒返回空串——统一工作区不再渲染 front 线体/长度标注（克隆底图 #tlWsFrontBase 插回落空、front 原生 path 保持 visibility:hidden、覆盖层不再补标注）；inline-09 v1017b 段总管 if(false) 死块删除。只退显示：front 水力数据（AE 路线/遮蔽态/分段比例）、tlDiagramData.segTrunk 快照、segWorstPath 扬程链、图纸简图、轮灌演示全部不动。tests/v1148_front_display_retire.test.cjs 6 条；全量 913/911 pass（2 skipped，零口径移交）。 */
/* [v1107-corechain-material-consistency] 2026-11-29 本地修改（未发布）：核心闭环水力参数纳入发布签名与动画门禁；总管材料统一走 frontLenUsed；滴灌带接头与 BOM 导出口径对齐页面材料表。 */
/* [v1108-focus-core-menu] 2026-12-02 本地修改：从默认插件清单移除 hello-world（协议自检示例）与 pipe-optim（管网优化），顶部「更多」不再展示这两个非核心入口；源码保留，加回 plugins.json 即可恢复。 */
/* [v1109-focus-core-cleanup] 2026-12-02 用户逐项确认：取消「参数标定」「喷灌成果」两个非核心入口，从 plugins.json 移除 calib 与 sprinkler（与未发布的参数标定改动合并为本版一次发布）；源码保留，加回清单即可恢复。 */
/* [v1110-more-always-expanded] 2026-12-02 用户指令：顶部「更多」不再折叠 —— 去掉「更多 ▾」触发钮与全部收起逻辑（buildMore 不再设 hidden、closeAll/placeLast 退役为空壳），.fn-more-panel 改为 position:static 横排常驻，过滤系统/系统图/等高线解析/滴灌带查询 4 项直接铺在顶栏。★ 保留 .fn-more / .fn-more-panel 类名与 getMorePanel 接口：ai-plan/hydraulics 以 .fn-more 为 before 锚点、filter-system/sys-view/contour-dxf 以 .fn-more-panel 为 container，删了会丢入口或双份；源码保留，日后加回触发钮即可恢复折叠。 */
/* [v1111-toolbar-icons] 2026-12-03 用户截图反馈「怎么连个图标都没有」：定位到分区与管路顶部工具栏「📋 改径结果」(#tlCalRecallBtn) —— 未登记 RyIcons.BY_ID/BY_LABEL，仅被 inline-18 旧字形兜底设为 ↔/🔧，而 v815 起 CSS 已删除 content:attr(data-ry-icon) 字形通道、按钮 font-size:0 ⇒ 只剩空白方块。修复：mod/ry-icons.js 新增 clipboard 线性 SVG（24×24 网格 / currentColor，与 sheet 施工图图标区分）+ BY_ID tlCalRecallBtn:'clipboard'；index.html 按钮去 emoji、补 aria-label。新增 tests/v1111_toolbar_icons.test.cjs 3 条回归锁；本地/线上 DOM 探针确认 20 个可见按钮全部有 SVG、无 pageerror。 */
/* VERSION 沿革：v1238-nav-rename（用户指令：导航栏「分区与布管」改名「大田规划」、「山地」改名「多地形规划」——runye-nav.js 两处 label 改名，hash/id/feat 全部不动（v1105 data-ry-nav-id 契约）；oldLabel 溯源链更新：分区与管路→分区与布管→大田规划、山地→多地形规划；mountain-plan 的 title 提示同步；tests/v1203_nav_steps ①② 断言同步改锁新名并禁旧名回流。改 CORE 内 runye-nav.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1310-area-note-remove（2026-12-22 用户指令：面积卡「鞋带公式 · 水平投影」注释行撤除——实现细节无需告知使用者。删 #areaProjNote 元素 + renderPlots 内 textContent 赋值，#areaSurfCard 补 margin-top:8px 接管原 note 提供的间距。改 CORE 内 terrain/index.html、terrain-ui.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1322-nav-left-align（2026-12-22 用户指令「手绘总管到主管附近自动捕捉→捕捉点变成主管上的节点→节点可沿主管移动，且该点既是总管折点又是主管节点」——该需求由另一 agent 先行实现，主体已在 HEAD：ppSnapMainAt 增 'main-edge' 目标（总管抽屉模式直接投影主管线体、按世界米桩号 atM，草稿不建节点）、ppCommitPlotTrunk 经 ppPrepareTrunkNodes 收线建节点并写 nodeBindings（vertexIndex+nodeId+pid+mainPipeId）、ppSyncBoundTrunkNode 作为 RyPlanningTrunkNodes 钩子让节点移动/删除与总管同一步撤销重做、store/CAS/节点存储失败均无残留。本轮收口=补 v1154 测试沙箱缺的 ppMainPipeIdAt 桩（原致节点命中抛错被吞、优先级断言误判阀门胜）；补 v1267 测试沙箱缺的 ppPrepareTrunkNodes/ppRollbackTrunkNodes/ppBoundTrunkPoint/ppMainPipeIdAt/ppIsManualMainAt 桩（原致 override 写库测试误判失败）。真实浏览器 CDP 探针确认 RyTlNodes/RyPlanningTrunkNodes/RyTrunkSnap(main-coupler 优先级) 全挂载、节点 API 无异常、落点/hover/拖点/editMain 四处均走 ppSnapMainAt。抬 VERSION 让缓存用户吃到完整链路。）→ */
/* VERSION 沿革：v1323-nav-left-12px（2026-12-22 用户指令：导航文字位置再右移 2px——10px 基准线落 12px。三处页面级 .fn-inner（style-01 主页非工具 1120px 居中 / style-01 body.ry-tool 工具模式 / terrain.css 整幅页）padding 左距统一 +2px，容器级平移保证各项相对间距不变；.fn-link 10px 内距不动。）→ */
/* VERSION 沿革：v1332-terrain-merge（2026-12-23 用户拍板「彻底并入」——多地形规划整个功能（terrain/index.html 574 行 DOM + terrain-ui/terrain-core/mountain-* 全套约 17700 行 JS）反向 v974 搬回主页 #terrainSection，独立地形页退役为兼容旧链接的重定向页（location.replace('../index.html#terrainSection')，无导航无胶囊，meta 保留维持版本一致性校验）。实现：①主页 1873 行插入 section#terrainSection（业务 DOM 自 terrain 页 main.t-body 原样搬入，业务 id 与主页零冲突），业务脚本 12 支以 terrain/ 前缀装载（含补漏的 mountain-geotiff.js DEM 解码器——对比旧页脚本清单时发现遗漏，另补 RyIcons.decorate 工具轨图标化行内脚本）；runye-nav.js mountain-plan 项由外跳 href 改 hash:'terrainSection'；mod/inline-32.js 四个地形导入动作统一 clickInSection 直触（__ryTerrainPage 标记与 window.open 跳页退役）；terrain-ui.js 双宿主（root=section||document）本就是 v974 遗产直接生效，另补 MutationObserver（主页切显 terrainSection 时卫星底图同步+重绘，section 显隐不触发 window resize）；terrain.css 的 #terrainSection 嵌入段（v974 前遗产）直接生效。②测试口径整体移交：24 个测试文件断言宿主由 terrain/index.html 改 index.html（v1147/v1155/v1156/v1162/v1164/v1169/v1185/v1186/v1188/v1191/v1192/v1203/v1211/v1213/v1214/v1215/v1222/v1223/v1225/v1235/v1237/v1240/v1244/v1255/v1280/v1318），导航/装载链 4 件（mountain_main_integration/v1203/v1238/v1241）演进到 hash:'terrainSection' 新契约，v1234 胶囊断言收窄主页，nav_stable_ids 导航脚本哈希清单移除重定向页。全量 1518 tests 1516 pass 0 fail。③真机探针（山地四步向导/分区切割/水力/桥回传在主页宿主下）随后补录。）→ */
/* VERSION 沿革：v1331-trunk-republish-debounce（2026-12-22 用户「继续」——v1330 性能复查发现的卡顿风险修复。实锤：总管顶点拖拽每次 mouseup 落定都提交保存（v1267 口径，plot-editor 4051 ppCommitPlotTrunk(ppState.editTrunk)），v1330 保存即自动重发布意味着连续拖 N 个顶点=N 次完整 tlAutoGenerate（生成管线+发布快照+水力设计快照，秒级）→ 拖拽必卡。修复：重发布去抖化——ppCommitPlotTrunk 尾部改为 ppQueueTrunkRepublish()（600ms setTimeout 合并连续保存，最后一次保存的几何即最终几何天然正确；期间立刻改径由 v1328 应用自愈兜底再发布）；保存提示统一「扬程校核随图面自动刷新」，发布失败 600ms 后 tip 手动指引（成功静默不吵用户）；旧手动话术「请生成并同步管网」从保存路径移除。v1330 测试同步演进（切 ppQueueTrunkRepublish 函数断言去抖/前置/降级）。探针场景（保存后 600ms 内页面即关）不受影响——去抖不阻塞保存返回 true。）→ */
/* VERSION 沿革：v1330-trunk-save-republish（2026-12-22 用户指令「地形并入主页记为待办，继续其他工作」——合并自足整改第三期。实锤遗留：总管保存后 tip 要求用户手动「生成并同步管网后到在线地图演示」，扬程链（routesAll→手绘总管与主管接通校验）读发布快照，用户不做这步就卡在扬程三格「—」且无从知晓原因。修复：ppCommitPlotTrunk 保存成功即自动 tlAutoGenerate({publishToMap:true})（v1304/v1328 同款模式：同布局 geometryKey 不变 ⇒ AE 编辑保留；总管不在 geometryKey 内 ⇒ 顶点编辑路径安全），保存即闭环——「画完总管→扬程校核→改径应用」在规划页全链自动打通。发布失败（缺水源/框线/分区面积前置）降级为手动指引提示，不阻塞保存结果。探针 PUB-DIAG 新增（_p1/_probe_trunk_commit_v1327.cjs）：预检 tlAutoGenerate 真实报错 + whyNot 一句话诊断，实锤探针种子缺分区面积前置属预期降级、保存不受阻；发布成功路径由 v1304 生产在案行为背书。新增 tests/v1330_trunk_save_republish.test.cjs 防回流（自动重发布块/双分支文案/版本契约）。待办登记：主页「文件 ▾」4 个地形导入动作并入主页（用户拍板记为待办，暂不实施）。合并遗留清单至此：trunk 切割线吞点 ✓v1329、扬程路径未就绪文案+应用自愈 ✓v1328、总管保存自动重发布 ✓v1330、#tlPlanLoopHint 由 v1328 覆盖、地形并入主页=待办。）→ */
/* VERSION 沿革：v1329-trunk-cut-drag-exclude（2026-12-22 用户指令「继续处理二级页三级页合并之后遗留的问题」。遗留清单第一项=合并审计记录在案的 trunk 切割线吞点（v1327 探针 S0b 实锤：trunk 模式空草稿时 ppCutDragReady 仍 true，点击靠近即时切割线（planN 默认 4 档 + thr=9px 换算、小画布命中放大）被 dragCut 吞掉落点，用户体感「点了没反应」——正是 v1139b 当年排除 manualMain/editMain 时漏掉的同族问题）。修复：排除名单补 trunk（manualMain/editMain/trunk 三画线编辑模式统一），切割线悬停不再改光标、不再抢点击。新增 tests/v1329_trunk_cut_drag_exclude.test.cjs（源码名单 + sandbox 恒 false/默认模式不误伤 + 版本契约）。合并遗留另排查两项：① v1017c 注释声称的 #tlPlanLoopHint 常驻提示从未实现（扬程三格 — 时无指引）——其职责已由 v1328 汇总条可操作文案+应用自愈覆盖，记录不再单独造 DOM；② 主页「文件 ▾」4 个地形导入动作仍 window.open 跳独立地形页 terrain/index.html（主页无 fileSHP/fileBoundaryCSV/fileElevCSV/filePRJ 元素，v974 剥离时代设计）——地形页属「多地.形规划」功能页非三级管网页面，是否并入主页待用户拍板，记录在案。）→ */
/* VERSION 沿革：v1328-pipe-apply-fig-selfheal（2026-12-22 用户报障「改某段管径没见到应用按钮」+「画面路径未就绪 暂无法校核水泵扬程，怎么解」，并指令「改径菜单如果是三级的就移到规划页……三级页二级页都合并，彻底整改」。诊断：①改径菜单（inline-27 #tlPipeCalMenu）早已嵌在规划页管网区（tlWsContent 内嵌于大田规划页），但「✔ 应用改径」按钮在 19 档管径列表+遮蔽项之后，菜单 max-height:62vh 内部滚动把它截断在屏外（od=200 打勾证明改径已写入、按钮已渲染、纯可见性问题）；②「画面路径未就绪」= tlCalSummaryText 在 computeThreeLevel hydraulicPath=null 时的兜底文案，根因是 routesAll 门禁（RyMapFlowDemo：需发布快照或手绘总管与主管接通通过 validation）——用户此前被 v1325 drift 守卫卡死总管提交，总管一直没画成，扬程链缺闭环（v1017c「宁撤回、不猜」口径使扬程三格显示 —）。整改三处（inline-27）：①应用按钮置顶——挪到菜单标题正下方，选档即见，显示条件与 tlPumpUpdateRun 收口不变（v1324 契约保持）；②tlPumpUpdateRun 自愈——有图面改径但路径未就绪时先自动重发布（tlAutoGenerate publishToMap，v1304 同款；同布局重发布 geometryKey 不变 ⇒ AE.cals 改径标注保留，syncGeometry 只清异代），复查仍不就绪才拒绝并给一句可操作诊断（RyMapFlowDemo.whyNot 一句话：缺手绘总管/未接通/无简图数据）；③汇总条 EMPTY 文案可操作化——「图面路径未就绪，暂无法校核水泵扬程 —— <whyNot 诊断>」。这是「二级/三级合并、规划页自足」的第一期：改径→应用→扬程校核在规划页一屏闭环；手绘总管未画/未接通时诚实告知缺什么（扬程校核需总管闭环是水力事实，不可绕过）。新增 tests/v1328_pipe_apply_fig_selfheal.test.cjs 防回流。）→ */
/* VERSION 沿革：v1327-trunk-commit-tier2-final（2026-12-22 用户报障「手绘总管不能直接双击结束了，完成绘制按钮也不行，越改问题越多」+ 拍板哲学「不应该有三级页面什么事了」的彻底落地。真实应用探针（_p1/_probe_trunk_commit_v1327.cjs，种子地块+真实事件链）定位：提交链本身完好（自由手绘/吸管线体/吸节点均成功），回归根因=v1325 drift>0.5m 守卫——用户环境里三级镜像 dd 与二级设计线本就有分歧（正是其最初「总管偏移」抱怨的根源），探针 S4 实测「主管几何与画线时不一致（偏移 70.0 m）」且重捕捉永远无效；另实测 AE 改长（tl-auto-edits pointAt 基于 effPts、tl-workspace nodePos 同源）在改长段同样放大偏差（H5）。终版修复=ppPrepareTrunkNodes 彻底移除三级投影参与提交：顶点无条件尊重画线/草稿落点（二级口径，所见即所得=真实水路），绑定仍按 pid+nodeId+mainPipeId 写入，节点创建/查找不依赖 dd（节点只是参数对象）；语义演进 v1319 三级投影静默挪点→v1325 尊重画线+分歧报错→v1326 同代校验+异代回落→v1327 彻底二级口径。管道编辑路径（ptsOverride 重建块）保留 v1326 孤儿绑定自愈+0.15m 锁定校验并叠 v1327 rawPt 甄别（ppTrunkRawPointAt：dd 原始线同桩号投影 ≈ 存量顶点 ⇒ 偏差纯来自 AE 改长显示覆盖，不误拒）。ppSnapMainAt main-edge 吸附同代 length 校验保留（异代不提供，防沿旧 effPts 记错桩号）。ppSyncBoundTrunkNode（三级定义域）不动。新增 tests/v1327_trunk_commit_tier2_final.test.cjs 防回流；v1325/v1326 测试断言同步演进（分歧场景从 throw 改为保留画线落点）。附带发现（pre-existing 未修）：trunk 模式未排除 ppCutDragReady 切割线拖拽（v1139b 只排除了 manualMain/editMain），空草稿时点击靠近分区切割线会被吞——记录待后续版本处理。）→ */
/* VERSION 沿革：v1326-trunk-bindings-selfheal（2026-12-22 深挖审计修复：三级图面残留依赖在二级绘图链路的两个隐患（v1325 同链路另一面）。H1 孤儿绑定锁死编辑=ppCommitPlotTrunk 管道编辑路径（ptsOverride，refs 恒空）必走旧 nodeBindings 重建校验，任一绑定 nodeById 落空（几何换代 resyncGeometry 剔除节点/localStorage 丢失/换设备 geoSig 拒载）即整个提交被拒且无清理路径（绑定解除只有节点拖拽 detach 与总管重提两条路，前者节点没了触发不了，后者正是被挡的路）；H2 异代误拒=0.15m 锁定校验拿三级几何当真值，ppBoundTrunkPoint 无渲染链那样的同代 length 校验，tlDiagramData 过期时锁定点投影在旧几何上，未动绑定顶点的编辑也误拒。修复=①重建块：节点不存在→孤儿绑定自动解除+顶点保留原位+提交后写库整体替换 bindings（自愈），节点在但图面缺失/异代→跳过锁定校验；节点在且同代但顶点拖离>0.15m→照旧拒绝（既有语义）。②ppPrepareTrunkNodes：ddSame=三级 mainPipes 与二级主管数量一致才三级投影定位；异代/缺图面时顶点直接用画线落点（二级口径），绑定仍按 pid+nodeId+mainPipeId 写入；新建节点需同代图面否则显式报错重捕捉。③主线体吸附（main-edge）：异代时不提供，避免沿旧 effPts 记录错误桩号。v1325 drift>0.5m 守卫语义保留（同代投影路径不变）。ppSyncBoundTrunkNode（三级定义域）不动。新增 tests/v1326_trunk_bindings_selfheal.test.cjs 防回流。）→ */
/* VERSION 沿革：v1325-trunk-commit-drawn-point（2026-12-22 bug 修复：手绘总管「最终确定」后总管无缘无故偏移。根因=v1319 既有提交机制 ppPrepareTrunkNodes：提交时顶点被 ppBoundTrunkPoint 用三级图面几何（tlDiagramData→RyTlAutoEdits.pointAt(effPts)→RyCoordFrame.frameToGrid）重投影静默替换，而画线落点吸附的是二级设计线（ppState.mainPipes+ppSnapMainAt）——两套几何源分歧时（AE 长度覆盖/改长重排后）顶点被挪走。修复=提交顶点尊重画线吸附落点（二级口径，所见即所得）：drift=|三级投影点-画线点|>0.5m 显式 throw「主管几何与画线时不一致（偏移 X m），请重新捕捉接入点」并回滚节点；≤0.5m 用投影点对齐节点真位。节点拖动/删除路径 ppSyncBoundTrunkNode 定义域本就是三级节点，保留不动。新增 tests/v1325_trunk_commit_drawn.test.cjs（分歧 throw/一致通过/bindings 照常写入/守卫存在于源码四组断言）防回流。）→ */
/* VERSION 沿革：v1324-pipe-cal-apply（2026-12-22 用户指令：大田规划右键改管径后增加「应用」按钮——单管生效、随方案存档；「应用之后直接驱动轮灌区动画演示卡片的验算数值」。实现=inline-27.js #tlPipeCalMenu 右键改径菜单：①点管径档后菜单保持打开并原位重绘（当前档打勾+出现「应用」钮），不再点完即关；②「✔ 应用改径 · 重算扬程」=window.tlPumpUpdateRun()，与「⇧ 更新水泵扬程」/管径反推面板「用」三路既有收口（v307 注释）完全同源——写 tlPipeOdOverride 参与 computeThreeLevel 轮灌组逐路径校核，轮灌演示浮卡走 tlGroupLossOf 实时读口自动最新、损失卡/主结果/水力页快照同步；③显示条件 tlPumpOverrideStat().n>0（图面有改径才出现）；④存档链路零改动（save data.pipeOdOverride=tlAppliedPipeOverride() 既有）。新增 tests/v1324_pipe_cal_apply.test.cjs 五组断言防回流。）→ */
/* VERSION 沿革：v1322-nav-left-align（2026-12-22 用户指令：导航栏文字整体左移——「文件」左缘对齐下方工具栏文字。runye-nav.css .fn-link 内距 0 14px→0 10px（与三页工具栏容器 padding:3px 10px、左栏 10px 基准线对齐；窄屏档原本就是 10px，两档合一）。改 CORE 内 runye-nav.css，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1321-mtn-headless-park-sub（2026-12-22 用户指令：多地形规划左栏①「山地规划」栏头整行取消——四步导航（地块/分区/灌溉参数/连接管网/计算结果，.t-stepnav 本就 sticky top:0）顶上来贴住顶部导航栏；②「园区」按钮从栏头右侧降级为第①步「地块与底图」卡内「园区」小节（地块/分区下一级）。id=mtnParkBtn 不变 ⇒ terrain-ui.js 点击接线与 plot 绑定模式隐藏逻辑（mountainParkBtnSync）零改动；terrain.css .t-headrow 规则组随之删除；tests/v1222_stepnav_top / v1223_mtn_header_row 改锁新口径防回流。）→ */
/* VERSION 沿革：v1318-area-unit-in-summary（2026-12-22 用户截图指令：多地形规划页「面积」卡——把面积单位切换按钮（㎡/亩）从卡体内移到上一级标题「面积」后面，同时删掉标题后「投影 · 地表 · 有效灌溉（扣除）」辅助小注腾位。实现＝terrain/index.html summary 内嵌 .t-unit（id unitSqm/unitMu 不变 ⇒ setUnit 接线零改动），terrain-ui.js 两按钮 click 补 preventDefault+stopPropagation 防误折叠卡，terrain.css 补 summary .t-unit margin-bottom:0。改 CORE 内 terrain/index.html、terrain-ui.js、terrain.css，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1317-align-sweep（2026-12-22 用户指令「其他面板里的文字也扫一遍看有没有错位」——全站 11 分区+3 独立页文字左缘审计（_probe_v1316b/c/d/e/f 探针族），真错位 2 处：①designInput 面板标题「设计参数」@14 vs 参数标签 @12（#designInput .input-panel>.ryp-sidebar-head padding-left 14px 覆盖了基线 12px）→12px；②hydraulics 左栏节标题 @21 vs 卡片内容 @19（.sec-t 色条 3px+padding-left 8px）→6px 文字同线竖条保留。其余居中文字均为设计意图（表格列头/按钮/空状态/步骤值列），grPipe/pipePlan 左栏 @10 统一无错位。mod/ry-panel.css+hydraulics-main.css 各 1 处，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1316-stepnav-align（2026-12-22 用户截图指令：步骤标题「地块/分区 灌溉参数」文字左侧要与「山地规划」「地块与底图」对齐——探针实测 button 默认 text-align:center+padding 2px ⇒ 文字左缘 7.5~13px 飘移，参照线 10px。修＝.t-stepnav button 改 text-align:left + padding-left:10px，与 .t-headrow/summary/.t-cardbody 同一竖线。terrain.css 一段，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1315-all-11px（2026-12-22 用户选 B 口径：10px 档全部归 11px，全栏只留「正文 11px+大数字 17px」两档。terrain.css 3 处——summary small 两段规则（595/673，含 #mtnObjectTitle 走的 small 契约）10px→11px、#mtnAreaSummary 10px→11px；▸/▾ 折叠箭头为装饰图形保留 10px。页题 strong 已在 v1314 归 11px。按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1314-headrow-11px（2026-12-22 用户截图指令：页题「山地规划」明显比步骤标题「地块/分区」「灌溉参数」小——.t-headrow strong 10px→11px 与步骤标题同档（步骤导航基线 11px）。terrain.css 一行，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1313-font-10px（2026-12-22 用户指令：左栏字号普查后仅剩的两处 12px 特例——页题「山地规划」.t-headrow strong、面积卡「先建立园区」#mtnAreaSummary——全部改 10px，与 summary small 小注同档。terrain.css 两行，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1312-sat-ctm-align（2026-12-22 用户反馈「大田规划底图能对应、多地形规划不能对应」——真链路探针 _probe_v1312_realflow.js 复现：四角统一偏 182~524m。根因＝terrain-ui.js mountainSatSync 把 wrap 角点先减 srect.left/top 再过 getScreenCTM 逆变换：该矩阵已含 SVG 视口原点（对照同文件 svgPointFromEvent 直接喂 clientX/Y 从无偏差），减两次 ⇒ 四角 user 坐标整体偏 (srect 原点/比例)=(176.9m,43.6m)，影像中心被推偏。大田页 pp-satbase 走 canvas 相对坐标自洽无此坑。修＝client 坐标直入逆变换（去 srect 减法与死变量）。探针复测四角 ≤0.48m（亚像素）、中心 0.0m、无 pageerror。改 CORE 内 terrain/terrain-ui.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1311-zone-hint-zh（2026-12-22 用户截图指令：第②步状态行「分区流量待计算：zones-missing 流量待计算」——英文错误码裸露 + 相邻 mtnFlowSummary 又跟一个「流量待计算」重复。修＝terrain-ui.js mountainStepSummary zones 分支加中文错误码映射（zones-missing→请先在第①步划定分区等 14 条，未知码只显示「分区流量待计算」不暴露英文）；mtnFlowSummary 未算出时留空（588/717 两处），管路流量提示拼接改判空避免行首「 · 」。改 CORE 内 terrain/terrain-ui.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1309-area-note-space（2026-12-22 用户截图指令：面积合并卡蓝框处排版问题——「鞋带公式 · 水平投影」「需要上传高程数据才可计算」两行注释带负 margin(-4px) 压住 .t-arearow 下框线，「先建立园区」(#mtnAreaSummary) 裸 div 紧贴小节标题。修＝去负 margin 改正常呼吸（注释行 margin:4px 2px 10px / 4px 2px 0，左右 2px 对齐框内文字）、#mtnAreaSummary 给 12px/--u-ink-2/上下呼吸，守面板既有字号与变量大原则。改 CORE 内 terrain/index.html、terrain.css，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1308-area-merge（2026-12-22 用户反馈「多地形规划地块与底图还是偏移，核对是否改到位」——排查出 v1305~v1308 五轮 terrain 改动（地块与底图合并卡/卫星层满布+maxNativeZoom 对齐修复/地块清单撤除/面积卡合并）全部未按 v1204 H09 契约刷新 ?v= 内容哈希（version-hash --write 缺席）⇒ SW VERSIONED_CACHE 键不变，用户浏览器一直拿 v1304 缓存的旧 terrain-ui.js/terrain.css，满布与对齐修复均未到达用户页面。本轮补跑 version-hash --write（5 处 chg：ry-icons.js/terrain.css/terrain-core.js/terrain-ui.js）并抬 VERSION。另：偏移探针 _probe_sat_offset.js 证明新 sync 数学对齐 0.0m（含 zoom>18 超原生层级场景）。）→ */
/* VERSION 沿革：v1237-mtn-status-corner（用户截图指令：「顶部工具栏最右侧的提示文字，不要放在顶部工具栏内，放在制图区右下角就可以了」：#mtnStatus 从 .t-mountain-tools 迁入 .t-canvas-wrap（id/role 不变 ⇒ mountainStatus() 写入与 .is-flash 闪光零改动），样式改 absolute 右下角白底胶囊浮层（同 .t-canvas-meta 口径），工具轨不再被长提示撑宽；tests/mountain_draw_to_head_chain 的顺序代理断言改为直接结构断言（drawActions 在工具轨后、status 在 canvasWrap 内且不得回流工具轨）。改 CORE 内 terrain/index.html、terrain.css，按规矩抬 VERSION。新增 tests/v1237_mtn_status_corner.test.cjs。）→ */
/* VERSION 沿革：v1236-remove-step3-focus（用户截图指令：「定位到绘图工具轨按钮没什么实际用处，取消吧」：第③步「绘制完整水路」卡的 #mtnStep3Focus 按钮（scrollIntoView 定位 + .is-flash 闪光）随 HTML 与 terrain-ui.js 接线一并删除——工具轨常驻页面顶部、无滚动配合场景，按钮失去意义；残留仅版本注释作移除记录。改 CORE 内 terrain/index.html、terrain-ui.js，按规矩抬 VERSION。新增 tests/v1236_remove_step3_focus.test.cjs。）→ */
/* VERSION 沿革：v1235-mtn-pipe-menu（用户截图指令：山地页①「绘制扣除区域」从左栏「有效灌溉面积」卡迁入顶部工具栏（原位置不显眼），id mtnExcludeMode 不变、图标 mask；②顶部工具栏「画总管/画主管/画支管」三个图标折叠成一个「画管 ▾」下拉菜单（方式类似「分区与布管」页配件 ▾ 按钮：#tlWsFitMenuList 同款 fixed 白卡+28px 菜单项），菜单项 id 原样保留 ⇒ terrain-ui.js 模式接线/高亮/撤销清单与既有测试锁定零改动，新增 mtnPipeMenuBtn/mtnPipeMenuList 与 .t-mtn-menu 样式，触发钮随任一管路模式激活点亮（MutationObserver 监听菜单项 .on）；ry-icons BY_ID 补 mtnExcludeMode:'mask'/mtnPipeMenuBtn:'line'。改 CORE 内 terrain/index.html、terrain-ui.js、terrain.css、ry-icons.js，按规矩抬 VERSION。新增 tests/v1235_mtn_pipe_menu.test.cjs。）→ */
/* VERSION 沿革：v1234-nav-ver-meta（用户本地查看时发现导航角标显示「v7」「v916」并质疑「本地版本号跟线上不一样」：实测根因=导航版本胶囊 #ryNavVersion 在 file:// 下 fetch('sw.js') 被浏览器拦截，降级路径从 style-01.css?v=7e2ed708 / runye-nav.js?v=916ed7d8 提取开头数字，显示的是内容哈希前缀不是版本号（山地页线上也是哈希短显）。用户定案「先找根源，两套标准就改一套，都用线上的标准」：修复=两页加 <meta name="ry-app-version">，胶囊只读 meta；scripts/version-hash.cjs 在 --write/--check 里把 meta 与 sw.js VERSION 自动同步/拦截，版本号从此发布链路保证一致；fetch 与哈希两条降级路径整体废除，meta 缺失即隐藏。改 CORE 内两个 HTML，按规矩抬 VERSION。新增 tests/v1234_nav_version_meta.test.cjs。）→ */
/* VERSION 沿革：v1233-undo-line（用户决策「全局一条线更有利于后续软件发展，时间成本高一点没关系」：runye-undo.js 升级为一条线引擎——①补 redo() 与 Ctrl+Shift+Z/Ctrl+Y（pushTo 砍重做分支的标准语义保留，undo/redo 均跳过同态快照）；②包装 runyeSaveProject 写库出口自动捕获（AI 应用/程序化改径等绕过手势的写入也入线，150ms 防抖+去重，__ryUndoQuiet 防自递归）；③新增 registerSource 状态源机制（工程快照够不着的模块私有状态并入同一栈条目，undo/redo 一次恢复整条线）；④面积工具页 #areaTool 并入目标页，inline-10 私有 Ctrl+Z 弹点撤除、多边形/标定状态经 registerSource 入线；onlineMapSection 有意不并入（已有 RyTrunkHistory 完整 undo+redo 引擎，独立一条线）。改了 CORE 内 runye-undo.js/inline-10.js，按 PWA.md 规矩同步抬 SW VERSION。新增 tests/v1233_undo_line.test.cjs。）→ */
/* VERSION 沿革：v1231-divider-thin（用户复看后定稿：山地左栏与制图区分界线改回最细浅灰线 1px var(--u-line)，撤销 v1229 的深灰绿与投影；同步抬 SW VERSION 让缓存用户吃到新样式。）→ */
/* VERSION 沿革：v1230-sw-bump（用户反馈「改动发布后看不到变化」——线上 terrain.css 已是新串，但浏览器 Service Worker 仍停在 v1225 旧缓存，SWR 缓存优先把旧资源喂给页面。按 PWA.md「每次改缓存策略抬 VERSION」规矩抬号，强制新 Worker 接管、清旧版本缓存，让 v1228/v1229 的山地面板改动真正到达用户。★教训：改了 CORE 内 js/css 的 ?v= 串后，务必同步抬 SW VERSION，否则缓存用户吃不到更新。）→ */
/* VERSION 沿革：v1225-grip-unify（三页左栏宽度拖拽把手统一（用户实测：「在线地图左侧工具栏 分区与布管左侧工具栏 山地左侧工具栏 他们宽度拖拽的样式不一样的，几个要统一，都按照分区与布管的左侧工具栏样式统一吧，注意右侧的制图区要紧贴着工具栏」）：基准=#ryCadWGrip（贴工具栏右缘 7px 透明热区 + 3px×36px 竖条 #cfdcd4，hover/拖动 #173e32 加高 60px）；①山地——.t-body 三列 grid 改两列（--t-grip-w 10px 独立列退役，--t-grip-w 变量删除），.t-grip 改 absolute overlay 骑在工具栏右缘内侧（.t-body position:relative 定位父级，left=calc(var(--t-side-w)-7px)），terrain-ui gripMax 上限去掉 10px 列宽项，嵌入态 #terrainSection .t-body 同步两列；②在线地图——.side-grip 从独立 6px flex 列（hover 整列变灰）改同口径骑缝把手（width:7px + margin-left:-7px 贴 side 右缘 + ::before 竖条），map-wrap 紧贴 side（不再有 6px 间隙列）；三页拖拽/双击恢复默认/localStorage 记忆逻辑均不变（grip 元素 id 不变，纯样式与布局改动）；新增 tests/v1225_grip_unify 4 组断言）→
/* VERSION 沿革：v1224-locate-zoom（初估「图上定位」改轻量放大（用户实测：「刚才改的图上定位很好，不用图上定位就单独把管道放大，只要在总图上能看到是哪段就行，这样比较直观」）：新增 mountainLocatePipe——只把 canvasView 缩放到该管段（视野系数 2.2）+ mountainLocateFlash 状态（drawCanvas 重建 polyline 时对目标段加 t-pipe-locate-flash 类，terrain.css 橙色 #d97b1f 脉冲动画 3 次）+ 3.5 秒定时清除重绘；与 mountainFocusObject 的区别：不走 mountainInspectObject（不弹「所选对象」卡）、不 mountainCancelDrawing/不改 mountainMode/不 scrollIntoView——地图交互状态完全不动；视野机制：fitKey（几何）未变 → drawCanvas 保留自定义 canvasView → canvasApplyView 生效；v1221 测试③接线断言同步 mountainLocatePipe；新增 tests/v1224_locate_zoom 4 组断言）→
/* VERSION 沿革：v1223-mtn-headrow（山地页标题行舒展排版（用户实测：「山地规划几个字距离左侧太近，要脱开一定的空间，园区跟设置要放在右侧，两个按钮的样式跟分区与布管页面左侧工具栏顶部的设置按钮样式一样」）：标题行加 .t-headrow——自带 padding:9px 10px 脱开左缘（.t-side 自身 padding:0 是 v1174 口径）、园区钮 margin-left:auto 吸走剩余空白把园区/设置钉到右侧、按钮改白底+1px #c9d8d0 描边+#33604f 字色+padding 2px 8px（= .ry-cad-set-btn 口径，hover #173e32/#14532d）、标题 12px 加字距；特异性 (0,4,2)/(0,5,1) 压过 v1162 的 body.t-page .t-side .t-btn（(0,3,2)），零 !important（css-budget 不涨）；新增 tests/v1223_mtn_header_row 4 组断言）→
/* VERSION 沿革：v1222-stepnav-top（山地页步骤标题栏复位（用户实测：「这部分内容应该位于灌溉参数标题栏下方…四个板面切换的时候比较乱，标题栏应该始终位于顶部，在山地规划/园区/设置标题的下方紧挨着」）：第②步专用块（流量来源/默认末端压头/未测末端高差，data-mtn-step="2"，v1212 加入）原先插在四步标题栏 .t-stepnav 上方，切到第②步时把标题栏顶下去、切换步骤时标题栏位置跳动；现移到 .t-stepnav 之后作为第②步面板首卡——标题栏紧贴山地规划/园区/设置标题行，sticky top:0（v1212 已有）滚动贴顶生效；显隐逻辑 aside.t-side [data-mtn-step] 通用、移动 DOM 零逻辑改动；新增 tests/v1222_stepnav_top.test.cjs 4 条（标题栏紧跟标题行/第②步块在标题栏后/CSS sticky 与 hidden 规则/防回流））→
/* VERSION 沿革：v1221-estimate-plain-list（山地页初估结果列表化（用户实测：「主管 总管的命名一大堆英文字，要考虑简化一下，能否用文字加列表的方式来表述」）：mountainQuickEstimate 原样打印内部段 ID（pipe-mxtzmmfo-6d93i 等）与工况 ID（group:默认同时运行 / outlet-pipe-…-end），用户无法阅读；改「文字+列表」——管段按类别顺序编号（总管1/总管2/主管1/支管1，kindSeq 计数），工况行剥 group:/single: 前缀改「轮灌组「用户命名」」/「未分组末端单独运行」并顺序编号（工况1/工况2），管径初估/工况水损/选径参数/本次假设四个小节改列表或小节标题（.t-est-head + ul.t-est-list，terrain.css 5 条新规则）；每条管段行尾附「图上定位」按钮（data-est-locate 存段 ID → mountainFocusObject('pipe',…)，与支管列表 data-outlet-locate 同机制）——原始 ID 只进定位按钮不进正文；新增 tests/v1221_estimate_plain_list.test.cjs 5 条（正文无段 ID/工况前缀剥离/定位按钮接线/CSS 规则/防回流））→
/* VERSION 沿革：v1220-mtn-side-font（山地页左栏字号一次性收敛（用户实测：「左侧面板的文字大小不一，按照分区与布管左侧工具栏的样式修改到位，多层覆盖嵌套的取消，一次性改到位」）：headless computed-style 实测改前左栏 58 处 13px（容器继承 body）/107 处 11px/4 处 10.5px——「大小不一」主源是基础层仍持旧口径（.t-sprow label 12/input 12.5/.t-spresult 12/.t-spwarn 11.5/.t-plot 12.5/.t-empty/.t-elev/.t-cs 12/.t-tabs/.t-unit button 12/.t-btn 13），全靠 v1174 逐类 body.t-page .t-side 覆盖层补；做法=口径直接落进基础规则（全部改 11px）+ 左栏根规则 body.t-page .t-side{font-size:11px} 一条兜底 + 左栏 input/select/textarea 兜底 11px!important（顶住 runye-typography 全局 input 13px!important，实测 8 处裸 input 中招）+ v1174 逐类覆盖层整体删除；.t-stepnav button 10.5→11px；园区/设置弹窗正文与配准面板头 12/12.5→11px；保留层级：卡片头 small 10px、分区参数行小注 10px、面积数字 .t-big 17px、清单 × 图标 .t-del 14px；新增 tests/v1220_mtn_side_font 5 条（根规则/覆盖层防回流/基础规则/弹窗/强调层级），v1162 ② 改锁基础规则本体；实测改后左栏 169 处 11px/11 处 10px/2 处 17px，13px 清零）→
/* VERSION 沿革：v1219-guide-nav（用户体验四连（用户实测指令）：①公告弹窗取消——runye-announce.js「免费开源灌溉设计工具」公告卡不再弹出（页面标签摘除 + CORE 条目移除，模块文件保留可恢复），弹窗太多打扰使用；②首页「使用前必读」闸门里「查看完整图文指南」入口做显眼——从 13px 文字链接升级为描边次级大按钮（📖 图标 + 浅绿底 + 14px 加粗，与主按钮「我已了解，开始使用」并排同级）；③导航「使用指南」放「案例推荐」之后——guide-page 加 tail:1 退出常规渲染流，mount() 末尾（第三方插件项归位之后）追加，稳定排在静态项/插件项/更多展开组之后；④「①在线地图」「②分区与布管」顶部绿色提示条（.ry-step-bar 流程指引）按用户指令整条取消（「③管线编辑」「④多地块」的层级条保留），v1203 断言改新口径并加防回流；sw CORE 摘 runye-announce.js 条目；tests/announce_simple.test.cjs 改为防回流锁；v1205/defer_scripts VERSION 断言同步；坑：ci_check_static ④ 不剥 HTML 注释，回滚注释里的 script 标签字面量会被当成页面引用判红——注释只写文件名不写标签）→
/* VERSION 沿革：v1218-single-plot（产品方向调整（并行 agent 批次，代发发布）：①规划模型改「单地块」——runye-nav 摘除「④ 多地块」导航项（grPipeSection/multi-plot 退役，旧组工程仍可读），index.html 流程引导「④ 多地块：成组汇总」改「单地块规划：一个大地块内划分灌溉分区，道路池塘在山地页绘制扣除区域」，地块成组按钮（btnMerge/btnMergeExit）隐藏+禁用，操作指南.html/管路接驳拼装.html/耐特菲姆查询器.html 文案与断言同步（v1203/nav_order/nav_stable_ids 断言改）；②山地页新增「扣除区域」——园区内绘制扣除面（道路/池塘），有效灌溉面积=园区面积−扣除面（重叠只扣一次、凹多边形/洞/嵌套面按集合处理、斜边分带含交点、细窄区域不被采样跳过），面积摘要「园区/扣除/有效」三值显示，扣除区域绘制（三点半边形+Esc 取消）与逐条删除，分区/流量链路（mountain-flow-demand/network-flow/head-loss）按有效面积取数并在有效面积为零时明确报错；terrain-ui 扣除绘制与渲染（mountainRenderExclusions/mountainFinishExclusion）、mountain-zone-geometry 新增 irrigationArea 集合运算；mod/online-map.js/runye-map-enhance.js 配套小修；新增 tests/mountain_exclusion_area.test.cjs（几何/面积/集合边界 7 条）+ mountain_draw_to_head_chain/v1211 等断言同步；npm test 1234 pass / 0 fail）→
/* VERSION 沿革：v1217-l2-lazy-panels（首屏按需加载 L2 落地（TASK_首屏按需_20261219.md，经实测修正后实施）：新增 core/defer-scripts.js（约 40 行注入器：declare/ensure/isReady/isSlow/prefetch + install——捕获阶段点击拦截 [data-target=…]/a[href=#…] 命中即 ensure 后重放、防重入、失败 alert 降级绝不跳空区块、Promise 复用连点只发一次、s.async=false 保序、isSlow 2G/3G 不预取、IntersectionObserver 区块可见兜底覆盖深链）+ core/defer-manifest.js（登记表 + ENABLED 软开关，src 走 *.src='…?v=' 赋值形态由 version-hash REF_RE_DYNAMIC 统一管哈希）；index.html 摘 filter-system.js 与 hydraulic-calc.js 两个同步标签（回滚注释标签保留）、注入器两件置于 runye-nav.js 之前；★实测修正任务书两处错误判定——① material-table.js 不能延后（inline-09:8141 ready.then(render) 首屏微任务调 getMaterialPipeSpecs:837 + TL_PIPE_PRICE_DEF 被 verify_settings S7 源码匹配恰好 1 次且多处内联脚本加载期消费），保持静态标签，收益由任务书声称的 291KB 修正为 237.6KB raw / 77.6KB gz；② 任务书 §S2 ready 探针 !!window.RyMatFormula 错误（定义方是 material-formulas.js 恒真），改用模块自身全局 RyFilterSystem/RyHydraulicCalc；RyRuntimeGuard 仓库不存在，防御式调用 no-op；新增 scripts/first-paint.cjs（首屏脚本账 + --check：deferred 不得回流静态标签、blocked 不得被摘）接入 check.cjs 软提示（D-4 节奏）；defer-scripts.js/defer-manifest.js 追加进 CORE（只追加不重排）并抬 VERSION；新增 tests/defer_scripts.test.cjs 7 条）→
/* VERSION 沿革：v1216-css-dead（遗留债务收尾两件：① H11-P5——scripts/check.cjs 的 css-budget 棘轮从「仅告警」转「阻断」（D-4 条件满足：v1213/v1214/v1215 连续 3 次发布零争议、基线 1076/1076 无漂移），超基线即 process.exit(1)、css-budget 缺失/异常也按阻断口径，突破基线须评审后 --write 抬升并在提交说明注明理由；该代码改动为独立提交不混入本版 CSS 清理；② terrain.css 删除 #mtnDesignCard 全部死规则（.t-side>#mtnDesignCard>.t-cardbody、.t-sprow 系列、.t-sp-check 系列、#mtnPipeSeries 共 15 条——容器元素已随 v1211 山地简化退役，index.html 无此节点，规则无一生效），terrain.css !important 计数 32→30 低于基线上限（棘轮只止增不回退）；tests/v1162 ② 证据选择器改锁 v1174 现行活规则 body.t-page .t-side .t-sprow(label)（语义不变：参数行标签/正文 11px），并新增 #mtnDesignCard 防回潮断言；#mtnHydraulicSummary 元素亦不存在但本次不动（JS 读取均空值守卫，另案评估））→
/* VERSION 沿革：v1215-mtn-dem（任务 #36 DEM 高程提取落地（GeoTIFF 路径）：新建 terrain/mountain-geotiff.js 零依赖 GeoTIFF 解码器——经典 TIFF 头/IFD 解析、未压缩/Deflate（DecompressionStream，浏览器与 Node 18+ 通用）压缩、8/16/32/64 位 uint/int/float、条带与瓦片布局、ModelPixelScale+ModelTiepoint / ModelTransformation 地理定位（GDAL 北向口径：行号向下 y 递减）、像素中心格点双线性采样、nodata 不跨值插值（退最近有效）、经纬度 GeoKey 标记；不支持的格式（LZW/JPEG/BigTIFF/预测器/超大栅格）一律明确报错并给导出建议；importRaster 真解析像素 → 格网抽稀 ≤3000 点入点集（复用 rtk_xyz 消费链路：高程着色/等高线/坡度面积全生效），经纬度 DEM 拒绝登记、DSM 仍仅预览、DEM 与地块范围不重叠明确警告；新增「DEM 填高程」按钮（mtnDemSampleBtn）：RTK+DEM 统一聚合 usableElevPoints → 4 近邻 IDW 采样 → 只填缺失/待复核节点（elevationSource 'dem-sample'），已有实测值不覆盖；usableElevPoints 替换两处 rtk_xyz-only 聚合；新增 tests/v1215_mtn_dem 5 条（合成 TIFF 构造器覆盖位深/压缩/布局/边界报错））→
/* VERSION 沿革：v1214-mtn-parks（任务 #35 多园区支持落地（独立模式）：terrain-core 新增园区存储 API——listMountainDrafts（枚举 mountain:* 键回摘要 {parkId,parkName,projectId,revision,zoneCount,boundPlotId,updatedAt} 按 updatedAt 倒序）/ getActiveParkId / setActiveParkId（独立键 :activePark，未设回退遗留 'unbound' 兼容）/ renameMountainDraftPark（写 parkName+parkUpdatedAt 不抬修订）/ removeMountainDraftPark（'unbound' 受保护）；saveMountainDraft 落盘统一补 parkUpdatedAt；terrain-ui：init 与 loadMountainPlan 独立分支改按活动园区加载（mountainActiveParkIdSafe 对 stub 缺 API 回退 null）、独立保存路径不再硬编码 null、mountainSwitchPark/CreatePark/DuplicatePark 复用 loadMountainPlan 整状态重置、mountainParkDialog 弹窗（列表/切换/改名/新建空白/复制当前/删除，列表过滤 boundPlotId 地块草稿、unbound 无删除钮）；index.html 层级条加「🏞 园区」按钮（plot 绑定模式由 terrain-ui 隐藏，地块库路径零影响）；terrain.css 补 mp-* 弹窗样式；新增 tests/v1214_mtn_parks 5 条）→
/* VERSION 沿革：v1213-mtn-settings（任务 #34 山地页设置入口落地：层级条右侧「⚙️ 设置」按钮 + terrain/mountain-settings.js 精简版弹窗——管材单价 19 档覆盖层（键集显式含 220，hc-core PE_OD_SERIES 是水力 18 档不能直接用）+ 角色单价（总管/主管/支管）+ 造价假设（电价/年运行小时/折旧年限），读写 core/economic-settings-store.js 共享存储与主页设置弹窗即时互通，不复制 TL_PIPE_PRICE_DEF 字面量（单一来源仍是 mod/material-table.js），未填键不预填 0；store 进 sw CORE 预缓存；新增 tests/v1213_mtn_settings 4 条（vm realm 原型坑：跨 realm 对象须拷回宿主再 deepStrictEqual））→
/* VERSION 沿革：v1212-terrain-params-panel（用户实测反馈三连修：①「末端流量有了但不能水力计算」——根因是 outlets 模式点第②步被强制跳第③步（gotoStep 1248 行），且保存/计算的反馈写在别的步骤面板里看不见；②「灌溉参数面板没有内容」——同根因；③「左栏下滚时四步标题栏要固定」。重构：第②步定名「灌溉参数」并整合流量来源选择 + 末端压头/未测高差 + 分栏（按分区灌溉参数⇄灌溉参数卡 / 按支管末端流量⇄支管末端流量卡，mtnEstimateCard data-mtn-step 3→2），切来源不再跳步；第④步只留「水力计算（管径、水损、流量和扬程）」按钮 + 结果区；「保存支管流量并计算」算完自动跳第④步看结果；#mtnStepNav position:sticky 顶部固定；层级条「④泵选型」旧文案改「④计算结果」；指南第⑤步流程同步；v1211/v1156 断言同步）→
/* VERSION 沿革：v1211-terrain-simplify（接手并行会话 terrain-wip-round3 半成品并收尾——山地页大幅简化：②滴灌参数（全局默认三项+逐区微调）、③连接管网、④统一计算卡「计算管径、水损、流量和扬程」；退役 C 专家水力校核面板/泵选型面板/平地模式复选框/喷灌独立估算与布置叠加（模块与处理器保留，DOM 回流即复活）；新接线 MountainHL.estimate 支持 zones 模式（副本上把分区滴灌参数转成临时末端需求，分组语义保持：已命名组同工况、未分组单区独行；分区已设压头优先），#mtnCalculateNetwork 绑定 mountainQuickEstimate；步骤改名「滴灌参数/连接管网/计算结果」、流量来源文案「按分区滴灌参数」；5 个测试文件退役断言改防回潮 + 新增 tests/v1211_terrain_simplify 7 条；指南第⑤步流程同步）→
/* VERSION 沿革：v1210-nav-plain（用户拍板「导航栏取消圈1/2/4/5 序号文字，纯显示层改动，功能与锚点不动」——专业设计软件导航不标步骤，步骤指引收敛到使用指南页 + 页内层级条；runye-nav 5 个 label 去序号、v1203/nav_order 断言同步+防回潮；指南页 FAQ 与「顶栏⑤山地」引用、index 闸门与②③层级条「顶栏无③按钮」→「导航栏无此入口」措辞同步）→
/* VERSION 沿革：v1209-outlet-labels（并行会话山地管网图末端标注：每个末端节点旁标注「标签 + 流量 m³/h（未填则提示流量待填）」——mountainOutletRows 读数与末端流量模式同源；标注字号/描边随画布缩放自适应（宿主 getBoundingClientRect 反推 unit，写 --mtn-label-size/--mtn-label-stroke CSS 变量）；terrain-ui +103 行、测试 +33（全量 1197/0））→
/* VERSION 沿革：v1208-head-estimate（并行会话山地快速规划估算：RyMountainHeadLoss 新增 estimate(plan)——在深拷贝副本上做「末端流量模式→管径选型 Sizing→管件损失 Fittings→逐段水损」的规划级估算，绝不写回原方案、不制造工程证据（缺 site 边界/非末端模式/引擎缺依赖均如实报 error）；mountain-head-loss 依赖扩为 hc-core+draft+flow+pipe-sizing+fittings 五件；terrain-ui 接线 +41 行、测试 +86 行（全量 1196/0））→
/* VERSION 沿革：v1207-terrain-point-draw（并行会话山地管线交互重构：折线从「按住左键拖画」改「逐点点击落点」——③a 进模式提示/③b pointerdown 逐点落点 + pendingDbl 防双击误判/③d 抬起不提交（svg+document pointerup 双提前 return）/③f Backspace 撤点撤空即取消；道路绘制保持拖画语义不变（⑤ 隔离两种语义）；mtnDrawActions 绘制操作浮条 + mtnObject/mtnIssue 对象卡与待完善卡 + 批量应用；mountainFinishCut(true) 二段式确认 + 切分预览提示；terrain-ui.js +417 行、测试同步 +145 行（mountain_draw_to_head_chain 断言对齐新语义），全量 1190/0）→
/* VERSION 沿革：v1206-doc-closure（文档收口整改 G01–G05：G01 doc-sync stripVolatile 快照日期行归一化 + check 硬门 + --soft 旁路；G02 两份入口文档旧叙述作废；G03 程序地图去数字留判断 101→60 行；G04 导航 ④/⑤ 顺序归正——顶栏 ①②③④⑤（用户可见变化）；G05 pre-push 推送闸门 + flaky 台账 + README 首次配置；同版修复 terrain/index.html 误带入的并行半成品 DOM（恢复 v1205 基线，HEAD 链自洽 v1185 复绿））→
   v1205-guide-gate（用户指令「操作流程单独做一个页面，让使用者每次都先读」：新增独立页 操作指南.html（自包含样式，五步流程 + ③由②自动进入说明 + 常见问题，收编 SW CORE 离线可用）；index.html 加 #guideGate 使用前必读闸门——sessionStorage 粒度，新会话首开必读、点「我已了解」进入，同会话刷新不重复，不做永久跳过项；runye-nav.js 加「使用指南」显式入口（win:1 新窗口、feat:'' 免费）；②③层级条补「自动进入/顶栏无③」断链文案（tests/v1203 断言同步）；新增 tests/v1205_guide_page 6 条）→
   v1204-hygiene-hash（工程卫生整改发布：H09 版本串内容哈希契约——全站 ？v= 从手工数字串改为目标文件 sha1 前 8 位，契约范围 12 个根/子目录 html + terrain/index.html + core/bootstrap.js 共 177 条引用，scripts/version-hash.cjs --write/--check 入门禁，tests/_verhash_lib.cjs 三函数支撑 12 个测试文件改写为哈希口径根治「改文件忘抬号」停摆；H11 ！important 预算棘轮——scripts/css-budget.cjs 扫 css+html 出现次数，style-budget.json 基线 1076，--check 超基线退 1，接入 npm run check 告警段（P5 转硬门待 3 次无争议提交后）；H08 doc-sync HEAD 行改「快照时点元信息」语义，stripHeadLine 归一化比对破「刷快照→新提交→又过期」死循环；npm test 1167 pass 0 fail，三 --check 全 EXIT=0）→
   v1203-nav-steps（审计第6条 方案A 导航层级：导航 5 个工作流入口加序号「① 在线地图 ② 分区与布管 ③ 管线编辑 ④ 多地块 ⑤ 山地」——hash/id/feat 全部不动仅显示名（runye-nav.js label + oldLabel 溯源字段）；四个主页 section + 山地页顶部新增常驻层级条 .ry-step-bar（style-01.css）写清「第几步→结果进入哪步」；全站用户可见文案页名同步（「分区与管路」→「② 分区与布管」「管路规划」→「③ 管线编辑」「多地块规划」→「④ 多地块」「山地规划」→「⑤ 山地」）；tests 断言同步、verify_nav_compact WANT_ITEMS 按探针实测 15 项重写（清掉早已脱节的地块绘制 v805/地形模块 v974/更多▾ v1110）；新增 tests/v1203_nav_steps.test.cjs 6 条）→
   v1202-lazy-load（首屏瘦身三件套，性能分析三项拍板落地：L1a ai-plan 81KB 仅 ?smart=1 条件注入主页面不再加载；L1b CloudBase SDK 772KB 改按需加载——index/terrain/plugin-admin 三页静态标签删除，cloud-sync 新增 ensureCloudbase 统一入口（本地 bundle 优先 + CDN ESM 兜底），触发点=登录面板打开预热 / cloudInit 发现 SDK 缺失时拉起，未触发时权益门控保持无 SDK 全放行 v361 契约；member-ui boot() 自动 whenSdk 链改 initEntitlements() 按需；L3 sw.js 新增 VERSIONED_CACHE——带 ?v= 的同源 js/css 缓存优先后台更新（SWR，键含完整查询串版本变键必变，activate prune 旧版本条目），HTML 保持网络优先）→
   v1201-interpolation-dirty（并行会话：DEM 高程插值——地块高程采样插值、管长按斜长计算、高点剩余压头校核）→
   v1192-fittings（管件库自动局部损失：mountain-fittings.js 六种管件 ζ 库 + 管件清单录入，水力校核自动算 Σζ·v²/2g 与摩擦同源流速，人工值可覆盖）→
   v1191-pipe-drag（用户批注 C「补断点拖拽编辑」：山地③步管段端点拖拽——工具轨新增「拖拽管段端点」模式，管网节点画可拖手柄，拖拽中端点实时跟手+吸附预览（排除被拖节点自身及相邻管段防自环）；落点三层裁决由 mountain-network-draft.moveNode 完成：①容差内命中既有节点→并入（连接改挂、自环退化段删除、设备/高程随迁）；②投影命中非相邻管段中段→T 接拆分成节点（复用 addRoute 拆分拓扑），zoneInlets 引用段显式拒绝拆分（inlet-segment-locked，接入位置无法安全重指）；③自由移动（相邻段端点顶点同步改写）。纯函数 11 条测试全绿）→ v1056-pipe-layer-unify（用户实测「管线有多层数据」：统一工作区两层叠放，管路开关只藏三级层、自动重算后三级层未刷新致 v875 同代抑制失效 → 两套管线叠加。修复：管路开关写入 __ryPipelineLayerVisible 同时控制二级静态管线层；自动重算成功联动刷新三级层（不传 publishToMap）；一级管残留只在三级模式上屏）→
   v1055-auto-regen-legacy-upgrade（用户实测死锁修复：旧档案管线无代际签名，被「无签名不重算」保守条件挡死——改角度/面积后管线纹丝不动。取消隔断：无签名也触发升级重算（首次重算后带签名走正常比对），加失败冷却 FailSig 防 alert 骚扰）→
   v1054-partition-auto-regen（用户拍板「生成施工图在三级之后」：二级移除生成按钮，分区变化自动重算管线（ppRender 签名比对+防抖+逐块态豁免），三级新增 #tlGenerateDiagram 定稿按钮=刷新简图+同步在线地图）→
   v1053-pipe-reuse-generation-check（数据唯一性续篇：三级 tlAutoGenerate 复用二级管线前必须校验代际——滴灌带每按当前分区现算，管线却是「生成施工图」存档；签名不一致就不复用、走兜底自布管（与滴灌带同一 cuts 恒同代）并红字提示回二级重新生成）→
   v1052-restore-matches-partition（用户实测「滴灌带纵向、管线竖直与其
   平行」——管线是旧分区布局的存档几何，v355 恢复签名只锚边界不锚分区参数，改了
   分区参数边界没变就会把旧管线盖回新分区图面。修复：管线生成时记录分区切割签名
   （边界+行列+设计宽高+角度+末排并入），恢复链校验异代即清空管线并提示重新生成，
   画布对过时管线常驻右上警示）→
   v1051-regen-clears-old-pipes（用户拍板「数据唯一性」：点「生成施工图」
   一律清空重算全部主管/支管/阀门，不再按「布局过时」条件复用旧管线；
   退役 ppMainDirectionOutdated / ppPartitionLayoutOutdated / ppAnglePipeRegenPending）→
   v1050-main-parallel-branch（主管恢复为与支管同向、同设计中心线；
   删除错误的垂直主管兼容旋转；计划/水力仍读中心线，图面偏移只用于显示）→
   v1049-zone-list-compact（实切分区明细改为五列无单位紧凑表格）→
   v1048-centered-cross-pipes（修复生成时报错；支管/阀门居中，主管按支管方向垂直布置）→
   v1047-area-center-pathmeasure（逐区面积统一、管线阀门回到分区中心、移除手工路径测量交互）→
   v1046-repartition-publish（面积重划后按当前切线重建，并清理旧几何节点后发布地图快照）→
   v1044-area-repartition-publish（按有效实切分区校验地图发布；分区几何变化时先重建管线）→
   v380-cache-fix（另一会话的缓存修复）→ v381-plugin-aiplan（本次新增 ai-plan
   插件 + core/data-service.js、core/event-bus.js、core/ui-shell.js 均在 CORE 白名单内，必须抬版本，
   否则离线态会取旧文件）→ v382-da-decouple（数字农业与灌溉工具完全剥离：
   删桥接层文件及其在 index.html 的引入与调用点，CORE 列表同步移除该项）→
   v383-thin-scrollbar（两项：① 用户要求全站滚动条最窄最短——runye-theme.css 删除压制自定义的
   标准属性 scrollbar-width（有头实测 Chrome/143 下 thin=10px、默认=15px、仅 webkit 4px=4px），
   全局 webkit 4px 半透明灰圆角丸，mod/style-01/02/05.css、filter-system、network-editor.css 的
   5px 覆盖同步对齐；② 用户要求「管网装配（平面图）」功能全部取消——network-editor.js
   EDITOR_OFF 总开关置 true，卡片/叠加层/观察器整体下线。以上均在 CORE 白名单内，必须抬版本）→
   v384-sprinkler（喷灌专项 TASK_sprinkler-pipeline_20261012 全链路：terrain 直接填间距 12×12 +
   sprinklerBom/tankVolumeEstimate/boostModel + terrain 页 BOM 落桥 + 新增 plugins/sprinkler 壳插件
   两文件进 CORE 白名单，必须抬版本）→ v385-global-open（并行会话：全站功能暂全开放）→
   v386-undock（用户指令剥离四功能入口：多地块规划/管路拼装/经济指标分析/数字化建模——runye-nav.js
   MORE_ITEMS 摘四行、智能规划侧栏摘四链接、plugins.json 移除 pipe-assemble 壳插件、CORE 同步移除
   其两文件；业务文件全部保留，将来把对应行/条目加回即可恢复，必须抬版本）→
   v387-nav-flat（用户指令：「更多」内容全部展开到顶栏——runye-nav.js 六项移入 ITEMS、
   MORE_ITEMS 置空保留面板承接管网优化详细分析，必须抬版本）→ v388-plugin-control（全站外挂插件开关：
   loader 启动前读取服务端配置，新增 plugin-admin.html 与云函数接口；后台纳入 CORE，必须抬版本）→
   v389-nav-panel-preserve（修复 v388 引入的时序回归：loader 的 controlPromise 网络等待把 pipe-optim
   插件接管推迟到权益重渲染之后，「更多」面板随导航重建被清空、注入的「管网优化详细分析」按钮丢失
   → 插件容器判定 null 错落顶栏、面板恒空（compact 闸门 M2/M3/M4 红）。runye-nav.js mount()
   重建前保留面板内外部注入按钮（排除 data-ry-navitem / data-ry-plugin-nav / data-ry-mbr，
   后两者由 ui-shell 自行重挂防双份），新面板建好后回插。runye-nav.js 在 CORE 白名单内，必须抬版本）→
   v390-plugin-migrate-4（用户指令：过滤系统/材料清单/轴测图/系统图四项作为外挂插件接入主程序；
   生成系统图与地块绘制留在主程序不动。新增 plugins/filter-system、material-list、iso-view、sys-view
   四个壳插件（业务零改动，接管 runye-nav 老导航项 + 重渲染抑制器），八文件进 CORE 白名单，必须抬版本）→
   v391-nav-reorder-decouple（用户指令三项：① 顶栏重排——智能规划第一（ai-plan 锚点改「地块绘制」）、
   地块绘制移到在线地图之前（pre:1 提前）、多地块规划恢复上线（v386 剥离条目原样加回，地形模块之后）；
   ② 管网优化入口与主程序脱开——pipe_optim_ui.js 不再自注入导航按钮，pipe-optim 插件直接持有
   「更多」面板入口（config.container），契约 C22/C25/C26 与 I13/I14/I15 同步改写；③ 为让重渲染后
   锚定项不被 [v377] 兜底挪走，core/ui-shell.js mountNavs 对锚定项按锚点重定位）。
   runye-nav.js / core/ui-shell.js / pipe_optim_ui.js 均在 CORE 白名单内，必须抬版本）→
   v392-iframe-shell（桌面端地图/地形/水力校核 iframe 首进懒加载后常驻，新增 mod/inline-31.js 入 CORE）→
   v393-map-embedded-nav（在线地图在主程序 iframe 内隐藏页面自身功能导航，只保留主导航）→
   v394-bom-nav-merge（材料清单单入口联动 BOM 面板）→
   v395-embedded-nav-unification（地图/地形/水力子页嵌入时统一隐藏重复功能导航）→
   v396-terrain-plot-angle（用户指令：地形模块地块增加旋转角度，复刻地块分区同款——
   terrain/index.html 制图区左上角快捷条「地块角度+落定基准」；terrain-ui.js 显示层整组
   刚性旋转（联合包围盒中心为轴，地块/RTK点/喷灌叠加同步跟随，只影响显示不重写数据），
   落定=地块轮廓与RTK高程点一起改写为新基准（栅格不转）。terrain 三文件均在 CORE 白名单，必须抬版本）→
   v397-kmz-import（地图支持直接导入 KMZ：解析 ZIP 中央目录，解压 doc.kml/首个 KML 并复用原导入链路；
   未引入第三方依赖，地图页面已在 CORE 白名单内）→
   v398-contour-dxf（TASK_contour-dxf_20261012 路径B：等高线 DXF 解析插件——CAD 另存 DXF →
   提取 LWPOLYLINE(顶点/38整线高程)/POLYLINE+VERTEX/SPLINE 控制点/LINE 顶点 Z + TEXT/MTEXT 纯数字标注
   → 高程点集 → 导出 CSV / 写入 terrain 高程状态接口（零新增 localStorage 键）→ 高差建议供水力扬程。
   无 Z 实体不产点不补 0；terrain 内核动态 import 只读复用零侵入。三文件进 CORE 白名单，必须抬版本）→
   v399-file-menu（用户指令：导航增加「文件 ▾」统一菜单——所有导入/导出/工程操作收进一个折叠入口。
   新增 mod/inline-32.js（菜单构建+动作分发：主程序内直接调 runyeDxf/RyIsoDiagram/headModal/runyeSaveProject
   等，独立页经 RyFrameShell 切 iframe 后触发 btnImport/btnGeoJSON/fileSHP 等按钮）；
   index.html 加 #fnFileMenu 静态块 + runye-nav.css 加 .fn-file 皮肤。   index.html / runye-nav.css /
   mod/inline-32.js 均在 CORE 白名单，必须抬版本）→
   v400-contour-dxf-panel-fix（contour-dxf 面板挂载修复：createMount 槽默认 display:none，
   position:fixed 面板在隐藏父容器内不渲染 → 改挂 document.body（archive/case-lib 同口径）。
   plugins/contour-dxf/main.js 在 CORE 白名单，必须抬版本）→
   v401-file-menu-complete（补齐等高线 CSV 菜单入口并将 BOM/等高线项定位到面板导出控件；
   RyFrameShell.show 增加独立页动作的同口径会员门控；菜单保持 .fn-file-panel 独立类）→
   v402-nav-more-collapse（用户指令：过滤系统/轴测图/系统图/滴灌带查询 折叠进「更多 ▾」
   （runye-nav.js ITEMS→MORE_ITEMS，v346 线上锁随之退役——面板项已是上线功能）；
   协议自检(hello-world)/参数标定(calib) 插件 nav 声明 container='.fn-more-panel' 同入面板；
   「文件」按钮挂到「地块绘制」之前（mod/inline-32.js relocate + MutationObserver）并去掉 📂 图标。
   runye-nav.js / index.html / runye-nav.css / mod/inline-32.js / 两插件 main.js 均在 CORE
   白名单，必须抬版本）→
   v406-terrain-angle-cachebust（地形「地块角度」线上反馈无效排查：代码端独立页/嵌入iframe/真实键击/落定基准全链路实测全部生效，判定为用户端陈旧缓存（terrain 两脚本无版本参数）；terrain/index.html 两 script 加 ?v=406-angle 破缓存，必须抬版本）→
   v407-terrain-angle-persist（用户再报「地块角度一直为0不能调整」+截图横幅「0°无需落定」：
   实锤与地块分区的真实差异——pp 的 plotRotationDeg 随状态持久化（inline-11 3944/3998/4008），
   terrain 刷新即丢（原注释误称与 pp 一致）→ terrain-core load/saveState 白名单加入 _plotRot；
   terrain-ui 输入框状态回填（pp 4008 同口径）+ change 兜底回显 + 反馈横幅 + 绘制异常可见化。
   terrain 三文件 + sw 均在 CORE 白名单，必须抬版本）→
   v408-member-admin-console（用户指令：会员管理与规则参数并入 plugin-admin 统一后台——
   云函数 v2c 新增 configGet/configSet/adminMembers/adminMemberGrant（ry_kv global:member-config，
   管理员复用 RY_PLUGIN_ADMIN_UIDS）；runye-entitle.js 启动拉取云端规则覆盖内置默认（fail-open）；
   plugin-admin.html 扩展三页签（插件/会员管理/规则参数）。plugin-admin.html 在 CORE 白名单，必须抬版本）→
   v409-member-bind-view（用户要测邀请绑定关系：云函数 v2c-3 新增 adminMemberBind（管理员查某用户
   邀请码/进度/名下 links）；后台会员详情新增「邀请绑定关系」懒加载块。plugin-admin.html 在 CORE
   白名单，必须抬版本）→
   v410-terrain-elev-viz（地形深化一：RTK 高程可视化——terrain-core 新增 planeSlope/buildElevField/
   contourSegments 纯函数（IDW 高程场 + marching squares 等高线）；terrain-ui 制图区新增「高程着色」
   「等高线」开关 + 色带图例 + 地块标签坡度标注，全部显示层语义随地块角度旋转；terrain/index.html
   elevTools 开关组 + elevLegend，?v=410-elev。terrain 三文件在 CORE 白名单，必须抬版本）→
   v411-tier-access（会员权益采用允许/拒绝/同步中三态；未同步期间禁用会员导航和iframe切换，
   并统一CAD/BOM操作提示；权益脚本进入离线CORE缓存，更新浏览器脚本版本）→
   v412-material-formulas（拆分材料表纯公式工具并纳入离线 CORE 缓存）→
   v413-zone-geometry（拆分多边形裁剪与轮灌分区面积纯计算模块并纳入离线 CORE 缓存）→
   v414-flow-geometry（将轮灌演示的 SVG 折线路径解析、最近点与距离计算提取为纯模块并纳入离线 CORE 缓存）→
   v415-pipe3d（新增三级管网 3D 预览：runye-pipe3d.js 读 window.tlDiagramData 用 Three.js 渲染总管/主管/
   支管/弯头/阀门/水源/滴灌带三维示意，自写轨道控制；three.min.js r147 本地自托管懒加载。
   两文件进 CORE 白名单，必须抬版本）→
   v416-tape-axis（布管方向单一事实来源：RyZoneGeometry 新增 axisFit/tapeAxisOf 纯函数——一次算出
   tapeAxis/pipeAxis/segs/代价报告，滴灌带 ∥ tapeAxis、主管∥支管 ⊥ tapeAxis 由构造保证；投票判据由
   「分区宽高比」改为「贴合单边铺设长度 S 的程度」，平票由更省支管一侧破平；带长超 S 自动分段。
   二级 ppBuildAutoPipes（原 v229 投票）与三级 tlAutoGenerate（原 v150b 逐区判向）改消费同一函数。
   mod/zone-geometry.js / inline-09.js / inline-11.js 均在 CORE 白名单，必须抬版本）→
   v419-manual-zone-limit（手动分区超限保护 + CAD工具栏脚本拆分，新增 mod/ry-cad-toolbar.js 入 CORE，必须抬版本）→
   v420-plot-editor-split（大文件拆分一：绘图编辑器 IIFE（07 管路规划与施工简图，402..4071 行逐字节）自
   inline-11.js 迁出为 mod/plot-editor.js；inline-11 仅余二级扬程面板顶层段（24KB）。审计确认 head 与 IIFE
   双向零符号依赖、IIFE 对外全部调用时守卫，加载顺序铁律=plot-editor 紧跟 inline-11 之后。新文件入 CORE，
   必须抬版本）→
   v421-mat-table（大文件拆分二：材料清单/材料表管理（TL_PIPE_PRICE_DEF 单价默认表 + tlPipePriceByOd +
   updateMaterialTotals + mat* 可编辑表格，493..1491 行逐字节）自 inline-09.js 迁出为 mod/material-table.js；
   边界审计：出带依赖仅 render/fmt/fmt0（call-time），带外引用 18 符号全 call-time，inline-09 本非 IIFE、
   符号原就是全局 ⇒ 迁移零语义变化；表格 HTML 骨架仍由 inline-09 的 render() 生成。加载顺序=先于
   inline-09（其尾部 IIFE 的 ready.then(render) 微任务在两脚本间触发首屏 render，须本文件先就位）。
   新文件入 CORE，必须抬版本）→
   v422-head-system-svg（提取首部系统图纯 SVG 布局/绘制模块，index.html 先行加载且新增 CORE 缓存项）→
   v423-header-layout（将三级简图标题换行/拖动/调宽交互从 inline-09.js 拆出为 mod/tl-header-layout.js；
   保留普通同步经典脚本，排在 inline-09 之后，复用 tlMeasureText 与生成器写入的 window 标题状态。新文件进 CORE）→
   v424-plan-calc-render（将扬程计算式和扬程分解的 DOM 展示从 inline-11.js 抽为独立渲染器，保留原全局入口与行为，新增 CORE 缓存项，必须抬版本）→
   v425-manual-zone-geometry（将手动分区尺寸与上限计算移入纯几何模块，inline-09 保留DOM参数适配与兼容入口）→
   v426-tl-polyline-geometry（将节点图层折线长度、沿线定位和弧长裁剪提取为纯模块）→
   v427-deepgreen-brand（全站品牌主色 token 深墨绿化：runye-theme.css 的 --ry-green-500/600/700/800/900、--ry-info、--ry-success、--ry-btn-shadow 改为深墨绿系 #173e32；同时 index.html 的 theme.css?v=1 升至 v=2。改 CSS 必须抬版本以重建 SW 缓存）→
   v428-panel-pilot（新增共享折叠/拖动面板交互库，试点主页面参数面板与在线地图分区角度面板；两项新资产纳入 CORE，地图页主题缓存版本同步至 v=2）→
   v429-local-admin（会员面板增加本机专用管理员测试会员，账号凭据仅保存PBKDF2哈希，登录状态可持久恢复；生产域名不启用）→
   v430-shoelace-panel（主设计参数面板改为紧凑分组布局，使用 Shoelace 数字输入控件并保留原生离线回退；增加可记忆的侧栏拖宽与折叠轨；参数字段 ID 和计算监听保持兼容）→
   v431-panel-layout-cascade（修正主页面既有布局规则覆盖拖宽变量的问题，并让窄屏折叠态收拢为紧凑横条）→
   v432-pp-side-panel（04 地块分区页参数栏 #ppSide 套用共享面板规范：深墨绿标题头与折叠/收起轨
   （mod/ry-panel.js rypCollapsible 驱动，记忆键 ryPpSideFolded）、灰条分组标题（水源与扬程/滴灌带铺设/
   分区与水力/水力计算结果，含 sl-icon）、紧凑键值行、Shoelace 数字输入代理（data-ry-proxy-for 桥接，
   原生 input 保留为数据源与离线回退）；字段 ID、计算监听与契约探针计数均不变；
   旧 .pp-plan-bar 横向暗色样式与 ::before 伪元素分组标题由 ry-panel.css 全宽替代，其版本参数同步抬升）→
   v433-core-script-audit（补齐主页面案例库、CloudSync 适配层和撤销模块的离线 CORE 预缓存；静态门禁校验
   主页面本地脚本均已缓存或登记有明确降级理由的例外，避免新脚本遗漏离线清单）→
   v434-pp-side-no-rail（按用户要求取消 04 分区参数面板的收起细条「参数」：折叠后标题头仍可见、
   点击标题头即可重新展开（data-ry-toggle），细条属重复入口；删该按钮与对应 CSS，折叠行为不变）→
   v435-skip-waiting（install 预缓存全部成功后调用 self.skipWaiting()，配合 activate 的
   clients.claim()：新版本 SW 立即接管页面，消除旧 SW 控制期「新 HTML + 旧缓存 CSS」的
   混合投递——这是用户反馈改样式后页面看不到效果的根因；预缓存失败仍保留旧 worker，原子性不变）→
   v436-pp-normalize（04 地块分区页参数栏样式归一第②刀：删除 style-01.css 两段
   #pipePlanSection 旧副本、index.html 内嵌 style 的参数栏段、body.ry-tool 统一层中
   pp 版 .pp-side 容器与子项压缩规则（grid 定位保留）、inline-11.js updatePlan 的
   内联 display:flex 写入；算式区浅色化规则搬家至 ry-panel.css 皮肤块并补齐容器布局；
   皮肤块撤除全部对抗性 !important——04 页参数栏自此只有 ry-panel.css 一个样式来源；
   tl/gr 页副本未动，属第③④刀）→
   v437-remove-plan-entries（用户要求：04 地块分区页取消「滴灌带压差改善」与「地形高程」
   两个动态注入入口——runye-inverse-design.js 移除 planTapeLaySide 行后的 ri-entry 按钮
   注入；runye-terrain.js 移除 planDh 宿主与 v280 的 planBtnRow 按钮行机制（RyPlanBtnRow
   导出一并删除）；   两脚本 01/土地流转/成组/设置页的入口不受影响；'plan' 作用域自此无入口））→
   v438-test-panel（用户指令：侧边工具面板样板页并入主程序——根目录新增
   runye-test-panel.html（样板复制 + 标题改「测试分区」），runye-nav.js ITEMS 在
   「地块分区」后加「测试分区」项（pre:1、feat:'' 免门控、href 指向该页），
   framePage 映射加 test-panel 分支，index.html #ryFrameShell 加
   frTestPanel iframe（data-fr-page=test-panel，懒加载）；本页进 CORE 预缓存）→
   v439-float-zindex（用户反馈：在线地图「分区角度」面板被地图盖住——共库 .ryp-float
   硬写 z-index:var(--ry-z-float)=200，同特异性后加载压掉页面自带的 1150，跌进
   Leaflet 层区间（200~800）。修法：共库删除 z-index 行（页面上下文相关值下放页面），
   地图页恢复 1150，测试分区页自声明 200）→
   v440-map-return-top（在线地图嵌入主程序时，回传地块改为导航顶层 index 页面，
   避免只把 iframe 内部跳转到 index.html 后出现嵌套应用及重复导航/状态栏；独立打开地图仍跳转自身）→
   v441-map-main-section（在线地图迁入主程序功能区，与地块分区/管路规划共用导航、状态栏和文档上下文，
   移除地图 iframe；新增 scoped 样式与初始化脚本纳入 CORE）→
   v442-native-terrain-hydraulics（地形与水力校核迁入主页面功能区，复用主导航、会员状态和页面上下文；
   独立旧页面保留兼容，新增功能区样式与初始化脚本纳入 CORE）→
   v443-terrain-panel（把三级页面的手动地形高程提升为独立侧栏分组，放在三级管网参数下方，
   默认折叠；三级工具栏切换时同步折叠状态）→
   v444-pp-style-layer-10（移除主程序模式下地块分区参数条的第二层卡片背景与描边覆盖，
   保留三级参数条样式）→
   v445-default-online-map（首次打开无参数网址时默认进入在线地图）→
   v446-default-online-map-active（页面初始活动区块设为在线地图，避免脚本启动前短暂或持续显示地块绘制）→
   v447-remove-water-head-label（移除地块分区参数栏“水源与扬程”装饰标题及仅供该标题使用的样式，保留计算字段与旧伪标题屏蔽）→
   v448-fluid-lift-input（泵提升高度输入填充侧栏行内剩余宽度，随可拖动CAD工具栏宽度伸缩）→
   v449-aligned-parameter-inputs（十项分区参数共享标签、输入、单位网格列；输入框左边缘对齐并随工具栏宽度伸缩）→
   v450-hide-relocated-separator（在移动到 CAD 侧栏的分区参数面板中同步隐藏已禁用的纵向分隔元素，消除参数行间空白）→
   v451-inline-plot-parameters（取消“地块分区参数”内层折叠，让二级工具栏分组展开后直接显示所有参数）→
   v452-inline-parameter-layout（恢复十项参数的标签、输入、单位横向排列；保留面板内 Shoelace 输入同步）→
   v453-disable-l2-schematic（停用二级简图的底部与移动端入口，并拦截旧程序切换路径；保留原实现与样式）→
   v454-terrain-sidebar-peer（地形高程统一作为CAD工具栏内与二级、三级同级的折叠分组；清理三级参数条旧入口并更新脚本缓存地址）→
   v455-full-width-head-formula（扬程算式在CAD主面板内撑满侧栏内容宽度，并允许按宽度换行）→
   v456-input-width-64-single-source →
   v457-hydraulic-path-loss（修复三级改径后逐路径损失被全局代表值覆写；纳入水源距离；
   将二级/三级计算轴功率与建议电机额定功率分开显示，经济电费估算改用计算轴功率）→
   v458-unified-design-path-loss（设计管径与手动改径均使用同一套逐路径水头损失算法）→
   v459-target-velocity-row（三级水力项目标流速移至表头下、联合流量上方）→
   v460-planbar-uniform-fontsize（三级左栏「联合灌溉/面积成组/轮灌演示」按钮与输入框字号收回 11px，
   与「联合灌溉」标签一致；对冲 runye-typography.css 对 input/button 的 13px 归一）→
   v462-demo-dot-chips（轮灌演示组 chips 改为圆形填充色+阿拉伯数字，填充色与工作区分组色带
   4 色循环同源；tlDemoChipSync 保留 .tl-demo-dot 只翻转选中态）→
   v463-irrigation-data-store（集中管理水力校核与地图共用的管网/设计快照读写，沿用现有键名和v1格式）→
   v464-laylen-relabel-move（二级左栏「单边铺设长度」改名「铺设长度」并挪到「滴头流量」之下、
   「分区划定」之上；id=planTapeLaySide 不变，消费点零改动）→
   v465-demo-icon-ctl（轮播/退出取消文字改图标 ▶/⏸/■；演示 chips 行改块级 flex，
   与「轮灌演示」标题行距加大）→
   v466-terrain-bridge-store（集中管理在线地图到地形模块的一次性载荷交接，保留 key/payload，
   消费时先删除以维持单次导入语义；新增 core/terrain-bridge-store.js 纳入 CORE）→
   v467-tape-spacing-relabel（二级左栏「滴灌带间距」改名「滴带间距」；id=planTapeSpacing 不变）→
   v468-sprinkler-bridge-store（集中管理地形喷灌成果快照的 remove/set 写入与插件只读解析，
   保留 runyeSprinklerResult、manifest 可配置 key 和既有载荷；新增 core/sprinkler-bridge-store.js 纳入 CORE）→
   v469-areagroup-annotate（三级左栏「按亩组合」实体按钮取消，改「亩（按亩组合）」括弧注释；
   执行入口收敛为「面积成组」点击+亩数框回车，acb 接线与死样式一并清理）→
   v470-areagroup-btn-restore（撤销 v469：「按亩组合」是执行按钮不能取消——按钮 DOM、acb 接线、
   样式三处原样恢复，括弧注释撤销）→
   v471-flow-connector-link（轮灌演示水流找阀升级：首选 45° 连接管 line 两端坐标直接关联
   阀门与主管锚点，零阈值、随图面自动成立；v354 的 8px/40px/6px 固定阈值降级为兜底——
   修复大分区/合并组水流不走斜管、垂足直插支管的回归）→
   v472-terrain-title-beta（地形模块页标题改「地形模块·测试中」：terrain/index.html 与
   主页面内嵌 terrainSection 两处 h1 + 独立页 <title>，导航清单项名不变）→
   v473-areagroup-right-align（三级左栏「按亩组合」按钮右缘与「4区」右缘对齐：
   两参数行结构对齐撑满栏宽——行1 区按钮均分余量、行2 亩数输入框吃余量，
   两行右缘天然重合，v227 左对齐保留；style-01.css ?v=473）→
   v474-plot-diag（面积缩水排查诊断入口：mod/ry-diag.js，地址栏 index.html#rydiag
   弹层展示 measuredArea/measuredPolygon/planDims 与地块库全部记录（含按环 geodesic
   实测），一键复制；只读不改状态，纳入 CORE）→
   v475-transfer-live-draft（回传地块绘制以画布为准：画布环与候选记录面积差>0.5% ⇒
   先落库（另存新条目、不覆盖旧记录）再回传，修复「卡片显示 A 亩、传过去是旧记录
   B 亩」（182.92→274.62、397.29→145.73 均为此因）；saveCurrentDraftToLibrary
   支持 opts.newId。online-map.js ?v=475-transfer-live-draft）→
   v476-pwa-reset（#ryresetpwa 一键清除安装面板关闭标记 runye_pwa_install_dismissed，
   面板恢复出现；ry-diag.js ?v=476-pwa-reset）→
   v477-del-confirm（删除/解散成组确认改页面内自绘弹窗 ryConfirm：原生 confirm() 被用户
   勾选「阻止此页面显示更多对话框」屏蔽后恒返回 false ⇒ 「🗑 删除地块点了没反应」；
   runye-map-enhance.js ?v=477-del-confirm）→
   v478-plot-ref-geometry（在线地图弹窗回传增加几何指纹，接收端拒绝重复编号或陈旧弹窗
   静默命中其他地块）；v479-plot-transfer（三条地块回传路径统一到分区页，同页立即消费引用，
   原始地块记录只读，重复编号拒绝设为当前；更新主页面脚本查询版本与核心缓存）→
   v481-angle-live（分区角度面板链路排查+交互修复：headless 实测证实「地图改角→应用→
   回二级」链路完好，故障观感来自①±1°/输入角度不实时转线、必须点应用才有反馈，
   ②「回二级继续规划」在角度未应用时静默拒绝（仅状态行小字）。修复：drawPreview 实时
   预览（绕地块中心旋转已划分区线，仅显示不落数据，点应用才真正重划）；回二级前自动
   应用；状态行成功绿/失败红着色。runye-map-partition.js ?v=481-angle-live）→
   v483-angle-preview（用户实测指正：v481 预览把分区格整块刚性旋转，格外边缘跟着转出去，
   看起来像「地块轮廓线也转动了」。改为只画分割线：从分区格边提取分割线（按方向+法向
   偏移归并共线段），旋转后与真实地块环求交取弦、越界裁掉——轮廓永不旋转，与正式应用
   的引擎行为（重划+按边界裁剪）一致。runye-map-partition.js ?v=483-angle-preview）→
   v485-ai-panel-hide（用户要求取消二级页右缘「AI灌溉方案规划」悬浮面板（含折叠竖条），
   但保留导航栏「智能规划」功能。关系澄清：导航「智能规划」= 新窗口打开 index.html?smart=1
   （runye-ai-plan.js smartEntry 分支 → installSmartWorkbench 全屏工作台）；悬浮面板与它共用
   同一脚本但互不依赖；工具栏「🤖 AI规划」按钮也走独立窗口。改法：syncSection 在非
   smartEntry 页面恒 display:none（面板仍创建、绑定与导出/导入/回传逻辑零改动）。
   runye-ai-plan.js ?v=484-ai-panel-hide）→
   v486-angle-fix（用户实测：旋转角度时「分区混乱」——不规则地块的格子被边界裁剪后带有
   沿边界走的跟随边，v483 提取分割线时把跟随边也当分割线并按边自身方向延伸，方向族实测
   从理论 2 个暴增到 4+ 个（76/83/166/173/113°），边界被当成一堆旋转线画出。修复：只收
   平行于分割方向 ±2.5° 内的边（点积 |投影|≥0.999），跟随边一律跳过；线延伸方向恒用
   分割方向 dir。runye-map-partition.js ?v=486-angle-fix）→
   v487-src-label-gap（用户要求：「水源/水泵」标注文字与水源点示意圆脱开距离——原间隙仅
   约 6px 几乎贴着。施工图 SVG：标签基线 -16→-30、流量/扬程行 +22→+32；交互画布「水源」
   基线 -13→-22。mod/plot-editor.js ?v=487-src-label-gap）→
   v488-worst-in-plotgroup（用户实测：三级简图紫色最不利路径水流动画线与管道路径恒定偏位约 8px——
   根因：紫线是唯一画在 #tlPlotGroup 地块组之外的几何图层，而 tlInitDrag 的图面拖动位移
   存 localStorage['tl-plot-pos'] 且每次重生成自动恢复，组内管线整体平移、组外紫线不动。
   修复：记 tlPlotGCloseIdx 后 splice 插到地块组闭合前（随拖动平移；时序仍在快照落地后）。
   mod/inline-09.js ?v=488-worst-in-plotgroup）→
   v489-legend-right（用户实测：三级简图底部图例与参数行重叠——参数行从左起排、长了
   压到居中图例。图例 6 槽位（总宽约 346px）改靠 A3 右边框对齐：lx=svgW/2-180 →
   svgW-358（右缘距 frame 右边线 4px），与参数行同基线不变。
   mod/inline-09.js ?v=489-legend-right）→
   v490-mapside-style-slim（用户要求：在线地图左栏样式逐层扒开简化、不影响整体效果。
   按 ui-style-reference 单一出处方法论只删死码/并自冲突，不改任何活规则：
   ① 删 v322 全局滚动条段（*::-webkit-scrollbar 四条，全被 runye-theme.css v383
     同特异性后加载覆盖，实际生效一直是 theme 的 4px 灰丸）；左栏局部 5px 绿拇指
     （.side/.sr-list 专属规则，特异性更高）保留不动。
   ② .side 右边框两处自冲突（s-300 + 块尾 v322 transparent）合并为一处 transparent。
   ③ 删 10 处被 runye-typography.css 13px !important 压死的 button/input/select
     font-size 声明（.mbtn/.sr-item/.place-go/.place-del/.place-send/.map-float-actions
     .mbtn/.ry-angle-panel .save-row .mbtn/#mapPartitionTools select/.ang-btn/
     .map-angle-value input/.side input[type=text]/.ah-fold）——字号统一出处=typography 层。
   ④ 删 :root 死变量别名 --s-200/--s-600（全页零引用）。
   等价性：27 项 computed style 快照（_mapside_snap.js）before/after 全一致，
   左栏截图目视一致。runye-map-measure.html）→
   v491-recipe-lib（用户要求：红框 10 项输入参数可整组保存为命名方案、随时调用，
   持续沉淀「地区 × 作物 × 铺设配置」配方库。二级左侧面板 #ppPlanBar 下新增
   #ppRecipeBar（名称框+存/下拉+调用/✎改名/🗑删除，无弹窗，反馈走状态行）；
   数据 = localStorage['runye_irrigation_recipes_v1']；逻辑 = plot-editor.js
   ppRecipeFlow（复用 ppAiPlanFlow 的 snapshot/apply 模式：回填派发 change/input
   触发实时重算 + tlPlanTargetV 联动 + 按新参数重划分区）；皮肤 = ry-panel.css
   .pp-recipe-*（24px 控件/6px 圆角/品牌绿，对齐面板基准档案）。
   mod/plot-editor.js ?v=491-recipe-lib、mod/ry-panel.css ?v=491-recipe-lib）→
   v492-cad-recipe-skin（用户实测：CAD 工具栏宿主里配方行是浏览器默认样式——
   根因 = 皮肤只写在 ry-panel.css 的 #pipePlanSection 前缀，宿主把面板节点移入
   #ryCadSide 后选择器失配；按基准档案流程跑 scripts/refresh-cad-twin-css.cjs
   重新生成 #ryCadTwinCss 镜像，.pp-recipe-* 以 #ryCadSide [data-pp=...] 前缀
   同步入镜像（同时同步了 style-01.css 单选择器写法的 4 条过期镜像差异）。
   index.html #ryCadTwinCss，随 SW 更新生效）→
   v493-recipe-ui-tweak（用户要求：①「💾 存」去图标只留「保存」两字；
   ②方案标签不再占 84px 基准列改紧凑排，名称框从标签右侧一直撑到保存按钮。
   mod/ry-panel.css ?v=493-recipe-ui-tweak + 镜像重新同步）→
   v494-map-draw-toolbar（用户要求：在线地图左栏「绘制」区整体迁出，做成地图区
   顶端的可拖动工具条。runye-map-measure.html：左栏删「绘制」section（注释留恢复
   说明），.map-wrap 内新增 #mapDrawTools（抓手 ⠿绘制 + 开始画框/完成并画下一块/
   加点/撤销/测距/清除 六钮，id 全部不变 → online-map.js 零改动）；拖动/位置记忆
   复用 mod/ry-panel.js rypDraggable（bounds=.map-wrap，clamp 在地图区内 = 永不
   超出导航栏；位置存 localStorage['mapDrawToolsPos']）；ry-panel.js 新增
   data-ry-default-left 默认水平位置钩子（未设置走原右缘逻辑，既有面板零影响）。
   mod/ry-panel.js ?v=494-drag-default-left（index.html + runye-map-measure.html
   两处引用同步抬）。 -->
   v495-map-draw-toolbar（用户截图反馈「工具栏在哪里？没看到」——根因：在线地图在
   独立页 runye-map-measure.html 与主程序 index.html #onlineMapSection 各有一份
   副本，v494 只改了独立页。本次同步主程序内嵌版：index.html 删左栏「绘制」section
   （注释留恢复说明）、.map-wrap 内 #map 后插入同款 #mapDrawTools（结构/属性与
   独立页完全一致，id 不变 → online-map.js 零改动）；mod/online-map.css 尾部追加
   #onlineMapSection .map-draw-tools 系列样式（含 .dt-grip/.mbtn/.btn-on），引用
   ?v=441-map-main-section 抬为 ?v=495-map-draw-toolbar。教训入档：改在线地图
   必须同步两处副本。index.html / online-map.css 均在 CORE 白名单，必须抬版本）→
   v496-map-hint-remove（用户要求：删掉测量结果栏下方那段绘制流程长提示
   （「点击地图添加顶点；拖动顶点可微调……面积按真实球面经纬度计算。」）——没啥用。
   index.html 与 runye-map-measure.html 各删一行 <div class="hint">（在线地图按
   v495 教训两处副本同步改）；online-map.js 的状态提示（十字光标/成组等）不动。
   两文件均在 CORE 白名单，必须抬版本）→
   v497-map-side-font（用户要求：在线地图左栏「定位三亚/切换底图/GeoJSON/KML/导入地块…」
   等文字缩小。按钮/输入框 13px→11px、高度 34→28px；栏目标题 .sec-t 11→10px。
   v490 起 typography.css 对 button/input 全局 13px !important，故用
   #onlineMapSection .side（独立页 .side）作用域 + 同载 !important 靠 specificity 压过；
   浮动面板（分区角度/地图浮动钮）在 .map-wrap 内不受影响。mod/online-map.css 尾部追加
   + index.html 引用 ?v= 抬为 497-map-side-font + runye-map-measure.html 页内
   <style> 追加 .side 作用域同款（v495 教训：两处副本同步改）。
   三文件均在 CORE 白名单，必须抬版本）→
   v498-pump-override-merge（统一合并面板分类选径与图面逐段改径，避免更新扬程时丢失任一覆盖；
   inline-09 暴露图面口径快照给合并器；更新主页面两个脚本查询版本及核心缓存版本）→
   v499-plot-library-store（并行会话：新增 core/plot-library-store.js 地块图库 store 并登记 CORE；
   inline-13.js（地块传输）与 online-map.js（在线地图）接入该 store，index.html / 地图独立页
   两处引用抬版本）→
   v503-ui-batch-plot-store【本次发布批量上线，含并行会话 v499 与以下用户需求改动】：
   ① v499-partition-inner：分区格改为只画内部共享边，修复「我的地块 vs 当前地块」重复轮廓
      （原来逐格画整框，分区重划后与地块环差数米 ⇒ 视觉双圈）；
   ② v500-dim-gap：三级简图右缘竖向尺寸标注基准间距 14→30px（原太贴地块边线，版面挤）；
   ③ v501 + v503：轮灌演示动画提速 —— 先整体减半（flow .85→.425s 等），再按用户要求只把
      **水流动画** flow .425→.22s；valve-open .25s / valve-ring .85s / src-pulse .75s 与
      轮播间隔 2s 保持不变；
   ④ v502-terrain-title：地形模块标题去掉 ⛰️ 图标（terrain/index.html + index.html 内嵌版两处）；
   ⑤ 在线地图「保存地点」按钮去 💾 图标并移入搜索行右侧（search → 搜索 → 保存地点），
      index.html 与 runye-map-measure.html 两处副本同步改（v495 教训）。
   index.html / runye-map-measure.html / runye-map-partition.js / mod/inline-09.js 均在 CORE
   白名单，必须抬版本。 */
// v506-map-list-delete-store：在线地图“我的地块”列表删除改为共享store读取+revision条件替换，失败时保留原数据。
// v505-map-plot-store-cas：地图增强层的合并、解散、备注、删除和自愈改为共享地块库store的revision条件写入；
// 损坏/重复编号/并发冲突时停止写入，并更新主页面与独立地图页资源版本。
// v507-auto-current-safe-write：主规划页自动地块清理/同步改走共享store，坏库、重复ID及revision冲突均拒绝覆盖。
// v508-project-import-safe-rollback：在线地图工程导入走地块库store；多键失败回滚按revision/已写入快照保护。
// v510-remove-missing-pages：移除已删除的AI协同跳转页与旧测试面板页面的CORE缓存引用，避免预缓存请求悬空。
// v509-flow-in-plotgroup（2026-10-16 用户实测截屏「三级简图水流动画的路径偏离了，应该跟总管/主管/
// 支管都重叠」）：轮灌演示的水流层原先 appendChild 到 svg 根，不随 #tlPlotGroup 的「图面整体拖动」
// transform=translate(x,y) 平移 —— 病史同 v183 节点层、v488 紫线标注。图面只要被拖动过（哪怕手抖
// 微拖一下就会写进 localStorage 'tl-plot-pos'），水流就与管道平行错开（实测位移 (24,16) ⇒ 偏 29.1px）。
// 修法：水流层改为挂进 #tlPlotGroup（无该组时退回 svg 根），并同步抬 index.html 的 inline-09.js ?v=。
// mod/inline-09.js 在 CORE 白名单，必须抬版本。
/* v504-demo-interval（2026-10-16 用户要求「两个地块切换的时长也要缩短」）：轮灌演示**切换节奏**
   2000→1000ms。注意与 v501/v503 区分——那两次改的是水流/阀门动画本身跑多快（.22/.25/.85/.75s，
   本次不动），这次改的是「多久换下一组」。间隔抽成具名常量 TL_DEMO_INTERVAL_MS（inline-09.js），
   ▶ 按钮 title 与三处注释同步改为「1 秒一组」；index.html 引用 inline-09.js ?v=500-dim-gap
   → ?v=504-demo-interval。mod/inline-09.js 在 CORE 白名单，必须抬版本。 */
/* v511-nav-rebind（2026-10-16 用户实测「管路规划切换三级简图之后，再点击管路规划，无法切换到
   ③ 管线编辑页面」）：顶部导航的点击绑定失效。runye-nav.js 的 RyEntitle.onChange → RyFnNav.render()
   会在会员权益异步就绪时**重建**全部 [data-ry-navitem]，而 mod/inline-18.js 在解析期就把 click
   绑在那批旧元素上 ⇒ 新元素只剩浏览器原生锚点跳转 → hashchange → ryJumpToSection →
   ryShowSection（这条路径不复位视图，三级仍停 data-ry-view="pipe"、data-ry-clean 仍 "1"），
   同时 activate() 点亮的是脱离文档的旧节点 ⇒ 导航高亮一并丢失。
   修法：收集抽成可重入 collectItems()；点击行为抽成具名 navItemClick()；绑定按元素标记去重；
   在 #fnNav 上挂 MutationObserver（childList+subtree），重建后重收 + 补绑 + 按当前激活功能区
   恢复高亮。病史同 v376 的「重建后 href 改写丢失」。mod/inline-18.js 在 CORE 白名单，必须抬版本。 */
/* v513-sec-gate-hydraulic-coord：
   ① [安全审计] L2 门控补齐 —— 会员门控链路自查发现
      (a) runye-entitle.js 的 mockPlan 可被控制台一行改写（提权写入口）、
      (b) RyEntitle.state 交出的活对象可就地篡改提权、
      (c) 绘图编辑器静态按钮 #ppAiPlan 无任何权益校验、
      (d) terrain/index.html 与 管路接驳拼装.html 独立 URL 直达零校验。
      修法：runye-entitle.js 只读访问器 + 深冻结 state；plot-editor #ppAiPlan fail-closed；
      terrain-ui.js 统一门控（独立页 + 主页 #terrainSection 两入口）；管路接驳拼装.html 补门控。
   ② [并行会话] 水力拓扑拒绝 NaN/越界经纬度管段。
   ①② 均改到 CORE 白名单内文件 → 必须抬版本重建离线缓存）→
   v514-plot-library-read-store：项目恢复与诊断页的只读地块库消费改走 RyPlotLibraryStore；
   v515-map-library-read-store：在线地图的当前/最近地块、列表与工程导出统一使用该适配器；
   v516-map-transfer-read-store：分区接收端从地块库按稳定引用解析时也统一经过该适配器；
   v517-tl-targetv-single-entry：三级水力项卡的「目标流速」输入取消（2026-10-17 用户要求，
   二级工具栏 #planTargetV 是唯一入口），三级改读二级值 + 二级输入实时联动；
   mod/inline-09.js / mod/plot-editor.js / index.html 都在 CORE，必须抬版本重建离线缓存；
   v518-irrigation-store-rollback-bridge：工程导入回滚的管网快照读写经RyIrrigationDataStore CAS接口执行，缓存包含修改后的存储接口；
   v519-case-library-css-cache：补齐主页引用的 runye-case-library.css 离线缓存，并由CI静态检查本地样式缓存 →
   v520-shared-boost-power：独立地形页显式加载 hc-core，二次加压功率委托唯一公式库；
   v521-plan-params-store：二级「地块与灌溉参数」10 项落「当前参数集」（localStorage 持久化，
   工具栏手动改 / AI 回填 / 命名方案调用一律自动写入，刷新不丢）；设置弹窗新增「灌溉参数」页签
   （保存即同步回工具栏并重算），工具栏组标题加「⚙ 参数设置」直达；
   v522-map-partition-atomic-commit：分区应用先提交管网快照、再按revision写地块库；后者失败时对管网快照执行CAS回滚。
   v524-economic-settings-store：管材单价/造价假设 localStorage 读写收编
   core/economic-settings-store.js（同批 measured-area-bridge-store 入 CORE）；
   v525-plan-readonly-port：左侧工具面板 10 项参数转只读「调用端口」（2026-10-17 用户要求），
   修改/保存统一在设置弹窗「灌溉参数」页签（⚙ 参数设置直达）；index.html 在 CORE，必须抬版本；
   v526-recipe-to-settings：灌溉方案管理移入设置弹窗「灌溉参数」页签（命名/保存/改名/删除），
   工具栏方案条只留「选择方案+调用」（✎/🗑 图标取消），组标题去「/ 水力」；
   v527-plan-params-live-tweak：撤销 v525 的面板只读（用户澄清：调用方案后需可在面板微调，
   改动实时重划分区；微调只改当前地块并自动记住，不回写已存方案）；
   v528-recipe-bar-no-label：方案条去掉「方案」二字标签（用户截图圈注），只留下拉+调用；
   v529-panel-single-source：地块分区左栏样式收敛单一出处 —— 删掉 index.html 内联 style 里
   与 mod/ry-panel.css 逐行重复的 44 条 .pp-side、.pp-plan-*、.pp-recipe-*、.pp-calc-formula 规则，
   改指 :is(#pipePlanSection,#ryCadSide [data-pp="..."]) 双位置选择器（原位 + 搬入工具栏后）；
   「⚙ 参数设置」按钮行内 style 收成 .ry-cad-set-btn；设置弹窗方案名称/已存方案补 text/select
   规则（原为浏览器原生 2px 边框）、三个方案按钮改用既有 .rs-btn；三文件均在 CORE，必须抬版本；
   index.html 在 CORE，必须抬版本重建离线缓存；
   v530-flat-skin-cleanup：UI 规范审计四项落地 ——
   ① runye-typography.css 裸 h1 的 36px!important 按容器类排除 .t-top/.result-head，
   地形（设计 14px）与水力校核（设计 15px）标题回落到设计值（独立页同修）；
   ② mod/style-01.css 删三代 .pp-plan-*「深绿玻璃」旧皮肤（白字深底，早被三处浅色皮肤顶掉）；
   ③ 同文件删 186 条被自带的 border-radius:0!important 压平的无效圆角声明（209→23，
   余下全是 50% 圆点语义 + enforcer 自身），圆角语言承认扁平；
   ④ mod/ry-panel.css 三处 token（bg/border/head-h）原在两份 :root 里重复声明，:root 非作用域
   导致「写 36px 实走 44px」，收敛为顶部唯一定义、取值等于收敛前实测值（视觉零变化）。
   三样式文件均在 CORE，必须抬版本；
   v531-data-service-plot-store：插件端地块引用改走共享 plot-library 适配器（并行会话提交）；
   v532-rail-drift-gate：面板双副本不再强行合并，改为「防漂移」——
   ① 新增 scripts/check_panel_drift.cjs：把 index.html 内联 style 里 158 条
   `#ryCadSide [data-pp="pipePlanSection"] …` 副本与 mod/style-01.css / mod/ry-panel.css 的
   基准规则按「归一化选择器 + 属性」逐条比对，值不同 / 只在副本有 / 只在基准有 三类全报；
   ② 新增 scripts/panel-drift-baseline.json 登记 4 条**有意不同**（窄栏 @media 字号、
   rail 态 border-right-color:transparent 避免与工具栏分隔线双线），其余未登记漂移一律报红；
   ③ ci_check_static.cjs 接入为第 ⑥ 项；顺带清掉 index.html 内联 21 条被
   border-radius:0!important 压平的死圆角（未登记漂移 17→4）。
   说明：曾实测「用 :is() 把两份合成一份」，特异性从 (1,1,0) 掉到 (1,0,0) 后
   base diff 60~74 / rail diff 113~120（噪声基线仅 0~1 条），原生 input display、
   sl-input 显隐、#ppPlanBar2 宽度等成批回归 ⇒ 已全部回滚，双副本保留。
   index.html 在 CORE，必须抬版本；
   v533-scrollbar-single-source：全局滚动条收敛单一出处 ——
   `*::-webkit-scrollbar` 是特异性 0 的全局规则，谁后加载谁赢，历史上 6 个文件各复制了一份
   （index.html 内联 5px 绿 / mod/style-05.css 4px 灰 / terrain/terrain.css 5px 灰绿 /
   runye-hydraulics.html 两份 5px 绿 / 三级系统图.html、二级系统图.html、管路接驳拼装.html
   各一份 5px 绿）。逐页实测（getComputedStyle(el,'::-webkit-scrollbar').width + 真实
   offsetWidth-clientWidth 双口径）确认：这些副本**全部被 runye-theme.css 压掉**，
   全站通用滚动条恒为 4px / rgba(100,116,139,.45) / 圆角 999px ⇒ 删除零视觉变化；
   `.pp-side` 与 `#ryCadSide .ry-cad-grps` 的 5px 绿色细条是选择器更具体的**生效中例外**，保留。
   另加 ci_check_static 第 ⑦ 项守「不许再写 `*::` 版本」（负向测试：注入后报红，还原转绿）。
   index.html / mod/style-05.css / terrain/terrain.css 均在 CORE，必须抬版本；
   v534-panel-type-scale：密集面板字号按设计值生效 ——
   runye-typography.css 的 `p/li/input/select/button{font-size:13px !important}` 是全站正文口径，
   落在两个「自成一套 10~15px 字号体系」的密集面板里会把设计密度顶掉。实测被压死的：
   主页在线地图左栏 20 个元素、地形区块 49 个、独立地图页 20 个、独立地形页 47 个。
   处置：给面板自己的声明补 `!important`（特异性已高于裸元素选择器，故能反压全局），
   不动 typography 的全局口径、不开容器级豁免（避免波及未测量的元素）：
   · mod/online-map.css：draw-tools/float-actions/角度保存行 .mbtn 12px、分区下拉 11px、
     角度面板 .hint 10px、结果行 .v small 10px、角度行 .ang-btn small 10px；
   · terrain/terrain.css 与 terrain/terrain-main.css：.t-sprow input/select 12.5px、
     .t-tabs/.t-unit/.t-modebtn 12px、.t-canvas-nav button 15px、
     details.t-fold>summary small 11px；terrain-main 原本缺 `.t-sprow input` 规则，补成与
     terrain.css 同一条组合选择器；
   · runye-map-measure.html 内联副本同步（float-actions / 分区下拉 / 角度保存行原本没写
     font-size，按 index 侧设计值补齐）。
   实测（改前→改后，四张快照逐元素比对，容器外 0 处变化）：
   地形 34×(13→12.5) + 6×(13→12) + 4×(12→11) + 3×(13→15)；地图 11×(13→12) + 7×(12→10) + 1×(13→10) + 1×(13→11)。
   index.html / terrain/index.html / 两个 css 均在 CORE，必须抬版本。
 * v537 地形双份样式表合并（terrain-main.css 删除）：
   （v535 / v536 号段已被并行会话占用：v536 = 移除 modeling 钩子，故本条实际版本号取 v537）
   事实：terrain/terrain.css（独立页 143 条）与 terrain/terrain-main.css（主页，去前缀后 170 条）
   重名 139 条**逐值完全相同、0 处值不同**，真正差异只有「独立页 4 条 + 嵌入态 20 条」。
   处置：删 terrain/terrain-main.css；terrain.css 改为「裸 .t-* 通用段 + 令牌双命中
   `body.t-page, #terrainSection` + 末尾嵌入差异段」；页面级 5 条（*{box-sizing} / body / button /
   input / a）搬进 terrain/index.html 内联 <style>，避免本表被主页加载时外泄全局样式；
   index.html 改引 terrain/terrain.css。
   ⚠ 顺序承重：`#terrainSection>.t-body{flex:1;min-height:0;height:auto}` 与
   `#terrainSection .t-body{height:calc(...)}` 特异性同为 (1,1,0)，必须让前者在**后面**
   （合并时曾挪到前面，.t-body 从内容高 1850 被压成 886，侧栏连带出滚动条、整栏少 4px）。
   实测（HEAD 基线树 vs 新版，37 属性逐元素）：主页 #terrainSection 218 元素 0 差异、
   独立地形页 233 元素 0 差异（仅路径编号 div:9→div:11 位移）、主页全页默认视图 186 元素 0 差异；
   112 个 .t-* 元素全在区块内、0 外泄。
   index.html / terrain/index.html / terrain/terrain.css / sw.js 均在 CORE，必须抬版本。
 * v538 两个工具栏字号统一到 11px（二级地块 #ppSide ⇄ 三级管网 #tlSide）：
   用户口径：「两个工具栏所有文字统一，一个文字高度；要区分就加粗」。
   实测差：三级左栏控件全是 11px（32 个可见），二级是 label/val 12px、select/button 13px。
   处置：mod/ry-panel.css —— 二级 label/val 12→11、native input 12→11、
   sl-input 的 --sl-input-font-size-small 12→11、方案条 input/select 与 .pp-recipe-btn 补
   `!important`（runye-typography 的 `input/select/button{13px!important}` 会压，v534 同款）；
   mod/style-01.css —— 三级 .tl-plan-result .pp-cal-sel 的 11px 补 `!important`
   （原声明被压成 13px，是三级自己的漏网）。
   未动（不是工具栏条，是独立卡片/提示）：#tlPumpUpdateBox 内 11.5/10.5/13px、
   #tlLossCard 11.5px、#tlPpHint 14px、黑底计算式条 #ppCalcDetail（用户确认保留层次）。
   实测（_probe_toolbar_typo.mjs 逐元素 5 属性）：二级 43 个元素 12/13→11
   （20 label + 10 val + 13 input + 2 select/button），三级 3 个下拉 13→11；
   两级「可见」文字全部 11px（余下非 11px 的只有 type=hidden 隐藏域与上述卡片/提示）；
   全页默认视图 186 元素 37 属性 0 差异 = 无外溢；元素高度仅 10 个 label 各矮 1.3px
   （15.6→14.3），行高由 24px 输入框撑着，整体布局不变。
   ⚠ 三级那条必须挂 .tl-plan-result（结果栏专属类）：rail 态 #tlSide 被搬进 #ryCadSide，
   `#tlPipePlanSection .pp-side …` 祖先链断裂（v109 老坑）。
   index.html / mod/ry-panel.css / mod/style-01.css 均在 CORE，必须抬版本。
 * v539 工具栏统一收尾：卡片三档 inline 字号归一 + 字重拉齐：
   ① v537 那轮曾发现「#tlPumpUpdateBox 里 11.5/10.5/12 三档」——根因是**逐处 inline 写死**：
      卡片本体 `font:11.5px/1.6 …`（简写，标题继承）、说明 inline 10.5px、按钮 inline 12px
      （被 runye-typography 的 button 13px !important 顶成 13px）。只改按钮会让三档变
      11.5/10.5/11，比原来更乱 ⇒ 当时回退。本次按用户要求「重写统一」：卡片 font 简写 11.5→11、
      说明与 delta 行**删掉 inline font-size 继承卡片**、按钮 inline 字号也删掉改由 CSS 统管
      `#tlPumpUpdateBtn{font-size:11px!important}`（inline 不带 !important 反压不了全站 13px）。
      `#tlLossCard` 的 font 简写同样 11.5→11。实测卡片可见态：11 / 11 / 11 / 11（改前 11.5/11.5/10.5/13）。
   ② 字重拉齐（用户要求）：同一语义在两级粗细不同 —— 三级设计值 `.pp-plan-val` 一直是 400
      （它那条 `#tlPipePlanSection .pp-side .pp-plan-val{font-weight:400}` **从未生效过**：
      rail 态 #tlSide 被搬进 #ryCadSide，祖先链断裂）。现改为：设计值 600（与二级一致）、
      实际值 `.pp-plan-val-real` 700、列头 600、标签 400。
      ⚠ 必须同步 index.html:452 的 rail 内联副本（`#ryCadSide [data-pp="tlPipePlanSection"]
      .pp-side .pp-plan-val`，特异性 (1,3,0) 压过 `.tl-plan-result .pp-plan-val` (0,2,0)）——
      这就是 v532「双副本不许合并、只许防漂移」的原因，改字重时只改一处必然被内联副本压住。
   未动：`#tlPpHint`（14px 空态引导提示，非工具栏文字）、黑底计算式条 #ppCalcDetail。
   index.html / mod/style-01.css / sw.js 均在 CORE，必须抬版本。
 * v542 面板样式死规则清理 + 同值重复块合并（用户：「堆了好几层，重构让整体统一」）：
   量出来的账：面板相关规则 1673 条里，真正命中左栏的只有 97 条，418 条从不命中。
   两大死块：① `#threeLevelView .pp-plan-*` 252 条（该 overlay 仍在 DOM，但内部 .pp-plan-* 结构
   已随面板迁移消失）；② 内联 `.pp-title` 族 125 条（全局 .pp-title = 0）。
   ⚠ 判死必须「rail 态 + 原位态都不命中」取交集：只取并集会把 rail 专用副本判死，
   删了二级面板直接掉皮肤（第一版踩到，A/B 抓到后回滚重做）。
   合并重复块只用**逗号分组**，不用 :is()（:is 取最高特异性，原位分支被抬高一级 ⇒ 必回归）。
   结果：style-01.css 1374→1237 条规则、内联 CSS -16.1%，四态 A/B 0 差异。
   index.html / mod/style-01.css 均在 CORE，必须抬版本。
 * v540 邀请码长度下限：FNV 转 base36 偶尔只有 5 位，生成时左补零至 6 位；
   同步更新 runye-entitle.js 与 cloudfn/ryEntitle-v2/index.js，新增确定性短散列回归。
 * v543 面板样式单一归属：内联 179 条面板规则全部迁回 mod/ry-panel.css（111 条）与
   mod/style-01.css（68 条），index.html 内联 CSS 45.8KB → 6.3KB，面板皮肤不再有第二份。
   迁移只搬位置、选择器原样保留（不加 :is()），特异性不变；再用**逗号分组**把「原位 + rail」
   同值副本并成一条（style-01 合并 32 组），每个分支仍各自保留原特异性。
   验收：四态 × 8 个量测面（#ppSide/#tlSide 两态 + #pipePlanSection/#tlPipePlanSection/#main）
   × 40 个 computed 属性 = 0 差异；并证明 235 条迁移选择器「面板外命中 0 个」。
   新增 ci ⑥b 守住「内联不得再抄面板规则」。
   ⚠ 落地顺序有讲究：新块追加到目标文件**末尾**时 A/B 才 0 差异（放开头会改判平手）。
   index.html / mod/ry-panel.css / mod/style-01.css 均在 CORE，必须抬版本。
 * v544 悬浮面板与横向工具栏统一（用户：「先样式统一，然后细节再统一…我还是担心各种规则、
   样式混在一起，不统一」）。三类东西、三条线一次收口：
   ① 卡片外壳唯一出处 —— 新增 .ry-float-card / -head / -title / -grip / -caret / -body
     （mod/ry-panel.css 末尾）。四张浮卡（三级 #tlWsLayerPanel、驳接点 #grHydPanel、
     AI 侧栏 .ai-panel、在线地图图层卡 .rym-layer-panel）原来各自在 JS 里手写外壳，
     值还不一样（#fff / rgba(255,255,255,.97)、圆角 8/10、字号 12/11.5/11）——
     现全部改挂 .ry-float-card，cssText 只留定位/尺寸/层级。
     语义配色例外保留在 runye-ai-plan.css 的 `.ai-panel.ry-float-card`（双类，靠顺序压过后加载者）。
   ② 交互行为唯一实现 —— mod/ry-panel.js 的 rypDraggable / rypResizePanel 补齐声明式开关：
     data-ry-keep-default（不重排默认位）、-drag-threshold（4px 阈值 + 抑制尾随 click）、
     -drag-dblclick-reset（双击清存档回默认位）、-drag-clamp="viewport"（避让导航/状态栏）、
     -fold-default（移动端默认收起且不写存档）；新增 placeWhenVisible（容器隐藏时 rect 全 0
     会把位置压到 0，改为轮询到容器有尺寸再落位）与 `rypResizePanel`（不依赖 .mw-shell 的
     宽度手柄，右锚定拖左加宽、双击还原）。三张卡的手写 pointer 三件套共约 260 行全部删除。
     .rym-layer-panel 借此补齐「可拖 / 可折 / 可调宽」，与其余三张卡一致。
   ③ 横向工具栏唯一规格 —— .ry-hbar + .ry-hbar-btn（高 26 / 字号 11!important / 内距 0 8px）；
     两条条（#mapDrawTools 绘制条、#ppQuickBar 地块分区快捷条）与独立页 runye-map-measure.html
     同步换类；#ppQuickBar 的手写拖动（mod/plot-editor.js 里 45 行）删除，改由 rypDraggable 接管，
     存档键与 {l,t} 格式不变（老用户位置记忆不丢）。底色仍按场景各自保留（地图条纯白、画布条浅绿底）。
   ④ 删除已让位三年的两张旧浮卡（用户确认）：#tlWsPipeCard / #tlWsMultiCard 自 v164 三面板合并起
     一直被 window.tlWsLayerPanelOn 挡在 false 分支从未显示，却各留一套手写拖动/自动隐藏/存档。
     整段删除 468 行，同时把 window.tlWsLayerPanelOn 一并摘掉；verify_ry_tool 的契约锚点从 must
     移到 mustNot（复活即红）。
   验收：① 三张卡 A/B 61 个元素 × 55 个 computed 属性 0 差异；② 行为探针 31/31（拖/存档/折叠/
   展开/调宽/双击复位逐卡验证）；③ 工具栏探针 17/17（主页两条 + 独立页一条，含拖动与存档）。
   新增 ci ⑧ 守住「四张卡必须挂 .ry-float-card，且 cssText 里不许再写外壳视觉」（已做注入自测：
   往 inline-27 的 cssText 加 background 立刻报红）。
   index.html / mod/ry-panel.css / mod/ry-panel.js / mod/style-01.css / mod/inline-27.js /
   mod/inline-30.js / mod/plot-editor.js / mod/online-map.css / runye-ai-plan.js /
   runye-ai-plan.css / runye-map-enhance.js / runye-map-measure.html 均在 CORE，必须抬版本。
  * v545-rect-clamp 修复：地块分区快捷条「藏在里面了，拖不出来了」（用户截图 + 线上实测）。
   注：本版首次提交（3131fdc）曾用串 v544b-rect-clamp，与 _smoke_v521_live.mjs 的
   `/^v\d{3}-[a-z0-9-]+$/` 断言不兼容（字母后缀）⇒ 改回仓库一贯的 vNNN-kebab 形态。
   根因三层：
   ① .pp-canvas-wrap 一直没有 position:relative —— #ppHint / #ppQuickBar 两个 absolute 浮层
     实际相对 MAIN 定位（实测 offsetParent=MAIN，CSS left:10px 落在画布左外 272px）。
     成组管路页 #grPipeSection #grCanvasWrap 一直有 position:relative，二级页漏了。
     v248 旧拖动实现全程用「wrap 视口 rect」计算，掩盖了这一点；v544 换坐标系后暴露。
     ⇒ style-01 补 #pipePlanSection .pp-canvas-wrap{position:relative}，
       CSS 默认位 / offsetLeft / 拖动夹紧 / 存档 四者归一坐标系。
   ② rypDraggable 改为全程 getBoundingClientRect：拖动 = 起始 rect + 指针位移；
     夹紧 = bounds rect；存档 = rect 相对 bounds（与 v248 旧实现同格式，老存档免迁移）；
     写 style.left 用 offsetLeft + 位移差，不依赖 offsetParent 是谁。
     并给挂起的 placeWhenVisible 加取消守卫（用户按住抓手即作废，否则 10s 重试队列
     会把拖动的条拽回存档点）；resize 重夹紧同样 rect 化。
   ③ #ppQuickBar 补 data-ry-drag-dblclick-reset="1"：双击工具条 = 清存档回默认位（逃生口）。
   实测（_probe_rect_fix.mjs 专项 8 项）：老存档 {l:30,t:16} 落在画布内 (30,16)、条完整在画布内、
   抓手可命中、拖动跟手 (+120,+60)、存档=画布相对坐标、双击复位 (10,8)、双击清存档 —— 8/8。
   回归：工具栏探针 17/17、行为探针 31/31、A/B 六面（pp/tl × rail/base + secTL）0 差异、
   ci PASS=19 FAIL=0、单测 121/122（唯一红 Terrain bridge 属并行会话在途文件）。
   index.html / mod/style-01.css / mod/ry-panel.js / runye-map-measure.html 均在 CORE，必须抬版本。
  * v547-card-rhythm 卡内节奏统一（外壳统一后的第二层）。三张可见卡内部原来仍各写一套，
    实测四类不一致：① 行距 —— 图层卡 label `margin:2px 0`（相邻净距 2），地图卡 0；
    ② 分组标题 —— 只有图层卡有，且是 inline 的 `margin:8px 0 3px;padding-top:6px`（行盒 26.19）；
    ③ 说明行 —— 图层卡 11px/1.6=17.6，水力卡 .gr-empty 11px/1.5=16.5；
    ④ 卡内控件 —— 被 style-01 的全局 typography 顶成 13px（比卡正文 12 还大），
       图层卡 chip 的 inline `font-size:11px` 不带 !important ⇒ **从未生效过**（实测 13px）。
    做法：mod/ry-panel.css 新增「卡内节奏」段，五个角色类成为唯一出处 ——
    .ry-float-row（行，19.2 行盒）/ .ry-float-sec（分组标题 12/600，上 8 下 3，带顶线加 .is-divided）
    / .ry-float-note（说明 11/16.5）/ .ry-float-legend（图例 10/15）/ .ry-float-chip（动作按钮 20px/11），
    另配 .ry-float-value（值行，键 52px）/ .ry-float-label / .ry-float-chips / .ry-float-sep；
    卡内 input/select/textarea 统一 12px（!important 压全局 13；排除已退役的 .ai-panel）。
    落成三档行高 19.2 / 16.5 / 15、两档间距（组内 0、组间 8）。
    水力卡数据区（.gr-hyd-sum / .gr-hyd-tbl）**不并入**：10.5px 密集数值表自成体系，
    只把 .gr-hint 归到说明档（10.5/1.45 → 11/1.5）、.gr-btn 归到动作按钮档（11.5 → 11）。
    实测：_probe_card_rhythm.mjs 口径断言 24/24；外壳 A/B 逐属性比对 153 处差异全部属本改动
    （行 19.19→19.2、说明 17.6→16.5、图例 16.5→15、勾选框 13→12、卡内控件 13→12），
    .ai-panel 0 差异；行为探针 31/31、工具栏 17/17、ci PASS=19、单测 123/123。
    index.html / mod/ry-panel.css / mod/style-01.css / mod/inline-27.js / runye-map-enhance.js /
    runye-map-measure.html 均在 CORE，必须抬版本。
    注：并行会话已把 VERSION 抬到 v546-terrain-transfer-tab-binding ⇒ 本版取更高号 v547。
  * v548-card-data-rhythm 水力卡数据区并进卡内节奏（v547 遗留的两个例外之一）。
    改前先诊断出第四个实锤：runye-typography.css 对 `table` 与 `th,td` 也打了
    `font-size:var(--ry-fs-body)=13px !important`（第 131/136 行）—— .gr-hyd-tbl 原写的
    `10.5px` **从未生效**，表格实际一直渲染 13px（比卡正文 12 还大，§四.1 同款坑）。
    改动（mod/style-01.css）：.gr-hyd-tbl 表体 11px/16.5（!important 压回全局 13）、
    单元内距 2px 4px → 3px 6px、表头 600；.gr-hyd-sum 组间 4→6、单元内距 3px 6px → 4px 6px、
    span 10px/15（图例档）、b 保持 14px/19.2 数值强调。
    实测（_shot_hyd_table.mjs 样例注入，改前/改后）：表体行高 24.5→23.5、行字号 13→11、
    面板 340→335；ci PASS=19。index.html 的 style-01 ?v= 抬 548-card-data-rhythm。
  * v549-hydraulic-overlay-ownership：共享水力桥校验当前地块锚点；独立校核页拒绝失配管网/设计；
    地图水力叠加升为 v2，按网络时间戳、地块 ID 与设计修订号匹配，防止旧状态套到别的地块。
  * v550-front-in-plot：总管移进分区（用户要求「总管移动到分区内，移动到最近的第二个分区内，
    垂直于主管，偏离主管三通一定的距离，端头被主管直接裁剪掉」，三项几何经选项确认）——
    横向分支总管放进第 2 排分区内部、距该排顶边往下 15 米，两端截止于第 2 排最左/最右主管
    （不横贯全幅宽）；纵向分支对称（第 2 列、左缘往右 15 米、截止于最上/最下主管）；
    水源点留在旧总管起点不动，新增「水源连接段」(data-tlsrcpipe) 垂直优先折线接到总管近端；
    主管接入段改「全跨度判定」：总管落在该物理线跨度内 ⇒ 三通在交点、不画接入段（旧行为
    会画穿过整排的长接入线）；分区不足 2 排/列退回旧几何。拖动沿主管走向滑移不变。
    index.html 的 inline-09 ?v= 抬 550-front-in-plot。并行会话在途：v549 段与两行头注释、
    CORE 摘 modeling/integration.js 留给对方。
  * v554-front-row1-main-elbow：v550 的两处几何按用户新口径修订（示意图三轮确认后才动代码）——
    ① 总管改贴**最外一排（123 区）顶边**：FRONT_IN_ROW=1→0、FRONT_IN_OFFSET=15→0
       （旧「第 2 排 + 15 米」作废），两端仍截止于该排最左/最右主管、水源不动 + 连接段不变；
    ② 最外一排（789 / 28/29/30 区）**主管不再向下延伸到底边**，截止于「分区中心往下 18% 分区高」
       （MAIN_END_ELBOW_R=0.18，示意图确认的截止位置），末端接 **90°弯头**；之后照抄其他地块：
       连接管 → 阀门 → 支管三通 → 支管（支管几何不变、仍贯通分区向上下两侧延伸）。
       纵向分支对称（最外一**列**）。二级页传导几何（ppHasPipes 分支）不动。
    ③ 图面：末端锚点方块仍带 data-junction-tee（水流路径取锚点/既有 verify 定位靠它），
       另打 data-junction-elbow="1" + 白色直角折线以区分；阀门数据带 elbow/mi 标记。
    ④ 材料清单同步（用户要求「相关的材料清单统计都要跟着变」）：
       · 主管长度自动缩短（lens 取自图面几何，无需另改）；阀门数量不变；
       · 分区三通 = zoneValveN − 末端弯头数（末端弯头处不再用三通）；
       · 材料表新增一行「主管末端 90°弯头」（autoFitRows key=mainEndElbow，Ø 主管）；
       · runye-material-audit.js autoFittings 新增 zoneElbow 分桶（末端弯头分区不再进 zoneTee）；
       · core/data-service.js 管件清单 FIT 表补 ['zoneElbow','主管末端 90°弯头']；
       · 弯头计数按所属主管段（v.mi）遮蔽态剔除，与 v162「遮蔽不计入材料」同口径。
    index.html 的 inline-09 ?v= / runye-material-audit.js ?v= 抬 556-front-row1-main-elbow。
    注：并行会话在我改的过程中又抬到 v555-plot-scoped-bridge ⇒ 按规则取更高号 v556（不回退对方）。
  */
// v560-generated-plot-owner：自动地块以原设计 plotId 区分，地图分区按该归属读取对应管网；
// v561-terrain-import-atomic：地图回传先校验全部有效环，再替换在线地图地块，不覆盖其他来源记录。
// v563-project-restore-binding：工程恢复先校验地块归属，失效归属清除标签页锚点，写入失败则不恢复。
/* v562-front-node-drag（2026-10-18 用户要求）：总管×主管交接三通 = 总管折线的「断点」，可沿主管向下拖动。
   ① 语义（用户定论，经四轮示意图确认）：总管被这些三通切成若干总管段，三通是相邻两段公有的顶点；
      某个三通沿主管下移 d ⇒ 两侧总管段斜接（总管由直线变折线、变长）+ 主管自三通起算（上方那段
      去掉不通水 ⇒ 主管变短）。只能向下拖、吸附 1 m、上限 = min(主管末端上方 5 m, 分区阀锚点上方 2 m)。
   ② 几何：前端唯一生成点 inline-09.js —— 主管物理线归并（mk='V<x>'/'H<y>'）**提前到总管几何之前**
      （折线顶点由它派生）；frontPipe 由 2 点直线改 N 点折线；主管段起点随断点下移（截断）。
      走向判定 frontHoriz 改用「分支设计朝向」——折线后端点 y 不等，按端点推断会误判成竖向。
   ③ 拖动：三通方块输出 data-junction-key/sig/off/max/axis/mps；tlInitDrag 命中后沿主管轴拖动
      （尺寸线之后、整图平移之前），松手写 localStorage['tlFrontNodeDrops_v1'] 并整图重生成。
   ④ 联动：几何一改，材料清单（总管折线长↑ / 主管截断后长↓）与最不利路径/扬程自动跟着走。
   ⑤ 配套修正：折线时 frontRatios 只认两点直线 ⇒ 改由顶点切段（tlFrontPolyCuts）+ 弧长取点
      （tlFrontPolyAt，两点线性插值在折线上会错位）；水流动画改优先取整管引用 data-tlpipe-ref
      （分段 path 只有 2 点，与 frontPipe 点数不等 ⇒ 水源端反序判断失效）。
   注：并行会话在我改的过程中又抬到 v563-project-restore-binding ⇒ 按规则取更高号 v564（不回退对方）。 */
/* v565-map-project-import-store-api: use the actual scoped network snapshot API during map project restore. */
/* v567-current-plot-anchor-fail-closed: project restore cannot bypass tab-scoped identity storage. */
/* v568-front-node-drag-ws: 总管三通拖动「真实鼠标点不到」修复 —— ① 简图：三通 rect 被自己
   的连接线（stroke 3.5，起点=三通中心）压住，真实命中是 line 而不是 rect，
   closest('[data-junction-front]…') 永远失败 ⇒ 退化成整图平移（v564 验收是假绿：旧探针把
   MouseEvent 直接派发到 rect 元素本身，绕过命中判定，v155 同款坑）⇒ 三通加 r=11 透明命中圈
   置顶 + 阀门 r=9 命中圈 + 命中判定兜底到同组 [data-junction-key]；
   ② 工作区：v564 只做在简图，工作区没有入口 ⇒ 新增三通断点拖动（世界坐标拾取、吸附 1 m、
   只能向下、落盘 + 重生成），优先级排在「自动管线整条拖动」之前、各模式分支之后。
   注：并行会话已抬到 v567 ⇒ 按规则取更高号 v568（不回退对方）。 */
/* v570-irrigation-scope-guard: reject mismatched snapshot owners and protect bound legacy data from ownerless clears. */
/* v571-source-straight-move: ① 水源→总管连接段由「垂直优先两段折线」改**一条直线**，
   终点取总管上离水源最近的顶点（= 被拖动后的三通位置）；② 水源点可任意拖动（简图 + 工作区，
   绝对坐标按地块指纹落盘、整米吸附），优先级高于二级页 ppShare.source，右键换向前先清值；
   ③ 该直线长度计入总管长度（水力 + 材料），原来只画不算。
   注：并行会话已抬到 v570-irrigation-scope-guard ⇒ 按规则取更高号 v571（不回退对方）。 */
/* v572-plan-val-regular: 三级「管网参数/生成与输出」左栏红框内数值改不加粗（用户要求）——
   .pp-plan-val 的 font-weight 600 → 400，三处同改（通用 .pp-plan-val 600 由三级两条特异性
   规则覆盖；rail 态 #ryCadSide 副本必须同步，否则工具栏搬移后又变粗：v539 踩过的双副本坑）。
   只动三级专属三条，二级页（ry-panel.css:432 / style-01.css:1107 通用）不受影响。 */
/* v573-grp-bg-set-btn: ① 工具栏分组标题底色统一 —— 原 `:not(#ryCadGrpPipe)` 把
   「二级 · 地块与灌溉参数」排除在外（用户截图对比：三级/地形高程都有浅绿底、就它没有），
   去掉排除后三组同底色 #f4f9f6（hover #eaf3ed）；②「⚙ 参数设置」按钮 → 「设置」二字、
   去图标、字号 13px→11px!important（typography 对 button 打 13px!important，必须跟 !important）。 */
/* v574-angle-float-unify: 在线地图「分区角度」悬浮面板外壳统一到 .ry-float-card（与「图层」面板
   逐值一致：白卡 rgba(255,255,255,.97) / #cbd5e1 边框 / 0 10px 28px 阴影 / 12px 正文 /
   #f1f5f9 标题条 + #e2e8f0 下边线 / 7px 9px 9px 内距）。原为绿边 + 深绿标题条白字（旧 .ryp-* 壳）。
   两处副本同步：index.html + mod/online-map.css（#onlineMapSection 版）、runye-map-measure.html（独立页版）。
   补 .ry-angle-body[hidden]{display:none!important}：body 改 display:flex 后会盖掉 UA 的 [hidden] 规则。 */
/* v575-chip-neutral: 分区角度面板按钮口径改「默认中性、交互才变绿」——
   回传地块绘制/回传地形模块/回二级继续规划 → .ry-float-chip（白底 #cbd5e1 边）；
   保存地块/应用并重新划分 → .ry-float-chip.is-primary（白底 + 深绿边 + 绿字，hover/active 才变绿底白字）。
   旧口径是 .mbtn-primary 常绿实心（--g-600→--ry-green-600 #173e32），主次颠倒且抢地图注意力。
   新增 .ry-float-chip.is-primary 是卡内按钮唯一出处（ry-panel.css 卡内节奏区）；
   同时删掉两处副本里 .map-float-actions/.save-row 的 .mbtn 绿色声明（含 border-radius:4px 那条死规则，
   它被 style-01.css `body *{border-radius:0!important}` 压平，实测 computed 一直是 0）。
   按钮尺寸统一 24px/11px/整行宽。 */
/* v576-map-route-single-navigation: 地图回传接收器负责同页切换，pushState 只同步锚点；
   新页面已带 #pipePlanSection 时由导航 load 路由负责切换，避免重复展示/重绘。 */
/* v577-settings-fixed-height: 设置弹窗①高度固定、②所有文字缩小一级（用户要求）。
   ① 六页签内容高差 494px（管材 472 / 造价 208 / 标注与文字 202 / 标注几何 457 / 工程参数 202 /
      灌溉参数 762）⇒ 切换时弹窗忽高忽低。改 height:min(88vh,800px)：按最高页签（灌溉参数）的整窗
      高度定死，内容少的页签留白，最高那页超出的部分照旧在 .rs-body 内滚动。实测 6 页签 modal 恒 792。
   ② 文字统一 -1px：基础 13→12、标题 15→14、页签 12.5→11.5、h4 13→12、说明 11.5→10.5、
      标签/单位 12→11、输入/select 12→11(!important，typography 对控件打 13!important)、
      按钮 12→11!important、角标 12→11、φ 11.5→10.5。
   注：并行会话已抬到 v576 ⇒ 按规则取更高号 v577（不回退对方）。 */
/* v578-chip-hover-unify: 卡内按钮 hover 变色统一 + 规则精简。
   原两套：中性 chip hover 只把边框 #cbd5e1→#94a3b8、字色变深（几乎看不出）；主操作 chip hover
   变深绿底白字。五个按钮并排 hover 观感各异（用户：变色不统一，各是各的颜色）。
   改：hover/active 只改底色且全 chip 同色（#eaf3ed / #d8e9df），主次只由默认态的边框+字色表达。
   颜色相关规则 6 条 → 3 条且互不覆盖；另把两处同值的「整行宽 24px」尺寸规则合并成一条。 */
/* v579-map-route-single-navigation: 回传接收器先导航；跨页启动时导航 load 消费一次性标记，
   同页由 pushState 更新锚点，均避免第二次页面切换。 */
/* v580-front-move-removed: 取消「总管整体移动」（用户拍板：三通拖动已能真改总管几何，两者并存矛盾）。
   删除范围只限 front：① tl-workspace.js v170 正交锁定 4 字段 + pointermove 里的锁轴分支，
     autoDrag 提交 movePipe 时加 `pid !== 'front'`（拖总管只选中、不写位移）；
   ② inline-09.js 渲染层不再叠加 AE.moves['front']（frontPipe/sourcePos 直接用设计几何）；
   ③ tl-auto-edits.js syncGeometry 里「几何变化时保留 moves['front']」的 v167 特例一并取消；
   ④ inline-09.js v170b 的接入段裁剪外壳 `if(tlFrontMv)` 连带删除 —— 它引用了已删变量 tlFrontMv，
      实测会让 tlAutoGenerate 抛 ReferenceError、工作区整个渲染不出来（关键坑）。
   保留：moves 机制本身（主管/支管的整条让位拖动仍需要）、selectAuto 选中行为。
   注：并行会话已抬到 v579 ⇒ 按规则取更高号 v580（不回退对方）。 */
/* v581-flow-route-polyline: 水流动画跟随「拖三通后重构的折线总管」。
   ① 总管段改按**弧长**切片 tlFlowSliceTo(fPts, 垂足)：旧写法用「最近线段起点下标」截断，
      垂足落在第一段时 sub 只有起点（总管段整段消失、水流从总管起点直接横穿到主管），
      多顶点折线时又会跳过垂足所在那一小段。实测三通下移后第 2 点从「直接跳到主管」变为
      落在总管斜线上的垂足（误差 0.02px）。
   ② 接入段优先读图面真实那条 path[data-tlstub]（两端点就近配对、反向也认），
      匹配不到才回退直连 —— 直连与图面画法不一致是用户看到错位的另一半原因。
   回归：_probe_front_node_ws 全绿、_probe_front_node 51/51、ci 28/0。 */
/* v582-ws-rerender-after-regen: 修「拖三通后水流动画仍按旧路由演示」的真正根因 ——
   工作区底图克隆的是「简图重建前」的旧 SVG（inline-27 订阅里已记载这个差一帧问题）。
   我给三通/水源拖动写的结算只调了 window.tlAutoGenerate()，没有补 rerenderKeepView()
   ⇒ 工作区里 path[data-tlpipe="front"] 的 d 拖前拖后一模一样（实测 M38.8 313… 纹丝不动），
   水流动画从 DOM 读 path（v218 设计），自然一直按旧几何走。
   修：两处结算在 tlAutoGenerate 之后补一次 rerenderKeepView()（底图重克隆），
   并在演示组存在时 applyGroupHighlight() 重涂水流（否则重克隆后动画层被清空、直接消失）。
   实测（600x400，拖 H300 off=38）：工作区总管 d 由 M136.0 339.5… 变为 M194.1 339.5…，
   动画 d 同步跟随（起点 136 → 194.1）。 */
/* v583-flow-host-group: 水流动画层挂「管道所在的那个组」（稳健性修正，非 v582 现象的主因）。
   工作区克隆底图时组内 id 全被加 tlWsPipe_ 前缀 ⇒ #tlPlotGroup 查不到，旧代码静默回退挂 svg 根。
   实测：工作区 view 是改 viewBox（对 svg 根同样生效），所以缩放/平移都不会因此错位；
   但动画层与管道分属不同组始终不稳妥，现按 简图#tlPlotGroup → 工作区#tlWsPipe_tlPlotGroup
   → #tlWsFrontBase → svg 根 的顺序兜底，保证动画与管道同组、随同一套变换。
   ⚠ 仍未复现用户报的「拖三通后动画不跟新路由」—— 需在用户真实场景下取数（见 _probe_ws_flow 系列），
      已准备好控制台诊断片段，待用户提供其场景下的输出。 */
/* v584-front-node-reset: 新增「总管三通复位」一键功能（用户要求）。
   入口：三级左栏工具轨按钮 #tlFrontNodeResetBtn（tl-ws-btn 同款，会随 #tlSide 搬进 CAD 侧栏，
   简图与工作区两处都可见），文案「三通复位」。
   行为：window.tlFrontNodeReset() —— 读 tlFrontNodeDrops()，无偏移则提示「无需复位」并返回 false
   （不重绘）；有偏移则清 localStorage['tlFrontNodeDrops_v1'] → 整幅重生成 → 工作区补一次
   rerenderKeepView（v582 教训：宿主重建后底图要重克隆）→ 提示复位数量。
   用途：三通下移后总管变折线，个别地块上水流动画与重构路径对不上；复位即回到直线总管这一稳定态。
   实测：拖三通 off=40（总管非直线）→ 点复位 → 偏移清空、三通全 0、总管回 [[0,150],[0,350]] 直线，
   演示水流首点与总管起点一致。 */
/* v585-flow-source-seg: 水流动画补上「水源 → 总管起点」那一段。
   总管 path 只覆盖各三通之间的折线；水源到第一个三通是另一条 path（data-tlsrcpipe，v571 起为直线），
   而水流路线从 fPts[0]（第一个三通）起算 ⇒ 用户截图「水源到第一段主管之间没有动画路径」。
   改：取离 fPts[0] 最近的 #f59e0b 水源圆，前插为每条路线起点（d≤1px 不插，避免零长段）。
   实测：水源(38.8,121.7) → 总管起点(80,342.4) → 主管；与图面 data-tlsrcpipe 的 d 完全一致。 */
/* v586-cad-grip-explicit: 左侧工具栏的「收起/展开」入口显性化（用户：关闭按钮不在工具栏附近，
   关了就找不到再打开的按钮）。
   ① 展开态：顶部标题行两端对齐 —— 左「⚙ 工具栏」、右「«」图标，title「收起工具栏」；
   ② 收起态：40px 竖条占满整栏高度（可点区域大）+ 投影 + 顶部横排「»」箭头，title「展开工具栏」；
   ③ **取消「点工具栏内任意空白即整栏收起」**（原 side click 里的 toggleRail）—— 这是用户"有时候
      关闭了"的误关来源；现在只有顶部那个按钮能收起。
   实测 9/9：展开 318px / grip top=1 / icon « / title 收起；点后 40px / 竖条 h=831 中心命中自身 /
   icon » / title 展开；点空白后仍 open=1、w=318（不再误关）。 */
/* v587-cloud-submit: 在线地图页新增「☁ 提交到云端」（地块库一期）。
   背景：别人让管理员帮画地块，来回沟通繁琐；地块画好后存本机 localStorage 管理员看不到。
   现在：在线地图「分区角度」面板里多一枚「☁ 提交到云端」按钮 —— 把当前边界（GCJ-02 经纬度）
   + 亩数 + 中心点拼成 URL 参数，跳到云端提交页（应用域 plot-library），用户登录（手机号验证码）
   后写入云数据库 plots 表；管理员在云端地块库可见列表，一期先支持下载 GeoJSON。
   主站侧只做跳转，不含任何云凭据；与「💾 保存地块」（本机）互不影响。
   云端配套（独立应用 wbapp_FxUShyeJ60dvzoe0Xbxe5e，域 https://plot-library.app.workbuddy.host/）：
   plots 表（RLS：本人可读写自己的行，管理员可读全部）+ plot_admins + claim_plot_admin(口令) 函数。 */
/* v588-cloud-load-map: 云端地块库「载入地图」一键回填主站。
   主站 mod/online-map.js 新增 importCloudRingFromUrl()：URL 带 cloudring（[[lat,lng],…]）时
   → 先 rySetTab 切到在线地图区块 → 把环设为当前绘制 points → refresh() 重画并更新面积
   → fitBounds 缩放到该地块 → 提示「已载入云端地块（X 亩）」→ 立刻清掉 URL 参数防重复导入。
   之后「💾 保存地块」「↩ 回传地块绘制」等既有按钮照常可用（都读 points / latlngs()）。
   云端管理页同步：每行改为「载入地图」（跳主站带参）+「下载」（GeoJSON）两个操作。 */
/* v590-cloud-design-back: 设计方案回传云端，形成「地块 ↔ 设计」样本库。
   主站旧实现：① 云端「载入地图」跳回时记住 cloudid（localStorage ry_cloud_plot_id）；
        ② 三级工具轨新增「☁ 回传设计」按钮 —— 读当前管径/流速/水泵/分区数/亩数，
           带参跳云端 design.html（主站不含云凭据）。
   云端：新增 plot_designs 表（plot_id + zone_count + mu + design JSONB），RLS：
        管理员可 INSERT/SELECT 全部；普通用户可读「自己地块」的设计。
        新增 design.html（管理员登录 → 确认回传）；admin.html 列表加「设计」列显示已回传编号。
   用途：地块与其设计方案配对存档，将来用于统计、比对、回测与学习。
   v592 起以标签页会话内的边界签名 + 当前本地地块锚点校验 cloudid，旧全局 localStorage 键不再参与关联。 */
/* v593-hyd-head-bold: 三级左栏表头「水力项」与「设计值 / 改径重算」同字重同字号（用户：加粗，别改乱）。
   根因：表头行本身 600/11px，但通用规则 .pp-plan-label{font-weight:400} 更具体，把「水力项」压回常规字重，
   看着比旁边两列小一号。只给表头那一格放行：.tl-plan-result .pp-plan-cols-head > .pp-plan-label{600/11px}；
   字段行（联合流量/水泵流量/扬程…）仍 400/11px，实测未被带跑。
   注：并行会话已抬到 v592 ⇒ 取更高号 v593。 */
/* v594-rail-tab-fixed: 地块分区页「右侧工具栏」折叠后没有任何入口（用户：右侧控制面板不见了）。
   根因：折叠态入口是 body 级代理 .pp-rail-tab-float，但 style-01.css 只写了它的 :hover，
   没有 position 等基础定位，实测落在 x=0，被左侧工具栏盖住；同一份 syncProxy 又把真把手设成 hidden。
   修复为 fixed 贴视口右缘、竖排「工具栏」、z-index 9995；探针验证标签可见可点并能恢复工具栏。 */
/* v595-rail-unified: 地块分区（二级）与管路规划（三级）的右侧工具轨样式统一。
   两页 DOM 嵌套不同；折叠动画、折叠态和把手隐藏改用不依赖中间层的后代选择器，
   二级、三级和 CAD 搬移态共用分组规则，减少重复覆盖。 */
/* v596-toolbar-shell-removed: 移除三级页无内容且无 JS 引用的空壳 #tlToolbar 与对应死样式；二级工具轨不受影响。 */
/* v597-cloud-design-binding: 缓存云端设计绑定适配器，避免复用缺少该 CORE 资源的旧缓存版本。 */
/* v598-tab-scoped-plot-transfer: 每次地块交接使用唯一载荷键，目标 URL 携带编号，避免另一标签页覆盖或消费。 */
/* v599-wsbtn-skin: 二级工具轨按钮皮肤统一到三级 .tl-ws-btn 口径（mod/style-01.css 在 CORE）。 */
/* v600-wsbtn-skin: 同上样式文件再改（删 .pp-rail-tab-float 死圆角声明），抬版本刷缓存。 */
/* v601-terrain-bridge-isolation: 地图到地形交接改用每次唯一载荷键，避免跨标签页写入覆盖。 */
/* v606-branch-flow-conservation: 单根支管流量/物理根数、并联材料总量与接入短管材料口径统一。 */
/* v607-branch-material-span: 二级代表支管材料量不再按敷设边数重复折减。 */
/* v608-rail-min-width: 右侧工具轨最小宽度 92 → 132（inline-19 MIN_TOOL + style-01/ry-panel 的
   grid-template-columns 三处同值）。窄轨会把「🔓 锁定面积」文字裁掉、「地块镜像 无/水平/垂直」
   压成细条，即用户反馈的「地块分区页右侧工具栏显示不全」；旧存档宽度启动时自动夹回 132。 */
/* v609-props-panel: 二级「地块与灌溉参数」面板改为 CAD「特性」面板式（灰底分组条 + 标签｜值
   两列 + 细网格，行高 27→22px）。样式改在 mod/ry-panel.css（面板皮肤唯一出处），不动 JS 计算。
   同一改动修掉一桩既存缺陷：#ppPlanBar2「水力计算结果」的伪元素标题被 v529 的
   content:none!important 误杀，标题不可见而该栏默认 pp-res-off ⇒ 二级结果栏整块消失。 */
/* v611-tl-flat: 三级「管网参数」左栏整栏扁平化 —— 原来同一块左栏叠了 4 层底色/边框：
   ① #tlSide 浅绿渐变底 + 外框 + 9px 内边距；② body.ry-tool 那层再铺 --ry-panel 底 + 10px
   内边距 + 右分隔线（原位态与 rail 态各一条）；③ 外层 #ryCadSide 白底 + 外框；
   ④ 里面每块 .pp-plan-bar 又各画白底/米白底 + 1px 框 ⇒ 用户看到「框中框套框中框」。
   现全部清成透明无框，层次只靠「灰分组标题条 + 22px 行网格」表达，与二级 v609 特性面板同口径；
   生成图后才现身的三块（扬程计算式深色卡 / 管径调整卡 / 水头损失卡）一并拍平。
   顺带把撑破网格的三类控件收到 20px（分区按钮 padding 3→1、输入框 24→20、管径下拉 27→20）。
   改动文件：mod/style-01.css（三级样式唯一出处）、mod/ry-panel.css（撤出三级两条 ::before 抑制）。 */
/** v612-flat-radius: 删掉 v611 拍平那三块时顺手写的 `border-radius:0`（不带 !important）。
   全站已有 body *{border-radius:0!important}，inline 的 8px 也压得过 ⇒ 这条是死声明，
   且正好撞上 v530「style-01.css 不得出现无效圆角声明」的检查（线上冒烟判红 1 项）。
   纯删声明，视觉零变化（实测三块 computed 圆角仍 0px）；抬版本只为刷掉缓存里带死声明的 CSS。 */
/** v613-flat-cards: 「管径调整 · 扬程确认」「管段长度与水头损失」两块并入三级面板统一网格
   （用户：这部分内容的样式也要跟着二级工具栏跟三级工具栏统一）。原来两块是自成一体的小卡片：
   加粗黑标题 + 说明 + 虚线分隔 + inline 内外边距。现改用 .tl-flat-head（灰条 22px）/
   .tl-flat-row（22px 行，标签左值右）/ .tl-flat-line（单行长文本）/ .tl-flat-note（10.5px 小字说明），
   与「地块与灌溉参数」「水力计算结果」「水泵扬程」三条灰条连成一套。
   结构改在 inline-09.js（tlRefreshLossCard）与 inline-27.js（tlPumpUpdateRun 的四行结果），
   只输出类名不写 inline 样式；index.html 里那两个标题/说明 div 也换成同类。
   样式唯一出处仍是 style-01.css 的 v613 段（两态祖先都挂）。
   ⚠ margin 用的是 !important：index.html 上该两块有 inline margin-top:10/12px，
     不压会把灰条网格撑出白缝（实测踩过）。 */
/** v614-head-formula: 三级「扬程」「看不清」根治（用户：应该是有多层覆盖嵌套，你看扬程这个
   很明显看不清楚，我建议你按照二级工具栏那个扬程样式来 / 这种就挺好）。
   实测根因：v611 把 #ppHeadBreak(.pp-head-break) 的深色底拍成 transparent，但没动它自带的
   color:#e8eef7 ⇒ 容器与 11 行明细 computed color 全是 rgb(232,238,247)、bg 全透明，
   浅色字落白底对比度 1.16:1，肉眼看不见；且每行仅 16.5px、标签与数值间无间距（「提升5.00」）。
   修法不是再叠一层覆盖，而是把结构换成二级 #ppCalcDetail 同款：灰条标题「扬程计算式」+
   一条深色算式带（绿名/黄值/近白括号、等宽字体），只有一层。details → div（index.html），
   内容仍由 plan-calc-render.js 的 renderHeadBreakdown 输出（数据与加减口径一字未改）；
   样式唯一出处 = style-01.css v614 段（.pphb-* 两态祖先都挂，配色与 ry-panel.css 的
   .pp-calc-formula 同值）。plan-calc-render.js 在 CORE 里 ⇒ 必须抬版本。 */
/** v615-btn-row: 三级「管径调整 · 扬程确认」块的说明文字与按钮并成同一行
   （用户：红框内的文字跟按钮用一个样式来要求它，现在按钮太长了，让这个区域排版更好看一些，
     跟大的样式不能冲突，不要新建样式，就用二级面板的样式）。
   原来说明独占一行、按钮 width:calc(100% - 20px) 通栏 ⇒ 两套规格，按钮成一条横杠。
   现改为 .pp-plan-item 同一行（22px / 左右10px / 底部分隔线）+ 右侧紧凑按钮，
   规格逐项照抄二级 .pp-recipe-row / .pp-recipe-btn（20px 高、0 8px 内边距、白底 1px #e2e8f0、
   #334155 字、11px 600、nowrap）；按钮 inline 的 width:100%;padding 已删。
   改 index.html（DOM）+ style-01.css（#tlPumpUpdateBtn 那条，唯一出处）⇒ 抬版本刷缓存。 */
/* v629-pp-view-fit: 「地块分区只显示一半」根治。此前三次都当成 CSS 嵌套去改（v627 修的是三级
   SVG 图纸卡高度链，与二级画布无关）—— 二级画布是 <canvas>，线被切是**视图变换**造成的：
   ① ppUpdateTransform 的比例写死 `s=0.5*zoom`（1px=2m），代码里没有「装不装得下画布」的判断；
   ② zoom/panX/panY 又被 ppGetState/ppSetState 存进地块存档 ⇒ 在做图区滚一次滚轮
      （一次 ±10%，很容易滚到 347%）就被永久记住，此后每次打开都只看到一角；
   ③ ppResize 只重设画布尺寸，变换仍沿用那个 zoom。
   实测（_probe_pp_ink.mjs 读 canvas 像素算墨迹包围盒）：VW=1086/VH=581/zoom=3.47 时
   ink 触到画布上下沿、期望内容高 411px > 画布可用高 → 上下各切一刀，与用户截图一致。
   修法（只收口视图状态，绘制/分区/水力一行未动）：ppContentSize / ppFitScale /
   ppClampViewToFit（只缩不放）在 ppResize 与 ppLoadPolygon 里调用 ⇒ 进场/改窗口/切页回来
   都保证整幅可见；滚轮放大不受影响（wheel 走 ppUpdateTransform，不过 ppResize）。
   另加画布内浮层胶囊「⤢ 适应窗口」（#ppFitViewBtn，仅在真被裁切时亮起）作为显式出口。
   改 mod/plot-editor.js + mod/style-01.css + index.html ⇒ 抬版本刷缓存。 */
/* v630-fitview-radius: v629 的 .pp-fitview 写了 border-radius:12px（不带 !important）——
   全站 body *{border-radius:0!important} 会把它压成 0，属死声明，撞 v530 检查（冒烟判红 1 项）。
   删掉该行，纯删声明、视觉零变化（这个按钮本来就是方角），抬版本只为刷掉带死声明的 CSS。 */
/* v631-cred-pick: 「后台没有管理权限」根治 —— 后台读到的 UID 是**匿名会话**的 uid。
   用户截图：「服务已连接 · 当前账号没有管理权限，当前账号 UID：ROg2duHzXTK-5LmGCdsww」。
   本机实测（_probe_cred.mjs）：CloudBase 匿名会话的 JWT sub 形如 wbZ7_O-4FTzLdBQL920TVQ
   （21 位随机串），而会员（手机号登录）的 sub 是 19 位数字 2089630534341758976 ——
   正是 RY_PLUGIN_ADMIN_UIDS 里登记的那个。两者完全不同的身份空间。
   两个代码缺陷：
     ① cloudAuthSub/cloudAuthToken 只按 localStorage 顺序取「第一颗 sub !== 'anon'」的凭据，
        不看 is_anonymous ⇒ 匿名与会员凭据并存时可能挑到匿名那颗（实测：先插匿名 key 就返回匿名
        sub，尽管会员凭据就在旁边）⇒ 后台无权限，连 /entitle 的写操作都会被记到匿名 uid 名下；
     ② cloudEnsureAnon() 不看有没有已持久化的会话，直接 signInAnonymously()。主程序每次启动
        都先走这一步（runye-member-ui boot：ensureAnon → en.init）⇒ 手机号登录得到的会员会话
        会被一次匿名登录顶掉。
   修法：cloudPickCred() 统一择取（会员优先、匿名兜底），authSub/authToken 共用同一颗；
   ensureAnon 先 cloudRestore()，有会话就复用、绝不匿名登录；
   新增 CloudSync.authInfo() 身份快照；后台在匿名态直接写明「请先用手机号登录」+ 回主程序链接。
   改 cloud-sync.js（必须抬版本刷缓存）+ plugin-admin.html（界面 v631）。 */
/* v632-login-deeplink: 把「匿名态 → 登录 → 回后台」接成一条路。
   背景：v631 已能让后台正确显示「当前是匿名身份」，但文案只说「回主程序登录」——
   登录框其实藏在右上角会员胶囊的弹层里，用户找不到就卡住了（本轮实测：刷新后仍是同一个匿名 uid）。
   做法：主程序支持 ?login=1（直接弹会员中心，登录框就在里面）与 ?back=<站内相对 .html>
   （登录成功后 location.replace 跳回，带白名单正则挡开放重定向）；
   后台匿名态的提示改成按钮「去主程序用手机号登录 →」直链
   index.html?login=1&back=plugin-admin.html。
   改 runye-member-ui.js（在 CORE，必须抬版本）+ plugin-admin.html。 */
/* v633-admin-badge: 只为了「让用户能自证刷新到了新版」。
   v632 上线后实测后台角标还写着「界面 v631」——功能已经是新的，但角标没跟着抬；
   后台在 CORE 白名单里，改了正文必须抬版本才刷得动，所以单独发一版把角标对齐成 v633。
   改 plugin-admin.html（角标）+ index.html（style-01.css?v= 同值契约）。 */
/* v637-search-row-wrap: 地图左栏「搜索行」排版 —— 用户截图反馈「保存地点移动到下一行，让搜索框宽一些」。
   原三件同排（输入框 flex:1 + 搜索 + 保存地点，250px 栏宽下输入框只剩约 120px），
   改为 .search-row 加 flex-wrap，并给 #btnSavePlace 加 flex:1 0 100% 强制独占第二行（满宽按钮），
   第一行只留「输入框 + 搜索」，输入框实测由 120px 增到 188px。
   主程序内嵌版改 mod/online-map.css、独立页改 runye-map-measure.html 内联样式（v495 教训：两页必须同改），
   两处 DOM 与 JS 零改动（id 未变）。 */
/* v638-main-branch-gap: 主管/支管的「图面错开量」改成固定值，不再被地块压缩。
   用户原话：「主管跟支管在图中显示的距离，不应该被地块压缩，不管地块大小，应该都保持一致」，
   并确认了原设计确实是「为看起来方便做的虚假显示（实际重合，主管埋在地下）」——
   代码里也查到了出处：三级简图 v110（2026-09-22）注释写明「支管在主管旁平移一小段」，
   当时把 18% 分区块宽缩到 9%，但始终是**分区块尺寸的百分比**。
   实测同一套代码三种地块：520×237m/16 区 → 20m；200×120m/8 区 → 12m；60×40m/4 区 → 6m。
   改法（最终）：错开量 = 固定的实地米数 PP_MAIN_BRANCH_GAP_M = 20（数值只有一处，
   三级简图经 window.RyMainBranchGap 取同一个值），两根线「对称夹住真实位置」各让一半，
   硬边界 = 间距不超过分区尺寸的 90%（只有窄于 22m 的极窄小分区才会咬到）。
   为什么是固定米数：二级 ppUpdateTransform 是 s=0.5×zoom 的固定比例、三级图框 s 被上限 2 夹住，
   两边都只差一个整图缩放 ⇒ 米数固定则实地间距固定；为什么是 20：v637 在用户截图那块地上
   正好约 20m（45% 缩放下蓝绿两根一眼分得开），以这个观感为基准推广到所有地块。
   为什么改成对称夹住：只让主管单侧偏移时，间距一超过分区尺寸的 1/4 主管就跑到邻居分区里，
   小地块会被这个边界压回收窄的间距（正是用户抱怨的现象）；对称夹住后边界放宽到 90%，
   三块测试地（520×237 / 200×120 / 60×40）实测世界间距全部 20m、三级 SVG 分离量 39.6/40/40 单位。
   改 mod/plot-editor.js（ppVisGap + 主管/支管落位 + 阀门落点）+ mod/inline-09.js（同口径）。 */
/* v639-recipe-row-top: 二级左栏「调用方案（选择方案 + 调用）」整行上移到「灌溉参数」分组条正下方。
   用户原话：「调用方案整体移动到水泵提升高度上面，灌溉参数 下面」。
   原来是配方行压在 10 行输入参数之下（先滚过整组才看见入口），现在它是该组的第一个动作行。
   改动只有三处、都不动逻辑：
     ① index.html 把 #ppRecipeBar 整块（含注释）从 #ppPlanBar 之后挪到「灌溉参数」灰条之后，id/class 全不变；
     ② mod/ry-panel.css 补一条 .pp-recipe-status:empty{display:none} —— 空状态行原本靠 min-height:14px 占位，
        挪到组首后它夹在「调用」与「水泵提升高度」之间成了一条 16px 的无用空档；
        有反馈文字（保存/调用成功、错误）时照常展开，实测行高 22px ↔ 38px 切换且不与下方行重叠；
     ③ ry-panel.css 的 ?v= 一并抬到 639-recipe-row-top。
   探针 _p1/_probe_recipe_row_top.cjs：顺序 121→143→165→187→209、行高 22px 与参数行同基准、
   两个控件可见可点、未选方案点「调用」有提示且不重叠、零未捕获异常 —— 9 条全 PASS。 */
/* v640-formula-fold: 二级 / 三级左栏「扬程计算式」改成可折叠，且**默认折叠**。
   用户原话：「二级 三级控制面板中的扬程计算式 默认都是可以折叠起来的，改下。」
   （v609 时是「三组灰条都不做收起」、v614 把三级扬程块改成照抄二级的展开态；本次只动扬程这一条。）
   两处宿主形态不同，做法也不同：
     · 二级：灰条标题是静态 <div class="ry-props-head">扬程计算式</div>，紧跟着 #ppCalcDetail
             ⇒ 折叠态挂在这两个元素上（pp-fold-head / pp-fold-body-off），标题 ::after 拼 ▾ / ▸；
     · 三级：#ppHeadBreak 的标题与算式带都由 mod/plan-calc-render.js 每次重绘生成
             ⇒ 折叠态挂在**容器** #ppHeadBreak（pp-fold-off），点击用容器委托命中 .tl-flat-head，
               否则下一次重算重绘就把状态冲掉。同一套 .tl-flat-head 还被「管径调整」「水段损失」两块用，
               所以只认 #ppHeadBreak 下的那一个。
   不记忆状态，每次进入都是默认折叠（与「水力计算结果」同口径）。
   仅隐藏算式带、灰条标题保持 22px ⇒ 收起不塌版面。逻辑 = mod/plot-editor.js 的 ppFormulaFold。 */
/* v641-tl-legend-corner: 三级设计工作区图例（总管/主管/支管/水源/阀门）从「画布底部居中」挪到
   **画布右下角**。用户原话：「红框中的图例放在右下角吧。」
   ⚠ 这版的关键不是改 right 值，而是**定位基准找错了会翻车**：
     · 图例 #tlWsOvLegend 是 #tlWsOverlays 的子元素（2026-09-16 的「固定文字层」，不随图纸缩放）；
     · #tlWsOverlays 是 inset:0 —— 相对的是整个 .ry-pane-ws，而它是三列栅格
       「画布 1fr ｜ 拖拽条 6px ｜ 工具轨 var(--tlWsToolbarW, clamp(210px,17vw,300px))」，
       **覆盖层铺满三列，不等于画布**；
     · 所以第一版只写 right:8px，图例跑到了窗口右缘、压在工具轨按钮和轨内提示文字上
       （探针实测：图例右缘 1592、工具轨左缘 1328 → 相交 264px，肉眼一眼能看出不对）。
   最终做法：沿用右上角三枚勾选框（#tlWsLabelsChkWrap 等）早就有的对齐术 —— 按**画布右缘**换算：
       right  = (pane.right - #tlWsContent.right) + 8
       bottom = (pane.bottom - #tlWsContent.bottom) + 8
   写成 window.tlAlignWsOvLegend（mod/inline-24.js），由 ResizeObserver(#tlWsContent) 驱动 ⇒
   拖拽条改工具轨宽度 / 窗口缩放 / 视图切换（rail 开合、手机端 .ry-pane-ws 改纵向 flex）都自动跟随；
   mod/inline-09.js 在每次生成图、重写图例 innerHTML 之后再调一次（宽度可能变）。
   index.html 行内仍保留 right:8px / left:auto / transform:none 作首帧兜底与清掉旧的居中基准。
   探针 _p1/_probe_legend_corner.cjs：距画布右缘 8px、下缘 8px、与工具轨相交 0×23、
   与轨内提示文字相交 0、图例 100% 落在画布内、4 点命中全在图例内（临时置 pointer-events:auto 才测得出，
   因为它刻意继承父层 pointer-events:none 以便不挡画布框选）、5 项齐全、零未捕获异常 —— 12 条全 PASS。 */
/* v642-tl-legend-frame: 三级**简图**（SVG 里那张 A3 施工图）底部图例整体左移，让末项「滴灌带」不再压外框。
   用户原话：「三级简图的图例位置调整下，现在滴灌带跟外框重叠了，图例整体向左移动一些。」
   ——注意这是**另一处**图例：v641 改的是三级设计工作区里那条 HTML 覆盖层图例（#tlWsOvLegend），
   本条是 SVG 内固定坐标画出来的 #tlLegendGroup（简图/下载 SVG/下载 PNG/打印 共用）。
   根因是 v489 的估算口径错了：图例 lx 按「末项文字止于 lx+346 = svgW-12」留 4 单位余量，
   但 A3 **内细框线在 svgW-16**（#tlFrameGroup 内细线 x=16 w=svgW-32），估算值本身比它大 4；
   再加上字号 10/字重 600 的三个汉字实测 **31.8** 单位（不是估的 30），整组右缘落到 1178.8，
   越过内细线 4.8 单位 ⇒ 就是用户看到的「滴灌带跟外框重叠」。
   实测（_p1/_probe_tl_legend_frame.cjs，量 getBBox 的 SVG 用户坐标，与缩放无关）：
     改前 图例 bbox x=832 w=346.8 ⇒ 右缘 1178.8 ｜ 内细线 1174 ｜ 外粗线 1182（压内细线 4.8，未到外粗线）
     改后 lx=svgW-378 ⇒ 右缘 1158.8，距内细线 15.2 单位（与「内框内缩 16」同一视觉口径）
   只改 lx 一个数（358→378，左移 20），各项相对步进 60/60/65/60/55 与字号字重全不动，
   图例内部节奏原样；左移后与底部两行参数（最右端 465.1）仍有 346.9 单位间隙，不撞参数。
   改 mod/inline-09.js（图例绘制处）+ index.html 的 inline-09.js?v= + plugin-admin.html 角标。 */
/* v643-north-arrow: 三级简图 A3 图框右上角的指北针**换造型**（圈径与位置不动，纯图形重画）。
   用户原话：「指北针的图例换下。」（红箭头指向图框右上那个小罗盘）
   旧造型（2026-10-20 随「出图加指北针」一并加的）是「单圈 + 两片**透镜形**对顶箭头 + 圈外小 N」：
   箭头两头尖、没有底边，缩到 A3 上约 17mm（屏上约 26px）时看不出「指北」的方向感；单圈也撑不起
   罗盘的识别度 —— 所以用户一眼觉得「该换」。
   新造型（建筑制图惯例）：
     ① 双圈盘面：外圆 1.4 细实线 + 内圆 0.6 细线（内圆 = R×0.8125）；
     ② 指北针两瓣改成**三角**（共底边于圆心线）：北瓣实心深绿 #14532d（与标题/图例同色系）、
        南瓣白底深绿描边 —— 方向感明确，缩到 26px 也一眼看得出朝北；
     ③ N 仍在圈外上方（不挤占盘面），字号 11 → 12.5、加 0.4 字距。
   几何全部由 tlNr 推导（tip = R×0.69、半底宽 = R×0.27、内圈 = R×0.8125），
   以后调大小只动 tlNr 一个数即整体等比缩放，不会再出现「圈大了箭头没跟上」的错位。
   改 mod/inline-09.js（#tlNorthGroup）+ index.html 的 inline-09.js?v= + plugin-admin.html 角标。
   探针 _p1/_probe_north_arrow.cjs：外圆 r=24 未变、内圆 19.5、北瓣实心南瓣描边、
   整组 1070..1118 落在内细框 16..1174 内、N 不与标题（右缘 725.3）和信息行（右缘 1002）相交、
   零未捕获异常 —— 8 条全 PASS。 */
/* v644-pump-btn-align: 三级左栏「更新扬程」按钮右缘与上方灰条右缘对齐。
   用户原话：「更新扬程这个按钮跟上面的标题灰色色块 右侧对齐。」
   实测（_p1/_probe_pump_btn_align.cjs，面板 300px）：
     · 灰条 .tl-flat-head 盒子通栏 10..310（文字内缩 10px）；
     · 行 #tlPumpUpdateRow 复用 .pp-plan-item（v611 起 padding:0 10px）也是 10..310；
     · 按钮右缘 300 ⇒ 比灰条右缘内缩 10px —— 就是用户看到的那道缺口。
   改法：**只把这一行的右内边距归零**（`#tlPumpUpdateRow{padding-right:0}`，双祖先选择器同写），
   按钮右缘落到 310 与灰条齐平；左内边距 10px 不动，说明文字左缘仍与灰条标题文字同一条竖线。
   ⚠ 不动 `.pp-plan-item` 的公共 padding —— 那是面板所有行的节奏（扬程块/损失卡都用它），
     改全局会让所有行正文顶到面板边缘。
   ⚠ 选择器 2 个 id，压得过 2934 行 `#tlPipePlanSection .pp-side .pp-plan-item` 的 1 个 id，
     不需要（也不写）!important。
   实测 8 条全 PASS：灰条通栏 300=300、按钮右缘与灰条/面板右缘各 0px、说明文字左缘仍 10px、
   按钮宽 58px 未被压、说明与按钮间隙 4px 不重叠、行右内边距实测 0px（真 CSS 生效，非 inline 试算）、零异常。
   改 mod/style-01.css + index.html 的 style-01.css?v= + plugin-admin.html 角标。 */
/* v645-dim-scale-entry: 「标注尺寸大小调节」入口收敛到设置页 —— 工具栏那组「Aa−/100%/Aa＋/⟲」取消。
   用户原话：「标注尺寸大小调节，不放在这里，放在设置页面就行了，如果这里的跟设置页面的重复，那这里就取消。」
   核对结论（**确实是重复**，不是猜的）：
     · 设置页「标注与文字」页签（#rySetScaleRange 滑块 0.6~1.8 step 0.1）保存时写
       localStorage['tl-dim-scale']；
     · 工具栏四键（#tlDimScaleRow）的 tlDimScaleStep/Reset 写的也是同一个 key；
     · 更直接的证据：v520 那页签的说明文案自己就写着「与顶栏工具栏上的「Aa」四键组是同一个值，两边随时同步」。
   做法：
     ① index.html 删掉 #tlDimScaleRow（整块注释留档，写明如何恢复到管路编辑工具组）；
     ② mod/inline-09.js 删掉 window.tlDimScaleStep / window.tlDimScaleReset 与那句 `#tlDimScaleVal` 同步
        （按钮没了就是死代码）；tlDimScaleOf() 与 tlDS 保留 —— 渲染仍按它把 DG 各项乘进去，一点没动；
     ③ mod/inline-28.js 去掉 refresh() 里对已删元素的同步，页签文案从「两边随时同步」改成「这里是唯一入口」；
     ④ verify_ry_tool.js 的任务M契约从 `id="tlDimScaleMinus"` 改为 `id="rySetScaleRange"` ——
        防的是「两处都没了、比例再也调不了」，而不是把已取消的入口继续锁死。
   探针 _p1/_probe_dim_scale_entry.cjs 11 条全 PASS：四键节点（Row/Minus/Plus/Reset/Val）全部查无、
   两个函数在 window 上是 undefined、A6「生成管线图」仍是轨内最后主按钮（idx 24，导出 CAD 在其后 25）、
   设置页滑块 0.6~1.8/0.1、拖到 70% 保存后 localStorage=0.7、
   **图面字号真的从 12 档变出 8.4 档（12×0.7）且其它字号不变**（说明是真生效不是只改了个数）、零未捕获异常。 */
/* v646-north-cross: 三级简图的指北针换成「单圈 + 四向十字刻度 + 双三角针 + 圈外 N」。
   用户原话：「三级简图的指北针有没有更好的图例，你先列几个，我看看，我同意你在修改。」→ 看过六版并排样张后
   回「用4吧」——即候选 4（我给出的好处是「『工程感』最强、四个方位清楚」，代价是「刻度会突破圆外 4px，
   得重算它和图框右缘的距离」）。
   做法（全部在 mod/inline-09.js 的 #tlNorthGroup 绘制段，**尺寸 R 仍是 24，版面占位没变**）：
     · 单圈：外圆 r=24 / fill #ffffff / stroke #111827 / stroke-width 1.1（v643 那版的内圈取消）；
     · 四向刻度：一条 path 四段 M-L，从 R-4 伸到 R+4（fill=none / stroke #111827 / 宽 1）；
     · 双三角针：北瓣实心 #14532d，南瓣白底 + #14532d 描边；几何按 tlNtip=R×0.71、tlNbw=R×0.229 推导，
       和 v643 一致 —— 只换外壳，针本身没动；
     · 圈外 N：y = cy-R-10，字号 12.5 / 字重 700 / 字距 0.4 / 色 #14532d，不塞进圈里（圈内空间留给针）。
   为什么刻度是 R±4 而不是更长：整组宽度从 48 变成 56，右缘 1122，距内细框右缘 1174 还有 52 单位；
   底端刻度恰好落在 35.2..110，**b=110 正好压在「图面顶边 y=110」这条线上、不越界**（探针专门锁这一条）。
   探针 _p1/_probe_north_arrow.cjs 改用 4 号口径后 11 条全 PASS：r=24 / circles=1 / 线宽 1.1 /
   四段刻度正则命中 / 北实心南描边 / 整组 1066..1122 在内细框 16..1174 内 / bbox.b=110 不压图面顶边 /
   整组宽 56 / N 字右缘 1099.5 不撞标题（右缘 725.3）与信息行（右缘 1002）/ 零未捕获异常。
   截图：_probe_out/v646_north_cross_5x.jpg（5 倍特写）、v646_tl_diagram_full.jpg（整幅）。 */
/* v647-north-bearing: 三级简图指北针**跟着地块实际方位转**（不再恒朝上）。
   用户原话：「指北针的方向要从地图上采集方向，采集之后，随着地块信息传递给地块分区页面，
     地块分区页面可能对地块进行了旋转，那么指北针也要随着旋转，这样三级简图出图页面的指北针
     才能指向实际位置」＋「地块分区之后可以传回地图的，在地图上可以微调分区角度的，这个微调之后，
     再回传给地块分区页面，也会导致指北针微调，这个别忘记修改了。」
   根因：v646 及以前写死「图上方即真北」。这只对「刚回传、二级一动没动」的地块成立 ——
     回传时 measuredPolygon.y = −(lat−lat₀)·m，北被编成 −y。但下面三类操作**只改图面顶点、
     不动经纬度基准**，一发生「上方」就不是真北了：
       ① 二级「重新分区」把地块角度落定（plot-editor.js ppRepartitionFromRotatedPlot）；
       ② 二级「地块镜像」水平/垂直（ppApplyMirror 直接改数据）；
       ③ 地图上微调「分区角度」再回传（runye-map-partition → runyeApplyMapPayload，
          inline-16.js 用 RyMapPartition.orient(measuredPolygon, angle) 再转一次）。
   做法（**不记角度**，每次出图现场反算 —— 撤销/镜像/整组/往返都会把累加器记歪）：
     · 新函数 tlNorthAngleDeg()：拿「地图口径顶点」__runyeMapFramePoly（北=+y）与「图面顶点」
       measuredPolygon（同序同点数），用相邻点差做最小二乘，解 2×2 线性映射 M；
       北在图面里的方向 = M·(0,1) = (m12, m22)；相对正上方的顺时针角 = atan2 + 90°。
     · #tlNorthGroup 整组 rotate(角度 圆心)；N 字与角度数值仍**留在组内**（DXF/工作区
       「整组剥离」规则不用改），但各自反向转 −角度 ⇒ 任何角度下都正立可读。
     · 角度 ≥0.5° 时在 N 右侧标出数值（如「N +30.0°」），0° 时不出现，版面与 v646 逐字节一致。
     · 退化（图片测量/手画/地形米坐标：无 __runyeMapFramePoly；或点数不等、矩阵奇异）⇒ 0，
       完全退回 v646 行为，老地块不变样也不报错。
   探针 _p1/_probe_north_bearing.cjs 18 条全 PASS：S0 回传未旋转=0（无 transform）、
     S1 落定 +30°、S2 −45°、S3 垂直镜像=180、S4 水平镜像=0、S5 无基准=0 且无角度数字、
     **S6 真链路**（runyeApplyMapPayload + partitionPlan.angle=15 走完回传接收器）=15；
     另用 getCTM 把针尖投到图面复算指向（0/30/−45/180 全中，证明不是只有 transform 写了数）、
     N 字反向转、下载 SVG 同源带同一 rotate、零未捕获异常。 */
/* v648-lock-text: 二级右栏「锁定面积」按钮去掉前面的锁图标（🔓 / 🔒）。
   用户原话：「锁定网格按钮前面的图标取消吧。」（红箭头指向右栏那枚 🔓 锁定面积）
   三处文案一起改，少一处就会「点一下图标又回来了」：
     · index.html 的初始文案 🔓 锁定面积 → 锁定面积；
     · plot-editor.js ppSyncAreaLockUI：锁定态 🔒 已锁定面积 → 已锁定面积、
       解锁态 🔓 锁定面积 → 锁定面积。
   title 提示、id、active 高亮与解锁逻辑一概不动；按钮变窄 ~14px，工具轨 min-width 132 仍有富余。 */
/* v649-gr-toolbar: 多地块规划页（#grPipeSection）接入与二级/三级同一套左侧工具栏。
   用户原话：「多地块规划页面的布局乱了，左侧应该跟二级 三级一样，是工具栏」。
   ---------------------------------------------------------------------------
   病灶（探针实测，非推测）：该页 .pp-body 只有 grid-column 定位、**没有 display:grid**
   ⇒ 定位全废，左栏 5 张卡铺满整版 1600px、画布被顶到第二屏（.pp-body 高 1618 > 一屏 933）。
   四处改动：
     ① mod/ry-cad-toolbar.js：HOSTS 加 {grPipeSection, grSide, ryCadGrpGr}，
        VPS 加 grPipeSection，GRP_FOR / ALL_GRPS 同步 —— 左栏由「页面内一列卡」
        变成「⚙ 工具栏」里的第三个分组（展开/收起/拖宽与二级/三级同一套机制）；
     ② index.html：新增 #ryCadGrpGr 分组 + data-host="grSide"；
     ③ mod/style-01.css §6b：三列网格（与二级 3202 行同值）+ 主区改 flex 列
        （#grToolbar 复位成顶部横条、#grCanvasWrap 的 flex:1 真正生效）+
        [data-ry-rail="1"] 前两列归零 + 卡标题改成灰分组条（对齐二级特性面板）+
        补回 .pp-legend / .pp-legend-item 布局（基础规则在历史清理中被删，
        图例原本塌成一段 inline 文字、第二行被 overflow:hidden 裁掉）；
     ④ mod/plot-editor.js syncProxy：折叠「工具栏」竖标签追加 ry-active 判定 ——
        原来只判 getComputedStyle(btn).display，display 不从 display:none 祖先继承，
        于是切到三级/多地块页时那枚竖标签仍赖在视口右缘。
   纪律：只动版式与接线，字段 id / 事件绑定 / 计算逻辑一律不碰；verify_ry_tool 的
   9c / 9f 两条契约同步更新（VPS 字面量、gr 网格与归零规则）。 */
/* v650-gr-terrain-btn-gone: 多地块页左栏撤掉「地形高程」快捷按钮（含 v649 未发布增量）。
   用户原话：「地形高程控制按钮，在上一层工具栏有了，这里就没有必要再出现了。」
   v649 起多地块页左栏已并入全局工具栏，#ryCadGrpTerrain 分组就在同一栏里，
   runye-terrain.js 再往 #grSide 顶部插一枚绿色大按钮（v245c 的落位）就是重复入口：
     · runye-terrain.js：注入数组去掉 'grBlockCard'（分支一并删），
       init 时按 data-terrain-open 把旧残留按钮一律拔掉（防 SW 旧缓存复活）；
     · index.html：runye-terrain.js?v=650-gr-terrain-btn-gone。
   其余宿主（fld_dh / tl_dh / settingsForm）不动。 */
/* v651-gr-side-flat: 多地块面板「拍平」并进二级/三级共享皮肤链（含 v649/v650 未发布增量）。
   用户以 Grasshopper 的 Flatten 作比，两轮拍板：
     ① 「不能让样式多层嵌套/覆盖」——v649 第一版的 #ryCadSide [data-pp="grPipeSection"]
        孪生层（11 条补丁）整层删除，规则键在跟位置无关的锚点上：
        面板根 #grSide（稳定 id）、.gr-* 全站专属类；
     ② 「多地块面板要遵从二级 三级总体的规则，将来一句话二级/三级/多地块/地形一起变」——
        · #grSide 挂上二级同款皮肤根类 ry-props（index.html）；
        · 卡标题灰条收编进 mod/ry-panel.css 的 .ry-props 单源规则
          （.ry-props .ry-props-head 与 .ry-props .gr-card-title 同一条）；
        · 卡盒定稿回通用 .gr-card / .gr-block（白底 + #e4ede7 细框，无补丁）；
        · 卡内正文缩进 8→10px、按钮悬停 #eef4f1→#f6f8f7，对齐共享基准；
        · 页内 #grPipeSection .pp-side 前缀副本删除（#grSide 单源覆盖两种位置）。
   版本参数：style-01.css / ry-panel.css → ?v=651-gr-side-flat，角标 界面 v651。 */
/* v651b-gr-card-unboxed: 多地块三卡去外框（v651 的后续微调）。
   用户截图三箭头指「总管 / 子地块 / 材料汇总」卡：怎么还套了一个框？
   二级特性面板的灰条本来就是直接贴在白底上的，卡自带 1px #e4ede7 细框
   渲染出来就是「白底 → 卡框 → 灰条」三层。拍平的好处当场兑现：
     · .gr-card：border:1px solid #e4ede7 → border:0（一处定稿值，无需搬家）；
     · .gr-block（子地块列表项）同步拍平：四周框 → 底部分隔线 #e8ecea，
       与三级 22px 行同语言；.cur 选中态改由底线变色 + 浅紫底承担。
   版本参数：仅 style-01.css → ?v=651b-gr-card-unboxed（ry-panel.css 无改动），
   角标 界面 v651b。 */
/* v652-gr-skin-unify: 多地块面板文字/控件彻底对齐共享基准（v651b 后深挖）。
   用户：「很多样式跟三级二级都不一样……拍平，多层嵌套 多个样式的都消除掉，
   都升级到这个工具栏总的样式下面，文字都要统一大小。」排查出的差异与处理：
     · #grBar 数值行：基础 .pp-plan-val 是 14px/600 大字 —— 根因是 ry-panel.css
       共享行皮肤作用域写死 pipePlanSection。把 #grPipeSection 与
       #ryCadSide [data-pp="grPipeSection"] 加进同一批 :is() 列表（6 条规则），
       二级/多地块同一条规则，#grSide .pp-plan-bar 私有词条整条删除；
     · .gr-* 私有档清零：行 11.5px→11px/22px 网格；数值 700 青绿→400 #1e293b
       tabular（v609 同源）；下拉 24px 白框→20px 无框（二级 v609f 口径）；
       按钮 24px/0 7px→20px/0 6px/11px 600（三级 v615/v616 与 .pp-recipe-btn 同款）；
     · 开关态统一实心深绿 #2d604b 白字（二级工具栏 .active 同款）：
       .gr-btn.active 紫 → 绿、.gr-btn-on 青绿 → 绿；.gr-block.cur 紫 → 深绿底线+淡绿底；
     · 注释档 10.5px #64748b（三级 .tl-flat-note 同款）；.gr-card-title 死拷贝词条删除；
     · index.html 两处内联样式收进 CSS（gr-tag 重复 font-size、根数标签 margin-left）。
   版本参数：style-01.css / ry-panel.css → ?v=652-gr-skin-unify，角标 界面 v652。 */
/* v652b-label-collision: 多地块画布标签防重叠 + 面板两处折行（v652 后用户截图反馈）。
   用户：「有文字重叠的情况」（两箭头指画布「Ø… 驳接点」白底牌）。
     · 画布：琥珀 Ø 主径标签原是裸 fillText（字叠在管线上）→ 改白底小牌；
       驳接点白底牌原固定上移 14px，块驳接点常与分区驳接点重合（链端=该分区
       主管端），牌子正好盖住对方 Ø 标签 → 改 上→下→右→左 四候选位挑第一个
       不相交的；先画先登记占位盒、后画避让（grLabelW/grLabelDraw/grHits 三件套，
       旧 grLabel 接口保留给三级导入层/水源标签）。
     · 面板：.gr-block-meta 回注释档 10.5px（v652 提到 11px 后「三级未布置」
       窄面板折行断词）；.gr-mat th/td nowrap（表头「一级管 m」折行断词，旧病）。
   版本参数：inline-29.js / style-01.css → ?v=652b-label-collision（ry-panel.css 无改动），
   角标 界面 v652b。 */
/* v652c-group-frozen: 二级页成组逐块编辑「冻结邻块」（用户截图反馈）。
   用户：「编辑某一块的时候，其他块冻结就好了，不要其他块都不显示了，这样不够直观，
   我要看这块在整体中是什么关系，这样好判断总管怎么连接好。」
   原行为：逐块态 ppGroupActiveSubs 只返回当前块 ⇒ 画布上其他块直接消失。
   现在（mod/plot-editor.js）：
     · ppGetFrozenSubRings()：逐块态返回其余成员环（显示坐标，随旋转同口径）；
     · ppRender 在当前块之下画灰显底图（rgba(100,116,139,.10) 填充 + 灰虚线框
       + 块名 11px 标注）——看得见、摸不着：不进分区/面积/水力/材料，不参与
       点位判定与命中，「成组退化成多次单块、一行规则不改」的结构原封不动；
     · 取景：ppGetDisplayBounds 加 includeFrozen 参数，仅交互画布路径
       （ppUpdateTransform / ppContentSize→适应窗口）并框冻结邻块；
       施工简图出图的取景保持当前块口径，邻块不进图纸。
   版本参数：plot-editor.js → ?v=652c-group-frozen，角标 界面 v652c。 */
/* v653-zone-calibers: 二级页管径细化——「实切面积」口径（用户拍板：标注+材料+水力联动）。
   用户：「单个地块分区有小分区的，是不是可以把管道变细？」
   现状：二级结果栏只给一档主管管径（v97 设计值=标准分区/划定亩数，全区一档）。
   新增（三件）：
     ① 口径切换：结果栏「管径口径」按钮（localStorage runye_caliber_mode，默认设计值）。
        实切模式 = 最大实切分区（网格∩实测多边形）为单区基准 —— 与三级 figureMaxZone
        同口径；主管/支管/水泵三件套随实切流量重选。
     ② 画布逐区标注：实切模式下每个分区右上角标「主管 Ø… · 支管 Ø…」
        （ryZonePipePick 单源，与多地块页琥珀点同色 #7c2d12）。
     ③ 「分区管径明细」灰条块：逐区 实切亩数 / 流量 / 主管Ø / 支管Ø
        （小分区自动变细 1~3 档，材料订购按区分档直接照单）。
   单源：新增 window.ryZonePipePick（inline-09，流量公式与 selectPipe 约束同 grComputeHydraulics）；
   逐区实切面积由 ppDrawZones 发布 window.__ppZoneActuals（签名去重回调 calcPlan，无死循环）。
   版本参数：inline-09 / inline-11 / plot-editor → ?v=653-zone-calibers，角标 界面 v653。 */
/* v653b-caliber-btn: 「管径口径」按钮皮肤归位面板共享档（v653 同日用户反馈）。
   用户：「按钮的样式要服从于整个面板的样式。」
   原来 HTML 用的是工具栏的 .pp-btn-ghost（26px 工具轨皮），混在参数输入行里突兀。
   改为 .pp-recipe-btn（面板共享按钮档：20px / 白底 / 1px var(--ry-s-200) / 11px 600 /
   hover 只变底色 —— 与「保存/调用」「更新水泵扬程」同款）；ry-panel.css 补两条
   id 规则：margin-left:auto 贴右（与输入行同列）、.active 实心深绿白字（全站开关态口径）。
   版本参数：ry-panel.css → ?v=653b-caliber-btn（其余无改动），角标 界面 v653b。 */
/* ============================================================================
   [v654-trunk-vel 2026-10-21] 大总管流速体检
   - 用户拍板：v653 二级实切口径上线后，跨块大总管仍是「手选档位无流速校验」的缺口
     （讲解管径逻辑时用户截图里 Ø110 大总管流速已超标，无任何提示）。
   - inline-29 grComputeHydraulics：手画模式按满载流量算实际流速（内径走 grId，同一 SDR
     口径），超出经济区间(ECON_VMIN~ECON_VMAX=0.8~2.0 m/s)给建议档；自动模式本就
     selectPipe 选径，只展示不告警。W.hyd 新增 trunkVel/trunkVelState/trunkVelSugOd。
   - 总管卡新增「流速」行（gr-row 共享皮肤档）：经济区间内绿(.gr-vel-ok)、超出琥珀
     (.gr-vel-warn) +「一键建议档」按钮（gr-btn，点了走 grRenderTrunk 全链刷新）。
   - #grHyd 汇总行新增「大总管流速(值) 正常/偏高/偏低」。
   - 单源纪律：建议档 = selectPipe(totalFlow, tv, MAIN_PIPE_MIN_OD, Infinity)，
     不写第二份档位算法（v193 铁律）。
   - ★ 顺带修掉一个 v619 起潜伏的老 bug（v654 探针炸出来的）：
     runye-undo 在 change 捕获阶段同步 runyeSaveProject → grExportState → grSync，
     grSync 用滞后的 ge.trunkDn 反写 W.trunk.dn + sel.value ⇒ **多地块页大总管管径
     下拉从来改不动**（选什么都弹回旧值）。修法：grSync 删掉 dn 反写（导出/快照
     是只读路径），恢复落值改由 grRestoreState 显式完成。探针 ⑤⑥ 即回归证据。
   - 验证：_p1/_probe_trunk_vel_v654.cjs 8/8 PASS（合成双块成组态：Ø110 超标→一键
     建议→Ø355 恢复正常；Ø500 偏低→建议 Ø355；Ø125 回归）+ 全套 check.cjs。
   - 版本：inline-29.js / style-01.css → ?v=654-trunk-vel；角标 界面 v654。
   ========================================================================== */
/* ============================================================================
   [v655-trunk-manual 2026-10-21] 大总管改纯手绘口径 + 可选参考线（用户确认示意图后拍板）
   - 用户需求：每个地块单独生成主管/支管（现状已如此），但大总管不自动生成，
     由用户按实际情况手绘 —— v196 同一诉求，v244 加回的自动链这次彻底撤掉。
   - 画布：无手画时总管位留白；「参考线」按钮（#grTrunkGhost，默认关）临时显示
     系统建议走向幽灵虚线（2px dashed，仅视觉，不参与水力不出料）。
   - 水力：trunkMode 三态改「手画/未手绘」；未手绘时 sysLoss=maxBlkLoss（不含总管）、
     总管损失「未计」、流速「待手绘」，汇总下加琥珀提示（建议总管 ≥ ØtrunkAutoDn +
     选泵扬程偏小警告 + 手绘恢复说明）。
   - 材料：未手绘不出总管行（「不出料，画好后自动计入」），合计不含总管。
   - 保留 v654 流速体检（手绘后生效）；trunkAuto 几何继续计算，仅供参考线/建议档。
   - 验证：_p1/_probe_trunk_manual_v655.cjs + _probe_trunk_vel_v654.cjs（手绘回归）
     + 全套 check.cjs。
   - 版本：inline-29.js → ?v=655-trunk-manual；角标 界面 v655。
   ========================================================================== */
/* ============================================================================
   [v656-gen-jump 2026-10-21] 「生成施工图」成组态智能分流（用户确认流程后实施）
   - 用户流程：多地块成组 → 二级逐块生成管路并检查 → 点「生成施工图」应直达
     「多地块规划页」（整组总览 + 手绘总管）；单地块才跳「三级③ 管线编辑页」。
   - plot-editor #ppGenerate 处理器最前加分流：ge.active && subPlots>=2 时，
     逐块编辑态走 grBackFromPlotEdit（与「◀ 返回成组管路」同一正规出口：存档
     当前块 → 清标记 → 切页 → grSync），整组态走 grShowGroupPage，然后 return ——
     不跑单地块口径的 tlAutoGenerate / tlShowWorkspace。
   - 单地块路径零改动（v104 行为保持）。
   - 验证：_p1/_probe_gen_jump_v656.cjs（成组分流 + 单地块回归两段）+ 全套 check.cjs。
   - 版本：plot-editor.js → ?v=656-gen-jump；角标 界面 v656。
   ========================================================================== */
/* ============================================================================
   [v657-slot-carry 2026-10-21] 生成施工图跳转时「二级成果按块分发」进组页
   - 用户实测 v656：能跳到多地块规划页了，但各块主管/支管还是 0.0m——因为块级
     管路的真身在 slots，用户在二级工作区（可能整组外框口径）生成的管不会自动分发。
   - #ppGenerate 成组分支里、跳转前：slots 全空而 ppState 有管时，把主管/支管按
     「管段中点落在哪块环」分发进各块 slot（都不在→归质心最近块），ppSlotRebuildIds
     重建 id；逐块态再把当前块实时快照同步成分发结果（防 grSync 的 groupLiveSlot
     用未分发内容覆盖当前块）。
   - 分区线仍由组页按块口径显示（方案一，用户拍板「按块分发」）；视觉上整组一次还原。
   - 验证：_p1/_probe_slot_carry_v657.cjs（逐块⚡→生成施工图→分发+跳转+材料非零）
     + v656 回归 + 全套 check.cjs。
   - 版本：plot-editor.js → ?v=657-slot-carry；角标 界面 v657。
   ========================================================================== */
/* v691: 分区角度同步外圈尺寸线与内部尺寸标注；旋转不改变地块坐标。
   v706: 联合灌溉分组手动合并整链取消（面板/右键合并/快照）；分区只按 预设N区+面积亩组合。
         轮灌演示水流动画修复：分区格子 rect→polygon 后演示链选择器失效，改 [data-zi]。
   v821: 页面唯一化：删除 runye-map-measure.html（在线地图）与 runye-hydraulics.html（水力校核）
         两个「与主程序同款、各写一份」的独立页，界面唯一落在 index.html 对应 section；
         两文件已移出 CORE 预缓存。runye-ai-plan / runye-nav / runye-mobile /
         runye-hydraulics-page 内的旧链接全部改指 index.html 锚点。 */
/* v822 恒自动分区（P0）：陈年 localStorage['runye_zone_auto']='0' 曾把地块卡成整块 1 区
   （v795 删顶部开关后无法改回）。修复：ppZoneAutoOn() 恒 true —— 全链路唯一布局决策点，
   与历史状态值彻底解耦；ppInitZoneAuto 初始归一 true 并清除陈年残留；界面无「整块一区」控件。
   分区始终按左栏「分区划定 亩/区」自动切分。回归：_probe_pp_always_partition 8/8。 */
/* v823 回传保存失败不再中断（P0）：runyeSaveProject(true) 在 silent 模式下有规范绘图模型
   校验失败分支只 return false、不设存储标记 ⇒ 下游误判「非存储满」而硬 alert 中断回传，
   新地块白回传（用户实测弹「当前地块快照未确认写入」）。修复：旧地块保存失败统一标记
   beforeSwitchSaveFailed + saveReason，回传一律降级为明确 toast + 继续装载新地块；接口未加载
   等真错误仍中断。回归：_probe_transfer_save_alert 修复前 RED 精确复现、修复后 GREEN。 */
/* v826 顶部工具栏「一条白条 + 一堆透明按钮」（用户红框截图：「有若隐若现的浅绿色」）：
   实测根因：分区组 #ppToolbar 自己带一层 linear-gradient(#f8fbf9→#f2f7f4) + border-left，
   而管路组 #tlWsToolbar 没有 ⇒ 同一条工具栏左半截发绿、右半截纯白，分界线正好在两组接缝。
   那层是 v597「把二级工具轨皮肤对齐三级 .tl-ws-btn」加的，早被 v815 的 SVG 图标段覆盖成透明，
   只剩底色还在发光（_probe_bar_bg.mjs 用 CDP 取计算样式取证）。
   删：v597 那一整段（组容器渐变+边框、按钮 #f8fbf9 底 + #c5d6cc 边框 + hover 边框）。
   加护栏：组容器 border:0!important / box-shadow:none!important / background:transparent。
   最终模型只有三层，各一个出处 —— 条带（白底+1px 下边框，唯一绘制面）/ 组容器（透明排版盒）/
   按钮（透明 32×32；hover #eef2f6、激活 #e6f2ec，均在 v815 段）。
   回归：tests/toolbar_single_layer.test.cjs 第 10 项 + _probe_bar_bg.mjs（条带像素全 255,255,255）。
 */
/* v825 右缘两个竖排抽屉标签统一 12px（用户截图：红箭头=图层控制，蓝箭头=多地块编辑/左栏一级标题）：
   两标签实测都是 13px（不是样式里写的 12px），被 runye-typography 的
   `p,li,input,select,button{font-size:13px!important}` 顶上去的（标签都是 <button>），
   而左栏「二级 · 地块与灌溉参数」是 <summary>，落在 12px 档 —— 于是右侧比左栏显眼。
   修：在 #ryDrawingHost #ppPlotDrawerTab/#tlWsLayerDrawerTab 那条里补 font-size:12px!important
   （2 个 id 的特异性压过元素选择器）。副作用：两标签高度第一次真的都是 96px，
   下方 top:202px 的 8px 间距才对得上（此前多地块那个是 102px）。 */
/* v824 绘图工具栏去重 + 输出收口（用户四张截图指令）：
   ①「这个阀门取消，跟前面的重复了」②「遮蔽管道也取消，跟前面的也重复了」
   ③「下载跟打印放在工具栏最后」     ④「这个复位按钮取消吧」
   做法：删管路组 tlWsFitValve / tlWsMaskBtn / tlWsMoveResetBtn（本页 RyTlWs 未初始化，三支皆死键；
   分区组 data-mode=valve / maskPipe 是活的，转为常驻）；ppDownload/ppPrint 移到 #tlDxfExport 之后。
   根因顺带修：style-01.css 给工具栏图标写了 `display:flex !important`，把**所有**行内 display:none
   全压掉 —— v96 明确隐藏的「主管/支管/横竖锁定/水源」复活（用户看到的"两个阀门/两个遮蔽"就是它），
   按选中态显隐的「改长/删除/改直径/退出多选/恢复位置」也一并常显。拆掉 !important 后行内样式恢复优先。
   ⑤「锁定面积那个按钮目前还不能正常显示」→ 真根因不是看不见，是**点一下就永久空白**：
    ppUpdateLockAreaBtn() 写 `btn.textContent='已锁定面积'`，textContent 整体替换子节点，
    把 ry-icons.js 的 decorate() 刚插进去的 <svg class="ry-ico"> 一起清掉，而 decorate() 只跑一次。
    实测（_probe_lock_click.mjs）：点一下 hasSvg true→false，再点也不回来；按钮 font-size:0 又藏字 ⇒ 空方块。
    修：ry-icons.js 新增 setIcon / setLabel（只换图标、只换文字，保住 SVG）；锁定面积改 lock⇄unlock +
    active + aria-pressed + title；同源写法一并改（ppAutoPipe / ppZoneAutoBtn / inline-24 的 delBtn/multiBtn/maskBtn）。
    ⑥「工具栏是不是有多层样式，把覆盖掉的、没用的删了」→ 用 CDP 把 #ppLockArea 命中的 18 条规则原样导出，
    删掉 5 层从未生效的重复：竖排时代 #ppToolbar 容器+width:100%/28px 按钮+竖分隔线、v782 的 28×28 一套、
    两份 ::before 字形图标通道、两份 32×32、v597 实心绿 active、重复的 #ppQuickBar[hidden]。
    现在「条带盒模型 / 按钮尺寸 / 图标通道 / 激活态配色」各只有一个出处，回归
    tests/toolbar_single_layer.test.cjs（8 项）+ _probe_toolbar_map.mjs（几何前后逐按钮比对）。
   回归：tests/toolbar_dedupe.test.cjs（6 项）+ _probe_toolbar_map.mjs（导出工具栏实际顺序）。 */
/* v827 划线模式下节点也能拖动（用户：「平时是可以拖动的，划线之后就不能拖动了，让它划线也可以拖动」）：
   真因：pointerdown 里划线模式分支（lineMode）排在节点拖动分支**之前**，命中节点就
   `lineDrag=...; return` 把事件整个截走，nodeDrag 永远起不来 —— 不是几何问题，
   与管道是否水平/垂直无关（locate() 是通用点到折线投影，9 个角度闭环误差 0）。
   修：手势按**落点**分流，不新增按钮、不改划线手感 ——
     · 松手落在**另一个节点**上 = 连线（与旧行为逐字一致，节点留在原处，startAtM 记着但不用）；
     · 松手落在**空白处**且拖动过 3px = 把起点节点沿管移到这里（moveNode(locate(松手点))）。
   起点节点在拖动中**不跟随**：跟了就会贴在指针下，永远吸附到自己、连不成线。
   拖动中给「N-01 · 桩号 xx m」提示表示松手落点，避免"看起来还是拖不动"。
   顺带补 3px 启动阈值（原来 pointermove 首行无条件 moved=true，轻点也算拖动），
   并把 lineDrag.sx/sy 固定为按下点（原来每帧更新，阈值会永远不触发）。
   回归：_probe_line_mode_drag.mjs 两个用例（A 拖空白→atM 10.8→29.12 moveNode=1；
   B 拖到节点→links 0→1 且 atM 不变），普通模式复测 moveNode=9 无影响。 */
/* [v994-area-lock-merge-guard] 面积锁定：合并豁免改为「拖到边线才放行」，
   修掉最外侧内线 / 2 分区轴锁定失效；按钮同步 aria-label 与 title。 */
/* [v995-angle-90-clamp] 分区角度输入钳制 ±90°，超限提示改用「↻+90°」按钮；
   带向口径经用户拍板维持分区级长边（v886），不需要改 tapeAxisOf。 */
/* [v1001-lib-font] 灌溉参数库文字统一 11px 基准：列表项/存当前按钮被 typography 全局
   13px!important 压大，加 !important 压回（v609/v538 同款处理）。 */
/* [v1012-lock-icon-bigger] 「锁定面积」按钮不明显：lock/unlock 图标原图形只占 24 网格
   下半（锁体 15×9.6），是工具栏 30+ 图标里的异类小个子。按 Feather 比例放大
   （锁体 17×10.5、钩半径 4.5）回归与 grid/undo 一致占比；功能链路 v824 起已正常
   （setIcon/setLabel 四件套，点击探针 lock⇄unlock+active 全过）。 */
/* [v1013-param-float-wheel] 「灌溉参数面板数值不能调整」：v1012c 把 #ppParamFloat 搬进
   canvasStack 直属后，面板内滚轮被 canvasStack 的 wheel 捕获拦截器
   stopPropagation+preventDefault 截胡（探针 wheel reached:false 实测）——
   number 框滚轮调值失效，事件还被转发给画布 ⇒ 在参数框上滚轮=画布缩放。
   拦截器豁免表补 #ppParamFloat（与 #ppPlotPanel/#ppQuickBar 同款）。
   注：v1012 序号与并行会话（inline-18 v1012/v1012c）撞车，本次起跳 v1013。 */
/* [v1014-combined-src-brief] 「联合流量」依据行再简化（用户截图指令）：
   「依据：分区 M3（1区、2区）*实际面积= 16.9 亩（设计 0.0 亩，+x%）」
   →「依据：分区M3（16.9亩）」——只留组号与实切亩数，区清单与 v890 双口径全删。
   仅改 inline-09.js 文案（tlPlanCombinedSrc），无逻辑改动。 */
/* [v1015-front-auto-purge] 总管自动生成链路整体清除（用户拍板：总管一律在线地图手绘，
   「② 分区与布管」页不再有任何自动总管/三通/复位逻辑）：
   inline-09.js 删 ~470 行死代码 —— tlFrontMK 三通断点集、tlBuildFrontNodes / tlFrontPolyCuts /
   tlFrontPolyAt / tlFrontPolyLine / tlTruncateMainByNode、tlFrontNodeDrops_v1 存取、
   window.tlFrontNodeReset、frontPipe 渲染/接入段/三通符号绘制、__runyeImportedTrunk 迁移脚手架、
   if(sourcePos) 水源标签死块；快照 frontPipe/sourcePos 恒 null、frontNodes 字段删除（零消费方）。
   inline-18.js / ry-icons.js 删 tlFrontNodeResetBtn 图标映射；eslint.globals.json 删 4 个导出声明。
   测试三处同步（auto_trunk_removed 强契约 / cloud_design_binding 切片终点 / toolbar_dedupe 反转）。
   保留：tlMapTrunkLen / 段总管驳接 / suppressFront / trunk-snap·size·panel / map-flow-demo
   手绘总管全链路；tlSourceLinkLen；inline-12.js drops 备份（hash 口径连锁，故意不动）。 */
/* [v1016-param-float-avoid] 图面文字第一优先级（用户拍板）：做图区左上角的标题
   tlTitleGroup / 信息行 tlHeaderGroup 与右上「灌溉参数」面板 #ppParamFloat 重叠时，
   面板自动下移让位（top=文字底部+8px），不重叠时自动复位 top:8px；
   用户拖动过的位置（inline top 无 data-pp-avoid 标记）不强制移动。
   实现：inline-18.js ppParamFloatAvoid() + 挂载/重生成（inline-09 渲染末尾）/resize 三时机。 */
/* [v1017-seg-trunk-restore] 恢复 v900 误删的段总管生成链（TASK_pump_head_mismatch_20261108
   §5.0 P0，用户拍板「直接改吧」）：v900(fb12ca2) 修水源 tooltip 时顺带删除了段总管生成
   IIFE（tlSegTrunkLoc/RySegTrunk.build）、图面渲染（干线+驳接点）、快照 segTrunk 与
   trunkSource=auto/missing、地图反投 segTrunk 段、index.html 的 tl-seg-trunk.js 引入，
   致 segWorstPath 恒 EMPTY ⇒ RyPipePathLoss/hydraulicPath 整链死亡（扬程「对不上」根源）。
   按原样恢复五处，适配两点：src 传 null（tlSrcDesign 已随 v1015 清除）、
   tlIdealMains 兜底随变量退役；测试契约同步（seg_trunk_to_map 反转、版本闸保持恰 14 处主串，
   tl-seg-trunk.js 用历史串 v887-tape-zone-vgate 不进主串口径）。
   同批 P1 两项（§5.2/§5.3，用户拍板「按图改」）：① 管损卡改径生效时明示「生效管径」三档
   + 「↺ 退回设计档」一键清残留（清 manualCals + tlPipeOdOverride，AE 数据本体保留）；
   ② 流速橙列尾部追加生效管径标注「(Ø110)」（tlRealSet 第 5 参，扬程/功率行不传）；
   ③ 橙列口径矩阵注释钉进 tlUpdatePlanBar（页面零变化）。ry-panel.css caret 黑框修复
   同批（query 抬 v1017-caret-flat）。
   [v1017b 用户拍板] 段总管**图面渲染撤除**（黑线/驳接点/missing 提示 if(false) 封存，
   一行恢复口径见 inline-09 生成块注释）；数据快照/反投/演示保留（扬程链不回退）；
   工作区图例 tlWsOvLegend 与 SVG 图例 tlLegendGroup 撤「总管」项（tlLegendGroup lx 右移补位）。
   [v1017c 用户口径] 手绘总管闭环门槛：tlMapTrunkLen().ok 判定，未闭环时扬程/轴功率/电机
   三主格与全部改径橙列显示 —，#tlPlanLoopHint 常驻提示「请在在线地图绘制总管形成闭环，
   再计算扬程」；数据层 computeThreeLevel 不拦（快照/材料链完整，消费方已有 — 容错）。
   [v1018-len-ghost-repaint 用户截图「支管文字底部还有一层东西」] 左下固定文字层旧帧残影：
   探针三连（_probe_lenblock/_lenblock2/_lenblock3 全文档扫描）证实 DOM 只有一份
   #tlWsOvLengths、简图 tlParamsGroup 等组剥离完好——残影=面板宽度/统计表开关改变画布
   左缘后，文字层水平移位（实测错位 ≈27px、垂直同排，「主管/支管」字头从面板边缘露出）
   而合成层未清旧位置像素。修复：tlAlignWsOverlays 写入后检测 left/bottom 变化，变化时
   覆盖层容器 display 同帧摘挂强制重画旧区域（同步执行无闪烁，位置没变零开销）。
   inline-24.js query 抬 v1018-len-ghost-repaint；VERSION 随下一批主改动同抬。
   [v1019 用户拍板「用轮灌演示的数据算扬程、标最远水路」] 最远水路数据源整体更换：
   ① map-flow-demo buildFlowRoutes 参数化（allZones 全量寻路）+ 无手绘总管时段总管反投线
   （segLL）也可作干线参与寻路（原 early-return 拒绝）+ 导出 routesAll（全分区逐区寻路，
   missing 覆盖率守卫）；② inline-09 新增 tlRoutesWorstPath：front=干线段真实长、
   main=沿主管链真实长（链式主管过境段计入，旧模型只算本区那条——下游区被系统性低估）、
   branch 沿用 v601 满跨口径；wp.zones 同构喂 RyPipePathLoss（管损链不回退）；
   标注几何按「切片经纬点→投影回原始折线（段号,比例)→图面米坐标同点」逐顶点重建
   （collect toLLLine 与图面折线一一对应），手绘总管部分沿 v879 口径计入长度不画；
   ③ segWorstPath 降级为兜底引擎并加两道守卫：接点必须落在本区主管上（≤1m）、
   有主管拿不到接点（skipped>0）⇒ 整体 EMPTY——两排布局合并共线塌缩
   （joinPts 只剩 2 个、8 区静默跳过、run 假距离，实测 392×300 十区产「最远 2 区 · 233.1 m」）
   从此诚实拒绝；④ tlWorstPathMarkSVG 空段守卫（frontPts 可为空）。主串同抬 14 处。
   [v1020-caliber-cleanup 用户「这五件事能处理吗，都处理掉吧」] 任务书 §5.4 五条口径待办全清：
   ① routes 引擎长度统一图面米——主管/段总管切片经「反投→原始折线（段号,比例）→图面米坐标」
   重建后求长（linePairOf 缓存反投），手绘总管切片保持地图口径；反投基建不可用诚实回退 llLen；
   ② collect 线体走 AE 有效几何（effPts(pid, dd) 改长/平移后投影）——顺带修正 v1019 在
   tlRoutesWorstPath/branchLens 误传折线当 data 的静默失效；③ 链式主管过境段组合流量：
   map-flow-demo 路由切片补 (a,b) 弧长身份，tlRoutesWorstPath 产出 zones[].mainSegs
   {key,len,downZi}，computeThreeLevel 把 downZi 换算逐段 flow，pipe-path-loss calculate
   支持 mainSegs 逐段 hazen（过境段按下游覆盖分区流量和，无 mainSegs 逐位兼容旧口径）；
   ④ tlFrontLenUse segLen 加塌缩守卫（tlSegTrunkUsable：joinPts 覆盖每根主管且落线上 ≤1m），
   两引擎都 EMPTY 时段总管全长不再从扬程兜底后门溜回；方案乙（梳形模型升级）由 routes
   引擎取代，正式关闭；⑤ 引擎不可用但管线图已生成时，管损卡/扬程拆解卡明示
   「自动水路不可用，请在在线地图绘制总管后重算」（tlDiagramHasPipes 区分没画图/画了图算不出）。
   测试：worst_path_seg ⑨⑩⑪ + pipe_path_loss mainSegs 用例；主串同抬 14 处。
   [v1021-ghost-content-repaint 用户截图「主管/支管文字底下还有东西」] v1018 残影修复
   的第二类触发补齐：内容变化（数值刷新/布管方向提示行增删/maxWidth 变化）同样会让
   旧帧文字从新内容底下露出，而位置没动、v1018 检测不触发。改用共享旗标——
   三块覆盖层位置/内容/宽度任一变化 ⇒ #tlWsOverlays 同帧摘挂强制重画，全没变零开销。
   inline-24 query 抬 v1021-ghost-content-repaint；VERSION 随下一批主改动同抬。
   [v1022-group-card-estimate 用户截图「G7 跟 G10 的轮灌演示面板格式不一样」，续报
   「G10 之后分区全部如此，统一排查整改」] 地图端组水力卡两种版式分裂的系统性根因与整改：
   ① tlMapGroupHydraulicsOf 在组内**任一**分区不在设计侧路径表（inversePath 缺该区 /
   flow=0——routes 引擎对该区寻路失败、设计侧网格裁剪面积 0、图面主管数与分区数不一致）
   时旧逻辑 return null ⇒ 该组卡片退化成「项目统一总管」提示版。现改为：全部/部分缺失
   都整组退估算链 tlEstimateGroupHead 兜底（结构与路径模式同构，卡片照常渲染表格版式，
   扬程标「（估算）」，面积用地图端 partitions；missing 原样传递，卡片保留「缺少 X 区」
   提示行）；② 估算链内缺区不再阻止总管选档（qGroup 只累加 members，缺区由提示行表达，
   表格不再连锁消失）。组卡自此只有一种版式，数据口径差异用「（估算）」「* 试算长」
   明示。巡检：tlGroupLossOf 为死分支（HydraulicsOf 同文件恒在）不改；渲染端 loss 分支
   内版式已统一。主串同抬 14 处。
   [v1023-transit-flow-regroup 用户「深挖一下轮灌演示水力计算」] 审查发现 v1020 引入的
   过境段组合流量口径错位：mainSegs 在 computeThreeLevel 预换算 {len,flow} 用的是
   **全项目拓扑覆盖**（downZi 全集流量和），隐含「覆盖区全部同开」——设计自动分组连续时
   恰好成立，但地图演示单区/跨组联合复算时过境区属于别组、本轮并不开阀，过境段损失
   被系统性算大。修复：换算责任收进 RyPipePathLoss.calculate——mainSegs 透传
   {key,len,downZi}，段流量按「本轮实际同开的组内分区」（downZi ∩ 本组 active）重算，
   设计页/地图组/手动组全部自动正确；旧 {len,flow} 格式兼容；主管流速改按本组重算后的
   过境段流量峰值（与损失同源）。Node 用例锁定（跨组过境区不计入 + 单区演示组口径）；
   主串同抬 14 处。
   [v1023b（并入本版本）hydraulicsOf 数据源升级] 续挖发现组卡水力复算数据源口径坑：
   tlMapGroupHydraulicsOf 原从 inversePath.zones 取数——该表经 flow>0 过滤且流量为设计侧
   口径，cells=0 的尾部区整区消失（正是 G10+ 退化根因层）。升级为三级优先：
   ① r.wp.zones（全分区几何，v1019 定版）+ 地图 partitions 面积现算 flow，mainSegs
   透传 downZi 参与过境段重算；② inversePath.zones 老路兜底；③ 估算链。
   calibers 引用加 null 守卫（新数据源不经 inversePath）；v981③ 字符串锁定测试同步
   守卫写法（语义不变：手动改径仍由 calibers 覆盖）。
   [v1024-branch-fallback-calczones] 续挖发现 v1023b 遗留一处回退缺口：calcZones 的
   branch 字段 `z.branch>0?z.branch:0`——wp.branch=0（该区没画支管）时地图组卡支管
   损失=0、长度显示 0.0 m，而设计侧 pathZones 与估算链同场景回退试算长
   r.branchLenUsed，老路 inversePath 构造自设计侧已内置回退 ⇒ 同区三处数字分叉。
   修复：calcZones branch 回退改为与 r.branchLenUsed 同源。主串同抬 14 处。
   [v1025-edge-identity-canonical] 第四轮深挖挖到地基：routesAll 图构建在相邻切口组之间
   按 id 笛卡尔积建边——同一弧长位置 ±0.05 内出现两个以上切口（三条主管 T 接、阀切口与
   接点重合）时，不同分区 Dijkstra 可能走同一物理切片的不同 (a,b) 边对象；tlRoutesWorstPath
   的 edgeZones 以 (key,a,b) 为切片身份 ⇒ 同段被拆成多份、downZi 各拿一部分，过境段流量
   被低估（v1023 重算链的输入在源头分裂）。修复：相邻切组间只连「组代表 id」一条边，
   组内 0 权边已保证连通、不改变最短路权重与路径几何；v1025 锁定用例钉死禁止回退。
   [v1026-area-caliber-unify 用户拍板两项落地] ① 面积口径统一「第一个改」：RyMapFlowDemo
   新增只读导出 zoneAreasOf（ctx.getZoneAreas 安全封装，地图未开返回 null）；inline-09
   computeThreeLevel 建 mapZoneAreas + tlZoneAreaAt——逐组损失 pathZones、r.zoneAreas、
   最不利手动组判定 tlCells 三处 partitions 优先、离线回退 cells（回退路径逐位不变）；
   选档基准 flowAreaM2 维持现状不动。设计页 groupLoss 与地图组卡自此同一把尺子。
   ② 扬程王混比按「方案C」：headKing 记录王组 estimated 标记，校核行对估算王明示
   「（估算口径）」，只标注不数值修正。锁定用例双份（inline-09 侧 + demo 侧）。
   [v1027-segtrunk-map-hidden 用户拍板B] 用户发现地图演示有一条横贯全场的白线
   （删手绘总管重画后仍在）——定位为 dd.segTrunk（设计页 RySegTrunk.build 自动生成的
   段总管，v859→v869→v1017/v1017b 沿革）的反投底图。设计页 v1017b 已「图面不画」，
   地图反投此前仍开（v878 决定）⇒ 口径缝隙。本版对齐：演示底图不再常态绘制 segLL，
   仅当无手绘总管（segLL 兼任干线参与寻路，v1019 口径）时保留；寻路/校验/路由切片
   照旧用 d.segLL（数据链零改动，纯视觉）。段总管存在性登记 AGENT_HANDOFF.md 待办⑥。
   [v1028-zoom-pct-bottom-right 用户「这个比例放到右下角吧……文字叠加实际上就是文字跟缩放比例叠加到一起了」]
   根因翻案：用户此前多次反馈的「主管/支管文字底下还有东西」不是 v1018/v1021 判定的
   浏览器旧帧残影，而是 plot-editor.js ppRender 在画布**左下角**（x=8）画的「缩放 xx%」
   与固定覆盖层 #tlWsOvLengths 的「主管/支管/布管方向」文字叠在一起。按用户最新口径把
   两处（空态+正常）缩放文字改画右下角（textAlign='right'，x=ppCanvas.width-8），画完
   复位 textAlign='start' 防污染下一帧。v896 因 .ry-pwa-install 浮条改左下的决定被本轮覆盖；
   v1018/v1021 的强制重画逻辑无害保留。测试锁②（workspace_view_guard）同步反转。
   主串同抬 14 处 + 本 VERSION。
   [v1029-irricad-compare-removed 用户「让系统简洁高效」分批清理第 1 步] 整套删除 06
   「管道/水泵数据 vs IRRICAD 对比」：index.html 的 #irrCompareSection（121 行 DOM）+
   两个外链（mod/style-04.css / mod/inline-06.js，文件一并删除）+ 本 CORE 两条登记。
   外围消费方同步清干净：inline-32.js 文件菜单「IRRICAD 数据」项与 ryFileOpenIrricad
   动作体、inline-11.js calcPlan 尾部 refreshRunyeCompare 调用、style-01.css 六处选择器、
   两个等价性脚本的 compare 字段与场景 16、equivalence-compare.cjs 字段清单、
   verify_design_input.js 入口断言。恢复方式：从 git 历史 v1028 之前取回上述文件。
   主串同抬 14 处 + 本 VERSION。
   [v1030-ws-stats-removed 用户「让系统简洁高效」分批清理第 2 步] 工具轨「管段管径与损失」
   统计表整套删除（v105 起由总开关隐藏，从未上屏）：index.html 的 aside DOM + inline-27.js 的
   隐藏开关/渲染函数/分区定位与滚动函数/表内改管径绑定/折叠键/表体 IIFE + tl-workspace.css
   专用样式 + runye-mobile.css 选择器 + 5 处跨模块调用（inline-09 三处、inline-18、
   inline-24）+ verify_ry_tool.js 七条正向契约（改为两条 mustNot 防复活）+ eslint globals 三项。
   ★ 保留：#tlWsSegStatsGrip 工具轨宽度拖拽（重命名 IIFE 为 bindWsToolbarGrip，pane 改由
   grip.closest 取得）、WS_STATS_WKEY 宽度存档键、wsSegRows()（经济面板数据源）。
   恢复方式：从 git 历史 v1029 之前的提交取回上述文件与本块。
   主串同抬 14 处 + 本 VERSION。
   [v1031-nav-version 用户「在导航栏设置的右侧把版本号放上去呗，这样我就能知道发布到网络的是什么版本的」]
   顶栏「⚙️ 设置」右侧新增版本徽标 #ryNavVersion（index.html 静态 span + 紧随其后的内联脚本）：
   order:1000 紧随设置（设置 order:999 + margin-left:auto），mount() 只清 [data-ry-navitem] 故静态项
   不受权益重渲染影响；样式内联，避免改 runye-nav.css 却漏抬它独立的 ?v=。
   ★ 版本号不写死：脚本从主样式表 ?v= 读取（显示短号 v1031，完整串放 title 与
   data-ry-version-full），与 14 处主串 / 本 VERSION 同源、同抬，tests/version_sync.test.cjs
   增一条契约锁「徽标存在 + 由 JS 填充 + 不写死」。
   [v1035-shared-node-sync] 施工图生成自动刷新在线地图；两个页面共用施工节点写入与展示，升级离线缓存。
   [v1039-flow-display-decoupling] 分区面仅作动画显示；缺失时不阻断已发布管网的水路计算。
   [v1042-source-independent-irrigation-route] 页面恢复重绘时按已发布管网几何核对动画版本。
   [v1043-coupler-node-lifecycle] 接驳节点随地块设计快照恢复；分区重建或管网重生成时清除旧节点。
   [v1076-centerline-topology] 寻路快照只用实体中心线，显示偏移独立保存；节点屏幕捕捉命中显示位并写回实体位；旧显示世界快照要求重新生成。
   [v1077-topology-display-decoupled] 动画/断线提示描边映射到同代显示副本；连通与寻路仍使用物理中心线。
   [v1078-snap-priority-demote] 手绘总管捕捉节点偏移深挖收口：机制一（命中位/实体位混用）v1076 双坐标已修，本版加锁防回退（publishedCouplers items 保持 lat=实体、displayLat=显示，trunk-snap 7b 以实体位作 snapPoint——试过把 items.lat 改显示位会让总管点存偏 10~20m、1.5m 接驳门禁必挂）；机制二修复——新画总管（draw 态）时旧干线拐点/线体优先级整体 +6（拐点 3→9、线体 9→15），让位施工节点（4），重画不再继承旧坐标；编辑态（edit）不降级，v914 口径保留。
   [v1079-zone-line-align] 用户拍板方案A「主管/支管物理层对齐：竖向/横向一条管道要在一根线上」：逐分区形心被斜边裁剪逐区拉偏 1~2m ⇒ 同列主管/同行支管物理就不共线，显示偏移逐线独立收紧再放大。二级 ppBuildAutoPipes 与三级兜底自布管同口径改——预扫全部分区取有效布管中心，按列（竖管）/行（横管）取统一中心线（中位数抗形心漂移），全列/全行共用；本分区统一线裁剪后过短（<50% 净长）才回退本分区形心线。阀门仍锚分区中心；主管=支管克隆口径不变；竖线横向平移、横线纵向平移不改水力长度；节点按 pid+桩号重投影自动落新线。
   [v1080-map-fresh-clear] 用户拍板「每次刷新都清空在线地图的地块跟管路内容，不然新旧内容叠加很乱，手绘总管拾取不到节点、水路不能闭环」＋「加个清空按钮」：①加载即清空——clearPublishedOverlays({silent:true}) 在地图初始化末尾清掉上次的管网发布快照（逐地块 scoped + legacy 网络键写 null）与各地块手绘总管（plot.trunk=null，走地块库 replace 事务与 commitTrunks 同口径；成组地块不动），并清本页总管层/草稿/施工节点标记/水库/动画状态后触发 RunyeMapEnhance 重渲染；②工具栏新增「清空管网」按钮（confirm 后同款清空）。地块边界、分区划分、三级设计数据不动——内容只能由「生成施工图」重新发布回来。
   [v1081-map-physical-render] 用户实测「你怎么就捕捉不上主管上的节点」像素级定案：总管折点与节点标记恒偏 26~28px、纯 +x，正是显示偏移 gap/2。病根=地图线体与节点标记画在显示副本（displayLatLng/displayLat），而总管捕获落点/已存总管/发布节点 ll/动画寻路全是实体坐标——点节点时白圈吸在标记上、松手后折点跳到 10m 外实体位；未吸中的点存显示位又让 trunk-entry(5m)/node-attach(1.5m) 接不上。修复=地图统一实体世界：线体画 sLL、标记画 n.lat/n.lng、trunk-snap 7b 命中与落点同为实体、map-flow-demo 底图/描边/断线/入口全用实体几何。设计页错开显示不受影响（v1079 后主/支管本就同一根线）。
   [v1082-dual-world-projection] 用户第三次同族报障「在线地图又变成一根主管 看不到支管了……改一个又冒一个，实在不行重写」⇒ 承认 v1073↔v1081 是在反复换边，只统一一半：全渲染显示副本则存储/落点偏 gap（26~28px、接驳门禁挂），全渲染实体则主/支管叠成一根。本版定稿「双世界 + 唯一投影片层」——存储/寻路/拓扑=实体中心线（routeGeometry.mains/branches），渲染/命中=显示副本（displayMains/displayBranches），两界只经 online-map 的 RyMapPointProjector{toShown,toEntity,reachM:30m} 换算。落地：①setProjector 先把目标实体投到显示位再换算屏幕点、setUnprojector 先把屏幕点换实体、白圈画显示位；②总管已存线/草稿/橡皮筋/折点手柄/节点标记/蓄水池统一走 shownLatLngOf；③projectToContainer 返回可见位（选线、拐点命中、施工节点吸管不再整体偏 gap）；④拖点 dragend/预览、蓄水池拖动先 toEntityPoint 再回存（这是「拖白点吸不上节点」的同一病根）；⑤trunk-snap 7b 只登记实体坐标，投影只在宿主做一次，禁止二次平移；⑥位移缓存 TTL 2s + refreshSnapTargets/清空管网显式失效（mousemove 每帧，不能每帧 JSON.parse 管网快照）；⑦测距按入参所在世界选口径。渲染层回退 v1081：线体/节点标记/轮灌演示回显示副本，主支管重新分得开。
   [v1083-update-pipes-button] 用户要求「旋转角度那个工具栏加一个『更新管路』按钮：地块旋转角度之后点它，管路按新的分区角度布置；再点顶部『生成施工图』才传给在线地图」⇒ 二级快捷条 #ppQuickBar 在「↻ +90°」后新增 #ppUpdatePipes：撤掉 ppRender 尾部 400ms 防抖定时器 → 清失败冷却 ppAutoRegenFailSig → 同步调 ppAutoGeneratePipes（复用唯一布管实现，含事务/空结果保护/代际签名）→ toast 回报主管/支管/三级/阀门条数 → **不发布**（地图仍只认「生成施工图」，v1054 定稿口径不被绕过）。画布「管线为旧分区布局生成」警示文案同步改成两步指引（先更新管路、再生成施工图）。绑定判空，避免 v804 那种删 DOM 留绑定导致编辑器初始化 TypeError。
   [v1084-valve-ownership-publish] 用户拍板方案A「阀门归属进快照」：二级/三级「闸门与层级」的断链收口。①发布——routeGeometry 新增 fittings[{id,kind,tier:'pipe',pid,pipeKind,mi,atM,lat,lng,displayLat,displayLng}]，源为 RyTlAutoEdits.fitsList（三级页插入的阀门/三通/弯头，本就是「管线+桩号」精确归属），逐件宽容失败不阻断定稿；分区阀门 valves 显式标 tier:'zone'。②演示——collect 读 fittings（老快照缺字段按空数组，行为同 v1083），buildFlowRoutes 按 pipeKind+mi 找线、用 ll 投影定桩号（atM 兜底）切点入图，与已有切口 ≤FIT_DEDUPE_M(0.25m) 去重，避免把一段管劈成 0.1m 碎片让水力切片身份 (key,a,b) 漂移（v1025/v1023 的坑）。③诊断——buildFlowRoutes 里原本四处静默 return（没主管/没支管/没分区阀门/阀门锚点不在主管上）全部改成带原因记录；新增 lastDiag + lastDiagnostics() + diagText()，演示失败提示直接拼出「第N区：缺什么 / 垂距多少米」，把"查不清原因"变成清单。
   [v1084-demo-attach] 只加诊断、不动逻辑（2026-11-14）。背景：用户在 v1053、v1030 上仍报「动画还是不能演示」，而失败提示只给通用建议，看不出一区一件事 ⇒ 只能靠"退一个版本试一次"猜，越猜越乱；已确认 v1030 与 v1053 的 collect() 都直读 window.tlDiagramData，与发布快照格式无关，所以"回滚就报错"这类假阴性不存在——真正缺的是**原因不明**。①mergeDiagForTip(diag,allCovered,total)：按 allCovered 逐区补因（支管切口与端点重合 ⇒ 段长 0 ⇒ 覆盖数不到 2 ⇒ diag 空 ⇒ 提示条只剩建议）；②失败提示【诊断】前置（提示条 max-height:25vh 可滚动，建议在后等于没写）；③新增 whyNot(g,dInj)/whyNotText(g,dInj)：控制台一句话拿到门禁名（collect/validation/routes）、code（no-trunk/no-data/no-node/node-not-connected/partial）、容差、断组、逐区 covered、配件计数与诊断文案；dInj 供单测注入。明确不改：buildFlowRoutes / 管路几何 / 双世界投影 / 发布快照 / 水力，一行都没动（测试锁 3 条防"修诊断顺手改逻辑"）。
   [v1084c-demo-connect] 根因修复：总管「贴/穿过节点」却不接通的判据打架。用户 2026-11-14 截图实测：总管从 N-01 一路拉到 N-03，三个节点都在线上，12 个区全报「支管两端都没进入水路」，提示里一条具体原因都没有（我用同构 3×4=12 区合成数据在 Node 里复现成功）。根因两处判据不一致：①`validateConnection` 的 strictNodeEntry 只认「总管**折点顶点**与节点 ≤1.5m」（line.some(p=>dist)）——质检过关；②`buildFlowRoutes` 的 coupler 多一道同样的顶点前置过滤，但同时要求「节点到主管垂距 ≤0.5m」——两道独立门，任一不过就静默丢弃该节点 ⇒ 0 个 coupler ⇒ 根节点成孤岛 ⇒ 全图不可达。修复=**两处统一为「点到线段的垂距 ≤ NODE_ATTACH_EPS_M(1.5m)」**，与建图 project() 同一套等距投影数学，判据只留一份，「穿过即接通」；v988 的「穿过但无折点不算接通」契约随之反转（该测试已按新契约改写，并保留「3m 外擦过不算」负例防松过头）。②删掉 buildFlowRoutes coupler 的顶点前置过滤（纯冗余且更严）。③诊断补三件观测：`diag.debug`（首区支管长/阀门桩号/阀到主管/切口数）、`diag.couplers/nodeTotal`（总管实际接上几个节点）、`diag.graphNodes/rootDeg/targetsInGraph`（图体检），并在失败提示里加【数据】一行——下次再出事，一行字就能分清「没接上」「接上了但图断」「图通了但数不到」。④第 5 个静默 return（路径回溯回不到根）也改成记账。
   [v1084d-demo-attach] 用户第二次截图带出真数字后坐实两个根因：①「总管接上节点 0/3」——总管存实体坐标、节点标记画在显示副本上（±gap/2≈0.96m），published 节点坐标与实体主管差约 0.96m > 0.5m 容差 ⇒ 建图侧把三个接口全静默丢弃 ⇒ 根节点成孤岛；②「成路 24 条 / 首条路线没有 branch: 边」——v1079 起主管/支管同列定线（实体中心线重合），最短路沿主管直达支管端点、一条 branch: 边都没有，而覆盖判定按「路线里有没有 branch: 边」计数 ⇒ 12 区覆盖恒为 0，实际 24 条路线全建出来了。修复：①新增模块级 LOOSE_ATTACH_M=3.0，严格(0.5/1.5)优先、宽松(3m)兜底并记账 couplersLoose，提示里写明「其中 N 个为宽松吸附」；validateConnection 同时检查「节点是否落在自己那根主管上（宽松 3m）」，两处判据同源；②覆盖改按**目标点数**（每区两个目标，到达几个算几个），routesAll 的 missing 同步改口径；③诊断加 nodeProbe（最近节点离主管/离总管实测距离），提示里直接列出这两个数 —— 下次一眼就知道卡在哪个容差。实测：节点离主管 0/0.6/0.96/2.5m 均 24 条路线 + 12 区全覆盖；5m 时 validation 正报 node-not-connected（不静默）。
   [v1084e-coverage] 收尾：把「覆盖口径」收成一份（演示已恢复正常，本版只消灭最后一处分叉，2026-11-14）。发现 v1084d 的口径修复漏了第三处——`whyNot()` 里仍按「数 branch: 边」计覆盖，于是控制台报「12 区 0/2」而点下去能演示：**排查工具自己会撒谎，比没有工具更糟**（用户会拿错数字去改一张本来没问题的图）。①新增纯函数 `coverageOf(routes,total)`（按目标点数：每区两个目标，到达一个计 1，满 2 闭合；同时返回 counted 供提示里对账「成路 24 条 ⇒ 12×2」）；②`start()` / `routesAll()` / `whyNot()` 三处一律改为调它，`wholeFieldClosed` 直接读 `cov.closed`，禁止就地再数一遍；③`whyNot()` 的 pass 判定与 `start()` 四条件逐一对齐（`wholeFieldClosed && routes.length && !incomplete && activeCount`），新增 `coverage{counted,missingZones,wholeFieldClosed,incompleteInGroup}`，`whyNotText` 明写「覆盖口径=按目标点数」并只列本组未覆盖区（旧版把别组的区也算进来，同样误导）。明确不改：buildFlowRoutes / 管路几何 / 双世界投影 / 发布快照 / 容差数值，一行都没动（v1084e 测试锁 9 条，含「重合布局下 whyNot 与 buildRoutes 必须同结论」）。
   [v1084f-flow-align] 用户实测两件事一起修（2026-11-14）：①「1、2、3 区逻辑对，4 区、7 区不对——4 区要经过 1 区总管到 4 区总管、支管，7 区要经过 1 区、4 区总管到 7 区总管、支管」；②「每个分区总管跟支管的水流动画位置跟主管、支管不重叠，动画要按管线位置来」。查证：①**路径本来就是对的**——用同构 3×4 合成数据实测，4 区 = trunk→main:0(60m)→main:3(30m)→branch，7 区 = trunk→main:0(60)→main:3(60)→main:6(30)→branch，正是用户要求的经过上游区；用户看到的"没沿 1 区那根管走"是 ② 的连带症状（描边浮在旁边，看起来没贴管）。②真缺陷在 render()：只有 `main:N`/`branch:N` 两种段做了「实体→显示副本」换算，`branch-feed:N`（主管接点→阀门的分水段，两头分属两个世界）、`trunk:N`（手绘总管，地图渲染逐点走 toShown）仍画在实体坐标 ⇒ 整段偏半个显示间距（≈0.96m）；阀门图标、水源图标同样漏换算。修复：抽两个唯一出口 `shiftToBranchDisplay(d,zi,p)`（支管整线刚性平移）与 `shiftToShown(p)`（走 `window.RyMapPointProjector.toShown`，与 online-map 同一实现）；分水段按点序**混合**主管位移→支管位移（该段 <1m，插值误差可忽略）；trunk/segment 逐点换算；阀门与水源改画显示位。新增 `RyMapFlowDemo.routeSegments(zi)`：一行打出「水实际走哪几段（key + 长度米 + 端点米坐标）」，下次再有人报"路径不对"先看段清单再改代码。明确不改：建图算法 / Dijkstra / 容差 / 发布快照格式（测试 v1084f 14 条，含 4/7 区段顺序与 main:0 累计长 >50m）。
   [v1084g-valve-inlet] 用户复测仍不对并给出正确口径（2026-11-14）：「应该是手绘总管→第一个节点→沿主管走（主管可能两个方向，往阀门那个方向）→经过阀门→进入支管，**支管要全部水流**」。查出两处真问题：①**支管只流一半**——每条路线只画「最短路走到的那一个端点」，另一侧靠「到另一端点」的第二条路线补；而两条路线在几何上互为旁路，被 v1073 冗余判重（`reachableWithout`）各判 redundant，`start()` 过滤后常常只剩一条 ⇒ 支管永远只亮一侧。②**绕过阀门**——`v1073` 的「支管端点顶到主管即打洞」对本区同样生效：某区阀门明明落在自己主管上，最短路仍可从主管直接切进支管端点，动画看起来「没经过阀门」，全部区都可能中招（用户「其他分区也存在」）。修复：①某区阀门（或其锚点）投影到本区主管 ≤NODE_ATTACH_EPS_M 时，记 `valveOnOwnMain[zi]`，禁止「本区支管端点 ↔ 本区主管」直连（跨区借道照旧放行，否则带状布局会断成孤岛）；②`buildFlowRoutes` 为每个区额外产出 `zoneBranch`（阀门两侧各一段，分界点就是切在支管上的那一刀），挂到该区所有路线上，渲染时与 route.branch 一起画（同 key 同坐标自动去重）⇒ **支管整条必亮，与路线条数无关**。不改：覆盖判定（仍按目标点）、Dijkstra、容差、快照格式。测试：v1084c 锁5b 契约反转（v1084d「确实存在绕过阀门的路线」→ v1084g「不允许再出现」），v1084f 增 8 条 zoneBranch/唯一进水口断言（两段和在 45m 支管上误差 <0.5m）。
   [v1084h-valve-only] 用户第三次复测（2026-11-14）：「10、12 区动画路线对，其他区都不对；7 区应该是手绘总管节点→1 区一段总管→4 区总管→7 区一段总管→阀门→支管」。**v1084g 只堵了一半，所以仍然错**。真因：v1079 起主/支管**同列定线**，实体坐标完全重合（只在显示副本里左右错开 0.96m）⇒ 支管端点与上游 `main:N-1` 端点距离**恰好 0**，v1073 的「支管端点打洞」把支管顶端直接焊死在上一区主管末端。Dijkstra 于是走「沿主管到本区顶部 → 0 米跳进支管」，本区那段主管（顶部→阀门）一段都不走 —— 画面上就是「没经过阀门」；v1084g 只禁了「本区支管↔本区主管」一对，隔壁区主管、上下邻区支管这几个洞照样通。修复：**本区阀门落在自己主管上 ⇒ 本区支管两端一律不打洞**（阀门是唯一进水口），反方向加 `if(o.kind==='branch'&&valveOnOwnMain[o.index])return;` 防止别的支管从另一头打洞进来。不担心断岛：这类支管必经阀门进水，阀门本身接在本区主管上；真正没有阀门的支管在上游已按 reason 记账跳过，其跨区打洞规则原样保留。实测（按现场形状重建：4 行×3 列，每区主管=支管同一竖线，阀门在区中点）：修复前 7 区 = `trunk → main:0 → main:3`（停在 7 区顶部，main:6 一段没走）；修复后 = `trunk → main:0 → main:3 → main:6 → branch-feed:6 → branch:6`，且 12 个区**逐个**都是「本区主管 → 阀门 → 支管」，两条路线不再被判 redundant。教训（已写进排障手册附录 B）：**测试夹具必须照现场形状建** —— v1084f/v1084g 两轮用的夹具是「支管横穿、主管竖穿」的十字布局，支管端点到主管 22.5m，永远不会触发端点打洞，所以测试全绿而现场仍错。 
   [v1084i-zone-audit] 用户第二问（2026-11-14）：「链路对了，但支管位置偏——4 区支管居然有一段跑到 1 区；请统一排查支管/主管位于本分区的位置对不对，② 分区与布管页面对在线地图是不是本身就不对」。**先给出否定结论：不是动画画歪。** 放大到像素：红色发布支管与绿色水流在端点**严丝合缝**衔接、横向也正压在支管上（偏差 ≈1px），说明 render 的显示世界换算与 zoneBranch 都对；错的是「分区框」与「管路」这两份几何之间的配准，沿管线方向整体平移了一段。**代码层面对「两页会不会不一致」的答案是：会，而且现在没有任何守卫。** 地图上的分区框来自 `runye-map-partition.capture()` 用**实时切割线**现算的 rings，而管路来自「生成施工图」那一刻冻结的 `routeGeometry`；`capture()` 只校验「区号集合 + 面积向量和 = 实测面积」，**不校验每个区的框位置**。所以「改了分区参数/角度/末排并入 → 分区框已更新、管路还是上一代」这种状态可以静默通过，画出来就是「支管伸到隔壁区」。这正是用户看到的形状。本版做的事：①新增纯函数 `placementAudit(d)` 与 API `RyMapFlowDemo.auditZones([zi])`——把每区的分区框与发布管路放进同一套局部米坐标，**以管线自身方向为纵轴**（地块是旋转的，直接比 bbox 会把旋转误判成偏移）量三件事：起点侧超出、终点侧超出、横向偏移，单位米，并给出 `verdict.systematic`：多数区同向同量 ⇒ 两代几何不一致（要重新生成施工图）；只有个别区偏 ⇒ 该区管线数据本身问题。②`collect()` 自动跑一次审计并挂到 `d.placement`，判为系统性错位时 `console.warn` **一次**（不刷屏、不阻断演示）。③**故意不改绘制**：把支管流裁到分区框内能立刻让截图好看，但那是把问题藏起来——用户要的是「管路到底摆得对不对」，裁了就永远看不见。用法：`RyMapFlowDemo.auditZones(3)` 看第 4 区，不传参数看全场 + 结论一行。测试：v1084i 6 条（审计函数在位 / 对齐时不报错 / 已知 ±16m 平移量得准 / 12 区同向判系统性）。
   [v1084j-audit-snap] 用户当场实测暴露诊断工具自己的死角（2026-11-14）：控制台敲 `RyMapFlowDemo.auditZones()` 只回 `{rows:[], verdict:null, error:'无可用简图数据'}` —— 因为当时 `collect()` 正被门禁拦下（地图底部提示「管线快照待更新」）。**诊断工具在最该说话的时候闭嘴了**，这跟 v1084e 那次「排查工具自己会撒谎」是同一类错：把「能不能播」和「量得准不准」混成一个入口。修：①新增 `placementDataFromNetwork(net)`，直接读网络快照的 `partitions` + `routeGeometry`，绕开「同版签名 / 节点完整 / needsReplan」这些播放门槛；②`auditZones()` 在 `collect()` 返回 null 时自动回退到它，并在报告首行写明「演示当前被拦：<具体原因>」——既不装死，也不假装能播；③报告文本收成唯一出口 `auditText(res,opt)`（`auditZones` / 新增的 `auditSnapshot(net)` 共用）；④数量对不上（分区框数 ≠ 主管数/支管数）时先喊「这已经是两代数据，先重新生成施工图再谈偏移」，别让人对着偏移量猜。测试：v1084j 7 条（回退函数/文本单一出口/被拦原因进报告/快照里 12 框 12 支管数得对/整体上移 12m 必判系统性且中位 +12m）。
   [v1084k-pipe-shift] 用户现场跑出真数字（2026-11-14，12 区）：起点外 +13.0m / 终点外 -13.1m / 横向 +0.0m / 支管 118.6m。**关键判据：长度差 = 起点外 + 终点外 = -0.1m ≈ 0 ⇒ 是整组「平移 13.0m」，不是「两端缩短」。**（两端各缩 a/b 时起点外与终点外会**同时为负**、长度差 = -(a+b)；平移则一正一负、长度差为 0。这两种故障以前混在一句话里说，所以前几轮都在猜「支管是不是画短了」。）该判据已写进 placementAudit 的结论文字：平移就报「平移 X m（长度差 ~0）」并给处置，缩短就报「支管没铺满」。处置指引：先回「② 分区与布管」重新生成施工图（分区框按当前地图基准重算）后复测；若平移量仍是 13.0m，则不是代际问题而是投影基准本身的 bug，按这个常量去定位。
   [v1086-pipe-grid-frame] 用户第五次复测拍板方向（2026-11-14）：「还是不对，没改过来，继续深挖，看看是不是管线本身生成的位置就不对」。**答案是：是，错在管线这一侧，分区框是对的。** 真根因是 `ppBuildAutoPipes` 里有两个不同的「格系」被当成同一个：`ppGetZoneCuts` 内部会**再建一次** `ppGridFrame`，于是 `cuts.xPos/yPos` 活在第二层格系（grid2），而管线出图只经过外层 `frame.toWorld`（grid1→世界），少了一次 `cuts.frame.toWorld`（grid2→grid1）⇒ 整组管线相对分区框**刚性平移 |gd.min|**。角度 0° 时两系恒等，所以这个缺陷长期隐形（这也是 v1084i/v1084j 一直量得出偏移、却指不出谁画歪的原因）。角度≠0 立刻现形：真实页面实测 384×502 地块 8° ⇒ grid1 包围盒被旋转撑到 450×551、原点 (0,0) 变成 (−33.1,−24.3)，18 根管全部错位（HEAD 基线 36 条线不合格，修复后 0 条）。第二处同源缺陷：进入 grid1 后仍拿「规划尺寸」去除「被旋转撑大的包围盒」⇒ `ppGetZoneCuts` 里 sx=0.853 / sy=0.912 再缩放一次，连**切割数组本身**都与分区框侧（`RunyeBridge.getZoneCuts` 用世界多边形、sx=sy=1）不同源。修复三件（只动 `ppBuildAutoPipes`，不改任何投影/寻路/水力）：①出图改两级复合 `frame.toWorld(cuts.frame.toWorld(p))`；②裁剪环改用 `cuts.frame.poly`（与 cuts 同格系；用 grid1 的环去裁 grid2 的线会把整根管裁空，实测 8° 时 HEAD 少画 2 根）；③进入格系后把 `ppOwnDimOverride` 置真（尺寸按本格系包围盒取，不再缩放），finally 还原；阀门入界判定同步换 `ppInPipePlot()`。**为什么现场表现为「13m 平移、长度一模一样」**：平移不改长度，而切割行高/列宽两侧一致 ⇒ 用户看到「支管 118.6m = 行高、起点外 +13.0、终点外 −13.1、横向 0」。回归底线：0° 逐点指纹与 HEAD **逐位相同**（18 管 / 1131 字符签名 / 同 hash），三级页兜底自布管整页本就在格系内自洽、未动。测试：`tests/v1086_pipe_zone_align.test.cjs` A1~A4 源码锁 + B1 数学锁（钉住「少一层 toWorld 的位移量 ≡ |gd.min| 且不改长度」）+ C1 真实页面端到端锁（`RUNYE_BROWSER_TESTS=1` 时跑，8° 生成后每根管线端点必须落在本格对应边或地块边界上）。挖出的旁支（**未修，另案**）：旋转 30° 时角格实际面积为 0 ⇒ `readCurrentPlanningZoneAreas` 返回 null ⇒ 三级拒绝生成（提示「当前分区几何或地图实测总面积无效」），属既有门禁，与本次无关。

   [v1087-symbol-display-world] 用户第六次复测（2026-11-15，贴施工图截图）：「节点落在管路上有点漂移，个别主管上的小方块也有漂移」。**同一类错误的第三张皮：符号层没跟显示世界走。** v1058 起主/支管重合时管线画的是**显示副本**（整线刚性平移 ±gap/2 = ±10m），v1059 已经把三级工作区的节点/连线/配件、二级接驳节点改到显示口径，但三级简图的**三类符号**全都还留在**实体位**：①阀门红⊗取 `ppGetPipeDisplayGeometry().valves`，而该字段一直是「原坐标不偏移」（注释写着「阀门保留真实分区中心坐标」）⇒ 与可见主管差 10m；②三通/弯头小方块取 `valveAnchors`，但 `valveShift` 的判据是「阀门距**支管**中心线 ≤0.5m 且 t∈[-0.25,1.25]」，而阀门实际锚的是**分区形心**（`out.valves.push({x:centerX,y:centerY})`）、支管走的是**本列统一中心线** `colLineX[zc]`（v1079 定线）——旋转地块里形心逐行滑动，横向差实测 0~5.4m ⇒ 真实页面 27 个阀门里 **18 个**拿不到锚点，退回实体 `v.ax/ay`（`tlValveConnPt` 投影到实体主管），方块就落在实体主管上：这就是用户说的「**个别**方块漂移」；③施工节点紫圆/节点连线走 `window.__tlPlanGeo`（设计几何）⇒ 整体偏 10m。**为什么长期隐形**：0° 时形心 ≡ 本列中心线（阀门本来就在管上、9/9 锚点全中），只有阀门/节点偏 10m；一旋转，方块才开始「个别偏」——两个症状看着像两个 bug，其实是同一个口径错。修复三件（**只动表现层**，实体几何/寻路/水力/材料零改动）：①`ppGetPipeDisplayGeometry` 阀门归属改判「**阀门最近的主管段**」（阀门本就锚在主管上，不再拿支管距离当判据），阀门与锚点**一起**施加该主管的显示位移——刚体平移，连接短管长度/方向、`v.elbow` 的「水平/竖直」判定（比 `ay−y` 与 `ax−x` 的绝对值）逐位不变，`.valves` 自此返回显示位，`.valveShift` 一并带出便于排查；②`window.__tlPlanGeo` 改存 `tlPipeDisplay` 显示副本（刚体平移不改弧长 ⇒ `nd.atM` 口径不变）③缺显示副本时逐条回退设计几何，与原实现逐点相同。**实测（真实页面 526×535 / 12 分区 / 3.3°）**：三通方块→主管 中位 9.98m → **0.04m**、施工节点→主管 10.03m → **0.04m**、阀门→主管 10.02m → **2.45m**（=原始设计值 2.47m，阀门锚形心、主管走列中心线的固有距离）。**0° 与 8° 的实体几何指纹与 v1086 逐位相同**（hash 1604754908 / 1131 字符；8° 同 2115170235），全量测试失败名单与改动前**逐字相同**（34 条，零新增）。施工图 SVG 逐标签比对：1176 个标签只有 **126 个**变 = 27 阀门圆 + 54 白叉 + 27 连接短管 + 18 三通方块，管线/滴灌带/分区框/标注/图例一个字符没动。**查这类问题的判据**：符号贴线看「符号中心→**画出来的**折线（`path[data-tlpipe]`）的像素距离」，别看 DOM 里的数据坐标；量之前先确认自己的两点在同一坐标系里。
   [v1093-trunk-od-authority] 扬程口径收口（2026-11-16）：用户实测「同一地块，轮灌组卡说总管损失 1.00 m、右下损失拆分表说 1.86 m；组卡主管 48.3 m、表里 312.8 m」，要求先查清每个数怎么来的再动代码。核查结论：**扬程公式全项目只有一套**（`RyDesignCore.head`，底层 `hc-core.js:159`），五处调用（`inline-09.js:484/1991/2244/2442`、`inline-11.js:181`）同源，不存在第二套算法；差异全在喂进公式的**输入口径**。`v1092` 已把面板取数统一到组卡（`trunk-panel.paintLoss` 读 `getActiveHydraulics` 而非 `designBlock`），本版收口剩下的估算链：①`tlEstimateGroupHead` 原先用「共享建议档」或「按本组流量现选一档」定总管口径，而用户在地图上明确保存了 DN225 ⇒ 估算回退时总管细一档，损失按 `D^-4.87` 放大。现改为：存在地图实测总管（`frontLenSrc==='mapTrunk'` 且 `tlMapTrunkLen().od>0`）时估算链直接用实存口径，共享建议档只留给「还没选径」的场景。②有地图总管、却没有逐节点寻路结果（`wp.fromRoutes` 为假）时，旧图面 `run` 是**设计图面弧长**、不是**地图上水源到 N 节点的弧长**，两者冒充会让总管损失按错误长度计算 ⇒ `tlMapGroupHydraulicsOf` 提前退回估算链。**未改**：`RyPipePathLoss` 分段递减算法、总管/主管/支管逐段口径、`runScale`、容差、寻路、发布快照格式，一行都没动。验证：147 个测试文件逐文件单跑，失败 20 文件 / 30 条，与改动前**逐字相同**（零新增）；这 30 条是 v1088 起的历史遗留（v1088 基线 15 文件 / 22 条，v1090~v1092 新增约 8 条，集中在 UI 文案与接线类）。**注意**：`node --test tests/*.test.cjs` 并发跑会虚报（实测 49 条），判定必须逐文件单跑。v1088~v1092 未写沿革，详见 git log（`aba69f2` / `a146b25` / `2d5c6a8` / `b8ab6e0` / `b0ccdaf`）。
   [v1094-loss-panel-trim] 损失拆分表收成三行（2026-11-16）：用户拿截图、红框圈住面板里的
   「合计损失 2.36 m」一行说「这个显示取消吧」。判断：不是数不对，是**同一屏给了两遍** ——
   地图轮灌卡上已经写着「管损 1.68 m = 总管 0.53 + 主管 0.84 + 支管 0.32 m」和「需求扬程 31.77 m」，
   面板再列一遍合计与扬程，读的人会以为算了两遍，还可能怀疑哪个更准；「管路总长 637.1 m」则是
   **材料口径**（三段物理长度相加），混在水力拆分里容易被当成水力长度。改动（只动 `trunk-panel.js`
   的 `paintLoss` 与 `online-map.css` 的这条样式，水力/寻路/发布快照一行未动）：
   ①删掉「合计损失 / 管路总长 / 本轮扬程」三行，只留「总管（长度·地图实测·损失）/ 主管 / 支管」——
   这正是轮灌卡没有的那一份（卡片给的是管径 + 流速，面板给的是长度 + 该段损失）；
   ②就绪判据从「扬程有值」改成「三段长度齐全」：扬程那行既然不显示了，就不该让一个不可见的
   字段决定这一节显不显示（提供方 `online-map.js` 本来已用 head 筛过 `activeHydraulics`，不重复）；
   ③顺带清掉因删行变成的死代码（`totalLoss` / `pumpHead` / `lenSum` 三个字段）与「合计」专用的
   3 条样式（虚线分隔 + 加粗深蓝值 + 上外边距）；④空态文案由「查看本轮扬程与损失」改成
   「按最不利路径拆分三段损失」—— 别再许诺一个已经不显示的数。**同步改锁**：
   `tests/trunk_panel_joint_removed.test.cjs` ④ 反转成「三行齐全 + 那三行不许回来」，⑤ 修掉 v965
   的误伤（`.tp-jt-note` 被当成联合复核专用列进删除清单，其实损失拆分空态一直在用，所以它一直是红的）；
   `tests/trunk_joint_label_nowrap.test.cjs` 的行数下限 6→3、单值行 `nw(fmt…)` 下限 3→0（三段都走
   `sepJoin`，已无单值行），⑤ 由「两行必须在」反转成「不许回来」。排版四项（52px 标签列 / nowrap /
   分隔点粘后一段 / 来源短词）一条都没放松。验证：147 个测试文件逐文件单跑，HEAD（`d97d0f9`）
   40 文件 / 49 条 → 本版 **37 文件 / 46 条**，差额恰为上面同步掉的 3 条死锁，**零新增红**；
   `npm run check` 放行（内含同 46 条历史红）、`npm run lint` 412 脚本干净。
   ★ 更正：上一条 v1093 写的「20 文件 / 30 条」是旧口径，对 `d97d0f9` 复测是 40 文件 / 49 条，
   以后引用失败数请以当次逐文件单跑为准。
   [v1095-od-advice-trim] 推算管径的说明小字取消（2026-11-16）：用户圈着总管面板「推算管径」
   下面那三行小字说「这段文字也取消」。原文是
   「按 1 区同轮灌溉合计 113.89 m³/h（下游主管/支管外径不小于 Ø200 mm）反推；当前 DN250，与推算不一致」，
   问题不在信息量，在**语气**：DN250 是用户自己（或改径链）定下的口径，同一屏上面「管径 DN250」、
   下面「推算管径 Ø200」已经并排把差值摆清楚了，再用小字把它称作「与推算不一致」，
   等于把一次人工决策报成错误，越读越像系统在劝人改回去。改动只在 `trunk-panel.js` 的
   `paintOdAdvice` 成功分支：不再拼 `adv.basis` 与不一致提示，直接清空并隐藏 `#tpDnAdviceNote`；
   推算值本身（Ø + 流速）、「采用」按钮、下拉占位「未选择（建议 Øxxx）」全部保留。
   ★ **反推失败**时的原因文字仍要显示（这时没有数值可看，藏了就只剩「推算管径 —」）。
   明确不改：`tlTrunkOdAdvice` 算法（trunk-size.js 选档）、地图组卡浮层里那句「按分区反推」、
   水力/损失/扬程、发布快照，一行都没动。验证：`trunk_size` 12 条（1 条历史红 ⑧ 与本次无关）、
   `trunk_panel*`/`trunk_joint*` 全绿；`npm run check` 仍 46 条历史红（零新增）、`npm run lint` 干净。
   [v1096-hyd-result-off] 三级「水力计算结果」整条取消显示（2026-11-16）：用户红框「红框中的内容，
   现在看也没啥用了，我们用扬程反推了」。理由**不是数字错**，是口径已经有主：管径/流速现在由在线地图
   「扬程反推 + 轮灌卡 + 损失拆分」给出，这里再把「设计值 / 改径重算」两列并排一遍，读的人得自己判断
   哪列生效；而「改径重算」正是 `tlHeadCapAdvice`（本次改了 6 段）的产物，橙字常与人工决策打架 ——
   上一版 v1095 刚为同一类问题删过说明文字。做法：**不删 DOM，把整块搬进隐藏宿主 `#tlPlanResHost`**。
   ★ 为什么不能直接给 `#tlPlanBar2` 加 hidden / 内联 display:none：v611 的整栏扁平化规则
   `#tlPipePlanSection .pp-side .pp-plan-bar{display:block!important}` 会压掉内联（无头 Edge 实测：
   inline 生效、计算值仍 block、块高 220px）。宿主不带 `.pp-plan-bar` 类 ⇒ 没有 !important 认领它。
   ★ 为什么是「藏」不是「删」：这块还有十来个 id 被下游读写 —— ①打印参数 `tlPrintDiagram` 抓
   `.pp-plan-item` 文本；②导出快照（inline-27）读 `tlPlanPumpHead/PumpFlow`；③三个管径下拉
   `tlCalSelFront/Main/Branch` 是既有改径绑定与反推写回的宿主。删节点会留一串 null 分支，
   而 v972 删二级那条时是靠改 `ppResPut` 守卫才做到的，成本不对等。
   **代价（已告知用户）**：手动改主管/支管口径的下拉入口随之不可见，改径只剩「扬程反推」一条路。
   同步：`verify_resbar_trim.js` 的 A2 保留（在 + 带折叠头）、新增 A3「不渲染 + 宿主 display:none」；
   A3 判据必须用 `offsetParent`/宿主计算值，**不能读 tlBar2 自己的 computed display**（会被 v611 报成 block）。
   index.html 里 v972 那段「三级仍完整保留、别移除错」的注释已就地标注过期。恢复：删 `#tlPlanResHost`
   的 hidden + style 两个属性。验证：无头 Edge 实测块高 0 / offsetParent null、同级 `#tlPlanBar` 仍 73px、
   12 个 id 全部可读；`npm run check` 仍 46 条历史红（零新增）、`npm run lint` 412 脚本干净。
   [v1097-cal-recall-btn] 「改径结果」随时可调出（2026-11-16）：用户原话「这些信息很有用，但是我可能
   来回切换页面弄它消失了，因此要给我一个按钮，可以随时调用这个卡片，还有图上改径之后标注的数字。
   按钮放在② 分区与布管页面顶部工具栏就行」。病根：画布右上角的汇总条（tl-workspace `#tlWsCalChip`）
   与管上的琥珀套壳 + `Ø225` + `hf 1.19→0.67 ↓0.52` 标注都是**渲染产物**，`render`/`rerenderKeepView`
   每次整块重建，用户离开再回来就找不到；而数据（`RyTlAutoEdits.cals`）其实一直在。
   实现（只读、不写任何水力数据）：① index.html 在 `#tlWsToolbar` 的「🔧 改直径」后加常驻
   `#tlCalRecallBtn`「📋 改径结果」—— 该组由 inline-18 `toolbarStack.appendChild(root)` 整块搬进顶部
   `.ry-drawing-toolbar`，所以按钮天生在分区与管路顶部工具栏；② `mod/inline-27.js` 新增
   `window.tlCalRecall{open,close,toggle,refresh,redraw}`：面板固定定位（不挂在画布容器里，重绘不会
   把它冲掉），汇总用 `tlCalSummaryText()`、逐段用 `tlPipeCardInfo()` —— **与画布那两条同源**，
   不另算一份（同屏两个数打架是这个项目反复踩的坑）；③ 打开时顺带 `RyTlWs.rerenderKeepView()`，
   把图上 Ø/hf 标注与汇总条一起重画，并提供「在图上重画」按钮随时再来一次。
   空态如实说明「当前没有图面改径记录」，不装作有数。验证：无头 Edge 实测按钮在、`display:flex`、
   `tlCalRecall` 就绪、点开面板 370×108、空态文案正确、「在图上重画」在、再点能关、**零 pageerror**；
   `npm run check` 仍 46 条历史红（零新增）、`npm run lint` 412 脚本干净。
   ★ 已知边界：三级工作区没生成时 `#tlWsToolbar` 整组本来就不进顶部（三通/弯头/节点同款），
   本按钮随之不出现 —— 那时也没有改径记录可看，语义一致。

   [v1098-main-flow-dedupe] 主管分段流量「每个物理切片、每个分区只计一次」（2026-11-16）：用户原话
   「请修复在线地图轮灌演示卡片中主管流量可能被重复计入的问题……请按『每个物理主管切片、每个分区只计
   一次流量』修复，保留不同分区共用管段时的真实合流。不要删除支管两端路线，也不要改变动画覆盖逻辑」。
   病根链（三处，全部只吃分段流量、不改任何几何）：
   ① `mod/map-flow-demo.js` `targets.push({zi:i,id:startId},{zi:i,id:endId})` —— 每区支管**两端各建一条
      寻路路线**（v1084g 为让支管整段亮起，不能删；覆盖判定 `coverageOf` 的 covered==2 也依赖这两条），
      两条路线的主干段逐字段完全相同；
   ② `mod/inline-09.js` `tlRoutesWorstPath` 的 `edgeZones` 按**路线** push 分区号 ⇒ 同一区号进入同一
      切片两次，`downZi=[8,8]`（注释从一开始写的就是「分区号**集**」，实现却是列表）；
   ③ 两个消费点都逐项累加：`hydraulic-calc/pipe-path-loss.js` 段流量、`mod/inline-09.js`
      `tlMapGroupHydraulicsOf` 卡片最高流速 ⇒ 8 区 101.94 m³/h 经 Ø200 被算成 203.88，卡片显示
      2.48 m/s（真实 1.239，恰好两倍），主管损失虚大 2^1.852 = 3.610 倍。
   修法：源头按区去重（保持首次出现顺序，不同区共用同一段仍全部保留＝真实合流不变）+ 两个消费点各自
   对 `downZi` 幂等（旧快照/外部调用传重复列表也不会再放大一倍）。四条下游链路同源受益：卡片最高流速、
   主管管损、最不利区扬程（`tlMapGroupHydraulicsOf`）、扬程反推（`tlHeadCapAdvice` → `evalAll` →
   同一个 `tlMapGroupHydraulicsOf`）。实测该例子：主管损失 7.240 → 2.006 m（反算管长 272.9 m），
   总损失减 5.234 m，水泵扬程降 5.757 m（×1.10 安全系数）。
   回归测试 `tests/trunk_main_flow_dedupe.test.cjs` 5 条（同一区两条端点路线只计一次 / 两区共用仍相加 /
   消费端幂等 / 2.478→1.239 与 7.24→2.006 的真实数值 / 三处修复点防复活），基线 1c08233 上 4 红 1 绿。
   本节仅本地修复，未部署。

   [v1099-member-gate-off] 会员限制脱钩（2026-11-16）：用户原话「现在软件需要注册会员才能使用一些
   特定功能，你先把会员限制摘除吧，后面等软件成熟了功能再加回来，你拆开，而不是不需要这个功能，
   后期还需要，所以不要删除代码跟逻辑，只是把会员限定脱开就行，后面需要我随时可以加回来」。
   做法：`runye-entitle.js` 加一个总闸 `MEMBER_GATE_ENABLED = false`（+ `memberGateOpen()` 唯一
   判定出口），只短路四个口子：`can()` 恒 true、`access()` 恒 'allowed'、`ready()` 恒 true、
   `allFeaturesOpen()` 恒 true。之所以三个都要，是因为拦截不只有一道：
   ① `access()==='denied'` ⇒ 导航项挂「·锁」、`bindControl` 打 `.fn-locked`、导出/水力/地形/文件菜单
      弹「高级会员功能」引导；② `access()==='pending'` ⇒ 权益没同步上（离线/网络慢/未登录）时**所有**
      按钮点了只弹「正在同步会员权益」，这是最伤的一档；③ `ready()===false` ⇒ 各插件 gate() 与
      `plugins/bom` 的 `!ready() ⇒ false` 直接判无权。
   **判定逻辑与数据一行未删**：`PLAN_FEATURES` / `L1_BLOCKED_FEATURES` / `canWith()` / 试用计时 /
   邀请裂变 / 服务端权益读写（心跳、发奖、`invite.html`）全部原样在跑。
   ⇒ 恢复会员限制：把 `runye-entitle.js` 里那行 `false` 改回 `true`，不改其它任何文件、不动云端。
   配套文案（`runye-member-ui.js`）：导航胶囊 statusText 显示「全功能开放」、胶囊不再走 试用/到期/高级
   三色、会员面板顶部加一行「当前版本全功能开放…会员数据仍在正常记录」，面板其余三支（未同步/试用/
   已到期）保留，翻转总闸即复用。
   回归 `tests/member_gate_off.test.cjs`（5 条：脱钩生效 / 逻辑未删 / **把同一文件里的 false 替换成
   true 重放**证明可逆 / bindControl 锁态双向 / 开关唯一且函数没被删）+ `tests/entitle_flow.test.cjs`
   5 条旧契约改为「脱钩 + 逻辑仍在」双锁（58 通过 0 失败）。
   ★ 顺带修掉两个「所有人被拦」的独立页（脱钩后才真的会被打开）：
     ① `terrain/index.html`、`管路接驳拼装.html` 都**没有加载 runye-entitle.js**，而它们的
        `terrainAccess()` / `packingAccess()` 是 fail-closed（取不到权益层 ⇒ 'denied'）
        ⇒ 从文件菜单 window.open 直开时**连 L2 会员也被整页遮罩挡住**，与门控开关无关。
        两页各补一行 `<script src="runye-entitle.js?v=1099-member-gate-off">`，从此听同一个总闸。
     ② `terrain/terrain-ui.js` `applyMode()` 的 `root.classList.toggle(...)`：独立页 root===document，
        document 没有 classList ⇒ 必抛 TypeError，`initTerrainUI` 在 persistAndRender 处中断、页面半死。
        该页自 v512 起被门控挡在前面没人跑到过，所以一直没暴露；改为存在性判断（嵌入式 section 行为不变）。
        实测脱钩后地形页正常渲染（导航/模式按钮/左栏参数/右画布引导文案），0 pageerror。
   ★ 不在本次范围：在线大模型仍要「会员访问码」（服务端 `AI_MEMBER_TOKENS` 环境变量 + 每人 5 次额度，
   `api/ai-irrigation.js`），那是 API 凭证不是前端权益位，前端放行只会换来 401；首页公告弹窗
   （`runye-announce.js`）仍会弹一次含「邀 3 位好友解锁高级会员」的开源公告，如需一并去掉另说。
   本节与 v1098 已随提交 5872fbf 部署上线并 LIVE-PASS。

   [v1100-head-cap-bidirectional] 扬程上限双向反推（2026-11-16，本地）：用户原话「这个扬程能调整成为，
   改大改小都能影响动画的面板扬程吗？比如说我设定40米，那就加大管道，如果上线是45米，那就可以自动
   缩小管道，按照这个逻辑执行呢?」，并拍板「自动缩小时流速 2.0 m/s 封顶」「尽量贴上限」。
   旧 `tlHeadCapAdvice` 只会**加大**（现状高于上限时逐档放大管径压低扬程），回缩时被
   `PE_OD_SERIES[idx-1] < ods[pid]` 卡在原设计档以内，且 `ok` 只认「压到上限以下」——所以上限 45 时
   现状 33.72 直接判「没可改的」，按钮灰掉；上限 30 时 30.01 > 30.001 也是按设计灰掉（v1099 诊断）。
   新逻辑：
   ① 高于上限 ⇒ 仍是逐档加大；低于上限 ⇒ 逐档缩小、抬高扬程去贴上限，但每步都过 `velocityOk()`：
      总管和主管流速 ≤ 2.0 m/s；本来就已经超 2.0 的（老图）不得恶化；
      支管不受这项流速上限约束。按物理管段分别检查，避免一条已超速主管掩盖另一条新超速主管；
   ② 物理下限 `minOdOf()`：主管 `MAIN_PIPE_MIN_OD=90`，总管/支管 `PE_OD_SERIES[0]`，
      同时保留 `总管 ≥ 主管 ≥ 支管` 层级约束；
   ③ `cost()` 改为**带符号**（`price(od)-price(old)` × 长度），`changes[].extraCost` 同号；
      卡片文案区分「估算节省 / 增加管材费约 X 元」（`mod/map-flow-demo.js`），负数不再显示成「增加 -X」；
   ④ 应用路径未动：`tlApplyHeadCapAdvice()` 之后照旧 `tlPumpUpdateRun()` + `RyMapFlowDemo.refresh()`，
      所以**改大和改小都会同步影响动画面板扬程**，这正是本次诉求；
   ⑤ `#mapHeadCap` 加 title 说明双向规则，主页面 21 处版本串抬到 `v1100-head-cap-bidirectional`。
   回归 `tests/head_cap_bidirectional.test.cjs`，直接抽生产 `tlHeadCapAdvice` + 真实
   `hydraulic-calc/hc-core.js` 的 hazen/velocity/head 跑实际数字：模型自检 33.72 m、上限 45 ⇒
   缩小且扬程上升且费用为负、2.0 m/s 与物理下限确实拦住、上限低于地板 ⇒ 仍只加大且 ok=false、
   源码锁防复活。本节已随提交 40ccf0e 部署上线。
   [v1101-head-cap-speed-scope] 用户进一步明确：2.0 m/s 仅限制总管、主管，支管可以超过。
   反推与应用复核都按这项范围检查：流速从「三类汇总」升级为逐物理管段（front / main-N /
   branch-N）分别登记 `pipes.velocitiesByPipe`，避免一条已超速主管掩盖另一条新超速主管；
   `velocityOk()` 与 `tlApplyHeadCapAdvice()` 应用后复核都只约束 front 与 main-N，
   branch-N 不设 2.0 上限（原本已超的也不得恶化）；缺少总管或主管流速时 fail-closed 拒绝建议/应用。
   回归扩充 `tests/head_cap_bidirectional.test.cjs` ③b~③e（支管已超仍允许缩径 / 一条主管已超
   不掩盖另一条新超 / 缺流速拒绝 / 一组已超不掩盖另一组），全量 812 测试 46 红零新增。
   本节随提交发布上线。

   [v1102-head-cap-inline-row] 用户截图要求（2026-11-17）：轮灌演示卡「全部分区扬程上限」简化为
   「扬程上限」，「应用建议管径」简化为「应用」，并让标签/输入框/单位/按钮**左右排列一排**，
   文字、按钮与左工具栏面板统一。做法：① `index.html` 把四者包进 `.map-head-cap-row`，
   结果说明 `#mapHeadCapResult`（长文本）仍独占下一行；② `map-flow-demo.js` 的 `injectCss()`
   把原来「浅绿小卡 + 按钮另起一行」改成 flex 横排，字号 11px、方角、白底描边 #cbd8d0、
   按钮 hover 绿边（沿用面板 `.mbtn` 口径），disabled 降透明度；id/逻辑一律未动。
   主版本串 21 处 + sw VERSION 抬到 `v1102-head-cap-inline-row`。

   [v1103-head-cap-apply-label] 用户反馈（2026-11-17）：v1102 把按钮「应用建议管径」精简成「应用」后，
   觉得还是原来的名字更清楚，要求改回「应用建议管径」。仅文案回退，横排布局/样式/逻辑一律不动
   （仍是 v1102 的 `.map-head-cap-row` 横排 + 面板统一口径）。主版本串 21 处 + sw VERSION 抬到
   `v1103-head-cap-apply-label`，仅为让浏览器/CDN 刷新到新文案。

   [v1104-zone-head-cap-label] 用户要求（2026-11-17）：标签「扬程上限」改为「分区扬程上限」。
   仅这一处显示文案，横排布局/按钮/样式/逻辑与 title 悬浮说明一律不动。抬版本串 21 处 +
   sw VERSION 到 `v1104-zone-head-cap-label`，让浏览器/CDN 刷新到新文案。

   [v1106-member-free] 2026-11-28 本地治理（未发布）：导航从「文字锚点」升级为「稳定 ID 优先」。
   runye-nav.js 给老项打 data-ry-nav-id；core/ui-shell.js 给插件项打同属性并让 anchorFor 按
   beforeId → beforeLabel → before 顺序落位；normLabel 同时归一化「·锁」「·同步中」。
   manifest/main 仅把已有 beforeLabel 映射为 beforeId（file / driptape-query），门控与顺序不变。
   改了 CORE 文件 runye-nav.js / core/ui-shell.js，按发布纪律主版本串与 sw VERSION 同抬。

   [v1106-member-free] 2026-11-28 本地治理（未发布）：会员体系取消。会员胶囊/升级引导/邀请裂变
   全部停用，只保留中性手机号登录；所有前端门控恒开，后端在线 AI 不再要求会员访问码。
   改了 CORE 文件 runye-member-ui.js / runye-announce.js / runye-nav.css / runye-ai-plan.js /
   runye-nav.js / core/ui-shell.js / mod/inline-32.js，主版本串与 sw VERSION 同抬。
 */


/* [v1112-zone-angle-receipt] 2026-12-04 用户反馈「② 分区与布管页面中，点击分区角度之后，右上角显示的文字怎么一闪而过，让它停留在屏幕上吧」。考证：那段文字是 v1052 画布右上「⚠ 管线为旧分区布局生成…」警示——改角度后 ppRender 先画它，400ms 防抖自动重算成功、签名对齐 ⇒ 警示被擦掉，只剩一闪而过；且 v1083 设计的 window.atShowToast 回执在「② 分区与布管」页双重死亡（atShowToast 未导出到 window + #atToast 挂在 display:none 的 #areaTool 里），成功反馈完全不可见。修复（mod/plot-editor.js）：自动重算/手动「更新管路」成功后在画布右上画**常驻绿色回执**「✓ 管线已按新分区自动重排：主管 N / 支管 N / 三级 N / 阀门 N + 发布提示」，新增 ppTopRightAvoidPx() 按 #ppParamFloat 实际矩形避让（警示同享，否则被面板盖住右半截）；清空仅三条路——分区再变（警示接管）、发布成功（inline-09 tlGenerateDiagramToMap 调 window.ppClearRegenReceipt）、历史快照/失败清空。回执只放 IIFE 内存不进 ppState，存档不带旧回执。新增 tests/v1112_zone_angle_receipt.test.cjs 15 条回归锁；本地 playwright 验证：+90° 后回执常驻可见、条数正确、不被面板遮挡。 */
/* [v1113-plot-bubble-label] 2026-12-04 用户截图箭头指向在线地图地块气泡里的「回传地块绘制」按钮，要求改名为「分区与管路绘制」（回传目的地就是「② 分区与布管」页）。落点仅 runye-map-enhance.js popupHtml 的 #rymSendDesign 一处用户可见文案，id/绑定链/功能不变；mod/online-map.js 的「// 回传地块绘制」注释是 plot_merge.smoke / plot_transfer 测试的 indexOf 锚点，保持原样。新增 tests/v1113_zone_draw_label.test.cjs 6 条回归锁。 */
/* [v1114-main-dir-rotate] 2026-12-04 用户要求「现在主管是沿着支管上下平行布置，增加一个功能就是主管的方向可以调整的，旋转九十度。注意逻辑，还是先确认滴灌带 再确认支管 然后再确认主管」。实现（mod/plot-editor.js）：新增 ppState.mainDirRot 开关（快捷条新按钮 #ppMainDirBtn「主管∥支管」/「主管⊥支管」），推导次序不变——tapeAxisOf 先定滴灌带、支管⊥带照旧，最后主管：默认与支管同线（主干线=支管克隆口径不变）；mainDirRot=true 时主管旋转 90°（支管竖直时主管走本行统一线 rowLineY 横向、支管横向时走 colLineX 纵向，跨分区自然连成一条），过短回退分区形心线，阀门仍在主管×支管交汇的分区中心。签名 ppCurrentCutSignature 追加 |mainRot=1 ⇒ 切换即触发自动重算+旧代警示；切换走「更新管路」同一条确定路径（事务/回执/不发布）。持久化全链路：ppState 初值、PP_SLOT_KEYS/ppBlankSlot（组槽）、ppCloneState/ppRestoreState（撤销）、ppGetState/ppSetState（工程存档）、inline-12 archivePlotDesign + ppInheritSlot + canonical 侧车（L2 按块留档）。回执文案带主管方向（∥/⊥）。★顺手修复存量 bug：三级刷新 tlAutoGenerate 原本只挂在 400ms 防抖自动链尾部，「更新管路」/「主管转向」直调 ppAutoGeneratePipes 后 tlDiagramData 停在上一代（实测转向后 dd.mainPipes 仍横向、三级水力/左下长度/材料全读旧走向；v1083 注释声称的「并立刻刷新三级图层」从未真正发生）——ppUpdatePipesNow 成功后补同款 tlAutoGenerate 调用（plot-editor.js）。浏览器端到端：转向后 pp/dd 主管全部翻转、支管不动、ddMainLen 300→1100、computeThreeLevel 最不利路径主管 220m 跟随。新增 tests/v1114_main_dir_rotate.test.cjs 回归锁。 */
/* [v1115-bubble-send-design-label] 2026-12-05 用户截图箭头指向地图气泡绿色按钮（v1113 刚改为「分区与管路绘制」），再次要求改为「回传设计工具」。仍只改 runye-map-enhance.js #rymSendDesign 一处用户可见文案，id/绑定链不变；mod/online-map.js「// 回传地块绘制」注释是历史测试 indexOf 锚点保持原样。新增 tests/v1115_bubble_send_design.test.cjs 5 条回归锁（本测试持有版本串断言，v1114 测试的版本断言已按口径移交）。 */
/* [v1116-stale-warning-grace] 2026-12-05 用户反馈「先转分区角度之后，有一段橙色文字一闪而过，那个要显示出来」。那段橙色文字 = v1052 右上「⚠ 管线为旧分区布局生成…」警示，v1112 绿色回执虽常驻但替换太快、警示原文仍读不到。实现（mod/plot-editor.js）：重算成功（自动链与手动「更新管路」/「主管转向」两条路径）后进入 6 秒宽限期（PP_STALE_GRACE_MS/ppRegenDoneAt/ppScheduleGraceRender）——期间 ppRender 继续画橙色警示原文，期满由定时器触发重绘换成绿色回执；宽限期内分区再变则警示合法接管（回执清空），发布成功（ppClearRegenReceipt）同时清宽限期与定时器。新增 tests/v1116_stale_warning_grace.test.cjs（现持有版本串断言）。 */
/* [v1117-no-axis-hint] 2026-12-05 用户截图反馈「左下角这段文字取消吧，感觉没啥实际意义」：指「② 分区与布管」页左下 #tlWsOvLengths 覆盖层橙色行「布管方向：滴灌带纵向/横向敷设 · 主管支管垂直（全图统一）；N 个分区带长超单边铺设长度，已自动分段」（v416 引入，v1012 包进 #tlAxisHintGroup + __tlWsAxisHint 同源显示）。取消 = inline-09 不再生成该文字（SVG 与覆盖层一并停画），v1053「二级管线与当前分区不同代」红色警示保留（有操作指引的功能性提示）。新增 tests/v1117_no_axis_hint.test.cjs。 */
/* [v1118-status-panel] 2026-12-05 用户截图反馈「左上角的橙色文字跟绿色文字是两个内容，互相重叠的，他俩合并到一起，在一个框内显示吧，始终在屏幕上，我如果不想看它可以关闭掉，点击顶部工具栏又可以调出来，就类似改径结果一样」。实现（mod/plot-editor.js）：v1052 橙色警示与 v1112 绿色回执从画布搬进同一个 DOM 面板 #ppStatusPanel（window.ppStatusPanel，样式对齐 v1097 改径结果面板），两段共存一框不再互相覆盖；有内容自动弹出、✕ 可关、工具栏 #ppStatusBtn（RyIcons status 图标）随时调出；签名不一致清回执逻辑搬进面板 refresh；v1116 宽限期两段并列显示，期满定时撤警示行。画布两段绘制（ppTopRightAvoidPx 避让 + 丸壳）整体退役。注意：工作区另有未提交的山地入口 WIP（runye-nav.js/terrain/*），本版提交不含。新增 tests/v1118_status_panel.test.cjs。 */
/* [v1119-panel-plain] 2026-12-05 用户反馈「就用一个面板显示好了，不要一个面板又套两个显示内容，这样看起来样式太多，太乱了」。实现：#ppStatusPanel 面板内嵌套的 amber/emerald 色底块取消，警示行（琥珀文字色）与回执行（正文色）统一平铺一框，语义靠 ⚠/✓ 前缀+文字色区分，一个框一套样式。新增断言锁 v1118_status_panel.test.cjs/v1116 同步更新。 */
/* [v1120-panel-static] 2026-12-05 用户反馈「一直保持这个状态呀，不要过一会自己就切换成另外一个状态了……始终保持第一张图片那种状态有问题吗？逻辑上会有冲突吗？另外，里面的文字不要加粗」。处置：①v1116 宽限显示（6 秒并列+期满自动切换）整体退役——警示行「旧布局请重排」与回执行「已重排」同时常驻自相矛盾，面板内容改为只由当前状态决定、永不自动切换（重排成功⇒固定显示回执；签名不一致⇒显示警示并清旧回执）；②面板正文 font-weight 回归 normal，标题保持加粗。PP_STALE_GRACE_MS/ppRegenDoneAt/ppGraceTimer/ppScheduleGraceRender 全部移除。v1116 测试改退役锁、v1112/v1118 断言同步；新增 tests/v1120_panel_static.test.cjs（持有版本串）。 */
/* [v1121-recall-icon] 2026-12-05 用户要求「顶部工具栏 改径结果 换个图标」：#tlCalRecallBtn 由 clipboard（v1111 剪贴板）换为 result（柱状对比图：基线+三根柱，语义=改径面板的每段口径/长度/损失前后对比 ↑↓）；clipboard 图形保留在 ICONS 备用。新增 tests/v1121_recall_icon.test.cjs（持版本串）；v1111 测试断言同步移交。 */
/* [v1123-float-title] 2026-12-05 用户要求「改径重算 重排状态两个面板的标题文字跟灌溉参数面板的文字样式 大小统一」：#tlCalRecallPanel「改径结果」与 #ppStatusPanel「重排状态」的标题由 12.5px/#92400e/加粗 统一为 12px/#334155/不加粗（与 .ry-float-title「灌溉参数」标题同规格）。新增 tests/v1123_float_title.test.cjs（持版本串）；v1120/v1121 断言同步移交。 */
/* [v1124-component-valve] 2026-12-05 用户要求「箭头指向的主管跟支管连接的阀门改为一个组件，这个组件可以根据我的需要变换样式，在顶部绘图工具栏放一个组件调出面板，将来我可能有各种各样的组件，注意这个组件要进入清单统计」。实现：①组件注册表 RY_COMPONENTS（mod/inline-09.js，与 RY_VALVE 单一来源同处）——阀门组件 4 种样式（electric 电动阀=现状红⊗默认/ball 球阀/gate 闸阀/butterfly 蝶阀），ryValveCanvas/ryValveSVG 按 RY_COMPONENT_STYLE 分发，二级画布/三级简图/地图三处自动跟随；②样式选择全局持久化（localStorage runye_component_style，不进地块数据），工具栏新按钮 #ryComponentBtn（components 积木图标）→ ryComponentPanel 面板（改径结果同款外壳，样式预览点选）；③材料清单「分区电动阀」行名改为「分区+当前样式名」（autoFitRows zoneValve），数量/口径不变。新增 tests/v1124_component_valve.test.cjs（持版本串）。 */
/* [v1147-mountain-integration] 山地规划接入后的工具栏皮肤对齐：侧栏按分区与管路特性面板，制图区按在线地图文字工具栏。同步刷新独立页、导航与接收链缓存。 */
/* VERSION 沿革：v1239-remove-multiplot-ui（用户指令：「多地块规划功能取消了，大田规划页面里的左侧工具栏关于多地块的也没用了，也一并取消」。① 左工具栏「多地块 · 成组总览 / 总管与材料」分组 #ryCadGrpGr 整组删除（与 v1143 取消三级分组同款口径）：ry-cad-toolbar.js HOSTS 移除 grPipeSection 条目（#grSide 常驻成组管路页左栏，§6b 非 rail 三列网格兜底版面不回退）、GRP_FOR/ALL_GRPS 清理、VPS 保留；② 大田规划页「多地块编辑」抽屉面板 #ppPlotPanel 整节点删除（成组编辑 + 地块规划清单 + #ppCreatePlotGroup）；inline-18.js 摘除面板挂载/右缘抽屉标签 #ppPlotDrawerTab 创建与同步/ppPlotPanelToggle 开关/滚轮豁免；inline-13.js 摘除 renderPlotWorkflow 与成组按钮接线；ry-icons.js 清死映射；style-01.css 摘面板/标签专属规则与 rail 归零规则。数据兼容不动：#grPipeSection 成组管路页、groupFromLibrary、__runyeGroupEdit 旧工程兼容链路全保留；plot-editor.js 面板控件引用全带空值守卫自动静默。新增 tests/v1239_remove_multiplot_ui.test.cjs；v1143_batch/plot_transfer/toolbar_single_layer 断言同步。）→ */
/* VERSION 沿革：v1240-mtn-exclude-first（用户指令：「多地形规划页面中，顶部工具栏扣除面积按钮放在最左侧」——terrain/index.html 工具轨园区分组内 #mtnExcludeMode 从尾部（共享边吸附之后）移到第一位（工具轨最左、绘制道路之前），id/title 不变 ⇒ terrain-ui.js 接线零改动。改 CORE 内 terrain/index.html，按规矩抬 VERSION。新增 tests/v1240_mtn_exclude_first.test.cjs。）→ */
/* VERSION 沿革：v1241-terrain-nav-file（用户指令两处：①「多地形规划页点顶部导航文件按钮会跳到在线地图，大田规划页没这问题」——根因：terrain 页未加载 mod/inline-32.js（RyFileMenu），点击走 v402 退化逻辑跳主页=在线地图。修法：terrain/index.html 装载 ../mod/inline-32.js（面板 body 直挂动态创建，样式出自 runye-nav.css 本页已加载），并加页面标记 __ryTerrainPage 让菜单内 4 个地形导入动作本地直触文件选择器（fileSHP/fileBoundaryCSV/fileElevCSV/filePRJ），不再 window.open 新开页；其余动作缺模块时按既有口径 toast 降级。②「多地形规划导航栏左侧紧贴边框，其他页面都有一点距离，不在一套标准内」——根因：主页 .fn-inner 工具模式 padding:0 12px（style-01.css），整幅页同口径，terrain 页无内距规则。修法：terrain.css 补 .fn-nav .fn-inner{max-width:none;margin:0;padding:0 12px}。改 CORE 内 terrain/index.html、terrain.css、mod/inline-32.js，按规矩抬 VERSION。新增 tests/v1241_terrain_nav_file.test.cjs。）→ */
/* VERSION 沿革：v1242-consistency-reliability（统一存储成功、原子撤销、恢复几何与校准证据、净面积及交接高程判据；旧工程数据不清除。） */
/* VERSION 沿革：v1243-split-finish（折线分区始终显示结束栏，双击容差与管路一致；预览后明确确认，保存失败保留折线，成功退出绘制。另修复 drawCanvas 状态行 spCount/spGroups 残留引用——v1211 删变量漏删引用，每次重绘抛 ReferenceError 杀死绘制交互的后续反馈与结束路径；及同一分区重复切分时新块名称与既有分区重名——后缀自动顺延；切分失败提示按几何判据细分——未到边界/未穿过分区/自交/切成多块/窄条各自给出针对性操作指引。） */
/* VERSION 沿革：v1244-split-repick（折线分区两阶段视觉：未选目标 hover 高亮、选定后其余分区淡化；结束栏新增「重选分区」一键纠正选错目标，清折线回到选目标态；提示文案点明“这一下只选目标不落点”。） */
/* VERSION 沿革：v1245-mode-text-btn（用户指令「预览/工程模式切换还是用文字按钮更直观」：ry-icons BY_ID 删除 modePreview:'eye'/modeEng:'eng' 登记，两钮恢复文字；terrain.css 删模式钮 data-ry-icon 图标分支，激活态回归 .t-modebtn.on 深绿实底白字；v1185 ②a 测试同步 + 禁图标化回流断言。） */
/* VERSION 沿革：v1246-irrig-params-title（用户指令：左栏面板标题「二级 · 地块与灌溉参数」→「灌溉参数」——现在没有二级/三级之分了；设置对话框内同名 h4 与说明文案同步（inline-28），不再提“二级工具栏”。） */
/* VERSION 沿革：v1247-erji-text-cleanup（用户指令「其他页的标题也扫一遍，有没有带二级的」：全局清理用户可见的「二级」口径——角度浮层「回二级继续规划」→「返回继续规划」、生成施工图 title、三级管线理论查询「与二级联动」→「与灌溉参数联动」及同步按钮 title、代际校验报错/toast 去「二级」（v1053/v1117 断言同步）；移动端原型页「二级规划/三级规划」标签 →「分区规划/管线规划」；二级系统图.html（入口已删）title/h1/图框 →「供水首部系统图」。保留：terrain「二级加压」（泵系统概念）、过滤器型号「砂石+叠片二级」（产品名）。） */
/* VERSION 沿革：v1248-satbase-source（工作流定稿：在线地图只负责取地块，取完之后所有工作都在规划页完成。山地页新增两件事——①「卫星底图」：本地 Leaflet 垫高德卫星影像（pwa/vendor 已有，零新增依赖），按在线地图回传地块的投影原点（plot._cs local-wgs84@lat,lng，与高德瓦片同一 GCJ-02 网格）自动对齐，免人工配准；垫层零工具（pointer-events:none），画布缩放/平移经 canvasApplyView→getScreenCTM 像素级跟随，矢量叠绘（分区/管路/标注）始终压在影像上。②「图上取水源」：取水源模式把事件临时让给影像层，点选水源位置（可拖动微调）→确认后经 mountainLocalPoint 写入 state.mountain.sourcePin（与管网节点同一方案源坐标空间，配准过底图的方案不跑偏），画布绿针常显并纳入全览视野，画总管从这里起笔即可形成水路闭环第一节；支持删除标记、Esc 取消。分层 #mtnSatMap(z0)<#tCanvas(z1)<浮层(z5)<取水源条(z6)。） */
/* VERSION 沿革：v1252-pp-trunkpanel（用户指令「既然手绘总管跟动画演示功能都搬到规划页了，那原来在线地图右侧的面板，总管参数 管径反推也要搬到规划页，注意扬程反推跟管径反推都要搬到规划页的左侧面板」）。①index.html：新 details 组 #ryCadGrpTrunk「总管参数 · 管径反推」（#ppTrunkPanelHost 宿主 + #mapHeadCap 扬程上限块 + #mapOdProbeRun 反推块 + #mapOdDetailBox 明细容器，id 全部不变），#mapDemoBar 只剩演示 chips，script 加 mod/pp-trunk-panel.js（trunk-panel 之后、map-flow-demo 之前——绑定守卫协议：pp 先占用 __econBound/__ppProbeBound/__headCapBound，map-flow-demo setupEcon/setupHeadCap 见标记自动空跑，模块零改动）。②新增 mod/pp-trunk-panel.js：trunk-panel mount 到规划页（getEntry=plot.trunk 主干、常驻显示+2s 轮询、无总管空态提示），写库=v1251 口径（validate + RyPlotLibraryStore.update revision 库内+1 + 同步 __runyeImportedTrunk）；管径→反推扬程/扬程上限/逐组明细表规划页版（groups=tlResolveGroups（v1252 暴露到 window）|| tlManualGroups；applyCombo=AE 批量 + 总管写库 + tlMapGroupHydraulicsOf 流速校验 + 全量回滚 + tlPumpUpdateRun）。③inline-09：tlTrunkOdHost() 写入宿主 fallback——RyMapHost.trunkTargetReady()（v1252 新导出，地图有已保存总管目标地块）优先 → RyPpTrunkOdWrite → 回落 RyMapHost（单测 mock 不带 trunkTargetReady 照旧命中，零破坏）；tlApplyHeadCapAdvice / tlApplyEconCombo 共 6 处 setTrunkOd 调用点改走 tlTrunkOdHost()；tlResolveGroups 挂 window。④online-map：ensureTrunkPanel 见 __ppTrunkPanelOwnsPanel 早退（面板不再挂地图页）；RyMapHost 加 trunkTargetReady。⑤map-right-drawer DEFS 移除 trunk/econ 两卡（右缘只留「图层」，特判代码保留为死分支）。⑥online-map.css：.ry-trunk-panel 内容样式 scope 扩为 :is(#onlineMapSection,#pipePlanSection)，规划页加静态流式规则（不悬浮吸右下）。改 CORE 内 index.html、mod/inline-09.js、mod/online-map.js、mod/map-right-drawer.js、mod/online-map.css、sw.js，新增 mod/pp-trunk-panel.js 入 CORE 清单，按规矩抬 VERSION。） */
/* VERSION 沿革：v1251-pp-trunk（用户指令恢复二级页手绘总管：v194 移除的 trunk 模式回归，用户原话「地图在规划页可以显示了…没见到手绘总管的按钮」+「你要注意检查，原来在规划页自动生成支管跟滴灌带 然后手绘主管 节点 之后传递给在线地图 在在线地图中手绘总管 形成水路闭环 做动画演示，这条链路好用不，你别改来改去」——前提=既有链路零破坏，先核查全绿再动手）。①index.html 工具栏新增「手绘总管」data-mode=trunk 按钮（放「标水源」之后，ry-icons 不登记保持文字钮；整组态被 ppGroupEditBlocks 自动禁用——跨块总管仍去成组页，v844 口径不变）。②plot-editor：trunk 落点进 currentLine 草稿（无吸附/不进 ppUndo）+ 右键撤点复用 contextmenu + Esc 草稿丢弃/退出 + Enter/double 收线 ppCommitPlotTrunk + 草稿深棕 #7c2d12 渲染与段长提示 + ppSetMode 提示/cursor（7 处三元链）+ ppFinishCurrentLine 对 trunk 提前 return（切模式=丢草稿，不产生空 undo 点）。③★写库口径=唯一权威存储 plot.trunk（地块库）与在线地图完全互通：RyTrunkGeo.m2ll(autoSign 实测 ±y 符号，与 v1250 底图同一对齐链) 反投 GCJ-02 → RyTrunkSchema v2 组装（已有库=替换主干 points 保留非主干线/编号/参数；无库=新建单主干）→ validate 自查 → RyPlotLibraryStore.update（revision 冲突检查内置）→ revision=库内当前+1（对齐 online-map commitTrunks）→ 写成功后同步 __runyeImportedTrunk（三级页 tlAutoGenerate 总管输入判断+本页常驻显示）。双击收线第二击落点相邻 <0.5m 去重（v242 已知行为兜底）。④ppRender 常驻显示 __runyeImportedTrunk 主干（深棕粗线+起点进水口圆），画线中不重复画。零改动清单（用户关切链路）：online-map commitTrunks/发布链 tlGenerateDiagramToMap/演示链 map-flow-demo/主管 manualMain/三级 tlAutoGenerate 一行未动，既有 trunk_edit/trunk_history/map_flow_demo 等 20+ 回归测试全部保持原样。改 CORE 内 index.html、mod/plot-editor.js，按规矩抬 VERSION。） */
/* VERSION 沿革：v1250-pp-satbase（大田规划页工作流跟进第一步：卫星底图 + 标水源入口，mirroring v1248 减去模式交接——大田画布透明、事件全留画布，零交接。①新增 mod/pp-satbase.js：Leaflet 高德卫星影像垫层 #ppSatMap 铺在 ppCanvas 之下（canvas 每帧 clearRect 透明 ⇒ 影像透出），pointer-events:none 把平移/缩放/标水源点击全部留给画布；对齐口径 = 地块库 polyLatLng（权威 GCJ-02 环）当标尺 + RyTrunkGeo.autoSign 实测 ±y 符号，角点 ppCanvasToWorld→m2ll 反推视图范围，失败（no-geo-base/not-aligned/ambiguous 等）宁可无图不要错位图，#ppSatBar 短提示自动消失；ppRender 包装器尾部 hook RyPpSatbase.sync() 跟随画布任何重绘。②index.html 工具栏新增「卫星底图」ppSatToggle 与可见「标水源」按钮（data-mode=source 走 plot-editor 既有 ppState.mode 机制，旧隐藏按钮 v96 起被 verify_ry_tool 锁 display:none 不动），#ppCanvasWrap 内 canvas 之前垫 DOM。③style-01.css 垫层/状态条样式（无 !important，scope 到 #pipePlanSection）。改 CORE 内 index.html、mod/plot-editor.js、mod/style-01.css、sw.js，新增 mod/pp-satbase.js 入 CORE 清单，按规矩抬 VERSION。） */
/* VERSION 沿革：v1249-mtn-flow-demo（工作流定稿第二步：规划页内直接演示轮灌，不再回传在线地图。山地页新增 terrain/mountain-flow-demo.js——只读 state.mountain.network 拓扑图 + RyMountainNetworkFlow 的逐组段流量，不重复找路、不碰持久化；渲染与在线地图 #mapDemoChips 同款的圆点分组条（组号/▶轮播/■退出）+ 水力浮卡（本组流量/最不利扬程/逐段外径），SVG 动画层按活动组高亮管段（总管/主管/支管三级蓝）+ 蓝色虚线沿流向流动 + 端点涟漪，本组分区高亮、其余淡化（同 v1244 两阶段视觉）。水路未闭环时按 networkFlow 错误码给针对性提示；方案变化后演示自动重建或停止。动画层在 drawCanvas 的 svg.innerHTML 覆盖后由 refresh 显式补回，摒弃 MutationObserver 避免自身 appendChild 死循环。） */
/* VERSION 沿革：v1275-econ-apply-demo-sync（用户实测「管径反推面板展开，选合适管径点『用』，
   应按选择的参数改变总管/主管/支管管径，动画演示卡相应跟着更新」。根因：规划页
   pp-trunk-panel.js 的 applyCombo 改完口径只重算水泵、没重建 flowPresentation 发布快照，
   而演示卡读的就是冻结结果（含口径签名），所以停在旧口径不动；且点中当前口径那行时
   changes 为空直接跳过＝点了没反应。修：①口径无变化时也按当前口径重建快照+刷新卡；
   ②应用成功后 syncAdviceBaseline + tlAutoGenerate({publishToMap:true,stay:true}) 重建快照
   并刷新演示卡（stay 防跳页）；③回滚后再重建一次快照，卡不停在回滚结果上。改 CORE 内
   mod/pp-trunk-panel.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1279-split-trunk-probe-status-retire（用户两条指令：
   ①「大田规划页中 左侧面板，总管参数 管径反推，拆开做两个折叠区 一个是总管参数
   一个是管径反推」——index.html 原 v1252 合并组 #ryCadGrpTrunk 拆成两个独立 details：
   #ryCadGrpTrunk「总管参数」只留 #ppTrunkPanelHost；新组 #ryCadGrpProbe「管径反推」
   装 分区扬程上限（#mapHeadCap）+ 管径→反推扬程（#mapOdProbeRun），控件 id 全部不动
   （引擎绑定/既有测试零改动），两组默认展开（沿 v1258 入口可见口径）；
   style-01.css 的 .map-head-cap/.map-od-probe 文字规则随节点迁到 #ryCadGrpProbe。
   ②「现在的逻辑不一样了，因此重排状态这个卡片没什么意义了，取消吧，工具栏的按钮
   一并取消吧」——index.html #ppStatusBtn 按钮删除，plot-editor.js window.ppStatusPanel
   面板（v1118 建）整体退役，refresh/bump 五处调用点摘除；签名比对与异代清空由
   ppRender 尾部 v1054 自动重算段承担（数据唯一性语义不回退）；ppRegenReceipt 保留
   写入无显示出口；ry-icons BY_ID 摘 ppStatusBtn 映射；操作指南两处文案同步；
   tests/v1052 ③ 改退役防回潮锁，新增 tests/v1279_split_trunk_probe_groups 5 条。
   改 CORE 内 index.html、mod/plot-editor.js、mod/style-01.css、mod/ry-icons.js、
   操作指南.html，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1284-bg-btn-toolbar（用户截图指令：制图区右上角孤立的背景色切换按钮移到顶部工具栏最右侧，与其余按钮同排同皮肤；改 CORE 内 mod/inline-18.js、mod/style-01.css、mod/plot-editor.js，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1285-palette-end（用户截图指令：工具栏靠左的分区填充色板按钮换成调色盘造型，与背景色切换按钮并排挪到工具栏末尾；改 CORE 内 mod/inline-18.js、mod/style-01.css，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1286-trunk-single-head（用户截图指令：大田规划页左栏「总管参数」保留一个标题，隐藏内层「总管参数设置」重复标题但保留全部内容，折叠/展开统一由外层 details 承担；改 CORE 内 mod/online-map.css，按规矩抬 VERSION。）→ */
/* VERSION 沿革：v1287-two-tone-zones（用户指令：分区四色太花，改为灰/彩两色交替；新增相邻分区必异色规则（棋盘取色）；改 CORE 内 mod/plot-palette.js、mod/plot-editor.js、mod/map-flow-demo.js、mod/inline-18.js、mod/style-01.css，按规矩抬 VERSION。）→ */
/* v1291-gray-lighter（用户指令「分区颜色填充的灰色再浅一些」：中性灰 #9aa0a6→#b7bdc3，plot-palette 唯一色源 + plot-editor/map-flow-demo 回退字面量同步 + version-hash 重派生） */
/* v1290-flow-valve（用户要求：规划页轮灌演示总管/主管水流动画提亮、虚线加粗加快；分区阀门改「圆体+手柄」并绕阀心转动） */
/* [v1374-terrain-component-grid-stage1] 2026-12-24 多地形有效块与分块网格分区阶段 1：
   改了 CORE 白名单内 terrain/mountain-zone-geometry.js 的内容（契约 b0.2→b0.3：
   独立 arrangement + 半边遍历取面、世界坐标几何指纹 id、IoU≥0.9 继承旧 id），
   按「改 CORE 内文件内容必抬 VERSION」规矩抬号。CORE 白名单本已含该文件，
   且 versionedCoreFallback() 以 key() 去 query 匹配裸路径 + SHA-1 校验 ?v=，
   离线链路有效，白名单结构不动。 */
/* [v1375-terrain-component-grid-stage2] 2026-12-24 多地形有效块与分块网格分区阶段 2：
   改 CORE 内 terrain/mountain-zone-geometry.js（b0.3→b0.4：共享 arrangement + 时间预算、
   gridPartitionComponent、componentId 校验与跨块隔离）、terrain/terrain-ui.js、
   terrain/terrain.css，按规矩抬 VERSION。 */
/* [v1376-terrain-component-grid-stage3] 2026-12-24 多地形有效块与分块网格分区阶段 3：
   改 CORE 内 terrain/mountain-zone-geometry.js（b0.4→b0.5：componentChangeReport）、
   terrain/terrain-ui.js（扣除变更事务守卫 mountainAssertComponentsSafe、三态状态、
   「需重排」标记），按规矩抬 VERSION。 */
/* [v1377-terrain-hydraulic-grid] 2026-12-24 多地形分块阶段 4 水力布局网格尺寸模式：
   改 CORE 内 terrain/mountain-zone-geometry.js（b0.5→b0.6：gridPartitionComponent
   支持 tapeLenM×manifoldLenM 固定步距定格、参数校验 fail-closed）、terrain/terrain-ui.js
   （尺寸模式下拉、带长/支管长输入、覆盖不混存）、index.html、terrain.css，按规矩抬 VERSION。 */
/* [v1378-terrain-zone-delete] 2026-12-24 多地形补「删除分区」入口（用户现场反馈）：
   块网格工作流下未挂块的旧分区无删除手段、永久挡住生成；工具栏新增 #mtnDeleteZone
   （锁定/已接阀门守卫、事务可撤销），生成失败文案错误码去重计数并指路。 */
/* [v1379-terrain-tape-side2] 2026-12-25 用户口径修正：滴灌带长度输入为单侧长度，
   支管双侧出带 ⇒ 行方向格长 = 单侧 × 2（内核 b0.6→b0.7，签名加 side2 作废旧水力签名）；
   UI 标签改「滴灌带长度（单侧）」，成功提示带单侧/实际格长。
   同版并入修复：地图投影大坐标（百万级）下贴边分区的 orient 浮点噪声曾被零容差
   crossesProperly 误判成「真穿越」⇒ 假报 outside-site/outside-component；
   locate 贴边容差与 geometryOutside 穿越容差改为随坐标量级缩放（真越界仍 fail-closed）。 */
/* [v1380-plot-delete-current] 2026-12-25 用户拍板补规划页「删除当前地块」入口：
   地块库面板（含删除按钮）v806 已删、地图页 × 不管工作台正开着的地块 ⇒ 旧设计
   「存不下（回传守卫拦）又删不掉」死结。#ppDeleteCurrentPlot（confirm 确认，不可撤销）：
   库记录 + 画布设计（runyeDiscardCurrentDesign，与回传交接同套复位）+ 锚点一起清；
   地图页 × 删到工作台正开的地块时同步丢弃画布。 */
/* [v1381-plan-srcdist-retire] 2026-12-25 用户指令「参数面板改下细节」：①悬浮面板
   「水源距离」输入退役删除——水路传送距离由手绘总管/手绘主管与自动生成的支管几何
   直接算得，手填值无意义；同步除名四处登记面（inline-28 设置页参数集 PLAN_DEFS、
   plot-editor 方案库 IDS（10 项→9 项）、inline-33 持久化白名单 SPECIAL_IDS（收回）、
   runye-ai-plan FIELDS/ALIAS/prompt/锁定列表/变更清单）；读取点 inline-09
   readNumber('planSrcDist',0) 保留（缺失回退 0，水力签名零改动，v1107 契约锚定），
   inline-11 死监听块摘除；旧存档残留键经 getElementById 判空跳过。②「目标分区面积」
   改名「分区面积」（悬浮窗口径，id/设置页不动）。api/ai-irrigation.js 与手机预览页
   不动（isNum 守卫缺字段安全；手机页自有同名输入另行口径）。 */
/* [v1382-map-tip-corner-idle-grab] 2026-12-25 用户截图反馈两件事：①地图页左下黑色
   提示条遮挡绘图信息 → 移到右下角（.tip left:auto;right:14px，首访 PWA 安装条在场时
   上抬让位），文案全面精简（绘制中/空闲/完成保存/清空重画四条，每条一句话说中心思想）；
   ②不绘制地块时应显示小手、可拖动平移 —— 探针实锤空闲态光标本是 grab（Fresh load），
   用户真机异常 = 某模式退出路径漏掉 dragging.enable（Leaflet 摘 .leaflet-grab ⇒
   箭头+拖不动），双保险修复：CSS :not(.drawing):not(.placing-node):not(.placing-
   reservoir) 强制 grab/grabbing（各模式专属 crosshair 规则不受影响）+ JS 空闲拖拽
   1s 巡检守卫自动纠正漏 enable；syncBottomMapHints 相应简化（tip 右移后与左侧
   常驻帮助不再同列，hint 固定 bottom:50px）。 */
const VERSION = 'v1384-area-tip-transparent';
const BASE = new URL('./', self.location.href);
const PREFIX = 'runye-pwa-' + BASE.pathname + '-';
const CORE_CACHE = PREFIX + VERSION + '-core';
const RUNTIME_CACHE = PREFIX + VERSION + '-runtime';
const CORE = [
  /* [插件化阶段一 2026-10-11] 插件体系静态资源。
     ★ 新增插件必须同步登记到本列表，否则 PWA 离线态取不到（在线仍可用：本 SW 为 network-first）。
     ★ 注意：key() 会抹掉 ?v= 查询串，因此带版本号破缓存与这里的登记互不冲突。 */
  "plugins.json",
  "core/bootstrap.js",
  "core/loader.js",
  "core/event-bus.js",
  "core/data-service.js",
  "core/plot-library-store.js",
  /* [v831] 地图总管数据契约 v2：所有 trunk 读取方都依赖它先加载。 */
  "core/trunk-schema.js",
  /* [v836] frame ↔ 世界米坐标换算：inline-09 的 tlFrameToWorld/tlFrameToGrid 转发到它。 */
  "core/coord-frame.js",
  /* [v872-snap-coupler-prio] 段总管生成器（纯几何）：inline-09 落 tlDiagramData.segTrunk、
     在线地图驳接点捕捉与扬程收口都消费它，先于 inline-09 装载。 */
  /* [v872-snap-coupler-prio] 在线地图轮灌演示（分组/连接校验纯函数 + Leaflet 图层），
     先于 online-map.js 装载（宿主 init 注入闭包上下文）。 */
  "mod/map-flow-demo.js",
  "mod/flow-publication.js",
  "core/irrigation-data-store.js",
  "core/terrain-bridge-store.js",
  "core/sprinkler-bridge-store.js",
  "core/measured-area-bridge-store.js",
  "core/cloud-design-binding-store.js",
  "core/economic-settings-store.js",
  /* [v1281] 管径档位+默认价目表唯一出处（inline-09 / material-table / inline-28 / terrain 总设置共用） */
  "mod/econ-defs.js",
  /* [v1282] 地块分区填充色板唯一出处（plot-editor 分区填充 / map-flow-demo 圆标 /
     inline-18 工具栏切换按钮共用；四组样式，默认雾霭海岸色，localStorage 记忆） */
  "mod/plot-palette.js",
  "core/storage-guard.js",
  "core/drawing-design-model.js",
  "core/drawing-design-legacy-adapter.js",
  "core/drawing-design-level3-adapter.js",
  "core/drawing-design-group-adapter.js",
  "core/ui-shell.js",
  "core/runtime-guard.js",
  "plugins/hello-world/manifest.json",
  "plugins/hello-world/main.js",
  "plugins/archive/manifest.json",
  "plugins/archive/main.js",
  "plugins/archive/style.css",
  "plugins/bom/manifest.json",
  "plugins/bom/main.js",
  "plugins/bom/style.css",
  "plugins/case-lib/manifest.json",
  "plugins/case-lib/main.js",
  "plugins/case-lib/style.css",
  "plugins/pipe-optim/manifest.json",
  "plugins/pipe-optim/main.js",
  "plugins/calib/manifest.json",
  "plugins/calib/main.js",
  "plugins/calib/style.css",
  /* [v377] 水力校核壳迁移插件 */
  "plugins/hydraulics/manifest.json",
  "plugins/hydraulics/main.js",
  /* [v385] 管路拼装壳插件随四功能剥离下线（页面文件保留，恢复时把两行加回） */
  /* [v381] 智能规划壳迁移插件（独立窗口入口） */
  "plugins/ai-plan/manifest.json",
  "plugins/ai-plan/main.js",
  /* [v384] 喷灌成果壳插件（terrain 内核宿主，任务书 TASK_sprinkler-pipeline_20261012） */
  "plugins/sprinkler/manifest.json",
  "plugins/sprinkler/main.js",
  /* [v390] 四功能壳迁移插件：过滤系统 / 材料清单 / 轴测图 / 系统图（业务零改动，只接管导航入口） */
  "plugins/filter-system/manifest.json",
  "plugins/filter-system/main.js",
  "plugins/material-list/manifest.json",
  "plugins/material-list/main.js",
  "plugins/sys-view/manifest.json",
  "plugins/sys-view/main.js",
  /* [v397] 等高线解析插件（TASK_contour-dxf_20261012，DXF → 高程点 → 地形高差） */
  "plugins/contour-dxf/manifest.json",
  "plugins/contour-dxf/main.js",
  "plugins/contour-dxf/style.css",
  /* Main page local scripts required for case library, local/cloud adapter and undo. */
  "runye-case-library.js",
  "runye-case-library.css",
  "cloud-sync.js",
  "runye-undo.js",
  /* [v357] 单文件拆分产物 */
  "mod/inline-01.js",
  "mod/inline-02.js",
  "mod/inline-03.js",
  "mod/inline-04.js",
  "mod/inline-05.js",
  "mod/inline-07.js",
  "mod/inline-08.js",
  "mod/inline-09.js",
  "mod/plan-calc-render.js",   /* [v424-plan-calc-render] 扬程计算式与分解展示 */
  "mod/tl-header-layout.js",   /* [v423-header-layout] 三级简图标题换行与拖动布局 */
  "mod/material-table.js",   /* [v421-mat-table] 材料清单/材料表管理预缓存 */
  "mod/inline-10.js",
  "mod/inline-11.js",
  "mod/plot-editor.js",   /* [v420-split] 绘图编辑器 IIFE（自 inline-11 迁出，紧随其后加载） */
  "mod/inline-12.js",
  "mod/inline-13.js",
  "mod/head-system-svg.js",   /* [v422-head-system-svg] inline-14 的纯 SVG 核心 */
  "mod/inline-14.js",
  "mod/inline-15.js",
  "mod/inline-16.js",
  "mod/ry-diag.js",
  "mod/inline-17.js",
  "mod/inline-18.js",
  "mod/inline-19.js",
  "mod/inline-20.js",
  "mod/inline-21.js",
  "mod/inline-22.js",
  "mod/inline-23.js",
  "mod/inline-24.js",
  "mod/inline-25.js",
  "mod/inline-27.js",
  "mod/inline-28.js",
  "mod/inline-29.js",
  "mod/inline-30.js",
  "mod/inline-32.js",
  "mod/inline-33.js",   /* [v978] 设计输入自动持久化（fld_ 与 tl_ 快照还原） */
  "mod/ry-cad-toolbar.js",
  "mod/ry-icons.js",
  "mod/material-formulas.js",
  "mod/zone-geometry.js",
  "mod/flow-geometry.js",
  "mod/tl-polyline-geometry.js",
  "mod/tl-seg-trunk.js",
  "mod/ry-panel.js",
  "mod/ry-panel.css",
  "mod/online-map.css",
  "mod/trunk-snap.js",
  "mod/trunk-geo.js",
  "mod/trunk-size.js",
  "mod/econ-balance.js",
  "mod/trunk-edit.js",
  "mod/trunk-history.js",
  "mod/trunk-panel.js",
  "mod/online-map.js",
  "mod/map-right-drawer.js",
  "mod/style-01.css",
  "mod/style-03.css",
  "mod/style-05.css",
  "filter-system/filter-system.css",
  "filter-system/filter-system.js",
  "hydraulic-calc/design-core.js",
  /* [v1348 阶段2 规范校核] 均衡建议摘要共用（主页 index.html 同步标签在用） */
  "hydraulic-calc/compliance-check.js",
  "hydraulic-calc/hc-core.js",
  "hydraulic-calc/hydraulic-calc.css",
  "hydraulic-calc/hydraulic-calc.js",
  "hydraulic-calc/hydraulics-wasm.js",
  "hydraulic-calc/native-bridge.js",
  "hydraulic-calc/pipe-path-loss.js",
  "index.html",
  /* [v1205-guide-gate] 使用前必读指南页：离线也要能读流程，收编 CORE。 */
  "操作指南.html",
  "plugin-admin.html",
  "runye-inverse-design.js",
  "runye-inverse-design.css",
  /* [v974-terrain-split 2026-11-05 用户指令] runye-terrain.js/css 随地形模块剥离归档
     至 feature-archive/地形模块/（主程序不再加载；4 个 RyTerrain 消费点有存在性守卫，
     高差回退手填 fld_dh/tl_dh）。terrain/ 独立页四件与 core/terrain-bridge-store.js
     保留：独立页仍是在线功能入口，在线地图「回传地形」经桥跳独立页。 */
  "runye-ai-plan.js",
  "runye-ai-plan.css",
  "manifest.webmanifest",
  "modeling/workspace.css",
  "pipe_optim_ui.js",
  "pwa/icons/apple-touch-icon.png",
  "pwa/icons/icon-192.png",
  "pwa/icons/icon-512.png",
  "pwa/icons/icon-maskable-512.png",
  "pwa/offline.html",
  "pwa/pwa.css",
  "pwa/pwa.js",
  "pwa/vendor/LICENSE",
  "pwa/vendor/epanet/index.mjs",
  "pwa/vendor/epanet/slim/index.mjs",
  "pwa/vendor/images/layers-2x.png",
  "pwa/vendor/images/layers.png",
  "pwa/vendor/images/marker-icon-2x.png",
  "pwa/vendor/images/marker-icon.png",
  "pwa/vendor/images/marker-shadow.png",
  "pwa/vendor/leaflet.css",
  "pwa/vendor/leaflet.js",
  /* [v1219-guide-nav] runye-announce.js 公告弹窗按用户指令取消（弹窗太多打扰使用）：
     页面标签已摘、CORE 条目随之移除；模块文件保留，恢复 = 页面加回标签 + CORE 加回条目。 */
  "runye-dxf.js",
  "runye-entitle.js",
  "runye-member-ui.js",
  "runye-material-audit.js",
  "runye-geo.js",
  /* [v821 唯一页面] runye-hydraulics.html 独立页已删除，水力校核界面唯一落在 index.html#hydraulicsSection */
  "runye-hydraulics-core.js",
  "runye-hydraulics-page.js",
  "hydraulics-main.css",
  "runye-landing.html",
  "runye-map-enhance.js",
  "runye-map-partition.js",
  /* [v821 唯一页面] runye-map-measure.html 独立页已删除，在线地图唯一落在 index.html#onlineMapSection */
  "runye-mobile-map-preview.css",
  "runye-mobile-map-preview.html",
  "runye-mobile-map-preview.js",
  "runye-mobile-partition.js",
  "runye-mobile.css",
  "runye-mobile.js",
  "runye-nav.css",
  "runye-nav.js",
  "runye-theme.css",
  "runye-typography.css",
  "terrain/index.html",
  "terrain/mountain-basemap.js",
  "terrain/mountain-zone-geometry.js",
  "terrain/mountain-network-draft.js",
  "terrain/mountain-flow-demand.js",
  "terrain/mountain-network-flow.js",
  "terrain/mountain-flow-demo.js",
  "mod/pp-satbase.js",
  "mod/pp-trunk-panel.js",
  "terrain/mountain-pipe-sizing.js",
  "terrain/mountain-head-loss.js",
  "terrain/mountain-drawing.js",
  "terrain/mountain-network-hydraulics.js",
  "terrain/terrain-core.js",
  "terrain/terrain-ui.js",
  "terrain/terrain.css",
  /* [v1281] 山地精简设置面板退役：多地形规划设置并入总设置弹窗（terrain/index.html
     装载 mod/inline-28.js + mod/style-05.css + mod/econ-defs.js，均已在 CORE）。 */
  "terrain/mountain-geotiff.js",
  /* [v1344] v1332 搬迁收尾：主页 index.html:2994 装载 mountain-fittings.js（管件损失），
     补收编进 CORE——契约 ④ 检出的唯一漏项。 */
  "terrain/mountain-fittings.js",
  "core/mountain-plan-assembly.js",
  "core/mountain-plan-contract.js",
  "tl-workspace/tl-auto-edits.js",
  "tl-workspace/tl-edit-pipes.js",
  "tl-workspace/tl-nodes.js",
  "tl-workspace/tl-path-measure.js",
  "tl-workspace/tl-workspace.css",
  "tl-workspace/tl-workspace.js",
  /* [v1217-l2-lazy-panels] 按需注入器与登记表（TASK_首屏按需_20261219.md）：追加进 CORE
     （离线壳保障 + ci_check_static notCached 闸门要求；只追加，不重排既有条目）。 */
  "core/defer-scripts.js",
  "core/defer-manifest.js",
  /* [v1366-design-input-retire] 升 VERSION 刷新 CORE：一级参数页（标准分区预设 #designInput + 网络示意图宿主）彻底退役——估算 UI 全删、compute() 保留为材料清单引擎、7 个活参数迁入大田规划隐藏参数仓 designInputStore。 */
  /* [v1367-inverse-guard-fallback] v1366 深度审计收口：① runye-inverse-design.js——tl 作用域「应用长度方案」路径 el('fld_tapeSpacing')/el('fld_tapeLen') 等 6 处无守卫直读直写，元素已删必抛 TypeError（真险，活路径）；加 numSafe/setVal 守卫，plan 死分支（v437 已无入口）num('fld_tapeOD')→numSafe(16)。② inline-09.js compute() 三个回退值对齐退役前 HTML 常量（git 45070a30）：fld_tapeSpacing 1.2→0.8、fld_emitterFlow 2→0.8、fld_mainPipeLen A→200——无图面场景材料清单 BOM 回退量此前与退役前口径漂移。 */
  /* [v1368-statusbar-names] v1367 深挖续：状态栏 NAMES 补 4 条历史漏项（onlineMapSection 在线地图/grPipeSection 多地块管路/terrainSection 多地形规划/hydraulicsSection 水力校核）——缺条目时底部状态栏显示裸 id，自 v357 拆分起一直如此（对照退役前快照确认非 v1366 误删）；index.html ryStSection 静态兜底文案「标准分区预设」→「在线地图」。tests/v1368_statusbar_names 13 断言锁定（含 designInput 不回流）。 */
  /* [v1369-label-tweak] 2026-12-23 用户指令截图文案微调：左栏「灌溉参数库」→「参数库」（标题 :848 + 操作说明 ppParamNote :1214）；「区际扬程差上限」→「扬程差值上限」（label :2818 + inline-09:3404 报错 reason 同步）。历史注释保留原称。 */
  /* [v1370-pipe-copy-unify] 2026-12-23 交互深挖实锤：「生成管线图」手动按钮早已下线（管线图改自动链生成，手动重排唯一入口=「更新管路」），但 31 处运行时文案仍教用户去找不存在的按钮。按用户逐类拍板统一：①死引导 5 处（三级/系统简图空态「点击上方生成管线图」、inline-07 经济面板、inline-12 恢复 toast、在线地图 hint）→「管线图自动生成；改动后用『更新管路』重排」；②发布同步 alert 9 处（inline-09:5121-5192/2637/3147/3563/6039）→「请用『更新管路』重排管线后重试」；③状态描述 13 处 →「管线图生成后/完成管线规划」；④清尸体：inline-18 ppGenerate:'▣' 死图标映射删除、三级区副标题改「管线自动生成」。注释保留原称；tests/v1053/v1083 断言同步演进；tests/v1112/v1128 锁的 plot-editor 回执文案不在本批范围。 */
  /* [v1371-retire-da-member-switch] 2026-12-24 用户拍板「孤岛网页彻底剥离，会员按方案收口加开关」：①数字农业板块 29 文件整体剥离（peanut-tool.html / 数字农业.html 跳转壳 + 根级兼容壳 qicai-huasheng/ lajiao-zhibao/ decision-engine/ + digital-agriculture/ 本体 6MB，外部零引用、eslint 忽略条目同步清）；tests/irrigation_bridge 重写为防回流锁（板块文件不得存在 + 主入口/导航/插件清单零引用）。②会员收口（保留可恢复）：runye-entitle.js 加 MEMBER_NET_ENABLED=false 网络总闸（entFetchAllowed 短路 syncMemberConfig/callServer 两处云端 fetch，MEMBER_GATE_ENABLED 声明不动）；core/loader.js controlUrl 消费 plugins.json 新增 memberEnabled 开关（false=跳过云端插件控制请求，controlEndpoint 原值保留）；恢复会员 = entitle 两开关改 true + plugins.json memberEnabled 改 true。member-ui「登录与云同步」弹窗是云同步活功能入口，保留不动。 */
  /* [v1372-ppside-align-10px] 2026-12-24 用户指令「大田规划页左侧面板所有文字左侧对齐，参数名字别加黑」：mod/ry-panel.css 六处统一到左缩进 10px 基准线——①.pp-recipe-status padding 0 12px→0 10px（全栏唯一异类）；②.pp-recipe-lib-name font-weight 600→400（「参数名字别加黑」实锤）；③.pp-zone-cal-row 两处宿主（#pipePlanSection 与 #ryCadSide 前缀）text-align center→left + padding:0 10px（分区管径明细表）；④#ppZoneCalHead 两处 font-weight:400 覆盖删除（回归灰条 600 体系，明细头 .pp-zone-cal-header 400 保留）。探针仲裁：空态提示 pp-recipe-lib-empty 折行「第二行顶格」经 Range rects/逐字符 rect/像素扫描三方法交叉实测两行均 x=10 渲染正确，无法在当前代码复现——判定为真机 SW 缓存旧 CSS 所致（旧版 status 12px 异类+明细表居中+lib-name 加粗正是截图不对齐来源），刷新新版本后自然消除。改 CORE 内 mod/ry-panel.css，按规矩抬 VERSION。 */
  /* [v1373-terrain-panel-flatten] 2026-12-24 用户指令「多地形规划左侧工具栏不要用多种规则，多种嵌套要取消，面板尽量扁平化，样式完完全全跟大田规划页一样——面板宽度/上下左右间距/拖抓条」。探针审计（tmp/_probe_v1373_audit.cjs）两栏逐项对比后施工：①上下左右间距归零——#terrainSection .t-body padding 8px 10px 8px 8px→0（大田 #ryCadSide fixed 贴屏左缘零留白），v1363 引入的 --t-body-pl 变量从未声明恒吃 fallback 8px 属花活，连同算式一并清除；②拖拽把手对齐大田——.t-grip top:0→34px（大田 #ryCadWGrip top:34px，竖条屏幕 y 两页完全相同，探针实测双页 x=311 y=71 逐像素一致）、left 算式=栏宽-7px（大田贴栏内右缘同式；v1363 曾禁 -7px 是「漏加 padding」语义，padding 归零后语义翻正）、terrain-ui gripMax 上限 GRIP_MAX 520→大田同式 46vw-16（GRIP_MIN 220/CANVAS_MIN 360 保留）；③栏边框统一 #d7dddf→#cfdcd4（大田栏边框色）、左栏按钮边框 #cbd5e1→#cfdcd4、hover #eef2f6→大田 pp-btn 口径 #f6f8f7/#173f2d；④扁平化——summary 灰条 sticky 悬停取消（大田灰条随滚动走，details 折叠交互保留）、.t-cardbody 与 .t-topblock padding 6px 10px→0 10px（大田通栏口径，行距由 .t-sprow margin 供给）；⑤多种规则清理（探针实测 0 命中的死规则全删）——.t-card 基础版+.t-card h2 两三行（左栏 9 卡全走 t-fold 平铺版）、.t-spgroup 绿字色条旧版（被灰条版全值覆盖）、嵌套折叠卡 details.t-fold details.t-fold 5 条（DOM 嵌套数=0）、body.t-page 死宿主分支 5 处（独立页退役为重定向壳不装载本 CSS）、.t-btncol gap 双定义收敛为一条。默认栏宽 318 与大田 W_DEF 一致未动。tests/v1225_grip_unify（top:34px/-7px 算式/padding:0/--t-body-pl 不回流）与 tests/v1162_terrain_panel_font（断言宿主 body.t-page→#terrainSection + 死宿主不回流）断言演进。改 CORE 内 terrain/terrain.css、terrain/terrain-ui.js，按规矩抬 VERSION。 */
  /* [v1365-satpick-remove] 升 VERSION 刷新 CORE：工具轨「图上取水源」按钮撤除（与「标记水源」重复，用户拍板）；取水源模式函数族守卫保留。 */
  /* [v1364-terrain-toolbar-align] 升 VERSION 刷新 CORE：多地形规划工具轨模式钮 32→28（34px 轨内容区裁切修正）+ 图纸下拉 select 统一 28px 高。 */
  /* [v1363-terrain-grip-align] 升 VERSION 刷新 CORE：多地形规划拖拽把手定位漏加 .t-body padding-left 8px 致与边线分离，竖条修正到压在边框中心线上。 */
  /* [v1362-terrain-import-nav] 升 VERSION 刷新 CORE：多地形规划页边界导入 3 个文件导入按钮撤除，导入统一收进导航栏「文件 ▾」菜单；隐藏文件选择器保留。 */
  /* [v1358-panel-defaults] 升 VERSION 刷新 CORE：反推结果列表化 + 明细/总管参数默认折叠 + 两悬浮面板默认右下。 */
  /* [v1357-panel-controls-11px] 升 VERSION 刷新 CORE：左栏全部按钮/输入框/下拉统一 11px。 */
  /* [v1356-head-cap-inline] 升 VERSION 刷新 CORE：结果文案 11px 面板统一口径 + 应用按钮横排。 */
  /* [v1355-file-cors-fix] 升 VERSION 刷新 CORE：file:// 下跳过 ESM 插件链与 /entitle 跨域请求。 */
  /* [v1354-file-map-fix] 升 VERSION 刷新 CORE：修复 file:// 下底图早于 gaodeSat 定义调用导致的永久空白。 */
  /* [v1353-recursion-fix] 升 VERSION 刷新 CORE：read→eff→worstPath→routesAll→read 递归闭环修复。 */
  /* [v1352-shoelace-local] Shoelace UI 组件本地化：消除 215 个 jsdelivr CDN 动态 chunk
     请求（原首屏 DCL 2.3~5.9s，本地化后稳定 ~1.1s），并打成经典 IIFE 单文件以支持
     file:// 直开（ESM 本地文件会被 CORS 拦）。主题与 4 个图标入 CORE 保离线壳；
     695KB 的 shoelace.bundle.js 与主题、图标一并入 CORE 保离线壳，VENDOR 名单保持不变。 */
  "pwa/vendor/shoelace/light.css",
  "pwa/vendor/shoelace/shoelace.bundle.js",
  "pwa/vendor/shoelace/assets/icons/droplet.svg",
  "pwa/vendor/shoelace/assets/icons/diagram-3.svg",
  "pwa/vendor/shoelace/assets/icons/layers.svg",
  "pwa/vendor/shoelace/assets/icons/grid-3x3.svg"
];
const LEAFLET_CDN = 'https://unpkg.com/leaflet@1.9.4/dist/';
const LEAFLET_FILES = ['leaflet.js','leaflet.css','images/layers.png','images/layers-2x.png','images/marker-icon.png','images/marker-icon-2x.png','images/marker-shadow.png'];
const CORE_URLS = new Set(CORE.map(path => new URL(path, BASE).href));
/* ===== [v628 2026-10-20] 版本无关的「静态大件」缓存 =========================
   现象（用户反馈）：后台打开就报「后台连接失败：CloudBase 初始化失败」。
   根因（完整链路）：
     ① `pwa/vendor/cloudbase-js-sdk-3.8.2.bundle.js`（787KB）**不在 CORE 白名单**，
        只会在被请求时落进 RUNTIME 缓存；
     ② `RUNTIME_CACHE = PREFIX + VERSION + '-runtime'` 是**版本作用域**，
        而 activate 会把 `PREFIX*` 里除当前 CORE/RUNTIME 之外的缓存全删掉
        ⇒ **每发一个版本，这份 787KB 就被清掉**，下次打开必须重新从 GitHub Pages 拉；
     ③ `cloud-sync.js` 的 `cloudInit()` 只等 SDK **10 秒**就判定 `sdk_not_loaded`。
     ⇒ 网络稍慢（国内访问 Pages 很常见）就必然失败，而且**发版越勤越容易复现**。
   处理：给这类「内容不变的大件」单独一个**跨版本保留**的缓存，并**缓存优先**。
     · 不放进 CORE：CORE 的 install 是原子 `addAll`，塞一个 787KB 进去会明显抬高
       「一次失败就整包不更新」的概率，得不偿失；
     · 放这里：第一次下载后可跨版本长期复用，发版不再重复拉。
   ========================================================================== */
const VENDOR_CACHE = PREFIX + 'vendor';
const VENDOR = ['pwa/vendor/cloudbase-js-sdk-3.8.2.bundle.js'];
const VENDOR_URLS = new Set(VENDOR.map(path => new URL(path, BASE).href));

/* [v1202-lazy] 版本化资源缓存（stale-while-revalidate）。
   为什么能缓存优先：RUNTIME 走 local() 网络优先且 key() 剥查询串，版本换了键没换，
   直接改缓存优先会「发版卡旧界面」。而带 ?v= 的 js/css 键里**含完整查询串**，
   版本一换键必换——缓存优先变得安全：
     · 命中缓存 → 立即回（毫秒级首屏），后台照常拉新版本写回缓存（SWR）；
       下一次刷新自然拿到新版（键 = ?v=新版本，旧键条目由 activate prune 掉）；
     · 未命中 → 等网络；HTML 仍走网络优先，导航永远拿最新文档。
   注意 VENDOR 分支在前：bundle 大件仍由 VENDOR（剥查询、跨版本保留）处理，
   不会落到这里。 */
const VERSIONED_CACHE = PREFIX + 'versioned';

self.addEventListener('install', event => {
  // Atomic install: retain the previous working worker if any required file fails.
  // [v435-skip-waiting] 预缓存全部成功后才 skipWaiting：新 SW 立即接管、配合 activate 的
  // clients.claim() 让刷新后的页面不再被旧 SW 的旧缓存投递（根治「改了样式看不到」的
  // 混合投递问题）；若预缓存失败则不接管，保留原子性。
  event.waitUntil((async () => {
    const cache = await caches.open(CORE_CACHE);
    await cache.addAll(CORE.map(path => new Request(new URL(path, BASE), {cache:'reload'})));
    await self.skipWaiting();
    /* [v628] 大件放在接管之后再补，且失败不抛出（不能因为它一个大文件把整次更新废掉）。
       关键：**缓存里已有就不再下载** —— 用 addAll 会每版重拉 787KB，等于没优化。 */
    try {
      const vc = await caches.open(VENDOR_CACHE);
      for (const path of VENDOR) {
        const u = new URL(path, BASE).href;
        if (!(await vc.match(u))) await vc.add(new Request(u, {cache:'reload'}));
      }
    } catch (e) { /* 下次页面加载时按需补进 VENDOR_CACHE */ }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CORE_CACHE && name !== RUNTIME_CACHE && name !== VENDOR_CACHE && name !== VERSIONED_CACHE) await caches.delete(name);
    }
    /* 内容哈希不等于发布 VERSION；保留未变资源，不能每次更新都清空。
       清旧式发布标签并按插入顺序限制历史条目，避免跨版本缓存无限增长。 */
    try {
      const vcache = await caches.open(VERSIONED_CACHE);
      for (const req of await vcache.keys()) {
        const v = new URL(req.url).searchParams.get('v');
        if (v && !/^[a-f0-9]{8}$/i.test(v) && v !== VERSION) await vcache.delete(req);
      }
      const retained = await vcache.keys();
      for (const req of retained.slice(0, Math.max(0, retained.length - 320))) await vcache.delete(req);
    } catch (e) { /* prune 失败不影响接管 */ }
    await self.clients.claim();
  })());
});
function key(url) {
  const result = new URL(url); result.search = ''; result.hash = '';
  if (result.pathname === BASE.pathname) result.pathname += 'index.html';
  return result.href;
}
async function save(request, response) {
  if (!response.ok || response.type === 'opaque' || /no-store/i.test(response.headers.get('Cache-Control') || '')) return;
  const url = key(request.url);
  if (CORE_URLS.has(url)) {
    await (await caches.open(CORE_CACHE)).put(url, response.clone());
    return;
  }
  // Only small static resources; never cache user uploads, APIs, tracking or map tiles.
  if (!/\.(?:html|js|css|png|svg|ico|woff2?)$/i.test(new URL(url).pathname)) return;
  const length = Number(response.headers.get('Content-Length'));
  if (!length || length > 2 * 1024 * 1024) return;
  const cache = await caches.open(RUNTIME_CACHE);
  await cache.put(url, response.clone());
  const entries = await cache.keys();
  for (const entry of entries.slice(0, Math.max(0, entries.length - 80))) await cache.delete(entry);
}
async function local(request, event) {
  try {
    const response = await fetch(request);
    if (response.ok) { event.waitUntil(save(request, response).catch(() => {})); return response; }
    const cached = await caches.match(key(request.url));
    if (!cached && request.mode === 'navigate' && (response.type === 'error' || response.status >= 500)) return caches.match(new URL('pwa/offline.html', BASE).href);
    return cached || response;
  } catch (error) {
    const cached = await caches.match(key(request.url));
    if (cached) return cached;
    if (request.mode === 'navigate') return caches.match(new URL('pwa/offline.html', BASE).href);
    throw error;
  }
}
async function versionedCoreFallback(request) {
  const url = new URL(request.url);
  const baseKey = key(request.url);
  if (!CORE_URLS.has(baseKey)) return null;
  const cached = await (await caches.open(CORE_CACHE)).match(baseKey);
  if (!cached) return null;
  const version = url.searchParams.get('v');
  // A fresh install preloads CORE without query strings. Never serve different
  // bytes under a content hash when recovering an offline versioned request.
  if (/^[a-f0-9]{8}$/i.test(version)) {
    const digest = await crypto.subtle.digest('SHA-1', await cached.clone().arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
    if (hash !== version.toLowerCase()) return null;
  }
  return cached;
}
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.href.startsWith(LEAFLET_CDN)) {
    const path = url.href.slice(LEAFLET_CDN.length).split('?')[0];
    if (LEAFLET_FILES.includes(path)) {
      event.respondWith(caches.match(new URL('pwa/vendor/' + path, BASE).href).then(cached => cached || fetch(request)));
    }
    return;
  }
  if (url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname) || url.pathname.endsWith('/sw.js')) return;
  /* [v628] 静态大件缓存优先：命中即回，不再先等网络。否则网络一慢，
     787KB 的 CloudBase SDK 迟迟不到，cloud-sync.js 等 10 秒就判「初始化失败」。 */
  if (VENDOR_URLS.has(key(request.url))) {
    event.respondWith((async () => {
      const cached = await caches.match(key(request.url));
      if (cached) return cached;
      const res = await fetch(request);
      if (res && res.ok) {
        try { const vc = await caches.open(VENDOR_CACHE); await vc.put(key(request.url), res.clone()); } catch (e) {}
      }
      return res;
    })());
    return;
  }
  /* [v1202-lazy] 版本化 js/css（带 ?v=）：缓存优先 + 后台更新（SWR）。
     放在 VENDOR 之后、local() 之前——VENDOR 兜大件，这里兜版本化常规资源，
     其余无版本串的资源仍走 local() 网络优先。HTML（navigate）不进本分支。 */
  if (request.mode !== 'navigate' && /\.(?:js|css)$/i.test(url.pathname) && url.searchParams.get('v')) {
    event.respondWith((async () => {
      const vcache = await caches.open(VERSIONED_CACHE);
      const cached = await vcache.match(request.url);   /* 键含完整查询串：版本变键必变 */
      const network = fetch(request).then(async res => {
        if (res && res.ok) { try { await vcache.put(request.url, res.clone()); } catch (e) {} }
        return res;
      }).catch(() => null);
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      const res = await network;
      if (res && res.ok) return res;
      const fallback = await versionedCoreFallback(request).catch(() => null);
      return fallback || res || new Response('', { status: 504, statusText: 'versioned resource unavailable' });
    })());
    return;
  }
  if (request.mode === 'navigate' || /\.(?:js|css|png|svg|ico|woff2?|webmanifest)$/i.test(url.pathname)) {
    // Online always uses the server so subsequent releases cannot get stuck on old UI.
    event.respondWith(local(request, event));
  }
});
