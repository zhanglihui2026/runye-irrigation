# 三页 UI 落地标准

> **适用**：在线地图、大田规划（分区与布管）、多地形规划（山地）三页的左侧控制面板、顶部工具栏、悬浮面板。
> **用途**：新增功能时照此选型，提测前逐条核对。本文是**执行标准**（规格 + checklist）；设计原理、历史决策、token 来源见 `UI面板设计规范.md`（v1），两者冲突以本文为准。
> **定稿**：2026-12-22。标注口径 = 多地形 11px 全统一；工具栏 = 34px 条 + 28px 图标钮；悬浮卡片沿用 v1300 不动。
> **规格来源**：2026-12-22 真实浏览器 computed style 实测（1440×900），非源码推测。

---

## 标准一 · 左侧控制面板标注

**口径：全 11px 统一。除"大数字"外，左栏任何可见文字都是 11px，层级只用字重和颜色区分。**

### 规格表（唯一口径）

| 角色 | 字号 | 字重 | 颜色 | 行高 | 类名 / 出处 |
|---|---|---|---|---|---|
| 栏容器基准 | 11px | 400 | `#1e293b` | 16px | `body.t-page .t-side`（terrain.css） |
| 卡片标题（可折叠） | 11px | 600 | `#2c2c2a` | 21px | `details.t-fold>summary` |
| 小注 / 标题尾注 | 11px | 400 | `#64748b` | 16px | `summary small` |
| 小节标题 | 11px | 600 | `#626c75` | 16px | `.t-mtn-subttl` |
| 字段标签 | 11px | 400 | `#5a656a` | 16px | `.t-sprow label` |
| 输入 / 下拉 / 按钮 | 11px | 400–500 | `#263238` / `#33604f` | 16px | `.t-sprow input` / `.t-btn.ghost` |
| 说明 / 空态 | 11px | 400 | `#626c75` / `#888` | 16px | `.t-note` / `.t-hintbox` |
| 状态摘要 | 11px | 400 | `#5a656a` | 16px | `#mtnAreaSummary` 等 |
| **大数字（唯一例外）** | **17px** | **700** | `#35594e` | 25.5px | `.t-big` |

**统一规则**：
- 全栏只有**两档字号**：正文 11px + 大数字 17px。禁止 10px、10.5px、12px、13px、14px。
- 正文**行高统一 16px**（原 16.5px / 17px 两档合并）；两处例外：卡片标题 21px、大数字 25.5px。
- 层级靠**字重（400/500/600/700）+ 颜色（深墨 → 灰）**表达，不靠字号。
- 输入控件必须钉 `font-size:11px!important`（`runye-typography.css` 的 13px!important 会顶掉）。
- 折叠箭头 `▸/▾` 是装饰图形，保留 10px，不算文字字号。
- **折叠箭头一律放文字右侧**（[v1320] 用户要求）：统一 `summary::after` + `margin-left:auto` 推到行尾（多地形口径）；收起 `▸` / 展开 `▾`。标题文字保持左侧对齐。 summary 里已有 `margin-left:auto` 右贴元素（如「设置」钮）时，箭头改 `margin-left:0` 紧跟其后，仍贴行尾。

### 唯一出处（改字号只动这里）

- 多地形：`terrain/terrain.css`（`body.t-page .t-side` 根规则 + 各角色类，v1174/v1220/v1315 已收口）。
- 大田：`mod/style-01.css` 的「pp 左侧工具栏字号单源块」（v1183，2576 行附近）——[v1320] 已迁移：块内 10.5px→11px（正文行高 16px），并新增 `.pp-side` 容器级 `font-size:11px/line-height:16px` 兜底（两宿主 + 三级同口径）；`.tl-flat-note` / `.tl-grp-table thead th` / v1264 总管面板（`.tp-btn` 等 + `mod/pp-trunk-panel.js` 内联）已同步归 11px。
- 在线地图：`mod/style-01.css` 的 **v807 单源块**（`#onlineMapSection .side` 前缀，5156 行起）——[v1320] 容器已钉 `font-size:11px;line-height:16px`，块内各行/控件此前已 11px。`mod/online-map.css` 的字号多为退役/对抗层，**不要在那里改**（v807 注释明示它是左栏皮肤唯一出处）。

### 新增功能 checklist

1. [ ] 左栏所有文字 = 11px；确需强调的数字用 `.t-big`（17px/700），不新增第三档字号。
2. [ ] 正文行高 = 16px（卡片标题 21px、大数字 25.5px 例外），不出现 16.5px / 17px 行高。
3. [ ] 输入/下拉/按钮带 `font-size:11px!important`，实测 computed 值为 11px。
4. [ ] 层级用字重 + 颜色，标题 600、标签 400、小注 400 灰。
5. [ ] 字号/行高声明写在对应页的**唯一出处**块内，不在组件旁边另起一行覆盖。
6. [ ] `!important` 不新增超基线（`css-budget.cjs` 棘轮，见旧规范 §13）。
7. [ ] 真机核对：左侧面板在 1440 与 1050 两视口下字号/行高一致、无溢出。
8. [ ] 折叠头箭头在**文字右侧（行尾）**，`::after` 实现，收起 `▸` / 展开 `▾`；标题文字左对齐不被箭头占据。

---

## 标准二 · 顶部工具栏

**口径：34px 条 + 28px 图标钮，图标态隐藏文字，靠图标 + title 表意。在线地图与多地形已是此规格，大田按此迁移。**

### 规格表

