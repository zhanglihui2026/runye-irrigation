#!/usr/bin/env node
'use strict';
/* tmp/v1133_build_pure.cjs — v1133-manual-main 发布构造
   步骤：① 备份山地混合工作区文件（唯一名） ② HEAD 纯构造（HEAD 内容 + v1133 版本串替换 + v1133 hunks）
   提交由外层 git pathspec 完成；恢复由 --restore 子命令执行 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1133_wip');
const OLD = '1132-smart-plan-detach';   /* 裸版本串：同时命中 index.html 的 v=1132-... 与 sw.js 的 'v1132-...' */
const NEW = '1133-manual-main';         /* 同为裸串；sw.js VERSION 行用 'v'+NEW 拼接 */

/* 需要构造（HEAD+版本串替换）的文件 */
const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
/* 仅备份恢复（工作区=山地版，本版不提交） */
const RESTORE_ONLY = ['runye-nav.js'];

function head(p) { return execSync('git show HEAD:' + JSON.stringify(p), { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }
function wipName(p) { return p.replace(/[\\/]/g, '__'); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  const all = ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY);
  all.forEach(p => {
    const src = path.join(ROOT, p);
    if (!fs.existsSync(src)) throw new Error('missing ' + p);
    fs.copyFileSync(src, path.join(WIP, wipName(p)));
    console.log('backup:', p, '->', wipName(p));
  });
}

/* v1133 sw.js 日志注释（插入在文件头注释块顶部：紧跟在上一条版本注释之前） */
const SW_LOG = '/* [v1133-manual-main] 2026-12-05 二期·手绘主管：自动生成的主管可一键隐藏（hiddenPipes.main.__auto_all 特殊键），手绘主管替代——显式 manualMain 模式（不踩 v304 防误画拦截），端点≤2m 自动吸附阀门（按显示几何判定——阀门符号有避让偏移，用户点的是偏移后符号），收线注册 ppState.manualMeta（key=String(pipeId)→{anchors:[首,末],stale}，折线保持纯数组——JSON.stringify 会丢弃数组自定义属性，挂数组属性在 ppGetState/存档/slot/撤销所有 JSON 边界全丢，探针实测 mainPipes 总数 +1 而 manualN=0）；分区重排手绘条目摘出→接回→按锚点刚体重锚（单锚平移/双锚相似变换）+注册表按新 pipeId re-map；ppEffectiveMainPipes 统一口径：__auto_all 自动主管与 stale 断链手绘不进水力/材料/发布（不回传在线地图）；manualMain 模式激活时三级管线层 pointerEvents=none 放行二级画布落点（v777 统一工作区叠层挡点击，inline-18 syncLayers 同步让路）。manualMeta 随 PP_SLOT_KEYS/ppGetState/ppSetState 白名单持久化。tests/v1133_manual_main.test.cjs 14 条；tests/v1114 PP_SLOT_KEYS 断言口径移交；tests/v1057 灰虚线断言口径移交。版本串断言自 v1126 起停写。 */\n';

const PP_BUTTONS = [
  '    <!-- [v1133 二期·手绘主管] 用户需求：自动生成的主管可一键隐藏，自己手绘主管替代',
  '         （端点自动吸附阀门，分区重排后手绘主管跟着阀门重锚）；手绘主管完整参与',
  '         水力/材料/发布，隐藏的自动主管不回传在线地图。关闭隐藏时有手绘主管会先询问。 -->',
  '    <button class="pp-btn" data-mode="manualMain" id="ppManualMainBtn"',
  '            title="手绘主管：点击画布落点绘制主管折线（靠近阀门自动吸附），双击/右键收线；手绘主管参与水力计算与材料清单，并随「生成施工图」发布到在线地图">手绘主管</button>',
  '    <button class="pp-btn-ghost" id="ppAutoMainBtn" aria-pressed="false"',
  '            title="隐藏自动主管：自动生成的主管退为灰色虚线，不参与水力计算、材料清单，也不发布到在线地图；手绘主管不受影响。关闭时会询问手绘主管去留">隐藏自动主管</button>',
  ''
].join('\n');

function build() {
  backupAll();
  /* ① index.html：HEAD + 版本串替换 + 按钮 hunks */
  let idx = head('index.html').split(OLD).join(NEW);
  const anchor = '    <button class="pp-btn" data-mode="maskPipe">遮蔽管线</button>\n';
  if (!idx.includes(anchor)) throw new Error('index.html 按钮锚点丢失');
  idx = idx.replace(anchor, anchor + PP_BUTTONS);
  fs.writeFileSync(path.join(ROOT, 'index.html'), idx);
  console.log('built: index.html (26 处版本串预期:', (head('index.html').match(new RegExp(OLD, 'g')) || []).length, ')');

  /* ② sw.js：HEAD + 顶部日志注释 + VERSION 替换（sw.js 的 VERSION/日志注释带 v 前缀） */
  let sw = head('sw.js');
  if (!sw.includes("const VERSION = 'v" + OLD + "';")) throw new Error('sw.js VERSION 行未命中');
  const firstLog = sw.indexOf('/* [v');
  if (firstLog < 0) throw new Error('sw.js 日志注释区未找到');
  sw = sw.slice(0, firstLog) + SW_LOG + sw.slice(firstLog);
  sw = sw.replace("const VERSION = 'v" + OLD + "';", "const VERSION = 'v" + NEW + "';");
  fs.writeFileSync(path.join(ROOT, 'sw.js'), sw);
  console.log('built: sw.js');

  /* ③ 版本串替换文件 */
  REPLACE_ONLY.forEach(p => {
    let s = head(p);
    const n = (s.match(new RegExp(OLD, 'g')) || []).length;
    if (!n) console.warn('warn: ' + p + ' 无 ' + OLD + ' 版本串（0 处替换）');
    s = s.split(OLD).join(NEW);
    fs.writeFileSync(path.join(ROOT, p), s);
    console.log('built:', p, '(' + n + ' 处替换)');
  });
  console.log('BUILD DONE');
}

function restore() {
  const all = ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY);
  all.forEach(p => {
    const bak = path.join(WIP, wipName(p));
    if (!fs.existsSync(bak)) { console.warn('no backup for', p); return; }
    fs.copyFileSync(bak, path.join(ROOT, p));
    console.log('restore:', p);
  });
  console.log('RESTORE DONE');
}

if (process.argv[2] === '--restore') restore();
else build();
