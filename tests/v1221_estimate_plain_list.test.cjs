/* v1221-estimate-plain-list：山地页初估结果列表化 —— 正文不再出现内部段 ID（pipe-xxx）
   与工况 ID（group:…/outlet-…），改「文字+列表」+「图上定位」按钮。
   防回流：任何人把旧拼接写法加回正文即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const ui = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 旧拼接写法绝迹：段 ID / 工况原始 groupId / 内部 zoneId 不进正文 */
assert.ok(!ui.includes("esc(p.segmentId) + (p.status"), '正文不得拼接段 ID（旧写法 esc(p.segmentId)+(p.status… 已废弃）');
assert.ok(!ui.includes("'工况 ' + esc(p.groupId)"), '正文不得拼接工况原始 groupId（旧写法已废弃）');
assert.ok(!ui.includes("esc(p.zoneId)"), '正文不得拼接内部 zoneId');

/* ② 新写法存在：列表结构 + 类别编号 + group:/single: 前缀剥离 + 定位按钮 */
assert.ok(ui.includes("ul class=\"t-est-list\""), '初估结果必须用 ul.t-est-list 列表');
assert.ok(ui.includes("kindSeq[kind] = (kindSeq[kind] || 0) + 1"), '管段必须按类别顺序编号（总管1/主管1/支管1）');
assert.ok(ui.includes("g.indexOf('group:') === 0") && ui.includes('轮灌组「'), 'groupId 必须剥 group: 前缀改「轮灌组「…」」');
assert.ok(ui.includes("g.indexOf('single:') === 0") && ui.includes('未分组末端单独运行'), 'single: 前缀必须改「未分组末端单独运行」');
assert.ok(ui.includes("data-est-locate=\"' + esc(p.segmentId) + '\""), '定位按钮必须带 data-est-locate 属性（原始 ID 只进按钮）');

/* ③ 定位按钮接线：委托 mountainFocusObject('pipe', …)（与支管列表 data-outlet-locate 同机制） */
assert.ok(/mtnEstimateSummary'\)\.addEventListener\('click'[\s\S]{0,300}data-est-locate[\s\S]{0,300}mountainFocusObject\('pipe'/.test(ui), '初估结果必须有 data-est-locate 点击委托 → mountainFocusObject(pipe)');

/* ④ CSS：列表与定位按钮样式存在（与支管列表按钮同风格） */
assert.ok(css.includes('#mtnEstimateSummary .t-est-head'), 'CSS 缺 .t-est-head 小节标题样式');
assert.ok(css.includes('#mtnEstimateSummary ul.t-est-list'), 'CSS 缺 t-est-list 列表样式');
assert.ok(/#mtnEstimateSummary ul\.t-est-list button\{[^}]*text-decoration:underline/.test(css), 'CSS 缺定位按钮下划线样式');

/* ⑤ sw.js 版本契约 */
assert.ok(/const VERSION = 'v1221-estimate-plain-list';/.test(sw), 'VERSION 必须抬到 v1221-estimate-plain-list');
assert.ok(/VERSION 沿革：v1221-estimate-plain-list/.test(sw), 'VERSION 沿革必须含 v1221 条目');

console.log('v1221_estimate_plain_list: 5 组断言全部通过');
