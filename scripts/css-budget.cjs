#!/usr/bin/env node
/* ============================================================
   scripts/css-budget.cjs —— [H11] !important 预算棘轮
   ------------------------------------------------------------
   只制止增长，不清理存量（D04 延后项）。
   口径（任务书 §5.1）：
     · 统计 *.css + *.html 中 `!important` 的「出现次数」（一行可含多处）；
     · 排除 *.js（sw.js 里 52 次全是注释文字，计入会让"多写注释"被判超标）；
     · 排除归档/工具目录：_archive_、feature-archive、pwa/vendor（第三方 vendored）、
       node_modules、.git、project-planning、下划线开头的目录（备份/探针）。
   基线 style-budget.json（首版 = 1,076：css 1,001 + html 75，按文件拆）。
   用法：
     node scripts/css-budget.cjs --check    # 任一文件超基线 → EXIT=1
     node scripts/css-budget.cjs --write    # 以当前实测重写基线（棘轮抬升用）
   ============================================================ */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BUDGET = path.join(__dirname, '..', 'style-budget.json');
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.workbuddy', 'tmp',
  '_archive_', 'feature-archive', 'project-planning',
]);

function scan(root = ROOT) {
  const counts = {};
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (path.relative(root, path.join(dir, e.name)).replace(/\\/g, '/') === 'pwa/vendor') continue;
        if (SKIP_DIRS.has(e.name) || e.name.startsWith('_backup') || e.name.startsWith('_p')) continue;
        walk(path.join(dir, e.name));
      } else if (/\.(css|html)$/.test(e.name)) {
        const n = (fs.readFileSync(path.join(dir, e.name), 'utf8').match(/!important/g) || []).length;
        if (n > 0) counts[path.relative(root, path.join(dir, e.name)).replace(/\\/g, '/')] = n;
      }
    }
  })(root);
  return counts;
}

function runCheck() {
  if (!fs.existsSync(BUDGET)) {
    console.error('[css-budget] 缺少 style-budget.json —— 运行 `node scripts/css-budget.cjs --write` 生成基线');
    process.exit(2);
  }
  const baseline = JSON.parse(fs.readFileSync(BUDGET, 'utf8'));
  const now = scan();
  const over = [];
  const total = { now: 0 };
  for (const [f, n] of Object.entries(now)) {
    total.now += n;
    const cap = baseline.files[f] || 0;
    if (n > cap) over.push({ file: f, now: n, cap, delta: n - cap });
  }
  over.sort((a, b) => b.delta - a.delta);
  if (over.length) {
    for (const o of over) console.error(`[css-budget] ${o.file} 超 ${o.delta} 处（${o.now}/${o.cap}）`);
    console.error(`[css-budget] 总计 ${total.now}/${baseline.total}，超 ${total.now - baseline.total} 处 —— 新增规则禁止 !important（UI面板设计规范.md §H11）；存量清理另走 D04`);
    process.exit(1);
  }
  console.log(`[css-budget] 通过：${total.now}/${baseline.total} 处，未超基线`);
}

function runWrite() {
  const now = scan();
  const total = Object.values(now).reduce((a, b) => a + b, 0);
  const baseline = {
    note: 'H11 !important 预算棘轮基线：*.css + *.html 出现次数（排除 .js 注释、_archive_、feature-archive、pwa/vendor 第三方）。只制止增长，不清理存量。',
    generatedFrom: 'node scripts/css-budget.cjs --write',
    total,
    files: Object.fromEntries(Object.entries(now).sort((a, b) => b[1] - a[1])),
  };
  fs.writeFileSync(BUDGET, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
  console.log(`[css-budget] 基线已写：${total} 处 / ${Object.keys(now).length} 个文件`);
}

if (require.main === module) {
if (process.argv.includes('--check')) runCheck();
else if (process.argv.includes('--write')) runWrite();
else {
  console.log('用法：node scripts/css-budget.cjs --check | --write');
  process.exit(2);
}
}
module.exports = { scan };
