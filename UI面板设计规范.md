# 润野灌溉・UI 面板设计规范（v1）

> 本文档基于
> `index.html`
> /
> `runye-map-measure.html`
> /
> `runye-ai-plan.js`
> /
> `mod/plot-editor.js`
> /
> `tl-workspace`
> 的真实结构归纳，把项目里全部面板形态统一为一套可复用组件规范。
> 目标：
> **样式语言统一 + 交互（折叠 / 拖拽 / 记忆 / 层级）逻辑统一**
> ，治本于 "每个面板各自为政" 的现状。
> 现状结论：面板类型已齐全（6 族），缺的是统一规范。本文档只定规范、不迁移代码；落地时再按 "规范组件 → 逐个页面套用" 推进。



***

## 0. 六族面板总览



| 族 | 名称     | 常驻？ | 可折叠？     | 可拖动？     | 位置记忆？     | 典型实例                    |
| - | ------ | --- | -------- | -------- | --------- | ----------------------- |
| A | 四周固定条带 | 常驻  | 部分       | 否        | 否         | 顶导航 / 工具轨 / 左栏 / 状态栏    |
| B | 侧边面板   | 常驻  | 可折叠      | 可拖宽      | 宽度记忆      | 参数面板 / 结果面板 / 图层 / 分组面板 |
| C | 悬浮面板   | 触发  | 可折叠      | 可拖动      | 位置 + 折叠记忆 | 分区角度 / AI 智能规划          |
| D | 右键弹出   | 触发  | 否        | 否        | 否         | 图元右键 / 节点配件 / 管径面板      |
| E | 模态对话框  | 触发  | 否        | 否        | 否         | 设置 / 会员 / 登录            |
| F | 轻提示    | 瞬时  | 否        | 否        | 否         | Toast / 状态徽章            |
| G | 现代工具面板 | 触发  | 属性检查器可折叠 | 属性检查器可拖宽 | 宽度记忆      | 属性检查器 / 命令面板            |

**设计原则（跨族统一）**：



1. 同一件事只有一种做法 —— 折叠、拖拽、记忆各有且仅有一个通用实现。

2. 视觉语言来自现有 `--ry-*` token，新增 `--ry-panel-*` 专属 token，不新造色板。

3. 键盘可达 + 热区分双阈值 + 深浅色自动适配（沿用 `runye-theme.css` 的 `data-theme` 机制）。
   * **桌面（鼠标）≥ 28px**：`height` / `min-height` 不低于 28px，图标按钮不小于 24×24。
   * **触屏（`@media (pointer:coarse)`）≥ 44px**：所有可点元素升到 44px。
   * 例外：面板标题栏（`--ry-panel-head-h`）恒为 44px——它同时是拖拽/折叠把手。
   * ⚠ 原「全站 44px 最小热区」在桌面是纸面条款：v530 实测可见可点元素 44 个里 42 个 < 44px
     （导航 36、弹窗按钮 29、面板按钮 24）。硬拉 44 会让桌面版显著变松散，故改为双阈值，
     与「同一件事只有一种做法」不冲突：**同一个元素不同输入方式不同尺寸**。



***

## 1. 通用 token（新增，追加到 `runye-theme.css`）



```
:root{
  /* 面板外壳 */
  --ry-panel-bg:var(--ry-s-100);          /* 面板底色，跟随主题 */
  --ry-panel-border:var(--ry-s-300);
  --ry-panel-radius:0px;                   /* [v530] 全站扁平：style-01.css:3017
                                              body,body *{border-radius:0!important} 是唯一执行者，
                                              面板不声明圆角；仅圆点语义（border-radius:50%）豁免 */
  --ry-panel-shadow:var(--ry-shadow-md);
  /* 标题栏 */
  --ry-panel-head-h:44px;                  /* 标题栏高 = 最小热区高（唯一定义在 ry-panel.css 顶部 :root） */
  --ry-panel-head-bg:var(--ry-s-200);
  --ry-panel-head-fs:14px;
  --ry-panel-head-weight:600;
  /* 折叠 */
  --ry-panel-fold-w:28px;                  /* 折叠细条/箭头区宽 */
  --ry-panel-fold-arrow:16px;
  /* 拖拽条 */
  --ry-panel-grip-w:6px;                   /* 拖拽手柄宽 */
  --ry-panel-grip-hot:12px;                /* 命中热区宽 */
  --ry-panel-grip-color:transparent;
  --ry-panel-grip-hover:var(--ry-info);    /* 悬停高亮 */
  /* 尺寸 */
  --ry-panel-sidebar-w:280px;              /* 左侧栏默认宽（同 --ry-toolbar-w） */
  --ry-panel-result-w:300px;               /* 右侧结果面板默认宽 */
  /* 层级（z-index 阶梯，见 §7） */
  --ry-z-toolbar:100; --ry-z-sidebar:110; --ry-z-float:200;
  --ry-z-rightclick:300; --ry-z-modal:400; --ry-z-toast:500;
}
```

### 1.1 落地状态（v530 实测，别再照抄未落地的行）

| token | 实际落地 | 说明 |
|---|---|---|
| `--ry-panel-bg` / `--ry-panel-border` / `--ry-panel-head-h` | ✅ `mod/ry-panel.css` 顶部 `:root` | v530 收敛为唯一出处（下方「主设计参数面板」`:root` 里曾重复声明，`:root` 不是作用域，后写者全域生效 ⇒ 顶部 36px 从未生效，实测 44px） |
| `--ry-panel-head-bg` / `--ry-panel-fold-w` / `--ry-panel-grip-hot` / `--ry-z-float` | ✅ `mod/ry-panel.css` | 值与上表略有出入，以文件为准 |
| `--ry-panel-radius` | ❌ 全站圆角恒为 0 | 被扁平化 enforcer 压平；v530 已把 `style-01.css` 内 186 条无效 `border-radius` 声明删掉（209→23，余下全是 `50%` 圆点语义 + enforcer 自身） |
| `--ry-panel-sidebar-w` / `--ry-panel-result-w` | ❌ 从未定义 | 实际宽度由 `--ryp-input-col-width:372px` 与各页自身 `minmax()` 控制 |
| `--ry-panel-shadow` / `--ry-panel-grip-w` / `--ry-panel-head-fs` 等 | ❌ 未使用 | 需要时先落地再引用 |

> 命名规范：所有面板类统一前缀
> `ryp-`
> （Runye Panel），如
> `ryp-card`
> 、
> `ryp-titlebar`
> 、
> `ryp-fold`
> 、
> `ryp-grip`
> 。新写面板一律用前缀，不再散落
> `.pp-`
> /
> `.tl-`
> /
> `.at-`
> /
> `.smart-`
> 各自风格。



***

## 2. 族 A・四周固定条带

**定义**：钉在页面四边的常驻条带，承载全局导航 / 工具 / 状态。不参与折叠与拖动（个别工具轨可有 "收起为细条" 能力）。

### 组件构成



| 组件       | 类名             | 说明                                             |
| -------- | -------------- | ---------------------------------------------- |
| 条带容器     | `ryp-band`     | 固定定位：top/bottom/left/right + `--ry-panel-*` 外壳 |
| 工具单元     | `ryp-band-btn` | 44×44 最小热区、图标 + 文字、active/disabled 态           |
| 分隔线      | `ryp-band-sep` | 分组视觉分隔                                         |
| 折叠标签（可选） | `ryp-rail-tab` | 收起后贴边的细条，点击重新展开                                |

