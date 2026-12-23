/* ============================================================
   tests/v1203_nav_steps.test.cjs —— [v1203-nav-steps] 方案A 导航序号+层级条
   ------------------------------------------------------------
   审计第 6 条（4 个入口层级混乱）用户拍板方案 A：
     ① 导航 5 个工作流入口加序号：① 在线地图 ② 分区与布管 ③ 管线编辑
        ④ 多地块 ⑤ 山地（hash/id/feat 全部不动，仅显示名）；
     ② 每个 section 顶部加常驻层级条（.ry-step-bar），写清第几步与结果去向；
     ③ 全站用户可见文案的页名同步（「分区与管路」→「② 分区与布管」等）。
   ============================================================ */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

/* 与 nav_order.test.cjs 同口径：模拟 pre 组 → 非 pre 组的渲染顺序 */
const nav = read('runye-nav.js');
const itemsSrc = nav.slice(nav.indexOf('var ITEMS'), nav.indexOf('var MORE_ITEMS') >= 0 ? nav.indexOf('var MORE_ITEMS') : nav.length);
function labelsOf(src) {
  const labels = [];
  const re = /label:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(src)) !== null) labels.push(m[1]);
  return labels;
}
const allLabels = labelsOf(itemsSrc);

test('① 导航 5 个工作流入口（[v1210] 用户拍板取消序号文字：label 无序号，hash/id 不动）', () => {
  assert.ok(allLabels.includes('在线地图'), '在线地图');
  /* [v1238] 用户指令：分区与布管 → 大田规划、山地 → 多地形规划（label 变，hash/id 不动） */
  assert.ok(allLabels.includes('大田规划'), '大田规划');
  assert.ok(!allLabels.includes('分区与布管'), '旧名「分区与布管」已改为大田规划');
  assert.ok(allLabels.includes('管线编辑'), '管线编辑');
  assert.ok(!allLabels.includes('① 在线地图') && !allLabels.includes('④ 多地块'), '导航 label 不得带步骤序号（v1210 用户拍板）');
  assert.ok(!allLabels.includes('多地块'), '多地块入口已取消，旧工程继续兼容');
  assert.ok(allLabels.includes('多地形规划'), '多地形规划');
  assert.ok(!allLabels.includes('山地'), '旧名「山地」已改为多地形规划');
  /* hash/id 锚点不动（v1105 data-ry-nav-id 契约） */
  for (const h of ['onlineMapSection', 'pipePlanSection', 'tlPipePlanSection']) {
    assert.ok(itemsSrc.includes(h), 'hash 锚点保留：' + h);
  }
  /* [v1332-terrain-merge] 山地入口由外跳独立页改为主页 hash 切换（用户拍板「彻底并入」） */
  assert.ok(/id:\s*'mountain-plan'.*hash:\s*'terrainSection'/.test(itemsSrc), '山地 hash 已切换至主页 terrainSection');
});

test('② oldLabel 字段保留旧显示名（溯源用；[v1210] label 已去序号，正则同步）', () => {
  /* [v1238] oldLabel 链：分区与管路 → 分区与布管 → 大田规划；山地 → 多地形规划 */
  assert.ok(/label:\s*'大田规划'[^]*?oldLabel:\s*'分区与布管'/.test(itemsSrc), 'zone-split oldLabel（上一代名）');
  assert.ok(/label:\s*'管线编辑'[^]*?oldLabel:\s*'管路规划'/.test(itemsSrc), 'pipe-layout oldLabel');
  assert.ok(/label:\s*'多地形规划'[^]*?oldLabel:\s*'山地'/.test(itemsSrc), 'mountain-plan oldLabel');
  assert.ok(!/id:\s*'multi-plot'/.test(itemsSrc), '不重新注册已退役入口');
});

