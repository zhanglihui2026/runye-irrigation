const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

let idx = head('index.html');
const n = (idx.match(/1128-panel-two-lines/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1128 计数异常: ' + n);
idx = idx.split('1128-panel-two-lines').join('1129-receipt-two-rows');
fs.writeFileSync('index.html', idx);

let sw = head('sw.js');
const insert = `/* [v1129-receipt-two-rows] 2026-12-05 用户反馈「不是去掉第三行提示，是把前面两行改为一行」：重排状态面板回执最终口径 =「标题+条数」单行（恢复'支管）：主管 …'拼接）+「发布提示」行，共两行；v1128 的 520px 加宽保证第一行不再硬折行出「阀门\\n8」孤字。tests/v1128_panel_two_lines.test.cjs 断言改锁两行最终口径（5 条）；tests/v1112 回执断言恢复单行格式。版本串断言自 v1126 起停写。 */
const VERSION = 'v1129-receipt-two-rows';`;
const target = "const VERSION = 'v1128-panel-two-lines';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1128 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

let tr = head('terrain/index.html');
tr = tr.replace('../runye-nav.js?v=1128-panel-two-lines', '../runye-nav.js?v=1129-receipt-two-rows');
fs.writeFileSync('terrain/index.html', tr);

for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1128-panel-two-lines/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1128 计数异常: ' + k);
  c = c.split('1128-panel-two-lines').join('1129-receipt-two-rows');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK');
