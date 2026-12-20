const fs = require('fs');
const { execSync } = require('child_process');
const head = (p) => execSync('git show HEAD:' + p, { maxBuffer: 50 * 1024 * 1024 }).toString('utf8');

/* --- index.html --- */
let idx = head('index.html');
const n1123 = (idx.match(/1123-float-title/g) || []).length;
if (n1123 !== 26) throw new Error('HEAD index.html 1123 计数异常: ' + n1123);
idx = idx.split('1123-float-title').join('1124-component-valve');
// 从工作区提取 v1124 按钮块（注释行 + 按钮行）
const wt = fs.readFileSync('index.html', 'utf8');
const wtLines = wt.split('\n');
const bi = wtLines.findIndex(l => l.includes('[v1124] 组件面板'));
if (bi < 0) throw new Error('工作区 index.html 找不到 v1124 按钮块');
const block = wtLines.slice(bi, bi + 2); // 注释 + 按钮
// 插入到 HEAD 的 ppStatusBtn 行之后
const ix = idx.split('\n');
const pi = ix.findIndex(l => l.includes('id="ppStatusBtn"'));
if (pi < 0) throw new Error('HEAD 找不到 ppStatusBtn 行');
ix.splice(pi + 1, 0, ...block);
idx = ix.join('\n');
fs.writeFileSync('index.html', idx);

/* --- sw.js --- */
let sw = head('sw.js');
const wtSw = fs.readFileSync('tmp/v1124_wip/sw.worktree.js', 'utf8');
const cStart = wtSw.indexOf('/* [v1124-component-valve]');
const vEnd = wtSw.indexOf("const VERSION = 'v1124-component-valve';");
if (cStart < 0 || vEnd < 0) throw new Error('工作区 sw.js 找不到 v1124 块');
const insert = wtSw.slice(cStart, vEnd + "const VERSION = 'v1124-component-valve';".length);
const target = "const VERSION = 'v1123-float-title';";
if (!sw.includes(target)) throw new Error('HEAD sw.js 无 v1123 VERSION');
sw = sw.replace(target, insert);
fs.writeFileSync('sw.js', sw);

/* --- terrain/index.html --- */
let tr = head('terrain/index.html');
if (!tr.includes('../runye-nav.js?v=1123-float-title')) throw new Error('HEAD terrain 无 v1123 nav 引用');
tr = tr.replace('../runye-nav.js?v=1123-float-title', '../runye-nav.js?v=1124-component-valve');
fs.writeFileSync('terrain/index.html', tr);

/* --- 校验：纯文件 vs 工作区备份，差异应只含 mountain 相关行 --- */
function diffLines(a, b) {
  const A = a.split('\n'), B = b.split('\n'); const out = [];
  // 简易 LCS 太重，用逐行集合差（假设行内容唯一性足够）
  const setA = new Set(A);
  for (const l of B) if (!setA.has(l)) out.push('+ ' + l.trim().slice(0, 90));
  const setB = new Set(B);
  for (const l of A) if (!setB.has(l)) out.push('- ' + l.trim().slice(0, 90));
  return out;
}
console.log('== index.html 纯 vs 工作区 差异 ==');
console.log(diffLines(idx, wt).map(l => l.slice(0, 100)).join('\n'));
console.log('== sw.js 纯 vs 工作区 差异 ==');
console.log(diffLines(sw, wtSw).map(l => l.slice(0, 100)).join('\n'));
console.log('== terrain 纯 vs 工作区 差异（行数）==');
console.log(diffLines(tr, fs.readFileSync('tmp/v1124_wip/terrain.worktree.html', 'utf8')).length + ' 行（山地大改，仅展示计数）');
