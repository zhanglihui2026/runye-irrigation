const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

let idx = head('index.html');
const n = (idx.match(/1126-electric-bolt/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1126 计数异常: ' + n);
idx = idx.split('1126-electric-bolt').join('1127-valve-topmost');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1127-valve-topmost] 2026-12-05 用户要求「调整一下图层，让阀门图标始终位于最上层，把主管上的小方块遮住」：mod/inline-29.js grRenderFittings 块级管路图绘制顺序由 斜管→阀门→三通方块（v671 方块最后画，压住落在主管上的阀门）改为 斜管→三通方块→阀门（阀门最后画=最上层；方块白框仍在线之上）。三级简图 SVG（inline-09）本就方块先、阀门后，一并锁防回退。tests/v1127_valve_topmost.test.cjs 3 条结构回归锁（版本串断言自 v1126 起停写）。 */
const VERSION = 'v1127-valve-topmost';`;
const target = "const VERSION = 'v1126-electric-bolt';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1126 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
if (!tr.includes('../runye-nav.js?v=1126-electric-bolt')) throw new Error('HEAD terrain 无 v1126 nav 引用');
tr = tr.replace('../runye-nav.js?v=1126-electric-bolt', '../runye-nav.js?v=1127-valve-topmost');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1126-electric-bolt/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1126 计数异常: ' + k);
  c = c.split('1126-electric-bolt').join('1127-valve-topmost');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK');