### 结构骨架



```
<div class="ryp-band ryp-band-top" data-ry-band>
  <div class="ryp-band-btn active"><svg …></svg><span>调网格</span></div>
  <span class="ryp-band-sep"></span>
  <div class="ryp-band-btn">…</div>
</div>
```

### 规范要点



* 唯一吸顶栏：`fn-nav` 已是 "唯一吸顶栏"，新条带不得再叠加第二根吸顶，统一由它承载。

* 已隐藏按钮（`display:none` 但保留 DOM + JS 引用的历史做法）——**规范不鼓励**：真不需要的功能应移除，避免契约探针永远数着幽灵按钮。过渡期保留但标记 `data-ry-ghost="1"`。

* 状态栏固定高度 `--ry-status-h:34px`，内容右对齐放 "制图标签 / 坐标 / 缩放"。



***

## 3. 族 B・侧边面板

**定义**：附着于工作区某一侧（左 / 右）的常驻面板，**可折叠 + 可拖宽 + 宽度记忆**。用于参数输入、结果展示、图层 / 分组、统计表。

### 组件构成



| 组件   | 类名             | 说明                        |
| ---- | -------------- | ------------------------- |
| 面板容器 | `ryp-card`     | 独立于工作区，`flex` 定宽列         |
| 标题栏  | `ryp-titlebar` | 44px 高、可整体点击折叠            |
| 折叠箭头 | `ryp-fold`     | 三角箭头，`.open`/`.closed` 旋转 |
| 折叠细条 | `ryp-rail-tab` | 收起后贴边的细条，点击重开             |
| 拖拽条  | `ryp-grip`     | 贴面板边缘，拖宽 / 双击恢复           |
| 内容体  | `ryp-body`     | 可滚动，`min-width:0` 防溢出     |

### 结构骨架



```
<aside class="ryp-card ryp-card-side" id="xPanel" data-ry-panel data-ry-collapsible>
  <div class="ryp-titlebar" data-ry-toggle>
    <span class="ryp-fold" data-ry-fold>▸</span>
    <span class="ryp-title">分区统计</span>
  </div>
  <div class="ryp-body" data-ry-body>…</div>
  <div class="ryp-grip" data-ry-grip data-ry-reset="双击恢复默认"></div>
</aside>
```

### 交互契约（通用实现，见 §6）



* **折叠**：点标题栏切换 `body.hidden`；箭头旋转；状态写 `localStorage[data-ry-panel-key+':folded']`。

* **拖宽**：拖 `ryp-grip` 改 `panel.style.width`；**没拖过不写任何变量走 CSS 回退宽**；拖过写 `localStorage`；双击恢复默认。

* 记忆键：`runye_panel_<id>`（沿用项目现有 `localStorage` 习惯）。

### 规范要点



* 左栏默认宽 `--ry-panel-sidebar-w:280px`；结果面板默认 `--ry-panel-result-w:300px`。

* 收起后必须留 `ryp-rail-tab` 细条（当前项目多处手动实现，统一收编）。

* 面板宽不得突破内容最小宽（`min-width` 守卫），防挤压画布。



***

## 4. 族 C・悬浮面板

**定义**：浮在工作区 / 地图之上，**可拖动 + 可折叠 + 位置 / 折叠记忆**。是产品特色（分区角度、AI 智能规划），最需要约束。

### 组件构成



| 组件        | 类名               | 说明                          |
| --------- | ---------------- | --------------------------- |
| 悬浮容器      | `ryp-float`      | `position:absolute`，相对工作区定位 |
| 标题栏（拖柄）   | `ryp-float-head` | `cursor:grab`，按住拖动          |
| 折叠按钮      | `ryp-float-fold` | 独立折叠钮（非整条标题栏）               |
| 内容体       | `ryp-float-body` | 可滚动                         |
| 缩放按钮组（可选） | `ryp-float-zoom` | 放大 / 缩小 / 适应                |

### 结构骨架



```
<div class="ryp-float" id="ryAnglePanel" data-ry-float data-ry-collapsible>
  <div class="ryp-float-head" data-ry-drag>
    <span class="ryp-float-title">分区角度</span>
    <button class="ryp-float-fold" data-ry-fold>▾</button>
  </div>
  <div class="ryp-float-body" data-ry-body>…</div>
</div>
```

### 交互契约（通用实现，见 §6）



* **拖动**：`data-ry-drag` 上的 `pointerdown → move → up`；`clamp` 在父容器内避免拖出视野；位置写 `localStorage`。

* **折叠记忆**：与拖位同 key（`runye_float_<id>`），JSON 存 `{l, t, folded}`。

* **多屏**：记录时同时存 "相对工作区坐标"（现有 `place(l,t)` 逻辑复用）。

* 层级固定 `--ry-z-float:200`，悬浮面板不得盖住模态对话框与右键菜单。

### 规范要点



* **不重叠**：同工作区最多 2 个悬浮面板，各自默认锚点错开（右上 / 右中），不做层叠管理。

* **记忆语义**：默认位置只在无记忆时写入，绝不覆盖用户拖过的位置（沿用现有 `ryAnglePanel` 原则）。

* AI 智能规划是 "大悬浮窗"（左历史 / 中对话 / 右成果 / 状态栏），按 `ryp-float` 规范收编，三栏拖宽逻辑保留为 `ryp-grip` 特例。



***

## 5. 族 D・右键弹出 / 族 E・模态 / 族 F・轻提示

### D・右键弹出

**定义**：选中图元后 `contextmenu` 触发，出现在指针处的小菜单 / 面板。



* 容器 `ryp-menu`：定位在 `e.clientX/clientY`，`clamp` 视口内，点空白 /`Esc` 关闭。

* 命中用**事件委托**挂 `document` 级 `contextmenu`，按 `data-ry-cm` 属性分发（复用现有 `[data-tl-src]`、改径菜单模式）。

* 层级 `--ry-z-rightclick:300`。

* 统一菜单项：图标（内联 SVG）+ 文字 + disabled / 危险态（危险项 `ryp-menu-item danger`，红字）。

### E・模态对话框

**定义**：居中弹层，遮挡全屏，必须 `role="dialog" aria-modal="true"`，可 Esc 关闭、可 Tab 陷阱。



* 容器 `ryp-modal`：半透明遮罩 `--ry-panel-shadow` + 中央卡片。

* 结构：`ryp-modal-head`（标题 + `ryp-modal-x` 关闭）× `ryp-modal-body`（可滚动）× `ryp-modal-foot`（左放 "恢复默认 / 说明"，右放 "取消 / 主操作"）。

* 层级 `--ry-z-modal:400`；打开时 `body` 锁滚动（`overflow:hidden`）。

* 设置页 `#rySetModal` 是标准范例：左 `ryp-modal-nav`（tab）+ 中部 `ryp-modal-body` + 底部按钮，全部沿用。

### F・轻提示



* Toast：`ryp-toast`，固定 `bottom:26px` 居中，`opacity/transform` 过渡，`--ry-z-toast:500`。统一 `atShowToast()` / `matFlash` 为一处 API。

* 状态徽章：`ryp-badge`（neutral/success/warn/danger/info 五态），沿用 `--ry-success/warn/…`。



***

## 5.5 族 G・现代工具面板（属性检查器 / 命令面板）

