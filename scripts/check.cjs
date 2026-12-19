#!/usr/bin/env node
'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const node = process.execPath;

function run(label, command, args, options = {}) {
  console.log(`\n== ${label} ==`);
  const summary = options.summary === true;
  delete options.summary;
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options
  });
  if (result.stdout) {
    if (summary && result.status === 0) {
      const lines = result.stdout.split(/\r?\n/).filter(line =>
        /^(?:ℹ tests |ℹ pass |ℹ fail |ℹ skipped |== 结论：|== ci_check_static：|全部检查通过。)/.test(line)
      );
      process.stdout.write((lines.length ? lines.join('\n') : '通过。') + '\n');
    } else process.stdout.write(result.stdout);
  }
  if (result.stderr && !(summary && result.status === 0)) process.stderr.write(result.stderr);
  if (result.error) {
    console.error(`${label}: ${result.error.message}`);
    return 1;
  }
  return result.status === 0 ? 0 : (result.status || 1);
}

const listed = spawnSync('git', [
  'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.js', '*.cjs', '*.mjs'
], { cwd: root, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 });
if (listed.error || listed.status !== 0) {
  console.error(`无法通过 Git 枚举检查文件：${listed.error?.message || listed.stderr?.toString() || listed.status}`);
  process.exit(1);
}

// Git's cached path can retain the old name while a tracked file is moved into
// an untracked archive directory. Syntax-check files that exist at their
// current paths; ci_check_static separately verifies every runtime reference.
const files = listed.stdout.toString('utf8').split('\0').filter(file =>
  file && fs.existsSync(path.resolve(root, file))
);
if (files.length < 50) {
  console.error(`语法检查枚举到 ${files.length} 个 JS/CJS/MJS 文件，低于安全下限 50。`);
  process.exit(1);
}

let syntaxFailures = 0;
for (const file of files) {
  const result = spawnSync(node, ['--check', file], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    syntaxFailures++;
    console.error(`\n语法错误：${file}`);
    if (result.stderr) process.stderr.write(result.stderr);
  }
}
console.log(`语法检查：${files.length} 个 JS/CJS/MJS 文件，失败 ${syntaxFailures} 个`);
if (syntaxFailures) process.exit(1);

// ESLint 静态检查（第二道：语法过关之后的字面/结构缺陷）。
// 口径见 eslint.config.js 文件头：第一轮只开「一报就是真缺陷」的规则，首跑必须 0 错。
// eslint 是 devDependency ⇒ 没跑过 npm install 的机器上跳过，不让发布闸因为缺依赖卡死。
const eslintBin = path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');
if (fs.existsSync(eslintBin)) {
  if (run('ESLint 静态检查', node, ['scripts/lint.cjs']) !== 0) process.exit(1);
} else {
  console.log('\n== ESLint 静态检查 ==\nnode_modules/eslint 未安装，跳过（在本机跑一次 npm install 即自动纳入）。');
}

if (run('资源内容哈希', node, ['scripts/version-hash.cjs', '--check']) !== 0) process.exit(1);
if (run('静态契约', node, ['ci_check_static.cjs']) !== 0) process.exit(1);

