#!/usr/bin/env node
'use strict';
/* tmp/v1137_build_pure.cjs — v1137-tool-mutex 版本串构造
   HEAD 已是 v1135-manual-main-ux；本版只抬版本串 + sw.js 追加日志注释。
   ★跳号说明：1136 已被山地会话并发占用（1136-mountain-toolbar），本版跳到 1137。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1137_wip');
const OLD = '1135-manual-main-ux';
const NEW = '1137-tool-mutex';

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

const SW_LOG = "/* [v1137-tool-mutex] 2026-12-06 用户反馈「我点击其他按钮时候应该自动切换其他按钮的功能，而不是一直停留在手绘主管上……我应该是点击节点按钮，手绘主管按钮自动停止……现在我没法在手绘主管上插入节点」：统一工具互斥——管路工具组（节点/三通/弯头/阀门/划线按钮）与二级模式（ppState.mode，含 manualMain）是两套并行状态：manualMain 激活时三级层 pointerEvents='none'（v1135 穿透），点节点后点击仍穿透到二级画布被手绘落点吞掉。统一口径（用户拍板）：切到任何一侧，另一侧自动退出——①ppSetMode 切二级模式自动调 ppExitTlToolModes()（RyTlWs.setFitMode(null)/setLineMode(null)）退出三级工具态，同时退出接驳放置态；②document capture click 锁管路工具组五按钮（capture 先于工具轨自身绑定执行）：手绘中点工具按钮则 ppSetMode('main') 自动停止（清草稿/关穿透），随后点画布必达管线层——节点可插到手绘主管上（探针实测 N-06@手绘主管 30.9m）；③mouseup manualMain 分支兜底：接驳放置态激活时不落手绘点。tests/v1136_tool_mutex.test.cjs 6 条；探针四项全绿（互斥双向+节点插入+Esc 闭环），零 JS 错误。 */\n";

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
