#!/usr/bin/env node
'use strict';
/* scripts/first-paint.cjs —— 首屏脚本账盘点（TASK_首屏按需_20261219.md §S1）
   用法：
     node scripts/first-paint.cjs           # 打印分组账
     node scripts/first-paint.cjs --check   # deferred 模块不得再以静态标签出现在 index.html
   清单源：docs/first-paint.json（deferred 与 core/defer-manifest.js 同源）。
   接线：scripts/check.cjs 先做软提示（D-4 节奏：三次无争议提交后再转硬门）。 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const htmlPath = path.join(ROOT, 'index.html');
const manifestPath = path.join(ROOT, 'docs/first-paint.json');

function kb(n) { return (n / 1024).toFixed(1); }

function scan() {
  let html = fs.readFileSync(htmlPath, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const deferred = manifest.deferred || {};
  const blocked = manifest.blocked || {};

  /* 去注释再扫标签：index.html 保留回滚注释标签（<!-- defer: <script …> -->，任务书 §7），
     注释里的 <script> 不得计入真账。 */
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  /* 外链 <script src>（本地相对路径，排除 CDN 与注释掉的标签） */
  const tagRe = /<script\s+src="([^"]+)"[^>]*>/g;
  const local = [];
  let m;
  while ((m = tagRe.exec(html))) {
    const src = m[1];
    if (/^https?:\/\//.test(src)) continue;        /* CDN 不入账 */
    local.push(src);
  }
  /* 同步标签（无 defer/async/type=module） */
  const syncRe = /<script\s+src="([^"]+)"[^>]*>/g;
  const sync = [];
  while ((m = syncRe.exec(html))) {
    const tag = m[0];
    if (/^https?:\/\//.test(m[1])) continue;
    if (/\b(defer|async)\b/.test(tag) || /type\s*=\s*"module"/.test(tag)) continue;
    sync.push(m[1]);
  }

  const sizeOf = (p) => {
    const abs = path.join(ROOT, p.split('?')[0]);
    if (!fs.existsSync(abs)) return null;
    const raw = fs.readFileSync(abs);
    return { raw: raw.length, gz: zlib.gzipSync(raw).length };
  };

  /* deferred 文件体积（带 ?v= 的 src 也认） */
  const deferredSizes = {};
  let defRaw = 0, defGz = 0, missing = [];
  for (const [k, v] of Object.entries(deferred)) {
    const s = sizeOf(v.src);
    if (!s) { missing.push(v.src); continue; }
    deferredSizes[k] = s;
    defRaw += s.raw; defGz += s.gz;
  }

  /* --check：deferred 模块不得以静态标签回流入 index.html；
     blocked 模块必须仍在（防止有人顺手摘掉 material-table 触发首屏崩）。 */
  const violations = [];
  for (const [k, v] of Object.entries(deferred)) {
    const re = new RegExp('<script\\s+src="' + v.src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\?[^"]*)?"');
    if (re.test(html)) violations.push('deferred 模块回流 index.html：' + v.src);
  }
  for (const [k, v] of Object.entries(blocked)) {
    const re = new RegExp('<script\\s+src="' + v.src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\?[^"]*)?"');
    if (!re.test(html)) violations.push('blocked 模块被摘（首屏崩风险）：' + v.src);
  }
  for (const s of missing) violations.push('deferred 文件不存在：' + s);

  return { html, manifest, local, sync, deferredSizes, defRaw, defGz, violations };
}

function main() {
  const check = process.argv.includes('--check');
  const r = scan();

  console.log('[first-paint] 外链 ' + r.local.length + ' 个（本地 ' + r.local.length +
    '）· 同步 ' + r.sync.length + ' 个');
  const names = Object.keys(r.manifest.deferred || {});
  console.log('[first-paint] 按需 ' + names.length + ' 个（' + names.join(' + ') +
    '）/ ' + kb(r.defRaw) + 'KB raw / ' + kb(r.defGz) + 'KB gz');
  const blockedNames = Object.keys(r.manifest.blocked || {});
  if (blockedNames.length) {
    console.log('[first-paint] 禁延后 ' + blockedNames.length + ' 个（' + blockedNames.join(' + ') +
      '）：见 docs/first-paint.json blocked[].reason');
  }

  if (check && r.violations.length) {
    for (const v of r.violations) console.error('[first-paint] ❌ ' + v);
    process.exit(1);
  }
  if (check) console.log('[first-paint] --check 通过');
}

if (require.main === module) main();
module.exports = { scan };