**定义**：面向 "选中即编辑" 与 "全局快速操作" 的两类现代工具面板。项目当前缺失，属**新增能力**，按规范先行定义、择机引入。

### G1・属性检查器（Property Inspector）

**用途**：选中图元（管线 / 节点 / 阀门 / 地块 / 分区线）后，在右侧显示该图元的属性并可就地编辑，改动实时同步到图面与计算。是对现有 "右键改径 / 节点配件面板 / 管段统计表" 这类散落编辑能力的**统一收编入口**。



| 组件  | 类名               | 说明                                 |
| --- | ---------------- | ---------------------------------- |
| 容器  | `ryp-inspector`  | 复用 `ryp-card` 外壳，右侧定位，可折叠 / 可拖宽    |
| 对象头 | `ryp-insp-head`  | 显示选中对象名 + 类型徽章，空选态显示 "未选择"         |
| 属性行 | `ryp-prop-row`   | 字段名 + 输入控件（复用现有 input /select/ 滑块） |
| 分组  | `ryp-prop-group` | 按类目分组（几何 / 水力 / 材料 / 标注）           |
| 主操作 | `ryp-insp-foot`  | 应用 / 重置该对象（可选）                     |



```
<aside class="ryp-inspector" id="ryInspector" data-ry-panel data-ry-collapsible data-ry-resizable>
  <div class="ryp-titlebar" data-ry-toggle>
    <span class="ryp-fold" data-ry-fold>▸</span>
    <span class="ryp-title">属性检查器</span>
    <span class="ryp-insp-type ryp-badge neutral">管线</span>
  </div>
  <div class="ryp-body" data-ry-body>
    <div class="ryp-insp-empty">点击图面上的管线 / 节点 / 地块查看属性</div>
    <div class="ryp-prop-group">
      <div class="ryp-prop-row"><label>管径</label><input …></div>
      <div class="ryp-prop-row"><label>管长</label><span>33.6 m</span></div>
    </div>
  </div>
</aside>
```

**交互契约**：



* 选中图元 → 面板显示其属性；点击空白 → 清空为 "未选择" 空态。

* 就地编辑 → 即时写回数据模型（等价右键改径 / 管段统计表改径），图面 + 水力 + 材料联动。

* 空态必须给引导文案，不做空白面板。

* 层级 `--ry-z-sidebar:110`（侧边属性，不高过悬浮 / 右键 / 模态）。

**与现有能力的边界**：属性检查器是 "常驻编辑入口"，右键菜单仍是 "上下文快捷动作"—— 两者共存，右键改径不删除，只是多一个常驻可编辑路径。改造落地时可先从管线（已有完整改径数据链）试点。

### G2・命令面板（Command Palette）

**用途**：`Ctrl+K`（或顶部搜索钮）唤起，模糊搜索并执行任意功能 —— 生成系统图 / 导出 DXF / 切换分区 / 回退 / 打开设置 / 跳转页面。功能多、层级深时是极佳导航入口。



| 组件   | 类名                  | 说明                                                   |
| ---- | ------------------- | ---------------------------------------------------- |
| 遮罩   | `ryp-palette`       | 顶部居中浮层，半透明遮罩 + 顶部搜索框，`--ry-z-command:350`（高于右键、低于模态） |
| 搜索框  | `ryp-palette-input` | 聚焦即用，`/` 或 `Ctrl+K` 唤起                               |
| 结果列表 | `ryp-palette-list`  | 模糊匹配项，↑↓ 选择、Enter 执行、Esc 关闭                          |
| 命令项  | `ryp-palette-item`  | 图标 + 名称 + 快捷键 + disabled 态                           |



```
<div class="ryp-palette" id="ryPalette" role="dialog" aria-label="命令面板" hidden>
  <div class="ryp-palette-box">
    <div class="ryp-palette-input-wrap">
      <svg …/><input class="ryp-palette-input" placeholder="输入命令或搜索…">
    </div>
    <ul class="ryp-palette-list">…</ul>
    <div class="ryp-palette-foot">↑↓ 选择 · Enter 执行 · Esc 关闭</div>
  </div>
</div>
```

**命令源**：由现有导航项（`runye-nav.js` 的 ITEMS /act 项）+ 各面板可寻址动作（`openTlSystemDiagramFromNav` / 导出 / 跳转 hash）汇总成命令注册表，单一出处。**不复制按钮逻辑**—— 命令面板只调已有函数，不是第二套实现。

**交互契约**：



* 唤起：`Ctrl+K` / `/` / 顶部搜索钮；关闭：`Esc` / 点遮罩。

* 命中 `[data-ry-cmd]` 注册的命令；执行后自动关闭。

* 键盘全可达（上下选择 / Enter 执行），鼠标仅作增强。



***

## 6. 通用交互库（治本：折叠 / 拖拽 / 记忆只实现一次）

建议落成一个 `mod/ry-panel.js`，供所有面板复用，替换各处手动实现。导出三个挂载函数：



```
/* 1. 折叠：给 [data-ry-collapsible] 装折叠。
 * 点击 [data-ry-toggle]（整条标题栏）或 [data-ry-fold]（独立按钮）切换 body 显隐。
 * 记忆键：element.dataset.ryKey + ':folded'；箭头 [data-ry-fold] 加 .open/.closed。 */
function rypCollapsible(rootEl){ /* 实现 */ }

/* 2. 拖宽：给 [data-ry-grip] 装宽度拖拽。
 * 拖 → panel.style.width；无记忆不写变量走 CSS 回退宽；双击 → 恢复 data-ry-reset 指定默认宽；
 * 拖过写 localStorage。 */
function rypResize(rootEl){ /* 实现 */ }

/* 3. 拖动：给 [data-ry-drag]（标题栏）装位置拖拽。
 * pointerdown/move/up；clamp 父容器内；位置+折叠写 localStorage（runye_float_<id>）。 */
function rypDraggable(rootEl){ /* 实现 */ }
```



* 三函数都做 `getElementById` 空值守卫（沿用项目惯例：元素缺失即 `return`，不抛错）。

* 初始化放 `mod/ry-panel.js` 末尾统一 `rypInitAll(document)`，扫描 `[data-ry-panel]`。



***

## 7. 层级阶梯（z-index 总表）



| 层        | 值                                 | 覆盖        |
| -------- | --------------------------------- | --------- |
| 工具轨 / 侧边 | `--ry-z-toolbar / --ry-z-sidebar` | 100 / 110 |
| 悬浮面板     | `--ry-z-float`                    | 200       |
| 右键菜单     | `--ry-z-rightclick`               | 300       |
| 模态对话框    | `--ry-z-modal`                    | 400       |
| Toast    | `--ry-z-toast`                    | 500       |

> 现有页面里的硬编码 z-index（如
> `ryFrameShell:20`
> 、
> `.smart-workbench`
> ）逐步收敛到本表，新写一律用 token。



***

## 8. 落地顺序（规范 → 逐个套用）



| 步骤 | 动作                                                       | 预估         |
| -- | -------------------------------------------------------- | ---------- |
| 1  | 追加 `--ry-panel-*` token 到 `runye-theme.css`              | 0.5h       |
| 2  | 新建 `mod/ry-panel.js` 通用交互库（折叠 / 拖宽 / 拖动三函数）              | 2h         |
| 3  | 先用 1 个现有面板试点（如 `#ryAnglePanel` 分区角度）改造为 `ryp-float` 验证规范 | 1h         |
| 4  | 逐个套用：B 族侧边（参数 / 结果 / 图层）→ C 族悬浮 → A 族条带 → D/E/F          | 每面板 0.5–1h |
| 5  | 每个面板套用后跑对应 `verify_*.cjs` 探针回归                           | 并入步骤 4     |

