#!/usr/bin/env node
'use strict';
/* tmp/v1152_build_pure.cjs — v1152-fit-menu 版本串构造（HEAD 已是 v1151-clear-main-nodes）：
   工具栏「配件 ▾」下拉菜单（三通/弯头/阀门/节点四项收进菜单，阀门随整合回归）。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律：这两个文件的版本串不抬会假红）。
   本次工作区无山地/其它 WIP，故**不执行 --restore**（备份=构造前状态，会把版本串回退成旧串）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1152_wip');
const OLD = '1151-clear-main-nodes';
const NEW = '1152-fit-menu';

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

const SW_LOG = "/* [v1152-fit-menu] 2026-12-08 用户要求「把阀门弯头之类的按钮整合到一个可以起名配件，点击之后向下展开，插入相应的配件」——三级工具轨原有「三通/弯头/节点」三个常驻按钮（阀门 v824 因与分区组重复删除），改为一个「配件 ▾」主按钮 + 向下展开浮层菜单四项：三通/弯头/阀门/节点（配件组合）。四个菜单项保留原 id（tlWsFitTee/Elbow/Valve/Node），FIT_BTNS 接线与 RyTlWs.setFitMode(k) 通路零改动；阀门随整合回归（v824 当年取消的是并排重复的独立常驻按钮，不是阀门能力）。★坑一：主按钮被 inline-18 写上 data-ry-icon 后受 v802 的 font-size:0!important 支配，ry-icons BY_ID 没登记就不插 SVG ⇒ 空白方块，故双登记（BY_ID + P.fitmenu）。★坑二：菜单容器必须挂 document.body——留在 #ryDrawingHost 内既被工具轨 32×32!important 压成图标方块，又被 body 直属的 #ppStatusPanel（z 9998）盖住、点菜单项被状态面板拦走。交互：toggle 开合/选中项 aria-pressed 高亮/主按钮换成当前配件 glyph（文字被 font-size:0 隐藏，只能靠图标+aria-label 表达）/外部点击·滚动·缩放·Esc 收起/工具轨不可见不展开。tests/v1152_fit_menu 6 条；全量 930/928 pass（2 skipped）。 */\n";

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
