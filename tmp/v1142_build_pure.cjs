#!/usr/bin/env node
'use strict';
/* tmp/v1142_build_pure.cjs — v1142-toolbar-font 版本串构造
   HEAD 已是 v1141-headcap-path-fix；本版只抬版本串 + sw.js 追加日志注释。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1142_wip');
const OLD = '1141-headcap-path-fix';
const NEW = '1142-toolbar-font';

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

const SW_LOG = "/* [v1142-toolbar-font] 2026-12-06 用户问「左侧工具栏的文字大小不能大于导航栏，现在工具栏的文字分为几级」。实测（playwright computed）：导航栏 .fn-link=13px/500；左工具栏文字共 5 级——13px（仅面板头「⚙ 工具栏」，与导航栏持平）、12px/600（四个分组标题）、11px（正文主力：小节灰条标题/设置按钮/表格表单）、10.5px（提示文案）、10px（空状态说明），15px 仅「«」收起图标（非文字）——除面板头持平外无超导航栏项。唯一漏网：.pp-plan-bar 主区口径 13px（style-01.css）漏进工具栏——「面积成组 ×亩」行（经 ry-cad-toolbar 搬进 #ryCadGrpDemo，无 .pp-side 祖先，既有 v538 按 .pp-side 压的选择器罩不住）继承 13px，比周围 11px 正文大两级；修复=#ryCadSide 全作用域把 .pp-plan-bar/.pp-plan-item 压回 11px，input/select 走既有 11/12px 专属规则不受影响，主区 #tlPipePlanSection 等的 13px 口径不动。tests/v1142_toolbar_font.test.cjs 3 条（结构锁+主区口径不受影响锁）；全量 904/906 pass（2 skipped）。 */\n";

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
