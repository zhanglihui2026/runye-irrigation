#!/usr/bin/env node
'use strict';
/* tmp/v1164_build_pure.cjs — v1164-mountain-workflow 版本串构造（HEAD = v1163-node-cross-fitting）。
   ★ v1163 踩过「只换数字不换后缀」的坑，本版 OLD/NEW 一律写**完整串**。
   `terrain/index.html` 与主 `index.html` 备份必须转义路径分隔符。
   用法：node tmp/v1164_build_pure.cjs            就地构造
         node tmp/v1164_build_pure.cjs --restore  回退到构造前工作区 */
const fs = require('fs');
const path = require('path');
const OLD = '1163-node-cross-fitting';
const NEW = '1164-mountain-workflow';
const ROOT = path.resolve(__dirname, '..');
const WIP = path.join(__dirname, 'v1164_wip');
const NUM_FILES = ['index.html', 'terrain/index.html', 'core/bootstrap.js',
  '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const ALL = NUM_FILES.concat(['sw.js']);
const restore = process.argv.indexOf('--restore') >= 0;
function backupPath(rel) { return path.join(WIP, rel.replace(/[\\/]/g, '__')); }

if (!restore && !fs.existsSync(WIP)) fs.mkdirSync(WIP, { recursive: true });
ALL.forEach(function (rel) {
  const file = path.join(ROOT, rel), backup = backupPath(rel);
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
  const file = path.join(ROOT, rel), src = fs.readFileSync(file, 'utf8');
  const n = src.split(OLD).length - 1;
  if (!n) throw new Error(rel + ' 未找到版本串 ' + OLD);
  fs.writeFileSync(file, src.split(OLD).join(NEW));
  console.log('bump ' + rel + ': ' + n + ' 处');
});

const swPath = path.join(ROOT, 'sw.js');
let sw = fs.readFileSync(swPath, 'utf8');
const versionLine = "const VERSION = 'v" + OLD + "';";
if (sw.indexOf(versionLine) < 0) throw new Error('sw.js VERSION 行未找到：' + OLD);
sw = sw.replace(versionLine, "const VERSION = 'v" + NEW + "';");
const at = sw.indexOf('/* [v' + OLD + ']');
if (at < 0) throw new Error('找不到旧日志锚点：' + OLD);
const log = fs.readFileSync(path.join(__dirname, '_v1164_swlog.txt'), 'utf8').replace(/\r?\n$/, '') + '\n';
if (sw.indexOf('/* [v' + NEW + ']') < 0) sw = sw.slice(0, at) + log + sw.slice(at);
fs.writeFileSync(swPath, sw);
console.log('sw VERSION + log -> v' + NEW);
console.log('BUILD DONE');
