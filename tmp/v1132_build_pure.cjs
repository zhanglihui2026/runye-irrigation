const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

/* 版本串：HEAD(v1131) → v1132-smart-plan-detach */
let idx = head('index.html');
const n = (idx.match(/1131-valve-auto-nodes/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1131 计数异常: ' + n);
idx = idx.split('1131-valve-auto-nodes').join('1132-smart-plan-detach');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1132-smart-plan-detach] 2026-12-05 用户指令「智能规划先从主程序剥离吧，但是这个功能保留，后面我需要再增加」：入口摘除、业务全保留（v385/v805 惯例）——runye-nav.js 注释掉 ai-plan-legacy 导航条目（主程序 AI 面板本就 display:none，导航条目是唯一入口），plugins.json 摘除 ai-plan 壳插件注册（否则壳插件自行重建入口）；runye-ai-plan.js / plugins/ai-plan/ 业务零改动，?smart=1 独立窗口照常可用；恢复方法写在 runye-nav.js 注释里。tests/v1132_smart_plan_detach.test.cjs 4 条（版本串断言自 v1126 起停写）。 */
const VERSION = 'v1132-smart-plan-detach';`;
const target = "const VERSION = 'v1131-valve-auto-nodes';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1131 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
tr = tr.replace('../runye-nav.js?v=1131-valve-auto-nodes', '../runye-nav.js?v=1132-smart-plan-detach');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1131-valve-auto-nodes/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1131 计数异常: ' + k);
  c = c.split('1131-valve-auto-nodes').join('1132-smart-plan-detach');
  fs.writeFileSync(p, c);
}

/* runye-nav.js 纯文件 = HEAD + 注释 hunk（与工作区山地版所做的手术一致） */
let nav = head('runye-nav.js');
const oldEntry = "    { id: 'ai-plan-legacy', label: '智能规划', href: 'index.html?smart=1#pipePlanSection', win: 1, feat: 'ai-plan', title: '独立窗口打开：AI 对话规划（主窗口地块分区不受影响）' },\n";
if (!nav.includes(oldEntry)) throw new Error('HEAD runye-nav.js 无 ai-plan-legacy 条目');
const commentBlock = "    /* [v1132 2026-12-05 用户指令] 智能规划从主程序剥离（入口摘除，功能全保留）：\n       runye-ai-plan.js 在主程序本就 display:none（非 ?smart=1 页面），导航条目是唯一\n       入口；plugins.json 的 ai-plan 壳插件注册同步摘除。功能保留：?smart=1 独立窗口\n       与 runye-ai-plan.js 业务零改动。\n       要恢复：① 解开下行注释；② plugins.json 加回 { \"id\": \"ai-plan\", \"path\": \"plugins/ai-plan/\" }。\n    { id: 'ai-plan-legacy', label: '智能规划', href: 'index.html?smart=1#pipePlanSection', win: 1, feat: 'ai-plan', title: '独立窗口打开：AI 对话规划（主窗口地块分区不受影响）' },\n    */\n";
nav = nav.replace(oldEntry, commentBlock);
fs.writeFileSync('runye-nav.js', nav);
console.log('PURE-BUILD-OK');