> 落地时注意：面板迁移涉及 DOM 结构调整（改类名 / 加
> `data-ry-*`
> ），
> **可能触及现有 JS 的&#x20;**
> `getElementById`
> **&#x20;与契约探针计数**
> —— 每改一个都要跑回归测试；若改到架构，按仓库约定同步更新根目录「架构结构图.md」变更记录。



***

## 9. 待办 / 未决



* [x] 落地范围：先试点 `#ryAnglePanel` + 主页面参数面板，验证共享交互与样式边界；全量迁移另行分批

* [ ] 是否补 "命令面板 / 属性检查器"（现代工具面板，当前项目无）

* [ ] AI 智能规划 `.smart-workbench` 大悬浮窗收编进 `ryp-float` 的边界（三栏拖宽特例）



### 9.1 v530 决策记录（2026-10-17，四条已确认）

1. **圆角 → 承认扁平**：不再追求 `--ry-panel-radius:14px`。唯一执行者是
   `mod/style-01.css` 的 `body,body *{border-radius:0!important}`，本文件凡写圆角处一律改 0；
   只保留 `border-radius:50%` 的圆点语义（图例/阀门/状态灯/水源图标）。
2. **h1 字号**：`runye-typography.css` 的裸 `h1{font-size:36px!important}` 是给落地页大标题的，
   把工具区标题（地形 14px、水力校核 15px）一并顶成 36px 属 bug，已用
   `:not(:where(#terrainSection *,#hydraulicsSection *))` 排除，纯函数区标题回各自面板字号。
3. **热区改双阈值**：见 §0 原则 3。
4. **旧皮肤直接删**：`style-01.css` 里三代 `.pp-plan-*`「深绿玻璃」皮肤（白字/深底）已删，
   保留仍在用的 `.pp-plan-bar-result` / `.pp-plan-spacer` / `.plan-apply-btn` / `.pp-select-sm`。
   另核实两条**不是死代码、不可删**：`terrain/terrain.css`（被 `terrain/index.html:15` 引用）、
   `#threeLevelView`（`index.html:2773` 有 DOM，`mod/inline-09.js` 仍在切 `.active`）。


### 9.2 v533 / v534 决策记录（2026-10-17，字号与滚动条的「唯一出处」）

**滚动条（v533）：唯一出处 = `runye-theme.css`。**
`*::-webkit-scrollbar` 是特异性 0 的全局规则，谁后加载谁赢。历史上 index.html 内联、
`mod/style-05.css`、`terrain/terrain.css`、`runye-hydraulics.html`（两份）、`三级系统图.html`、
`二级系统图.html`、`管路接驳拼装.html` 各复制了一份，取值还互不相同（5px 绿 / 4px 灰 / 5px 灰绿）。
逐页实测（`getComputedStyle(el,'::-webkit-scrollbar').width` + 真实 `offsetWidth-clientWidth`）：
**这些副本全部被 theme 压掉**，全站通用滚动条恒为 **4px / rgba(100,116,139,.45) / 圆角 999px**。
⇒ 已删除 7 处副本，`ci_check_static` 第 ⑦ 项守「除 theme 外不许再出现 `*::-webkit-scrollbar`」。
**例外（真在生效，不是副本）**：`.pp-side`、`#ryCadSide .ry-cad-grps` 的 5px 绿色细条
（选择器更具体）；以及各页容器级细条（`.fs-side`、`.at-sidebar`、`.tl-iso-stats`、`.te-mid` 等）。

**字号（v534）：正文口径 = `runye-typography.css`，面板密度口径 = 面板自己的声明（需 `!important`）。**
`--ry-fs-body:13px` 的 `p/li/input/select/button{…!important}` 是**全站正文**口径；
密集面板（在线地图左栏、地形模块）自带 10~15px 的一套尺度，`!important` 会把它整片压平
（.hint 设计 10px 实测 13px、缩放键设计 15px 实测 13px）。
规则：**面板要自己的生活尺度，就在自己那条声明上加 `!important`** —— 它的特异性
（`.mbtn` 0,1,0、`#terrainSection .t-unit button` 1,1,1）本就高于裸元素选择器，加 `!important`
即可反压全局；不要靠删 typography 的全局口径，也不要开容器级豁免（会波及未测量的元素）。

落地值（实测生效）：地图左栏 `.mbtn` 12px / 分区下拉 11px / 角度面板 `.hint` 10px /
结果行 `.v small` 10px；地形 `.t-sprow input,select` 12.5px / `.t-tabs`·`.t-unit`·`.t-modebtn` 12px /
`.t-canvas-nav button` 15px / `summary small` 11px。
⚠ **同一面板有多份副本必须同步加**（本次同步了 4 处：`mod/online-map.css`、`runye-map-measure.html` 内联、
`terrain/terrain.css`、`terrain/terrain-main.css`）。
（v535 起 `terrain-main.css` 已删除，地形只剩 `terrain/terrain.css` 一处 —— 见 §9.3。）

### 9.3 v535 决策记录（2026-10-17，地形模块样式「唯一出处」）

**地形模块样式唯一出处 = `terrain/terrain.css`。别再建 `#terrainSection` 前缀副本。**

地形是唯一有**两套入口**的模块：独立页 `terrain/index.html` 与主页 `#terrainSection`。
它俩历史上各挂一份样式表（`terrain.css` / `terrain-main.css`），实测**重名 139 条逐值完全相同、
0 处值不同** —— 不是两套设计，是一套设计抄了两份，且已经开始漂移（`.t-sprow input` 只在一侧）。

合并后的三段结构，**新增地形样式照这个放**：

| 段落 | 选择器形态 | 归属 |
|---|---|---|
| 通用组件 | 裸 `.t-*`（`.t-side` / `.t-card` / `.t-btn` …） | 两种形态共用，改这里 |
| 令牌 | `body.t-page, #terrainSection{ --g-* / --u-* … }` | 双命中，不写 `*`/`body` 的全局规则 |
| 嵌入差异 | `#terrainSection …` | 只有嵌入态才有的（三列栅格、`.t-panel`、单列降级） |

三条硬约束：
1. **页面级规则（`*{box-sizing}` / `body{}` / `button` / `input` / `a`）不许写进 `terrain.css`**
   —— 该表同时被主页加载，全局选择器会污染整个工具区。它们归 `terrain/index.html` 的内联 `<style>`。
2. **特异性相同时，顺序承重。** `#terrainSection .t-body{height:calc(…)}` 与
   `#terrainSection>.t-body{flex:1;min-height:0;height:auto}` 同为 (1,1,0)，后者必须在后，
   否则 `.t-body` 会被压成固定高、侧栏出滚动条、整栏元素少 4px（v535 踩过）。
3. **改完必须两形态 + 两视口都比对**（`_dump_style.mjs` 的 `RY_ROOT` / `RY_VP`）：
   主页 218 元素（1520px）/ 217（1050px 走单列分支）/ 独立页 233 / 主页全页 186，四张快照都要 0 差异。


