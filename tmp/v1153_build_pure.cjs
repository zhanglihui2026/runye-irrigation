#!/usr/bin/env node
'use strict';
/* tmp/v1153_build_pure.cjs — v1153-canonical-legacy-mains 版本串构造（HEAD 已是 v1152-fit-menu）：
   修「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」
   （旧存档规范设计里的无注册自动主管被归一掉，preimage 校验不再恒失败并清空管线）。
   REPLACE_ONLY 含两个辅助 html（nav_stable_ids 发布纪律）。
   本次工作区无其它 WIP，故**不执行 --restore**（备份=构造前状态，会回退版本串）。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1153_wip');
const OLD = '1152-fit-menu';
const NEW = '1153-canonical-legacy-mains';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js',
  '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'];
const RESTORE_ONLY = [];

function head(p) { return execSync('git show HEAD:' + JSON.stringify(p), { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8'); }
function wipName(p) { return p.replace(/[\\/]/g, '__'); }

function backupAll() {
  fs.mkdirSync(WIP, { recursive: true });
  ['index.html', 'sw.js'].concat(REPLACE_ONLY, RESTORE_ONLY).forEach(p => {
    fs.copyFileSync(path.join(ROOT, p), path.join(WIP, wipName(p)));
    console.log('backup:', p);
  });
}

const SW_LOG = "/* [v1153-canonical-legacy-mains] 2026-12-08 修用户截图弹窗「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」——改任一分区参数（角度/面积/数量）就弹一次并清空全部管线。根因：v1138 主管手绘化后 network.mainPipes 只有「用户手绘（运行时 manualMeta 有注册）」与「旧版自动生成（无注册，v1150 起 ppSetState/ppApplySlot 入口即洗，同时重建 pipeIds.main、清 hiddenPipes.main）」两种来源，而旧存档的**规范设计 canonical** 里仍留着那批自动主管（adapter 只建模 mainPipes、不建模 manualMeta）⇒ L2 提交的 preimage 校验里运行时（已洗）与 canonical（未洗）在 network 上恒不一致 ⇒ fail-closed 拦下 ⇒ ppAutoGeneratePipes 走失败分支清空管线并 alert。修法：comparable(plot) 重构为 normalized(plot,metaKeys)，canonical 与 preimage 两侧都先按运行时注册表（beforePlan.manualMeta）剔除无注册/已 stale 主管，并同步剔 pipeIds.main 与 hiddenPipes.main 键：旧存档垃圾两侧剔光后自然相等（事务继续，canonical 随本次提交自我修复）；手绘主管两侧都有注册仍参与比对（并发防线不松）。console.warn 增补 network 差异子键便于定位。测试 tests/v1153_canonical_legacy_mains 5 条；pipe_to_map ⑨ 口径移交（漂移改用已注册 m1）；全量 935/933 pass（2 skipped）。 */\n";

function build() {
  backupAll();
  const headIdx = head('index.html');
  const nIdx = (headIdx.match(new RegExp(OLD, 'g')) || []).length;
  if (!nIdx) throw new Error('index.html 未命中 ' + OLD);
  fs.writeFileSync(path.join(ROOT, 'index.html'), headIdx.split(OLD).join(NEW));
  console.log('built: index.html (' + nIdx + ' 处)');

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