| 部件 | 规格 | 说明 |
|---|---|---|
| 条容器 | `height:34px; padding:3px 10px; gap:2px; background:#fff; border-bottom:1px solid #e4ebee; border-radius:0` | 白底、方角、可横向滚动（`overflow-x:auto`） |
| 按钮（图标态） | `min-width:28px; width:28px; height:28px; padding:0; font-size:0!important` | 图标独占，文字隐藏 |
| 按钮（文字兜底） | `min-width:28px; height:28px; padding:0 8px; font-size:11px; font-weight:400` | ry-icons.js 未加载时可读，加载后切图标态 |
| 图标 | `18×18` SVG，`currentColor` 描边 | ry-icons.js 统一提供 |
| 默认态 | `color:#3f4a45; background:transparent; border:1px solid transparent` | 无框 |
| 悬停态 | `color:#1f2a24; background:#eef2f6` | 浅灰底 |
| 激活态 | `color:#1c6b4f; background:#e6f2ec; border-color:transparent` | 绿底绿字（覆盖 `.btn-on`/`.is-trunk-on`/`[aria-pressed]`） |
| 禁用态 | `opacity:.45; cursor:default` | 悬停不变色 |
| 焦点 | `outline:2px solid #39795b; outline-offset:-2px` | 键盘可达 |
| 分组 | 组间 `margin-left:10px` | 逻辑分组留白 |
| 类名 | 不叫 `.ry-toolbar`（撞 `runye-theme.css` 同名 opt-in 类，会把条撑高 18px） | 用 `.ry-hbar` / 页面自有类 |

### 三页落点

| 页面 | 容器 | 当前状态 |
|---|---|---|
| 在线地图 | `#onlineMapSection .map-draw-tools` | ✅ 已符合（34px 条 / 28px 钮） |
| 多地形 | `.t-mountain-tools` | ✅ 已符合（34px 条 / 28px 钮 / 18px 图标） |
| 大田 | `#pipePlanSection .pp-toolbar`、`.pp-quick.ry-hbar` | ⚠ 待迁移（当前 pp 条 32px / 钮 26px、hbar 条 38px） |

> 迁移大田时保持按钮 id / `data-mode` / 事件绑定不变，只改尺寸与图标态；图标补齐走 `mod/ry-icons.js` 的 BY_ID / BY_LABEL 登记，不改功能逻辑。

### 新增功能 checklist

1. [ ] 新按钮进**现有条容器**，不新起第二根工具条。
2. [ ] 图标按钮走 ry-icons.js 登记（BY_ID 或 BY_LABEL），`data-ry-icon` 挂上后自动 28×28 / font-size:0。
3. [ ] 默认/悬停/激活/禁用四态齐全，激活态用绿（`#e6f2ec`/`#1c6b4f`）。
4. [ ] `title` 写完整语义（图标态文字隐藏，title 是唯一说明）。
5. [ ] 类名避开 `.ry-toolbar`；方角，不写 `border-radius`（全站扁平 enforcer 会压平）。
6. [ ] 键盘可达（focus-visible 有 outline）。
7. [ ] 真机核对：条高 34px、按钮 28×28、图标 18px，三页一致。

---

## 标准三 · 悬浮面板（卡片）

**口径：沿用 `UI面板设计规范.md` §15（v1300 收口），本次不改动。**

### 直接引用，不复制

- **C1 标准浮窗**：`.ry-float-card` + `.ry-float-head` + `.ry-float-title` + `.ry-float-body`；标题 **12px / 400 / #334155**；外壳 `background:#fff; border:1px solid #cbd5e1; box-shadow:0 10px 28px rgba(15,23,42,.18)`；圆角 0。
- **C2 轻量信息浮卡**：`.map-flow-group-info`，标题 `.mfg-title` 同规格 12px/400/#334155。
- **交互**：拖/折/调宽走 `data-ry-*`（`mod/ry-panel.js`），禁止手写 pointer 三件套。
- **卡内节奏**：只用 `.ry-float-row/label/sec/note/legend/chip/value/sep` 角色类。
- **现行清单**：见旧规范 §15.2；新增必须同步该表 + `ci_check_static.cjs` ⑧。

### 新增功能 checklist（精简版，详见旧规范 §15.5）

1. [ ] 定性 C1 / C2 / 例外；C1 挂齐四个类，C2/例外登记 §15.2。
2. [ ] 标题挂 `.ry-float-title`，不写 inline 字号/字重，computed = 12px/400/#334155。
3. [ ] 根节点 `cssText` 只写定位与尺寸，不写外壳视觉；语义配色走双类。
4. [ ] 交互走 `data-ry-*`；卡内只用角色类。
5. [ ] 回归：至少 `tests/v1123_float_title`、`tests/v1300_panel_titles_unify` + `node ci_check_static.cjs`。

---

## 附：三页当前差距清单（迁移待办）

| 类别 | 在线地图 | 大田规划 | 多地形规划 |
|---|---|---|---|
| 左侧标注 | ✅ [v1320] 容器 11px/16px，v807 块全 11px | ✅ [v1320] 单源块 11px + .pp-side 容器兜底 | ✅ 全 11px（基准） |
| 顶部工具栏 | ✅ 34px / 28px | ✅ [v1320] hbar/quick 34px 条 + 28px 钮（tool-mode、tl-ws-btn、文字钮同步 28px） | ✅ 34px / 28px（基准） |
| 悬浮卡片 | ✅ 已统一 | ✅ 已统一 | — 无浮卡 |

> 本文只定标准，不触发迁移。迁移是独立改动，按上表逐页推进、逐页回归。