### 9.4 v538 决策记录（2026-10-17，两个工具栏「一个文字高度」）

**二级地块工具栏（`#ppSide`）与三级管网工具栏（`#tlSide`）统一 11px，层级只用字重。**

用户口径：不要出现不同大小的文字，一个文字高度；要区分只加粗。落地：

| 角色 | 字号 | 字重 |
|---|---|---|
| 标签 / 单位 / 输入框数字 / 下拉 / 按钮 | **11px** | 400（按钮与下拉 600） |
| 列头（设计值 / 改径重算） | 11px | 600 |
| 结果数值（`.pp-plan-val` / `.pp-plan-val-real`） | 11px | 600 / 700 |
| 黑底扬程计算式 `#ppCalcDetail` | 10~11.5px（例外，不统一） | 分色 |

三条硬约束：
1. **`input/select/button` 必须带 `!important`** —— `runye-typography.css` 的
   `input/select/button{font-size:13px!important}` 会把它顶成 13px（本仓已有两处漏网就是它造成的：
   二级「调用」按钮、三级三个管径下拉，CSS 里明明写着 11px）。
2. **三级左栏样式一律挂 `.tl-plan-result` / ID，别挂 `#tlPipePlanSection .pp-side …`** ——
   rail 态 `#tlSide` 被搬进 `#ryCadSide`，section 祖先链断裂（v109 老坑，改一次踩一次）。
3. **区分「工具栏条」和「卡片/提示」**：`#tlPumpUpdateBox`、`#tlLossCard`（11.5px 白底卡片）、
   `#tlPpHint`（14px 空态提示）、`#ppCalcDetail`（黑底公式条）**不属于**工具栏条，各自保留层次；
   别一刀切成 11px，否则卡片内部（标题 11.5 / 说明 10.5 / 按钮 12）会自相矛盾。

量测脚本：`_probe_toolbar_typo.mjs`（按 fontSize/fontWeight 分组的分布表，含隐藏元素与输入框自身字号）。

#### v539 补充（用户追认「要统一就重写」）

1. **字号：11px 到底，含两张白底卡片。** `#tlPumpUpdateBox`（管径调整）/ `#tlLossCard`（水头损失）
   原来是 `font:11.5px/1.6` 简写 + 内部逐处 inline（说明 10.5、按钮 12）。现统一：卡片简写 11px，
   内部**删掉所有 inline font-size 改为继承**，按钮字号归 CSS `#tlPumpUpdateBtn{font-size:11px!important}`。
   ⇒ **新增卡片一律在卡片本体设一次 `font:11px/1.6 …`，内部不要再写 font-size。**
2. **字重口径（两级一致）**：标签 400 · 列头 600 · 设计值 600 · 实际值 700 · 按钮与下拉 600。
3. **改三级左栏任何属性，先查 rail 内联副本。** `index.html` 里那批
   `#ryCadSide [data-pp="tlPipePlanSection"] …` 特异性 (1,3,0)，会压过 `mod/style-01.css` 里的
   `.tl-plan-result …` (0,2,0)。只改一处 = 白改（v539 第一次就栽在这里）。
4. **`#tlPipePlanSection .pp-side …` 前缀的规则一律可疑**：rail 态祖先不存在，它从未生效过。
   新增/修正规则请挂 `.tl-plan-result` 或 ID；`ci_check_static` ⑥ 只查"两处值是否一致"，
   查不出"这条规则压根不匹配"。


***

*规范 v1・依据 runye-irrigation 真实结构归纳・2026-10-14 起按 `#ryAnglePanel` 与主页面参数面板试点落地；当前仅共用折叠和悬浮拖动，侧栏宽度拖拽未启用*

## 10. 面板样式的「死规则」判据（v542）

1. **判死必须两态都测**：左栏有两套 DOM 位置（原位 / 被 `moveIn()` 搬进 `#ryCadSide`）。
   一条规则在某一态不命中是**正常**的（它就是给另一态写的副本），只有**两态都不命中**才叫死规则。
   v542 第一版按「任一态不命中」删除，直接删掉二级面板的 rail 皮肤（A/B 抓到，已回滚）。
2. **死规则的两个真实来源**：
   - 结构搬走了、皮肤留下（`#threeLevelView .pp-plan-*` 252 条，`#threeLevelView` 里已无该结构）
   - 元素删了、规则留下（`.pp-title` 一族 125 条，全局 `.pp-title` = 0）
3. **合并重复块只能改写成逗号分组，不能用 `:is()`**（v531/v532 定论）：`:is()` 取参数里最高特异性，
   会把原位分支抬高一级 ⇒ 同特异性竞争改判 ⇒ 必回归。逗号分组让每个分支保留自己的特异性。
4. 带 `:hover/:focus/:active/::/html.ry-mobile` 的规则**永远不要当成死规则删**——探针量不到状态与伪元素。

## 11. 面板样式单一归属（v543 定论）

**面板皮肤只允许存在于两个文件**：二级 → `mod/ry-panel.css`，三级 → `mod/style-01.css`。
`index.html` 的 `<style>` 里**不许再出现**任何 `.pp-*` / `#ppSide` / `#tlSide` /
`#pipePlanSection` / `#tlPipePlanSection` / `#ryCadSide` / `ry-cad-*` 规则（`ci_check_static` ⑥b 守着）。

三条操作约定：
1. **迁移/新增时落点放文件末尾**，不要插到开头——内联块原本在 `ry-panel.css` 之前，
   放末尾才符合它原先的相对次序。
2. **只能改位置，不许改选择器**。要合并「原位 + rail」两份同值规则就写成逗号分组
   （`#pipePlanSection .x, #ryCadSide [data-pp="pipePlanSection"] .x { … }`），
   每段各自保留特异性；**禁止 `:is()`**（会把低位分支抬到高位，v531 实测必回归）。
3. **改完必须跑 `_ab_panel_dump.mjs` 的 8 个量测面**（`rail/base × #ppSide/#tlSide/两区块/main`），
   全 0 才算过。孤立的过渡属性差异（如 opacity 0.72）复跑一次再判断。

## 12. 悬浮卡片与横向工具栏（v544 定论）

### 12.1 两类物件的唯一规格

**A. 悬浮卡片**（`.ry-float-card`，定义在 `mod/ry-panel.css` 末尾）

| 部件 | 类名 | 规格 |
|---|---|---|
| 外壳 | `.ry-float-card` | `background:rgba(255,255,255,.97)` / `border:1px solid #cbd5e1` / `box-shadow:0 10px 28px rgba(15,23,42,.18)` / `font:12px/1.6 system-ui…` / `color:#1f2937` |
| 标题行 | `.ry-float-head` | `padding:6px 9px` + `background:#f1f5f9` + 下边框 + `cursor:move` + `position:sticky;top:0` |
| 标题字 | `.ry-float-title` | `flex:1;color:#334155` |
| 调宽手柄 | `.ry-float-grip` | `cursor:ew-resize;color:#94a3b8` |
| 折叠箭头 | `.ry-float-caret` | `color:#64748b` |
| 内容区 | `.ry-float-body` | `padding:7px 9px 9px` |

四张卡都挂这个类，`cssText` 里**只允许**写 `position / top / left / right / bottom / width / height / min-* / max-* / z-index / overflow / display / box-sizing / pointer-events`。
场景语义配色只允许用**双类**写在场景自己的样式表里（如 `.ai-panel.ry-float-card{background:#fff;color:#4a6259}`）——
单类会因为加载顺序被 `ry-panel.css` 压掉。

