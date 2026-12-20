#!/usr/bin/env node
'use strict';
/* tmp/v1163_build_pure.cjs — v1163-node-cross-fitting 版本串构造（HEAD = v1162-terrain-panel-font）。
   未新增资源文件，仍统一走备份 + OLD→NEW 就地替换，功能提交与版本 chore 分两笔。
   `terrain/index.html` 与主 `index.html` 同名，备份必须转义路径分隔符，否则互覆。
   用法：node tmp/v1163_build_pure.cjs            就地构造
         node tmp/v1163_build_pure.cjs --restore  回退到构造前的工作区状态 */
const fs = require('fs');
const path = require('path');
const OLD_NUM = '1162';
const NEW_NUM = '1163';
const OLD_VER = 'v1162-terrain-panel-font';
const NEW_VER = 'v1163-node-cross-fitting';
const ROOT = path.resolve(__dirname, '..');
const WIP = path.join(__dirname, 'v1163_wip');
const NUM_FILES = [
  'index.html',
  'terrain/index.html',
  'core/bootstrap.js',
  '管路接驳拼装.html',
  '耐特菲姆滴灌带长度查询器.html'
];
const ALL = NUM_FILES.concat(['sw.js']);
const restore = process.argv.indexOf('--restore') >= 0;
function backupPath(rel) { return path.join(WIP, rel.replace(/[\\/]/g, '__')); }

if (!restore && !fs.existsSync(WIP)) fs.mkdirSync(WIP, { recursive: true });
ALL.forEach(function (rel) {
  const file = path.join(ROOT, rel);
  const backup = backupPath(rel);
  if (!restore && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
});

if (restore) {
  ALL.forEach(function (rel) {
    const backup = backupPath(rel);
    if (fs.existsSync(backup)) fs.copyFileSync(backup, path.join(ROOT, rel));
  });
  console.log('RESTORE DONE');
  process.exit(0);
}

NUM_FILES.forEach(function (rel) {
  const file = path.join(ROOT, rel);
  const src = fs.readFileSync(file, 'utf8');
  const n = (src.split(OLD_NUM).length - 1);
  fs.writeFileSync(file, src.split(OLD_NUM).join(NEW_NUM));
  console.log('bump ' + rel + ': ' + n + ' 处');
});

const swPath = path.join(ROOT, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const log = fs.readFileSync(path.join(__dirname, '_v1163_swlog.txt'), 'utf8').replace(/\r?\n$/, '') + '\n';
const versionLine = "const VERSION = '" + OLD_VER + "';";
if (sw.indexOf(versionLine) < 0) throw new Error('sw.js VERSION 行未找到：' + OLD_VER);
sw = sw.replace(versionLine, "const VERSION = '" + NEW_VER + "';");
const at = sw.indexOf('/* [v' + OLD_VER.slice(1) + ']');
if (at < 0) throw new Error('找不到旧版日志锚点：' + OLD_VER);
if (sw.indexOf('/* [v' + NEW_VER.slice(1) + ']') < 0) sw = sw.slice(0, at) + log + sw.slice(at);
fs.writeFileSync(swPath, sw);
console.log('sw VERSION + log -> ' + NEW_VER);
console.log('BUILD DONE');
