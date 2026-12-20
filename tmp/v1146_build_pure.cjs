#!/usr/bin/env node
'use strict';
/* tmp/v1146_build_pure.cjs — v1146-manual-clear-on-regen 版本串构造（清空时机前移到重排入口，HEAD 已是 v1144-batch-fixes）：
   A.需求E 左下管径读数档位区间（odsTxt）｜B.需求③ 三级管网参数工具栏取消（保留改管径入口）
   C.需求① 更新管路后分区参数变化自动清空手绘主管｜D.需求② 节点下拉菜单（三通/弯头/阀门/变径）
   E.需求D 手绘主管按钮样式+主管编辑模式。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1146_wip');
const OLD = '1144-batch-fixes';
const NEW = '1146-manual-clear-on-regen';

const REPLACE_ONLY = ['terrain/index.html', 'core/bootstrap.js'];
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

const SW_LOG = "/* [v1146-manual-clear-on-regen] 2026-12-07 用户实测反馈「我调整了分区面积，结果我原来的手绘主管就乱了，按说分区面积调整之后，手绘的主管应该清空才对」——v1144 需求①的清空时机（点击更新管路时检测）在生产场景不成立：改面积后 400ms 自动链抢先重排，手绘主管被刚体「旋转+平移」重锚跟随，而面积变化后阀门整体重排，刚体近似必然错位=用户看到的「乱」。修复=清空时机前移到重排入口（ppAutoGeneratePipes 摘出分支）：分区签名（去 mainRot，主管转向不算）与手绘主管收线基准不同即 ppClearManualMainsAll（mainPipes/pipeIds.main/manualMeta/m* 节点/主管遮蔽键）+toast 提示重画，不再保留重锚；签名相同（主管转向∥/⊥、仅管线几何重生成）仍保留重锚跟随。ppUpdatePipesNow 改消费 window.__ppManualClearedByRegen 标志换回执口径（消费即清零），基准规范化保留。tests/v1143_batch.test.cjs C8 断言口径移交（70 条全过）；全量 905/907 pass（2 skipped）。 */\n";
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
