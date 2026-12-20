#!/usr/bin/env node
'use strict';
/* tmp/v1134_build_pure.cjs — v1134-valve-key-vi 版本串构造
   HEAD 已是 v1133-manual-main；本版只抬版本串 + sw.js 追加日志注释（无 index.html hunks）。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1134_wip');
const OLD = '1133-manual-main';           /* 裸串：同时命中 index.html 的 v=1133-... 与 sw.js 的 'v1133-...' */
const NEW = '1134-valve-key-vi';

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

const SW_LOG = '/* [v1134-valve-key-vi] 2026-12-06 修复（v1131 一期遗留，v1133 手绘主管场景暴露）：阀门节点 valveKey 必须用阀门序号做身份（valve-v<vi>），不能用主管索引（valve-main-i）——同一条主管上有多个阀门时（手绘主管一条线串全部阀门）key 冲突，upsertAutoValveNodes 按 key 幂等合并只剩最后一个节点（探针实测 5 阀门仅剩 N-01）。旧 key 存档在下次生成时自然移除、新 key 新增，平滑迁移。tests/v1131 结构断言口径移交（valve-v<vi> 正锁 + pid 生成负锁）。发布链路探针复核：手绘主管发布后 dd/snapshot 有效集=1 条手绘、5 阀门节点 N-01..N-05 全部挂接。 */\n';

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
