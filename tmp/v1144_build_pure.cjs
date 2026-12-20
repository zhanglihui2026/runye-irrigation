#!/usr/bin/env node
'use strict';
/* tmp/v1144_build_pure.cjs — v1144-batch-fixes 版本串构造（本版批量五项，HEAD 已是 v1142-toolbar-font）：
   A.需求E 左下管径读数档位区间（odsTxt）｜B.需求③ 三级管网参数工具栏取消（保留改管径入口）
   C.需求① 更新管路后分区参数变化自动清空手绘主管｜D.需求② 节点下拉菜单（三通/弯头/阀门/变径）
   E.需求D 手绘主管按钮样式+主管编辑模式。
   --restore 恢复山地 WIP。 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WIP = path.join(__dirname, 'v1144_wip');
const OLD = '1142-toolbar-font';
const NEW = '1144-batch-fixes';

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

const SW_LOG = "/* [v1144-batch-fixes] 2026-12-07 批量五项。①需求E：三级工作区左下管径读数由「图面改径按管长加权均值」改「档位区间」——混合改径时显示 Ø110~160 而非 130.8 这种 PE 档位里不存在的假规格（用户实测加权均值 130.8 实为 Ø110/Ø160 混合；SDR13.6 下 Ø160 内径=136.5 排除内径泄漏）；odsTxt 区间口径只供左下读数与简图参数行，ods 数值口径保留给材料清单/系统图/水力页零回归。②需求③：左工具栏「三级·管网参数」分组取消（v858 搬演示组+v1096 隐藏结果条后只剩空壳），#tlSide 常驻三级页左栏，v1096 预留恢复路径释放 #tlPlanBar2（水力结果条+tlCalSel 三下拉=改管径入口），ry-cad-toolbar HOSTS/GRP_FOR/ALL_GRPS 同步清理。③需求①：点击「更新管路」后对比分区签名（去 mainRot——主管转向不算分区参数变化），变化即清空手绘主管（v1138 后主管一律手绘：mainPipes/manualMeta/pipeIds.main/m* 节点/主管遮蔽键）+回执提示重画；未变化保留重锚跟随。④需求②：在线地图「绘制节点」按钮改下拉菜单（节点/三通/弯头90°/45°弯头/阀门/变径），选中后点管线插入带 fittings 标记的节点（RyTlNodes.addAt 第三参经 sanitizeFittings），材料清单「变径（节点）」显式计数优先（派生口径兜底防双计），发布快照透传 fittings 供地图侧提示。⑤需求D：手绘主管按钮专属强调样式（.pp-btn-main-draw 蓝系描边），顶部工具栏新增「主管编辑」按钮（editMain 模式：手绘主管顶点手柄拖拽调整，靠近阀门 ≤2m 吸附，落定 manualMeta points/anchors 对位更新+事务提交，Esc 退出）。tests/v1143_batch.test.cjs 68 条；口径移交 v1112/v1120/v1128（回执三元）/v1131（bom 加 reducer+frozen 带 fittings）/v1135/v1136（hoverSnap 扩展 editMain+cursor 链）；全量 905/907 pass（2 skipped）。 */\n";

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