test('③ 层级条新口径（[v1219] 用户指令：①② 顶部提示条取消，③④ 保留）', () => {
  const html = read('index.html');
  /* ①② 用户指令取消整条 .ry-step-bar（绿底提示条太吵），防回流 */
  for (const id of ['onlineMapSection', 'pipePlanSection']) {
    const at = html.indexOf('id="' + id + '"');
    assert.ok(at > 0, 'section 存在：' + id);
    const seg = html.slice(at, at + 1600);
    assert.ok(!seg.includes('ry-step-bar'), id + ' 顶部提示条已按用户指令取消，不得回流');
  }
  /* ③④ 层级条保留 */
  for (const id of ['tlPipePlanSection', 'grPipeSection']) {
    const at = html.indexOf('id="' + id + '"');
    assert.ok(at > 0, 'section 存在：' + id);
    const seg = html.slice(at, at + 1600);
    assert.ok(seg.includes('ry-step-bar'), id + ' 顶部层级条保留');
    assert.ok(seg.includes('ry-step-tag'), id + ' 层级条应有步骤徽章');
  }
  /* ③④ 条文案仍写清来源与去向（[2026-12-21] ③ 条改为「大田规划 · 管路细化」，
     不再单独说「管线编辑」；编号与「导航栏无此入口」的独立入口措辞一并去掉） */
  assert.ok(html.includes('aria-label="大田规划 · 管路细化"'), '③ 条归入大田规划');
  assert.ok(html.includes('管线生成后在同一规划工作区继续') && html.includes('插节点配件、改径 → 左栏「轮灌动画演示」直接看各分区流量与扬程'), '③ 条写来源、节点配件与规划页演示');
  assert.ok(!html.includes('第③步 管线编辑') && !html.includes('自动进入（导航栏无此入口）'), '③ 条不回流「独立步骤/独立入口」口径');
  assert.ok(!html.includes('点「生成施工图」传给在线地图') && !html.includes('回在线地图画手绘总管'), '③ 条不得回流旧「生成施工图/回地图画总管」口径');
});

test('④ 山地顶部层级条（并入主页后断言宿主移交 index.html；[v1332-terrain-merge]）', () => {
  const t = read('index.html');
  /* [v1321] 原「第⑤步 山地」栏头整行取消，步骤导航 aria-label="山地设计步骤" 成为层级条锚点 */
  assert.match(t, /id="mtnStepNav"[^>]*aria-label="山地设计步骤"/, '山地层级条徽章');
  ['地块 / 分区','灌溉参数','连接管网','计算结果'].forEach((label,i)=>assert.match(t,new RegExp('data-mtn-goto="'+(i+1)+'"[^>]*>'+label+'<'), '四步流程各有唯一可点击入口'));
  assert.ok(!t.includes('独立工作区：①'), '删除占据额外网格行的重复长说明');
});

test('⑤ 层级条 CSS 在 style-01.css（不与 .gr-tl-bar 合并）', () => {
  const css = read('mod/style-01.css');
  assert.ok(css.includes('.ry-step-bar{'), '.ry-step-bar 规则存在');
  assert.ok(css.includes('.ry-step-tag{'), '.ry-step-tag 规则存在');
  assert.ok(css.includes('[v1203-nav-steps] 层级条'), '带版本注释');
  assert.ok(css.includes('.gr-tl-bar{'), '返回条 .gr-tl-bar 保留（职责不同）');
});

test('⑥ 全站可见文案页名同步（抽查产品字符串字面量）', () => {
  const i09 = read('mod/inline-09.js');
  assert.ok(i09.includes('请先在「大田规划」页完成分区与管路规划（管线图自动生成）'), 'inline-09 空态文案（v1370 口径：生成管线图按钮已下线，改自动链口径）');
  assert.ok(!i09.includes('「分区与管路」'), 'inline-09 不再引用旧页名（字符串字面量内）');
  const mp = read('runye-map-partition.js');
  assert.ok(mp.includes('「④ 多地块」'), 'map-partition 文案同步');
  const cs = read('cloud-sync.js');
  assert.ok(!cs.includes('分区与管路'), 'cloud-sync 无旧页名');
});
