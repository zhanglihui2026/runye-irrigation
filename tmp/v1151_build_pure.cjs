#!/usr/bin/env node
'use strict';
/* tmp/v1151_build_pure.cjs — v1150-main-sanitize 版本串构造（HEAD 已是 v1149-group-main-filter）：
   存档/块应用入口洗旧自动主管（用户「一直没改对」收口）：ppSetState/ppApplySlot 接入
   ppSanitizeLegacyMains（无 manualMeta 注册即丢，pipeIds 重建、meta 重挂、主管遮蔽键清空、
   m* 挂管节点过滤，幂等）；工具栏新增「清空主管」按钮 #ppClearAllMains →
   window.ppClearAllMainsNow（可撤销）。tests/v1150_main_sanitize 4 条；全量 920/918 pass。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1151_wip');
const OLD = '1150-main-sanitize';
const NEW = '1151-clear-main-nodes';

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

const SW_LOG = "/* [v1151-clear-main-nodes] 2026-12-08 用户要求「点击清空主管按钮之后，主管上的节点也应同步清除」——清空主管只清了管线与管道接驳节点（couplerNodes m*），挂在主管上的三级节点（RyTlNodes，含 v1131 自动阀门节点）与图面配件（AE.fits）仍按 main-N 挂载，管线消失后成为「无主符号」。修复：ppClearManualMainsAll 内接 ppClearMainAttachedNodes——RyTlNodes 里 pid=main-N 全部 removeNode（级联删关联连线 links）、AE.fits 里 pid=main-N 全部 removeFitting；front/branch 不受影响。ppClearAllMainsNow 改走 ppRefreshTLAfterCuts 完整刷新（简图+tlAutoGenerate 按有效集重建 dd.mainPipes+结果栏），回执带「挂管节点 N 个、配件 M 个」。tests/v1151_clear_main_nodes 4 条；全量 924/922 pass（2 skipped）。 */\n";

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
