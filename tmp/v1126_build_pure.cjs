const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

/* index.html: 26 处 1124→1126 */
let idx = head('index.html');
const n = (idx.match(/1124-component-valve/g) || []).length;
if (n !== 26) throw new Error('HEAD index.html 1124 计数异常: ' + n);
idx = idx.split('1124-component-valve').join('1126-electric-bolt');
fs.writeFileSync('index.html', idx);

/* sw.js: VERSION→v1126 + 沿革注释 */
let sw = head('sw.js');
const insert = `/* [v1126-electric-bolt] 2026-12-05 用户选定方案A「电动阀现状默认哪个 不好，换个样式表示」：electric 分支符号红⊗→红圈内白色闪电（canvas fill + SVG polygon 双分支）；原红⊗保留为新增样式「通用阀」（cross，逐字节=v1124 电动阀旧符号）；ryValveGlyph 增 styleOverride 参数修 v1124 面板预览全部渲染当前样式的缺陷（预览按本行样式）；材料清单 zoneValve 规格去「· 电动」后缀（inline-09 + runye-material-audit.js 两处）。测试不再断言具体版本串（并发山地会话 v1125-mountain-toolbar 占用共享工作区版本串，跳号 v1126）；结构回归锁 tests/v1126_electric_bolt.test.cjs 8 条。 */
const VERSION = 'v1126-electric-bolt';`;
const target = "const VERSION = 'v1124-component-valve';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1124 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

/* terrain/index.html: nav 引用 1124→1126 */
let tr = head('terrain/index.html');
if (!tr.includes('../runye-nav.js?v=1124-component-valve')) throw new Error('HEAD terrain 无 v1124 nav 引用');
tr = tr.replace('../runye-nav.js?v=1124-component-valve', '../runye-nav.js?v=1126-electric-bolt');
fs.writeFileSync('terrain/index.html', tr);

/* bootstrap / 管路 / 耐特菲姆: 1124→1126 */
for (const p of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html']) {
  let c = head(p);
  const k = (c.match(/1124-component-valve/g) || []).length;
  if (k !== 1) throw new Error(p + ' 1124 计数异常: ' + k);
  c = c.split('1124-component-valve').join('1126-electric-bolt');
  fs.writeFileSync(p, c);
}
console.log('PURE-BUILD-OK: 6 files written');
