# 润野灌溉设计工具（整合在线地图版）

基于耐特菲姆（Netafim）数据的灌溉系统设计工具，包含在线地图面积测量功能。

> 🤖 **接手本项目的 agent / 开发者请先读 [AGENT_HANDOFF.md](AGENT_HANDOFF.md)**
> —— 里面有上线架构分布、已知代码缺陷、平台硬约束（匿名不能调云函数）、以及**需要用户拍板的 5 个问题**。

## 站点结构

| 文件 | 说明 |
| --- | --- |
| `index.html` | 润野灌溉设计工具主程序（精准灌溉 / 实际方案 / 面积测量 / 管路规划 / 材料清单） |
| `runye-landing.html` | 导航门户页 |
| `index.html#onlineMapSection` | 在线地图面积测量（Leaflet + 高德卫星瓦片，支持在卫星图上画框实测亩数并回传地块绘制）；历史独立页 `runye-map-measure.html` 已删除 |
| `runye-irrigation-illustrated-manual.html` | 使用说明 |
| `二级系统图.html` | 二级管路系统图（接收主程序计算结果） |
| `三级系统图.html` | 三级管路系统图（接收主程序计算结果） |
| `耐特菲姆滴灌带长度查询器.html` | 滴灌带最大铺设长度查询（入口压力 × 坡度） |
| `digital-agriculture/` | 数字农业独立模块（花生、辣椒、气候决策及农艺资料），见 [模块 README](digital-agriculture/README.md) 与 [开发规则](digital-agriculture/AGENTS.md)。种植页面实现已集中在此目录；旧根路径只保留跳转壳。工作台源码在 [功能归档](feature-archive/数字农业工作台/README.md)，当前没有活动接收端 |
| `peanut-tool.html` | （旧入口跳转壳 → digital-agriculture/peanut-tool.html） |
| `数字农业.html` | （旧入口跳转壳 → digital-agriculture/index.html） |
| `qicai-huasheng/schedule-core.js` | （旧路径兼容加载器 → digital-agriculture/qicai-huasheng/schedule-core.js） |
| `qicai-huasheng/`、`lajiao-zhibao/`、`decision-engine/` | （历史页面 URL 兼容壳 → digital-agriculture/ 内的对应页面） |
| `hero-driptape.jpg` | 门户页 Hero 底图 |

数字农业拆分方案的历史记录见 [docs/digital-agriculture-extraction.md](docs/digital-agriculture-extraction.md)；v382 后的边界与遗留影响见 `AGENT_HANDOFF.md` 与方案文档 §12.1。

## 入口

打开 `index.html` 或 `runye-landing.html` 即可使用。所有页面顶部导航栏可互相跳转，"返回主页"按钮回到门户页。

## 建模模块

顶部“数字化建模”进入独立的参数化节点建模试验区；“三维建模”仅预留入口。模块使用与主界面一致的主题，模型只保留于当前会话，不读写灌溉计算、地块库或材料清单。

后续 agent 请先阅读 [建模开发规则](modeling/AGENTS.md) 和 [模块说明与接口](modeling/README.md)。源码在 `modeling/parametric/`，修改后运行 `node modeling/build.cjs` 更新离线嵌入页。用户直接打开即可运行，无需构建。

## 插件生态（Plugin System v1）

主程序壳（`core/`）+ 插件（`plugins/<id>/`）：每个插件一个目录（`manifest.json` + `main.js` + `style.css`），ES Module 导出 `activate(ctx) / deactivate()`；权限按 manifest 声明裁剪、崩溃隔离、卸载零残留。协议字段、ctx 接口与六条硬约束见 **[PLUGIN_DEV.md](PLUGIN_DEV.md)**。

- **写第一个插件**：复制 `plugins/_template/` 整个目录，改 manifest 的 `id`/`name`、把代码里的 `tpl-` 前缀换成你的 id，再把目录登记进 `plugins.json` 即可（模板本身在闸门看管下，烂不了）。
- **内置插件**：`archive`（项目档案）/ `bom`（BOM 导出）/ `case-lib`（案例推荐）。`pipe-optim`（管网优化）、`hello-world`（协议自检示例）自 v1108 起，`calib`（参数标定）、`sprinkler`（喷灌成果 · 山地模块只读展示）自 v1109 起从默认插件清单移除，不再占用顶部导航；源码保留，需要时把对应行加回 `plugins.json` 即可恢复。
- **顶部导航形态（v1110）**：原「更多 ▾」折叠组改为**常驻展开**——过滤系统 / 系统图 / 等高线解析 / 滴灌带查询 4 项直接铺在顶栏，无需点击展开。`.fn-more` / `.fn-more-panel` 容器类名保留（多个插件以此为锚点或容器），折叠逻辑退役、源码保留，日后可恢复。

### ⚠️ 安全声明（Trust-by-code，接插件前必读）

**安装插件 = 在你的浏览器里运行第三方代码。** 插件体系目前是纯前端沙箱：

- 权限裁剪（`manifest.permissions`）只约束**注入给插件的 API 面**，不是浏览器级隔离——拿到 `read:diagram` 的插件读到的数据，它理论上可以外传；
- 插件脚本没有 CSP 隔离、没有 iframe 沙箱，**不要安装来路不明的插件**；
- 社区插件分发（开放 `plugins.json` 为目录索引）启用前，必须先补 CSP / SRI / 审核机制三者之一；
- 存档数据是用户真实业务数据，云端每用户隔离（uid 维度），插件只能通过声明了 `archive:*` 权限的受控通道读写。

## 发布说明

本仓库用于 GitHub Pages 静态托管。根目录即站点根，仓库名 `runye-irrigation`。

### 首次配置（换电脑 / 重新克隆后必须做一次）

```powershell
git config core.hooksPath scripts/git-hooks
node scripts/version-hash.cjs --check    # 自检：应输出全绿
```

`core.hooksPath` 是仓库级配置、不进版本库——不配置则推送前闸门（pre-push）静默失效。
钩子做**只读检查**（version-hash + doc-sync），红即阻断推送并打印修复指引；它不改任何文件。

### 发布三步（钩子缺失时的人肉防线）

1. `npm run check` —— 静态契约 + 资源哈希 + 文档快照
2. `npm test` —— 全量回归
3. `git push` —— GitHub Pages 自动部署

### ⚠️ 注意

> 注意：在线地图已统一在 `index.html#onlineMapSection`；地图回传依赖联网加载高德卫星瓦片与 Leaflet 本地依赖，并通过 `core/measured-area-bridge-store.js` 等桥接层传参，发布后照常可用。
