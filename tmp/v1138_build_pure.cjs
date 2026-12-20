#!/usr/bin/env node
'use strict';
/* tmp/v1138_build_pure.cjs — v1138-manual-main-only 版本串构造
   master HEAD = v1137-tool-mutex；1136 被山地会话占（1136-mountain-toolbar）。
   ★本版特殊性：工作区含另一会话未完成的「取消自动主管」改版（已由本会话收尾），
   index.html 的按钮移除 hunks 只存在于工作区 —— 因此 index.html 从【工作区文件】
   构造（把山地版本串 1136-mountain-toolbar 整体替换为本版串），其余文件照旧走 HEAD。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1138_wip');
const OLD = '1137-tool-mutex';          /* HEAD 版本串（sw.js 等 HEAD 构造文件用） */
const MOUNTAIN = '1136-mountain-toolbar'; /* 工作区 index.html 现存串 */
const NEW = '1138-manual-main-only';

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

const SW_LOG = "/* [v1138-manual-main-only] 2026-12-06 接手另一会话未完成的「主管全面手绘化」改版并收尾发布：①分区生成不再输出自动主管（out.main=[]，分区只自动生成支管/滴灌带/阀门），主管一律由「手绘主管」绘制（端点≤2m 吸附阀门，注册表记全部吸附点 points+分区角度快照 zoneAngleDeg）；②「隐藏自动主管」开关与「主管转向∥/⊥」按钮随自动主管整体退役（hiddenPipes.main.__auto_all 机制、ppAutoMainAllHidden/ppMainPipeDimmed 死代码全清），旧存档遗留的自动主管条目不进有效集、不显示、不参与水力/材料/发布；③分区重排手绘主管重锚升级：单锚=绕吸附阀门按分区角度差旋转+平移、吸附顶点精确贴回阀门新位置（探针实测旋转 30° 后 snapErr=0）；④★收线事务修复（本版核心）：旧码把单地块 preimage（无 .slot）传 ppCommitGroupMemberEdit 恒 return false → 收线提前 return，refreshTL/RyTlWs.render 从未执行——节点插不上手绘主管的真根因（v1133 起被 dd 常驻自动主管几何掩盖），改组态取 ppGroupMemberPreimage()、非组态 null 跳过，与 ppCommitCutDragSnapshots 双提交模式同构；⑤inline-09 完整性守卫放宽：画手绘主管之前 dd.mainPipes=[] 合法，不再判「数据不完整」阻断三级同步（此前分区初生成即抛错）；⑥收线后 ppRefreshTLAfterCuts+RyTlWs.render 立即同步三级几何——节点工具可即时插节点到手绘主管（探针实测 N-06@手绘主管 60.9m）。tests/v1138_manual_main_only.test.cjs 6 条；全量 892/894 pass（2 skipped）；探针五项全绿零报错。 */\n";

function build() {
  backupAll();
  /* index.html：工作区文件（含按钮移除）+ 山地版本串→本版串 */
  let idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const nMountain = (idx.match(new RegExp(MOUNTAIN, 'g')) || []).length;
  const nOld = (idx.match(new RegExp(OLD, 'g')) || []).length;
  if (!nMountain && !nOld) throw new Error('index.html 版本串未命中（既无 ' + MOUNTAIN + ' 也无 ' + OLD + '）');
  idx = idx.split(MOUNTAIN).join(NEW).split(OLD).join(NEW);
  fs.writeFileSync(path.join(ROOT, 'index.html'), idx);
  console.log('built: index.html (mountain串 ' + nMountain + ' 处 + HEAD串 ' + nOld + ' 处 → ' + NEW + ')');

  /* sw.js：HEAD 构造 + SW_LOG + VERSION */
  let sw = head('sw.js');
  if (!sw.includes("const VERSION = 'v" + OLD + "';")) throw new Error('sw.js VERSION 行未命中');
  const firstLog = sw.indexOf('/* [v');
  if (firstLog < 0) throw new Error('sw.js 日志注释区未找到');
  sw = sw.slice(0, firstLog) + SW_LOG + sw.slice(firstLog);
  sw = sw.replace("const VERSION = 'v" + OLD + "';", "const VERSION = 'v" + NEW + "';");
  fs.writeFileSync(path.join(ROOT, 'sw.js'), sw);
  console.log('built: sw.js (HEAD 构造)');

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
