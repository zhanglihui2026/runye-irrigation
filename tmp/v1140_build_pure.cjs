#!/usr/bin/env node
'use strict';
/* tmp/v1140_build_pure.cjs — v1140-demo-zone-map 版本串构造
   HEAD 已是 v1139-publish-manual-main；本版只抬版本串 + sw.js 追加日志注释。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1140_wip');
const OLD = '1139-publish-manual-main';
const NEW = '1140-demo-zone-map';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const RESTORE_ONLY = ['runye-nav.js'];

function head(p) { return execSync('git show HEAD:' + JSON.stringify(p), { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }
function wipName(p) { return p.replace(/[\\/]/g, '__'); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY).forEach(p => {
    fs.copyFileSync(path.join(ROOT, p), path.join(WIP, wipName(p)));
    console.log('backup:', p);
  });
}

const SW_LOG = "/* [v1140-demo-zone-map] 2026-12-06 用户 v1139 线上实测两条反馈：①「8 个分区怎么只显示 4 个分区，是不是轮灌组搞错了」②「分区动画演示水路没问题，但一个区域应该高亮显示，怎么没了」。根因=轮灌演示引擎（mod/map-flow-demo.js）整体建立在「主管 i ↔ 分区 i ↔ 阀门 i」索引对位上——主管全面手绘化（v1138）后用户画 4 根主管服务 8 分区，collect 取 total=mainsLL.length=4 直接砍掉一半分区（zi≥4 全部『没有主管管段』被跳过）；高亮消失则是 v1139 阀门 mi 就近归属（全部=0）撞上演示侧 groupOf(v.mi) 的分区阀门映射（mi 语义=接哪根主管，≠分区号）。修法=几何化重映射三层：①发布侧（inline-09）阀门快照带 zi=分区号（mi 保留主管归属语义）；②演示侧 collect 改 total=branchLL.length（分区数=支管数）+ buildMainOfZone 纯函数建分区→主管几何归属映射（分区阀门锚点优先、支管首端回退，point-to-segment 就近）；③全部索引消费点改走 zi/mainOfZone——buildFlowRoutes 主区主管/分区阀门、valveOnOwnMain 记键、entrancesOf 节点分组（按主管服务的分区组反查）、render 阀门开闭/显示位、validateConnection 逐组判定按分区取 perMain[mainOfZone[zi]]、validationSignature 加映射；旧快照（无 zi/无映射字段）全部回退旧口径（valveZiOf 回退 mi），既有用户流程零影响。附带：手绘主管十字光标（v1139b，plot-editor.js 4 处——ppCutDragReady 排除 manualMain 防 grab 覆盖+误触拖分区线，另三处松手按模式恢复光标）。tests/v1140_demo_zone_map.test.cjs 5 条（v1084 tier/缺阀门诊断/v1084f 阀门显示位+valveOnOwnMain 记键/v1139 push 行口径移交）；全量 898/900 pass（2 skipped）；发布探针实测 route.valves valveZi=[0..4] 连续唯一、valveMi 全 0、sigOk。 */\n";

function build() {
  backupAll();
  let idx = head('index.html').split(OLD).join(NEW);
  fs.writeFileSync(path.join(ROOT, 'index.html'), idx);
  console.log('built: index.html (', (head('index.html').match(new RegExp(OLD, 'g')) || []).length, '处 )');

  let sw = head('sw.js');
  if (!sw.includes("const VERSION = 'v" + OLD + "';")) throw new Error('sw.js VERSION 行未命中');
  const firstLog = sw.indexOf('/* [v');
  if (firstLog < 0) throw new Error('sw.js 日志注释区未找到');
  sw = sw.slice(0, firstLog) + SW_LOG + sw.slice(firstLog);
  sw = sw.replace("const VERSION = 'v" + OLD + "';", "const VERSION = 'v" + NEW + "';");
  fs.writeFileSync(path.join(ROOT, 'sw.js'), sw);
  console.log('built: sw.js');

  REPLACE_ONLY.forEach(p => {
    let s = head(p);
    const n = (s.match(new RegExp(OLD, 'g')) || []).length;
    if (!n) console.warn('warn: ' + p + ' 无 ' + OLD + '（0 处替换）');
    fs.writeFileSync(path.join(ROOT, p), s.split(OLD).join(NEW));
    console.log('built:', p, '(' + n + ' 处替换)');
  });
  console.log('BUILD DONE');
}

function restore() {
  ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY).forEach(p => {
    const bak = path.join(WIP, wipName(p));
    if (!fs.existsSync(bak)) { console.warn('no backup for', p); return; }
    fs.copyFileSync(bak, path.join(ROOT, p));
    console.log('restore:', p);
  });
  console.log('RESTORE DONE');
}

if (process.argv[2] === '--restore') restore();
else build();
