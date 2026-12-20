#!/usr/bin/env node
'use strict';
/* tmp/v1135_build_pure.cjs — v1135-manual-main-ux 版本串构造
   HEAD 已是 v1134-valve-key-vi；本版只抬版本串 + sw.js 追加日志注释。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1135_wip');
const OLD = '1134-valve-key-vi';
const NEW = '1135-manual-main-ux';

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

const SW_LOG = "/* [v1135-manual-main-ux] 2026-12-06 用户反馈「手绘主管操作起来不直观，应该类似在线地图手绘总管一样的逻辑，绘图时用显示虚线，这样能看到绘制轨迹，点击阀门附近应该有个吸附的感觉」：对齐手绘总管（v852）交互——①橡皮筋虚线：已落末点→光标预览点的淡蓝虚线（2px dash 4,7），预览终点与真实落点走同一个吸附函数同一容差（v852 原则：click 与 mousemove 各写一份迟早漂移）；②吸附高亮：光标靠近阀门（≤2m）在该阀门显示位置画大号白芯蓝环（画在阀门符号之上、画第一个点之前就生效）；③已落线与预览线分离：manualMain 的 currentLine 绘制传副本引用避开 ppDrawLine 对 currentLine 的自动延伸到光标内置行为（实线 draft 会盖住虚线，用户分不清已落/预览）；④键盘：Esc 丢草稿/退模式、回车收线（对齐总管「双击/回车完成」）；⑤右键撤点同步撤 currentSnap（错位会致收线锚点串位）；⑥进入模式 tip 操作提示 + crosshair 光标 + 段长/总长提示浮框。tests/v1135_manual_main_ux.test.cjs 6 条；Edge 截图实测吸附高亮/橡皮筋虚线/长度浮框全到位。 */\n";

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