**B. 横向工具栏**（`.ry-hbar` + `.ry-hbar-btn`，同样在 `mod/ry-panel.css`）

- 容器：`display:flex; align-items:center; gap:6px; flex-wrap:wrap; padding:5px 7px; max-width:calc(100% - 24px)`
- 按钮：`height:26px; padding:0 8px; border:1px solid #cbd5e1; background:#fff; color:#334155;`
  `font-size:11px!important; font-weight:600; line-height:1; white-space:nowrap`
- 底色与描边按场景各自保留（地图条纯白、画布条浅绿）—— 这是**背景差异不是规格差异**。

⚠ 类名不许叫 `.ry-toolbar`：`runye-theme.css:156` 已有同名 opt-in 类
（`min-height:56px` + `background`），撞上会把条撑高 18px。

### 12.2 行为声明（全部由 `mod/ry-panel.js` 实现，禁止再手写 pointer 三件套）

| 属性 | 作用 |
|---|---|
| `data-ry-panel` + `data-ry-panel-key` | 纳入 `rypInitAll` 扫描 |
| `data-ry-position-key` | 拖动位置存档键（JSON `{l,t}`，兼容旧 `{x,y}`） |
| `data-ry-keep-default="1"` | 没有存档时不重排默认位（由 CSS 的 `top/right` 决定） |
| `data-ry-drag-threshold="4"` | 位移 >4px 才算拖动；同时抑制尾随 click（不会拖完就折叠） |
| `data-ry-drag-dblclick-reset="1"` | 双击标题栏 = 清存档 + 回默认位 |
| `data-ry-drag-clamp="viewport"` | 以视口为界并避让导航条 / 状态栏（fixed 时用） |
| `data-ry-fold-key` / `-fold-default="1"` | 折叠记忆键 / 无存档时默认收起（且不写存档） |
| `data-ry-resize` + `-resize-key` + `-min` / `-max` | 宽度手柄与记忆（折叠态 `offsetWidth<40` 不写存档，防写 0） |
| `data-ry-drag` / `data-ry-toggle` / `data-ry-body` / `data-ry-fold` | 拖动区 / 折叠区 / 内容区 / 折叠按钮 |

事件：拖完派发 `ry-panel-drag-end`（`detail.moved`），双击复位派发 `ry-panel-pos-reset`。

### 12.3 验收口径

1. **改外壳必须跑 A/B**：`_probe_float_cards.mjs` 抓 55 个 computed 属性（含导航/状态栏避让），四张卡逐元素 0 差异才算过。
2. **改交互必须跑行为探针**：`_probe_float_behavior.mjs` 逐卡验证 拖动 / 写存档 / 折叠 / 折叠存档 / 展开 / 双击复位 / 调宽（当前 31/31）。
3. **改工具栏必须跑**：`_probe_toolbars.mjs`（主页两条 + 独立页一条，17/17）。探针里必须先把区块
   `setProperty('display','block','important')` 并轮询容器有尺寸 —— 否则 rect 全 0 会假红成「拖动不生效、按钮高 0」。
4. 静态兜底：`ci_check_static` ⑧ 守「四张卡必须挂 `.ry-float-card`，且 cssText 不许再写外壳视觉」。

### 12.4 坐标系（v545 定论，违反必错位 272px）

> **`absolute` 浮层的容器必须是 `position:relative` 的定位祖先；拖动 / 夹紧 / 存档三件事必须同用
> `getBoundingClientRect()`，禁止与 `offsetLeft` / `clientWidth` 混搭。**

- 反例（v544 踩过）：`#ppQuickBar` 的 `.pp-canvas-wrap` 没有 `position` ⇒ `offsetParent=MAIN`，
  CSS 的 `left:10px` 落在画布左外 **272px**；`offsetLeft` 夹紧 + rect 存档混用 ⇒ 老存档被解释到画布外，
  条顶在区块左缘、抓手被裁掉（用户：「藏在里面了，拖不出来了」）。
- 正解四条：
  1. 容器补 `position:relative`（二级页 `#pipePlanSection .pp-canvas-wrap`，成组管路页 `#grCanvasWrap` 一直有）。
  2. 拖动 = 「起始 rect + 指针位移」，**不要存 pointer 与元素的 offset**。
  3. 夹紧 = `bounds.getBoundingClientRect()`；写回 `style.left` 用 `offsetLeft + 视口位移差`，
     这样 `offsetParent` 是谁都不影响结果。
  4. 存档 = rect 相对 bounds（`{l,t}`），与 v248 旧格式一致 ⇒ **老存档免迁移**。
- 附带一条：`placeWhenVisible` 这类「等容器可见再落位」的重试队列必须带**用户已开拖即作废**的守卫，
  否则重试会把正在拖的条拽回存档点（表现为「拖了又弹回去」）。
- 验收：`_probe_rect_live.mjs`（8 项，可直连线上）；`.ry-hbar` 类可加
  `data-ry-drag-dblclick-reset="1"` 提供「双击回默认位」逃生口。

### 12.5 卡内节奏（v547 定论）

> 外壳统一后，卡**内部**只认五个角色类（`mod/ry-panel.css`「卡内节奏」段），行高与间距不再各写一套：
>
> | 角色 | 类 | 规格 |
> |---|---|---|
> | 行（勾选/标签/子标题） | `.ry-float-row` / `.ry-float-label` | 行盒 19.2（12px×1.6），组内净距 0 |
> | 分组标题 | `.ry-float-sec`（`.is-first` / `.is-divided`） | 12px/600，上 8 下 3，顶线 padding 6 |
> | 说明 / 空态 | `.ry-float-note`（`.is-strong`） | 11px/1.5 = 16.5 |
> | 图例 / 次要块 | `.ry-float-legend`（`.ry-float-sep`） | 10px/1.5 = 15，上方 6+1px 线 |
> | 动作按钮 | `.ry-float-chip`（`.is-danger`） | 20px 高 / 11px（必须 `!important`） |
> | 值行（键+值） | `.ry-float-value` | 键固定 52px、值可折行 |
>
> - 三档行高 **19.2 / 16.5 / 15**；两档间距 **组内 0、组间 8**。
> - 卡内 `input/select/textarea` 一律 12px（`:not(.ai-panel)`），否则被全局 typography 的
>   13px!important 顶掉（图层卡 chip 的 inline 11px 曾因此从未生效）。
> - `.ai-panel` 已退役（v484 起主页常驻隐藏，智能规划走 `?smart=1` 工作台），**内部不归本口径**。
> - 水力卡数据区 `.gr-hyd-sum` / `.gr-hyd-tbl`（v548 起已并入）：表体 11px/16.5（`!important`，
>   见下条）、单元内距 3px 6px、表头 600；概要块组间 6、span 10px/15、b 14px 数值强调。
> - **第五坑（v548 实锤）：`table` 与 `td/th` 也在全局 typography 的 `13px!important` 名单里**
>   （runye-typography.css:131/136）——卡内表格想用别的字号必须带 `!important`，
>   原写的 10.5px 从未生效过。
> - 验收：`_probe_card_rhythm.mjs`（24 项，可直连线上）+ `_probe_float_cards.mjs` 基线树 A/B。

## 13. `!important` 预算棘轮（H11 · 2026-12-18 定论）