const listedTests = spawnSync('git', [
  'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'tests/*.test.cjs'
], { cwd: root, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 });
if (listedTests.error || listedTests.status !== 0) {
  console.error(`无法通过 Git 枚举测试：${listedTests.error?.message || listedTests.stderr?.toString() || listedTests.status}`);
  process.exit(1);
}
const tests = listedTests.stdout.toString('utf8').split('\0').filter(Boolean).sort();
if (!tests.length) {
  console.error('没有找到可运行的 tests/*.test.cjs，拒绝以空测试集通过。');
  process.exit(1);
}

/* 盲区提示（只打印，不影响退出码）：
   `git ls-files --exclude-standard` 会漏掉 `.gitignore` 里的 tests/*，而本仓库的惯例是
   "新增测试要 git add -f"。忘了加就会得到一个**永远不会被执行**的测试文件 ——
   本地 `node --test tests/*.test.cjs` 照样绿（glob 不看 git），于是没人发现它没进闸门。
   2026-10-31 实测：磁盘 56 个、闸门只跑 47 个，差的 9 个全绿但从未拦过任何回归。
   把它们打印出来，让"看着有测试、其实没跑"这件事每次运行都可见。 */
const testsDir = path.join(root, 'tests');
const testsOnDisk = fs.existsSync(testsDir)
  ? fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.cjs')).sort()
  : [];
const enumeratedTests = new Set(tests.map((p) => path.basename(p)));
const notEnumeratedTests = testsOnDisk.filter((f) => !enumeratedTests.has(f));
if (notEnumeratedTests.length) {
  console.log(`\n⚠ 有 ${notEnumeratedTests.length} 个测试文件因未入库而不会被执行（.gitignore 的 tests/* + --exclude-standard）：`);
  for (const f of notEnumeratedTests) console.log(`    tests/${f}`);
  console.log('    ⇒ 要让它们真正拦住回归：git add -f <文件>；入库后自动纳入本闸门。');
}

if (run(`Node 单测（${tests.length} 个文件）`, node, ['--test', ...tests], { summary: true }) !== 0) process.exit(1);

if (run('水力计算核心与 WASM 等价验证', node, ['hydraulic-calc/native/verify.cjs']) !== 0) process.exit(1);

const plotSmoke = path.join(root, 'tests', 'plot_merge.smoke.cjs');
const listedSmoke = spawnSync('git', [
  'ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'tests/plot_merge.smoke.cjs'
], { cwd: root, encoding: 'buffer' });
if (listedSmoke.error || listedSmoke.status !== 0) {
  console.error(`无法检查 plot_merge smoke 状态：${listedSmoke.error?.message || listedSmoke.stderr?.toString() || listedSmoke.status}`);
  process.exit(1);
}
if (listedSmoke.stdout.toString('utf8').split('\0').filter(Boolean).length) {
  if (run('地块拼接契约', node, ['--test', 'tests/plot_merge.smoke.cjs'], { summary: true }) !== 0) process.exit(1);
} else {
  console.log('\n== 地块拼接契约 ==\n未纳入 Git 的 tests/plot_merge.smoke.cjs，跳过。');
}

/* [H08 · 2026-12-18] 文档快照巡检。
   [2026-12-19 G01] 提硬门：doc-sync --check 差异即 process.exit(1)（HEAD 行与快照日期行
   已由 stripVolatile 归一化，不再有"每天必红一次"的假差异；剩下的都是真漂移）。
   旁路：手工跑 `node scripts/doc-sync.cjs --check --soft`（或 RY_HYGIENE_SOFT=1），
   本硬门显式不带 --soft、不跟随环境变量——并发期误伤时人可临时绕行，门本身不松。 */
try {
  const ds = spawnSync('node', [path.join(__dirname, 'doc-sync.cjs'), '--check'], { cwd: root, encoding: 'utf8' });
  const out = (ds.stdout || '').trim().split('\n').filter(l => l.includes('[doc-sync]'));
  for (const l of out) console.log('  ' + l.trim());
  if (ds.status !== 0) {
    console.log('\n❌ 文档快照与仓库现状有差异（AGENT_HANDOFF.md / 架构结构图.md 标记块）——阻断本次 check。');
    console.log('    ⇒ 运行 `node scripts/doc-sync.cjs --write` 更新后重新提交；');
    console.log('      并行开发期临时放行：node scripts/doc-sync.cjs --check --soft（仅手工，不改变本门）。');
    process.exit(1);
  }
} catch (e) {
  console.log('⚠ doc-sync 缺失或异常（' + (e.message || e) + '）——按硬门口径阻断。');
  process.exit(1);
}

/* [v1217 · 2026-12-19] first-paint 首屏脚本账软提示（TASK_首屏按需_20261219.md §S1-3）：
   deferred 模块不得回流静态标签、blocked 模块（material-table）不得被摘。
   D-4 节奏：先软提示，三次无争议提交后再转硬门（照 H11-P5 的先例）。 */
try {
  const fp = spawnSync('node', [path.join(__dirname, 'first-paint.cjs'), '--check'], { cwd: root, encoding: 'utf8' });
  const out = (fp.stdout || '').trim() + '\n' + (fp.stderr || '').trim();
  for (const l of out.split('\n').filter(l => l.includes('[first-paint]'))) console.log('  ' + l.trim());
  if (fp.status !== 0) {
    console.log('\n⚠ first-paint 违例（deferred 回流 / blocked 被摘）。本次 check 不阻断；连续稳定后照 H11-P5 转硬门。');
  }
} catch (e) { /* first-paint 缺失/异常不阻断 check */ }

/* [H11-P5 · 2026-12-19] !important 预算棘轮转阻断：D-4 条件已满足——v1213/v1214/v1215
   连续 3 次发布零争议、基线 1076/1076 无漂移。css-budget 退出码非 0 即阻断本次 check。
   确需突破基线时：评审后 `node scripts/css-budget.cjs --write` 抬升，提交说明注明理由。 */
try {
  const cb = spawnSync('node', [path.join(__dirname, 'css-budget.cjs'), '--check'], { cwd: root, encoding: 'utf8' });
  const out = (cb.stdout || '').trim() + '\n' + (cb.stderr || '').trim();
  for (const l of out.split('\n').filter(l => l.includes('[css-budget]'))) console.log('  ' + l.trim());
  if (cb.status !== 0) {
    console.log('\n❌ !important 用量超基线（H11 棘轮）——阻断本次 check。新增规则禁止 !important（UI面板设计规范.md）。');
    console.log('    ⇒ 确需突破基线时：评审后 `node scripts/css-budget.cjs --write` 抬升，并在提交说明中注明理由。');
    process.exit(1);
  }
} catch (e) {
  console.log('⚠ css-budget 缺失或异常（' + (e.message || e) + '）——按阻断口径处理。');
  process.exit(1);
}

console.log('\n全部检查通过。');
