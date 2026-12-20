#!/usr/bin/env node
'use strict';
/* tmp/v1157_build_pure.cjs — v1157-econ-balance 版本串构造（HEAD = v1156-mountain-hydraulics）。
   本版工作区改过 index.html（新增 mod/econ-balance.js 脚本 + 演示条比选块）与 sw.js（CORE 增一条），
   所以不能用 `git show HEAD:<p>` 重建，一律**就地替换** OLD→NEW，构造前把原文件备份到
   tmp/v1157_wip/<path 转 __>（`terrain/index.html` 与主 `index.html` 同名，必须转义，否则互覆）。
   用法：node tmp/v1157_build_pure.cjs            就地构造
         node tmp/v1157_build_pure.cjs --restore  回退到构造前的工作区状态 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1157_wip');
const OLD = '1156-mountain-hydraulics';
const NEW = '1157-econ-balance';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js',
  '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const ALL = ['index.html', 'sw.js'].concat(REPLACE_ONLY);

function wipName(p) { return p.replace(/[\\/]/g, '__'); }
function readBody(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function writeBody(p, s) { fs.writeFileSync(path.join(ROOT, p), s); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  ALL.forEach(p => {
    fs.copyFileSync(path.join(ROOT, p), path.join(WIP, wipName(p)));
    console.log('backup:', p);
  });
}

function build() {
  backupAll();
  /* sw.js：日志区插在最前（每条独占一行、文本末尾必须有换行，否则会粘成 `*//*`），再改 VERSION。 */
  const log = fs.readFileSync(path.join(__dirname, '_v1157_swlog.txt'), 'utf8').replace(/\r?\n$/g, '') + '\n';
  let sw = readBody('sw.js');
  if (!sw.includes("const VERSION = 'v" + OLD + "';")) throw new Error('sw.js VERSION 行未命中 ' + OLD);
  const firstLog = sw.indexOf('/* [v');
  if (firstLog < 0) throw new Error('sw.js 日志注释区未找到');
  sw = sw.slice(0, firstLog) + log + sw.slice(firstLog);
  sw = sw.replace("const VERSION = 'v" + OLD + "';", "const VERSION = 'v" + NEW + "';");
  writeBody('sw.js', sw);
  console.log('built: sw.js (log + VERSION)');

  ['index.html'].concat(REPLACE_ONLY).forEach(p => {
    const s = readBody(p);
    const n = (s.match(new RegExp(OLD, 'g')) || []).length;
    if (!n) { console.warn('warn: ' + p + ' 无 ' + OLD + '（0 处替换）'); return; }
    writeBody(p, s.split(OLD).join(NEW));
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