**新增规则禁止 `!important`。** 确需覆盖既有样式时，用更高特异性的类名链（如
`.ry-float-card .ry-float-chip`）或 `@layer` 分层，而不是再加一层 `!important`。

- 背景：存量 1,074 处（v1216 死 CSS 清理后实测；首版基线 1,076 = css 1,001 + html 75，
  v1202 实测；`style-01.css` 独占 651）是历次"按住优先级"式修复的产物——调一个字号
  要先试错"哪个 `!important` 赢"。
- 棘轮口径：`scripts/css-budget.cjs` 统计 `*.css` + `*.html` 的出现次数（排除
  `.js` 注释、`_archive_`/`feature-archive` 归档、`pwa/vendor` 第三方），
  基线在 `style-budget.json`；任一文件超出即退 1（只制止增长，不清理存量）。
- **已转硬门（H11-P5，2026-12-19）**：超基线即 `npm run check` 阻断（D-4 条件满足：
  v1213/v1214/v1215 连续 3 次发布零争议）；突破基线须评审后 `css-budget.cjs --write`
  抬升并在提交说明注明理由。
- 存量清理已延后（D04），不在本规范范围内。

## 14. 新模块脚本不许直接写进 index.html（v1217 · 首屏按需 L2）

「画完才用」的面板级模块不得以静态 `<script>` 写进 `index.html`，必须登记进
`core/defer-manifest.js`（与 `docs/first-paint.json` 同源），走 `core/defer-scripts.js`
按需注入（点击拦截 + 区块可见兜底，失败 alert 降级）。

- 登记前过三问判定（`docs/first-paint.json` note 原文）：①首屏内联脚本解析期是否引用
  它的全局？②其他**首屏必需**脚本是否在加载期调用它？③它的 UI 是否首屏可见？
  任一「是」→ 留在首屏。反面教材：material-table.js 因 ② 被实测否决
  （inline-09 首屏 render 微任务调 getMaterialPipeSpecs + TL_PIPE_PRICE_DEF 的
  verify_settings S7 源码契约），任务书曾判其可延后，v1217 实测推翻。
- ready 探针必须用**模块自身**暴露的全局（RyFilterSystem / RyHydraulicCalc），
  不许用被依赖方（如 material-formulas.js 定义的 RyMatFormula）——恒真探针会让
  拦截器放行、模块永不加载。
- `scripts/first-paint.cjs --check` 双向校验：deferred 不得回流静态标签、blocked
  不得被摘；现接在 `npm run check` 为软提示，稳定后照 H11-P5 转硬门。


## 15. 悬浮面板标准化设计要求（v1300 · 2026-12-21 收口）

> **由来**：用户追问「现在这种悬浮面板，我们之前有没有做过标准化设计要求？我记得左侧控制面板我是做过标准化设计要求的。」
> **现状**：有雏形、未收口——外壳与交互在 §12（v544）、坐标系 §12.4（v545）、卡内节奏 §12.5（v547）、
> 标题口径 v1123、静态闸门 `ci_check_static.cjs` ⑧；但没有像左侧控制面板（`mod/style-01.css` v1183
> 「② 分区与布管左侧工具栏字号单源块」）那样，把「唯一出处 + 现行面板清单 + 新增 checklist」放在一处。
> 结果 v1259～v1300 连续返工：`#ppEconPanel` 漏挂外壳类（标题回退到 UA 字号）、组卡标题 13px/800 与浮窗
> 12px/400 不一致、标题 `<b>` 被 UA 默认加粗。本节 = 悬浮面板的**唯一设计要求**；
> 与 §12 冲突之处以本节为准（外壳底色 v1012c 已改纯白、面板数量已增加、标题规格 v1300 钉死）。

### 15.1 分类（C 族两种形态 + 例外）

| 形态 | 判定 | 外壳 | 标题条 | 典型 |
|---|---|---|---|---|
| **C1 标准浮窗** | 有标题栏的工作浮窗 | `.ry-float-card` + `.ry-float-head` + `.ry-float-title` + `.ry-float-body` | 有（灰底条，可折/拖/调宽） | 灌溉参数、图层控制、管径反推明细、驳接点面板、地图图层 |
| **C2 轻量信息浮卡** | 只读信息卡，无标题条 | 场景自有壳（`.map-flow-group-info`） | 无（标题在正文首行 `.mfg-title`） | 联合灌溉组 / 手动组信息卡 |
| **例外（登记制）** | 语义配色 / 透明效果（均用双类覆盖，不改外壳唯一出处） | 见 §15.2 状态列 | 见 §15.2 | AI 方案规划（`.ai-panel.ry-float-card` 双类语义色）、管径反推明细（`#ppEconPanel.ry-float-card` 双类透明） |

C2 与例外必须登记在 §15.2 清单；不入清单的浮层（右键菜单主体见 §5 族 D、模态见族 E）不按 C 族验收。

### 15.2 现行悬浮面板清单（2026-12-21；新增/退役必须同步本表 + `ci_check_static` ⑧）

| 面板 | 宿主 / 文件 | 形态与外壳 | 标题元素 | 交互来源 | 状态 |
|---|---|---|---|---|---|
| 灌溉参数 `#ppParamFloat` | `index.html`（`pp-param-float ry-float-card`） | C1 | `<span class="ry-float-title">` | `data-ry-*`（拖动/折叠/调宽/位置记忆） | ✅ |
| 图层控制 `#tlWsLayerPanel` | `mod/inline-27.js` | C1 | `<b class="ry-float-title">` | 右缘抽屉标签 `#tlWsLayerDrawerTab` 开合；无拖动 | ✅ |
| 管径反推明细 `#ppEconPanel` | `mod/pp-trunk-panel.js` | C1 + 透明例外（`#ppEconPanel.ry-float-card` 双类撤回外壳底色/描边/阴影，`mod/style-01.css`） | `<b class="ry-float-title">` | 右缘抽屉标签 `#ppEconDrawerTab` 开合 | ✅ v1299 补挂外壳；v1302 恢复透明 |
| 驳接点 / 管径 / 水头损失 `#grHydPanel` | `mod/inline-30.js` | C1 | `<b class="ry-float-title">` | `data-ry-*` | ✅ |
| 地图图层 `.rym-layer-panel` | `runye-map-enhance.js` | C1 | `<b class="ry-float-title">` | `data-ry-*` | ✅ |
| AI 方案规划 `.ai-panel` | `runye-ai-plan.js` + `runye-ai-plan.css` | C1 + 语义配色例外（`.ai-panel.ry-float-card`，双类） | `<h3 class="ai-title">`（12px/600，语义色） | 自有折叠/调宽 | 例外登记 |
| 联合灌溉组 / 手动组信息卡 `.map-flow-group-info` | `mod/map-flow-demo.js`（规划页 `#tlWsGroupInfo` 同款） | C2 自有壳 | `<span class="mfg-title">` | `tl-workspace` `wireGroupInfoDrag`（拖动/双击标题复位） | ✅ 标题 v1300 对齐 |
| 总管右键菜单 `#trunkCtxMenu` | `mod/online-map.js`（`.ry-float-card.trunk-ctx-menu`） | C1 菜单形态（`.ry-float-head` + `.ry-float-title` + `.ry-float-body`，无拖动/折叠） | `<b class="ry-float-title">` | `position:fixed` 右键菜单；z 2200 保 PWA 安装条之上 | ✅ v1301 迁入标准结构 |
| 改径结果 `#tlCalRecallPanel` | `mod/inline-27.js` | C1 + 语义描边（`#tlCalRecallPanel.ry-float-card` 双类，`mod/style-01.css`） | `<b class="ry-float-title">` | `data-ry-*`（拖动/折叠/位置记忆）；工具栏「改径结果」开合 | ✅ v1301 迁入标准外壳 |
| 组件 `#ryComponentPanel` | `mod/inline-27.js` | C1 | `<b class="ry-float-title">` | `data-ry-*`（拖动/折叠/位置记忆）；工具栏「组件」开合 | ✅ v1301 迁入标准外壳 |

