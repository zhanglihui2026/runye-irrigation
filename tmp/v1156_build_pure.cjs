#!/usr/bin/env node
'use strict';
/* tmp/v1156_build_pure.cjs — v1156-mountain-hydraulics 版本串构造（HEAD = v1155-mountain-drawing）。
   与 v1155 的差别：本版**改过工作区里的 terrain/index.html 与 sw.js**（新增 C 的脚本与 CORE 条目），
   所以不能再用 `git show HEAD:<p>` 重建（会把工作区改动冲掉），一律就地替换 OLD→NEW。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律）。
   备份目录 tmp/v1156_wip/<path 转 __>，--restore 回退到构造前的工作区状态。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1156_wip');
const OLD = '1155-mountain-drawing';
const NEW = '1156-mountain-hydraulics';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js',
  '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const ALL = ['index.html', 'sw.js'].concat(REPLACE_ONLY);

function wipName(p) { return p.replace(/[\\/]/g, '__'); }
function readBody(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  ALL.forEach(p => {
    fs.copyFileSync(path.join(ROOT, p), path.join(WIP, wipName(p)));
    console.log('backup:', p);
  });
}

function build() {
  backupAll();
  /* sw.js：日志区插在最前，再改 VERSION。日志文本末尾必须有换行，否则两条 /* 会粘成 *//* */
  const log = fs.readFileSync(path.join(__dirname, '_v1156_swlog.txt'), 'utf8').replace(/\r?\n$/g, '') + '\n';
  let sw = readBody('sw.js');
  if (!sw.includes("const VERSION = 'v" + OLD + "';")) throw new Error('sw.js VERSION 行未命中 ' + OLD);
  const firstLog = sw.indexOf('/* [v');
  if (firstLog < 0) throw new Error('sw.js 日志注释区未找到');
  sw = sw.slice(0, firstLog) + log + sw.slice(firstLog);
  sw = sw.replace("const VERSION = 'v" + OLD + "';", "const VERSION = 'v" + NEW + "';");
  fs.writeFileSync(path.join(ROOT, 'sw.js'), sw);
  console.log('built: sw.js');

  const idx = readBody('index.html');
  const nIdx = (idx.match(new RegExp(OLD, 'g')) || []).length;
  if (!nIdx) throw new Error('index.html 未命中 ' + OLD);
  fs.writeFileSync(path.join(ROOT, 'index.html'), idx.split(OLD).join(NEW));
  console.log('built: index.html (' + nIdx + ' 处)');

  REPLACE_ONLY.forEach(p => {
    const s = readBody(p), n = (s.match(new RegExp(OLD, 'g')) || []).length;
    if (!n) { console.warn('warn: ' + p + ' 无 ' + OLD + '（0 处替换）'); return; }
    fs.writeFileSync(path.join(ROOT, p), s.split(OLD).join(NEW));
    console.log('built:', p, '(' + n + ' 处替换)');
  });
  console.log('BUILD DONE');
}

function restore() {
  ALL.forEach(p => {
    const bak = path.join(WIP, wipName(p));
    if (!fs.existsSync(bak)) { console.warn('no backup for', p); return; }
    fs.copyFileSync(bak, path.join(ROOT, p));
    console.log('restore:', p);
  });
  console.log('RESTORE DONE');
}

if (process.argv[2] === '--restore') restore();
else build();
