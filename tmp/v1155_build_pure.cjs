#!/usr/bin/env node
'use strict';
/* tmp/v1153_build_pure.cjs — v1155-mountain-drawing 版本串构造（HEAD 已是 v1152-fit-menu）：
   修「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」
   （旧存档规范设计里的无注册自动主管被归一掉，preimage 校验不再恒失败并清空管线）。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律）。
   本次工作区无其它 WIP，故**不执行 --restore**（备份=构造前状态，会回退版本串）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1155_wip');
const OLD = '1154-main-snap';
const NEW = '1155-mountain-drawing';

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

const SW_LOG = "/* [v1155-mountain-drawing] 2026-12-10 山地模块接入核查后的收口：主链路（导航→山地页→9 个山地模块→工具轨→回传→主页接收）本已完整可用（v1147 起），未接入的是另一会话按设计隔离的三项成果（网络水力 C、出图 D、独立演示页）。按用户「先接 D、再接 C」推进，本版只接工作包 D：terrain/mountain-drawing.js 逐字取回（未改其计算与表达语义）——build(plan,hydraulics,options) 出 runye-mountain-drawing/v0.1，renderSvg / printHtml（单页纸张 PDF）/ dxf（AC1018、$INSUNITS=6 米、东-北 XY）。接线三处：terrain/index.html 在契约校验器之后加载该模块（UMD 依赖 RyMountainPlanContract）并收编进 SW CORE；工具轨新增「出图」组（纸张 A4/A3/A1 + 出图预览 + 导出 DXF）；terrain/terrain-ui.js 以 RyMountainPlanAssembly.planReadiness（项目身份 + 园区 + 底图校准证据 + 几何有效）为唯一门槛，缺项如实报缺、不出半成品。★红线：C（管网水力）尚未接线，一律 build(plan,null) ⇒ status=schematic-unverified，图纸强制标注「规划示意图 · 水力未校核」，绝不冒充工程图；DXF 修订与方案不一致时适配器返回 null，拒绝导出旧图。测试：mountain_drawing 6 条（模块自带）+ v1155 接线 5 条（装载顺序/CORE、工具轨三控件、门槛有牙、无水力必降级且图上标注、导出与修订拒绝）；v1147_mountain_toolbar 分组数口径移交（恰好 3 组 → ≥3 组且出图组必须在）；真机 e2e：出图 A3 横向 1:1000（@page 420×297mm，含未校核标注）、DXF 4605 字节 / 15 条 LWPOLYLINE / 21 条 TEXT / AC1018 / $INSUNITS=6；全量 951/953（2 skipped）。 */\n";function build() {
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
