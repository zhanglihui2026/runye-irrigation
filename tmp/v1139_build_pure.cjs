#!/usr/bin/env node
'use strict';
/* tmp/v1139_build_pure.cjs — v1139-publish-manual-main 版本串构造
   HEAD 已是 v1138-manual-main-only；本版只抬版本串 + sw.js 追加日志注释。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1139_wip');
const OLD = '1138-manual-main-only';
const NEW = '1139-publish-manual-main';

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

const SW_LOG = "/* [v1139-publish-manual-main] 2026-12-06 用户 v1138 线上实测「点生成施工图弹『在线地图管线、阀门或节点寻路快照不完整/不同步』」——用户目标：把手绘主管跟节点一起传给在线地图，地图手绘总管后连成水路闭环。根因两处（都在发布事务）：①阀门 mi 兜底 mi=i 是『每分区一根主管』时代的巧合口径——主管手绘化后阀门不再自带 mi（分区生成 out.main=[]），只剩一条手绘主管时 i≥1 全部越界，寻路快照校验（mi<expectedMainCount）必拒；修复=显式合法 mi 直用，否则按锚点（无锚点用阀位）就近归属当前主管（探针实测 5 阀门全部归属 main-0）；②节点所属管线已不存在（旧自动主管时代遗留节点，用户截图左面板可见 N-20@主管#4）发布时硬抛『施工节点所属管线不存在』阻断整次发布；修复=跳过并 toast 提示（与配件发布『宽容失败』同口径），route.nodes 与 publishedNodes.items 用同一份过滤清单快照天然一致；阀门自动节点（v1131 valveKey 幂等 upsert）重排/重发布时自动重锚到手绘主管不受影响。tests/v1139_publish_manual_main.test.cjs 3 条（v1084 tier 口径移交）；全量 893/895 pass（2 skipped）；发布探针拦截 RyMapPartition.capture 实测发布快照 mains=1、valveMi 全 0、悬挂节点 0。 */\n";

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
