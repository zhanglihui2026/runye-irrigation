const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

let idx = head('index.html');
const n = (idx.match(/1130-ws-tee-hidden/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1130 计数异常: ' + n);
idx = idx.split('1130-ws-tee-hidden').join('1131-valve-auto-nodes');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1131-valve-auto-nodes] 2026-12-05 一期·阀门自动挂节点（用户拍板方案A）：每个分区级阀门在其主管锚点处自动持有 N-xx 节点（RyTlNodes.upsertAutoValveNodes 幂等 upsert，valveKey=阀门身份，fittings 恒空→材料零重复计）；每次管线生成/重算都跑（重排后节点跟着阀门走）；设计侧（工作区红点/简图节点层）跳过 autoValve 不画、不可点选；节点随既有发布链路传在线地图，地图端画特殊阀门标记（蓝底白闪电圆徽，不用普通紫色圆点），并作为总管连接节点参与 M14 连接判定——为二期「隐藏自动主管+手绘主管吸附阀门」打地基。tests/v1131_valve_auto_nodes.test.cjs 12 条（6 条功能+6 条结构，版本串断言自 v1126 起停写）。 */
const VERSION = 'v1131-valve-auto-nodes';`;
const target = "const VERSION = 'v1130-ws-tee-hidden';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1130 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
tr = tr.replace('../runye-nav.js?v=1130-ws-tee-hidden', '../runye-nav.js?v=1131-valve-auto-nodes');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1130-ws-tee-hidden/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1130 计数异常: ' + k);
  c = c.split('1130-ws-tee-hidden').join('1131-valve-auto-nodes');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK');
