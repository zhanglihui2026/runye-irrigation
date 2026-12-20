#!/usr/bin/env node
'use strict';
/* tmp/v1148_build_pure.cjs — v1148-front-display-retire 版本串构造（HEAD 已是 v1147-mountain-integration）：
   自动总管显示层退役（用户拍板「先退役显示层」）：
   ① tl-workspace.js drawFrontSegsEx 恒返回空串（统一工作区不再渲染 front 路线/标注；
     克隆底图 #tlWsFrontBase 插回自然落空，front 原生 path 保持 visibility:hidden）
   ② inline-09 v1017b 段总管 if(false) 死块删除（图面渲染永久退役）
   只退显示：front 水力数据（AE 路线/遮蔽态/分段比例）、segTrunk 快照、segWorstPath
   扬程链、图纸简图、轮灌演示全部不动。tests/v1148_front_display_retire.test.cjs 6 条；
   全量 913/911 pass（2 skipped，零口径移交）。
   --restore 恢复构造前文件。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1148_wip');
const OLD = '1147-mountain-integration';
const NEW = '1148-front-display-retire';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js'];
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

const SW_LOG = "/* [v1148-front-display-retire] 2026-12-08 用户拍板「先退役显示层」：主管手绘化（v1138）+ 总管手绘（地图页 plot.trunk）后，三级 front 自动寻路路线与段总管在图面上已无存在意义（用户「已经隐藏的自动总管是不是没意义了」）。tl-workspace.js drawFrontSegsEx 恒返回空串——统一工作区不再渲染 front 线体/长度标注（克隆底图 #tlWsFrontBase 插回落空、front 原生 path 保持 visibility:hidden、覆盖层不再补标注）；inline-09 v1017b 段总管 if(false) 死块删除。只退显示：front 水力数据（AE 路线/遮蔽态/分段比例）、tlDiagramData.segTrunk 快照、segWorstPath 扬程链、图纸简图、轮灌演示全部不动。tests/v1148_front_display_retire.test.cjs 6 条；全量 913/911 pass（2 skipped，零口径移交）。 */\n";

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