### 15.3 C1 标准浮窗硬性规格

1. **外壳（唯一出处 `mod/ry-panel.css`「[v544] 悬浮卡片统一外壳」段）**
   - `.ry-float-card{background:#fff; border:1px solid #cbd5e1; box-shadow:0 10px 28px rgba(15,23,42,.18); font:12px/1.6 system-ui…; color:#1f2937}`
   - `.ry-float-head{display:flex;align-items:center;gap:6px;padding:6px 9px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;cursor:move;position:sticky;top:0;user-select:none;touch-action:none}`
   - `.ry-float-body{padding:7px 9px 9px}`
   - 圆角恒 0（全站扁平 enforcer `body,body *{border-radius:0!important}`）；任何文件不得给浮窗写 `border-radius`。
2. **标题（v1123 口径 + v1300 收口）**
   - 标题必须挂 `.ry-float-title`（`flex:1;color:#334155`），元素用 `<b>` 或 `<span>` 均可，规格一律由
     `.ry-float-head .ry-float-title{font-size:12px;font-weight:400;line-height:1.6}` 决定；
     即 **12px / #334155 / 不加粗**，与「灌溉参数」标题同规格。
   - 禁止 13px、禁止 700/800 加粗、禁止语义色标题；禁止在标题元素上写 inline `font-size` / `font-weight`。
3. **根节点**：必须挂 `.ry-float-card`（写进真实 class，不许只写在注释里）。`style.cssText` 只允许
   `position / top / right / bottom / left / width / height / min-* / max-* / z-index / overflow / display / box-sizing / pointer-events`；
   外壳视觉（background / border / box-shadow / border-radius / font）一律不许写（`ci_check_static` ⑧ 守）。
4. **语义配色**：仅允许双类覆盖（如 `.ai-panel.ry-float-card`、`.rym-field-mode .rym-layer-panel`），
   单类会被 `ry-panel.css` 加载顺序压掉。
5. **卡内节奏**：只用 §12.5 角色类（`.ry-float-row/label/sec/note/legend/chip/value/sep`），三档行高
   19.2 / 16.5 / 15，间距组内 0、组间 8；卡内 `input/select/textarea` 12px；`!important` 仅允许用于压全局
   typography 的 13px（chip/note/legend/表格/输入控件），新增规则遵守 §13 棘轮（`css-budget` 不超基线）。
6. **交互**：可拖 / 可折 / 可调宽的 C1 一律用 `data-ry-*` 声明（§12.2），由 `mod/ry-panel.js` 实现，
   禁止手写 pointer 三件套；右缘抽屉驱动的（图层控制、管径反推明细）不挂拖动，只做标签开合
   （`aria-controls` / `aria-expanded` + `hidden`）。
7. **层级**：常规浮窗 `z-index` 9993～9998（现役实测：#grHydPanel / #tlWsLayerPanel / #ppEconPanel = 9994、AI = 9993）；
   右键菜单 z 2200（必须高于 PWA 安装条 2000）。§7 的 token 阶梯是历史理想值，现行以本条实测值为准。
8. **显隐兜底**：折叠/显隐靠 `hidden` 属性，`.ry-float-card>.ry-float-body[hidden]{display:none!important}` 兜底；
   卡片自身 `pointer-events:auto` 且只吃卡矩形内事件，不得遮挡画布拖画。

### 15.4 C2 轻量信息浮卡规格

- 用于画布 / 地图上的只读信息卡（联合灌溉组、手动组）：自有壳 `.map-flow-group-info`
  （`position:absolute`、白底 .96、1px `#94a3b8`、投影、`font-size:12px;line-height:1.45;color:#334155`、
  `pointer-events:auto;cursor:grab;touch-action:none`）。
- 标题 `.mfg-title` 必须与 C1 标题同规格：**12px / 400 / #334155**（v1300，基准规则在 `mod/online-map.css`）；
  规划页 / 左侧栏的 v1271 覆盖段只做兼容，不得再写 13px / 800 / `#0f172a`。
- 不提供折叠 / 调宽 / 位置记忆；拖动由宿主 `wireGroupInfoDrag`（`tl-workspace`）统一实现，双击标题复位。
- 三维地形页 `.mtn-flow-card .mfg-title`（`terrain/terrain.css`）是同名不同皮肤的演示卡，**已于 v1301 按用户「都统一」
  收编**：标题同规格 12px / 400 / #334155（卡片外壳仍为场景自有白卡）。

### 15.5 新增 / 改动悬浮面板 checklist（提测前逐条打勾）

1. [ ] **定性**：C1 / C2 / 例外。C1 必须挂 `.ry-float-card` + `.ry-float-head` + `.ry-float-title` + `.ry-float-body`；C2 或例外必须登记 §15.2。
2. [ ] **标题**：`class="ry-float-title"`，不写 inline 字号 / 字重；computed = 12px / 400 / #334155。
3. [ ] **根节点 cssText** 无外壳视觉；语义配色走双类写自己的样式表。
4. [ ] **卡内**只用角色类，控件 12px，`!important` 不新增超基线。
5. [ ] **交互**走 `data-ry-*`（`mod/ry-panel.js`）；抽屉型只做标签开合并同步 `aria-expanded`。
6. [ ] **登记**：§15.2 清单 + `ci_check_static.cjs` ⑧ `FLOAT_CARD_ANCHORS` + 对应 `tests/`。
7. [ ] **回归**：`npm test`（至少含 `tests/v1123_float_title`、`tests/v1300_panel_titles_unify`、
   `tests/param_float`、`tests/v1259_econ_drawer_ws_card`）+ `node ci_check_static.cjs`。
8. [ ] 涉及外壳改动时，按 §12.3 跑浮卡 computed A/B 与行为探针（若探针仍在库）。

### 15.6 与左侧控制面板标准的关系

左侧控制面板（② 分区与布管左侧工具栏）的标准化做法是 **「字号单源块」**——`mod/style-01.css` [v1183]：
「左侧栏的 font-size 只允许出现在本块；改字号只动这里，其他文件禁止再写」。悬浮面板沿同一思路收口：

- 外壳与标题样式 = `mod/ry-panel.css`（唯一出处）；
- 标题字号 = `.ry-float-head .ry-float-title`（v1300）；
- 卡内节奏 = `.ry-float-*` 角色类（v547）；
- 交互 = `mod/ry-panel.js`（`data-ry-*`）；
- 清单与静态闸门 = §15.2 + `ci_check_static.cjs` ⑧。

其它文件（`online-map.css` / `style-01.css` / `map-flow-demo.js` 等）只允许保留定位、场景语义色（双类）
与面板专属功能，**不得再定义浮窗外壳或标题字号**。
