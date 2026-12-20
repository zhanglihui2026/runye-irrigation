#!/usr/bin/env node
'use strict';
/* tmp/v1149_build_pure.cjs — v1149-group-main-filter 版本串构造（HEAD 已是 v1148-front-display-retire）：
   组态合并视图主管防线（用户实测「重排回执仍报主管 4/支管 16」——ppCollectGroupAllPipes
   无条件收 slot.mainPipes，v1138 前旧自动主管与 canonical 投影回潮的「无主」主管全部
   进入合并视图显示/统计/发布）。防线：只收带手绘注册（manualMeta[pipeId] 且非 stale）
   的条目；slot.manualMeta 缺失 ⇒ 该块主管整块不收。tests/v1149_group_main_filter 3 条；
   全量 916/914 pass（2 skipped）。
   ★ REPLACE_ONLY 含两个辅助 html（v1148 教训：nav_stable_ids 发布纪律会拦漏抬）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1149_wip');
const OLD = '1148-front-display-retire';
const NEW = '1149-group-main-filter';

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

const SW_LOG = "/* [v1149-group-main-filter] 2026-12-08 用户实测「重排回执仍报主管 4/支管 16/三级 0/阀门 16」——组态合并视图 ppCollectGroupAllPipes 无条件收 slot.mainPipes：v1138 前旧存档自动主管与 canonical 投影回潮的「无主」主管（drawing-design-group-adapter 双向建模 mainPipes 但不建模 manualMeta，往返一轮手绘注册即丢）全部进入合并视图显示/统计/发布。防线：主管收集按 slot.manualMeta[pipeId]（非 stale）过滤，slot.manualMeta 缺失（旧存档）⇒ 该块主管整块不收；支管/滴灌带不受影响。下次「更新管路」后主管归零（无手绘时），画面不再出现来源不明主管段。tests/v1149_group_main_filter 3 条；全量 916/914 pass（2 skipped）。 */\n";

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
