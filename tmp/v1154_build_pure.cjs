#!/usr/bin/env node
'use strict';
/* tmp/v1153_build_pure.cjs — v1154-main-snap 版本串构造（HEAD 已是 v1152-fit-menu）：
   修「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」
   （旧存档规范设计里的无注册自动主管被归一掉，preimage 校验不再恒失败并清空管线）。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律）。
   本次工作区无其它 WIP，故**不执行 --restore**（备份=构造前状态，会回退版本串）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1154_wip');
const OLD = '1153-canonical-legacy-mains';
const NEW = '1154-main-snap';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js',
  '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const RESTORE_ONLY = [];

function head(p) { return execSync('git show HEAD:' + JSON.stringify(p), { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }
function wipName(p) { return p.replace(/[\\/]/g, '__'); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY).forEach(p => {
    fs.copyFileSync(path.join(ROOT, p), path.join(WIP, wipName(p)));
    console.log('backup:', p);
  });
}

const SW_LOG = "/* [v1154-main-snap] 2026-12-10 手绘主管吸附对齐手绘总管参数（用户「手绘主管的捕捉似乎不那么灵敏，按照手绘总管的相关参数来要求手绘主管的节点参数吧」）：旧口径 ppSnapValveAt(p,2) 是固定 2 米、只吸阀门，本项目比例尺 0.598~1.5 m/px 下只有 1.3~3.3px，点不准就不吸；总管同一块地是 RyTrunkSnap 的屏幕像素 SNAP_PX=14、节点类 ×2=28px、PRIORITY 表。改为 ppSnapPxToM(按 transform 把像素折成米，横竖取几何平均) + ppArcPointAt + ppSnapMainAt：容差直接读 RyTrunkSnap.SNAP_PX/COUPLER_PX_MULT，优先级读 PRIORITY(main-coupler 0 < trunk-vertex 3 < valve-node 5 < branch-start 6)，打分 score=prio*1e6+d；目标四类=N-xx 施工节点(pid+atM 在设计/显示折线同一弧长，旧存档自动主管上的节点跳过)/已绘主管端点拐点/分区阀门(带 vi)/支管起点；落点、hover 预览、拖顶点三处同函数(v852 原则)。落点写设计位、返回 dx/dy 供渲染：白圈与 hover 高亮环改贴显示位(阀门有 gap/2≈10m 避让)，段长/总长按真实落点算并显示「吸附「阀门/施工节点/…」」；manualMeta 只收阀门吸附(收线 + ppMainEditCommit)，否则重锚查不到 valves[vi] 判 stale 弹「不跟随」；ppSnapValveAt 删除。测试 tests/v1154_main_snap 7 条 + 口径移交 v1133/v1135/v1136/v1138/v1143；真机探针 mpp=0.598/14px=8.37m/28px=16.74m、hover 环蓝色像素 0→125、10px(≈6m)落点精确等于阀门设计位、40px(≈24m)不吸。全量 940/942。 */\n";

function build() {
  backupAll();
  const headIdx = head('index.html');
  const nIdx = (headIdx.match(new RegExp(OLD, 'g')) || []).length;
  if (!nIdx) throw new Error('index.html 未命中 ' + OLD);
  fs.writeFileSync(path.join(ROOT, 'index.html'), headIdx.split(OLD).join(NEW));
  console.log('built: index.html (' + nIdx + ' 处)');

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
