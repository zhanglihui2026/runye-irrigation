const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

let idx = head('index.html');
const n = (idx.match(/1127-valve-topmost/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1127 计数异常: ' + n);
idx = idx.split('1127-valve-topmost').join('1128-panel-two-lines');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1128-panel-two-lines] 2026-12-05 用户要求「这个面板显示的文字改下，两行显示，现在这个面板加宽一些，这样就可以把文字两行都显示出来了」：重排状态面板（#ppStatusPanel）回执拆行——两条成功路径（自动重算/手动更新管路）的回执由「标题+条数挤一行」（长行在面板内硬折行出「阀门\\n8」孤字）拆为 标题行/条数行/提示行 三行；面板宽度 min(430px→520px)。tests/v1128_panel_two_lines.test.cjs 5 条结构回归锁；tests/v1112 回执断言口径移交。版本串断言自 v1126 起停写。 */
const VERSION = 'v1128-panel-two-lines';`;
const target = "const VERSION = 'v1127-valve-topmost';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1127 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
tr = tr.replace('../runye-nav.js?v=1127-valve-topmost', '../runye-nav.js?v=1128-panel-two-lines');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1127-valve-topmost/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1127 计数异常: ' + k);
  c = c.split('1127-valve-topmost').join('1128-panel-two-lines');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK');
