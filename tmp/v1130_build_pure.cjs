const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

let idx = head('index.html');
const n = (idx.match(/1129-receipt-two-rows/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1129 计数异常: ' + n);
idx = idx.split('1129-receipt-two-rows').join('1130-ws-tee-hidden');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1130-ws-tee-hidden] 2026-12-05 用户反馈「箭头指向的位置显示不对，应该是阀门，怎么是小方块呢…主管跟支管连接的位置是阀门才对」：统一工作区=二级画布（阀门，下层）+三级 SVG 克隆叠层（上层），M13 克隆时只透明化 data-tlvalve 组，三通/弯头方块留在叠层里 —— 与画布阀门重叠时压住阀门。修复：tl-workspace.js 克隆底图时把 data-junction-tee / data-junction-elbow-mark 一并 opacity=0，工作区由画布阀门唯一标识主管×支管连接；三级简图（图纸输出）不受影响（那里顺序本就方块先、阀门后）。v1127 修的是另一块画布（inline-29 块级图内部顺序），本版补上工作区叠层这一处。tests/v1130_ws_tee_hidden.test.cjs 3 条结构回归锁（版本串断言自 v1126 起停写）。 */
const VERSION = 'v1130-ws-tee-hidden';`;
const target = "const VERSION = 'v1129-receipt-two-rows';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1129 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
tr = tr.replace('../runye-nav.js?v=1129-receipt-two-rows', '../runye-nav.js?v=1130-ws-tee-hidden');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1129-receipt-two-rows/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1129 计数异常: ' + k);
  c = c.split('1129-receipt-two-rows').join('1130-ws-tee-hidden');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK');
