#!/usr/bin/env node
/* ============================================================
   scripts/version-hash.cjs —— [H09] 版本串改为内容哈希（零依赖 Node）
   ------------------------------------------------------------
   任务书：TASK_工程卫生整改_20261218.md §3。
   背景：无构建 ⇒ 手写缓存串，批次标签兼职发布说明，一发版 32 个文件
   同时换键（v1202 的 SWR 键含查询串，哈希化后改 1 个文件只失效 1 个键）。

   规则：
     · 范围 = 7 个页面 + core/bootstrap.js（ESM 入口，内部 `import './ui-shell.js?v='`
       也是资源链一环——ui-shell 内容变而串不变会卡 SW 缓存键）。
       invite.html 等其余页不动。
     · 每条 (src|href)="本地 .js/.css?v=…" 与 `import … from './xxx.js?v=…'` 的串
       改为该**目标文件字节内容** sha1 前 8 位；CDN 引用不处理。
     · 相对路径按所在页面目录 resolve（terrain 页 ../ 前缀）。
     · sw.js 的 VERSION 不动（保留为发布标识；CORE 列表不带 ?v= 的契约由
       tests/sw_vendor_cache.test.cjs 锁定，不受影响）。

   模式：
     --dry-run  对照表（文件 → 旧串 → 新串），不改文件
     --write    就地替换
     --check    任一引用与文件哈希不符 ⇒ 退出码 1；另报告同文件 CRLF/LF 混用
   幂等：哈希由内容派生，连跑 --write 第二次 diff 必为空。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const PAGES = [
  'index.html',
  'terrain/index.html',
  '二级系统图.html',
  '三级系统图.html',
  'plugin-admin.html',
  'runye-landing.html',
  'runye-mobile-map-preview.html',
  '管路接驳拼装.html',            /* nav_stable_ids 契约覆盖：引用 runye-nav.js，同入哈希 */
  '耐特菲姆滴灌带长度查询器.html',
  'ARCHITECTURE.html',          /* 根目录文档页：version_sync 全量扫描会审计到，须同入契约 */
  'invite.html',                /* 邀请落地页：同样在 version_sync 全量扫描范围内 */
  /* [v1371] peanut-tool.html / 数字农业.html 已随数字农业板块彻底剥离，移出契约（防回流见 tests/irrigation_bridge） */
  'runye-irrigation-illustrated-manual.html', /* 图解手册页：同上 */
  '操作指南.html',              /* v1205 使用前必读指南页：version_sync 全量扫描会审计到，须同入契约 */
  'core/bootstrap.js',         /* 内部依赖更新后须再计算页面对入口本身的哈希 */
  'cloud-sync.js',             /* SDK_BUNDLE_FILE 动态加载本地资源 */
  'core/defer-scripts.js',     /* [v1217-l2-lazy-panels] 按需注入器：页面对入口的哈希须纳入契约 */
  'core/defer-manifest.js'     /* [v1217-l2-lazy-panels] 登记表：内部 *.src='…?v=' 由 REF_RE_DYNAMIC 管理 */
];
/* html 用 src|href 属性；bootstrap.js 用 from '…' / import('…') */
const REF_RE_HTML = /((?:src|href)=")([^"]+?\.(?:js|css))(\?v=[^"]*)(")/g;
const REF_RE_JS = /(from\s+|import\(\s*)(['"])([^'"]+?\.(?:js|css))(\?v=[^'"]*)\2/g;
const REF_RE_DYNAMIC = /(\b(?:[\w$.]+\.src|SDK_BUNDLE_FILE)\s*=\s*)(['"])([^'"]+?\.(?:js|css))(\?v=[^'"]*)\2/g;

function sha8(absPath) {
  return crypto.createHash('sha1').update(fs.readFileSync(absPath)).digest('hex').slice(0, 8);
}

/* [v1234] 导航角标 meta（ry-app-version）必须与 sw.js VERSION 一致：
   页面胶囊据此显示真版本号（本地 file:// 下 fetch sw.js 被浏览器拦截，
   原哈希降级路径显示成无意义的「v7」「v916」，被用户当成版本号质疑）。
   write=true 时就地同步；write=false 返回不一致页面清单（供 --check 拦截）。 */
const META_RE = /(<meta name="ry-app-version" content=")([^"]*)(")/;

function readSwVersion() {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const m = /const\s+VERSION\s*=\s*'([^']+)'/.exec(sw);
  return m ? m[1] : '';
}

function syncMeta(write) {
  const ver = readSwVersion();
  if (!ver) return [];
  const changed = [];
  for (const page of PAGES) {
    if (!page.endsWith('.html')) continue;
    const abs = path.join(ROOT, page);
    if (!fs.existsSync(abs)) continue;
    const src = fs.readFileSync(abs, 'utf8');
    const m = META_RE.exec(src);
    if (!m || m[2] === ver) continue;
    if (!write) { changed.push(page); continue; }
    fs.writeFileSync(abs, src.replace(META_RE, (mm, p1, p2, p3) => p1 + ver + p3), 'utf8');
    changed.push(page + '（meta→' + ver + '）');
  }
  return changed;
}

/* 收集全部引用点：{ page, rel, abs, oldV, newV }；缺目标文件的引用收集进 missing */
function scan(root = ROOT, pages = PAGES) {
  const points = [];
  const missing = [];
  for (const page of pages) {
    const abs = path.join(root, page);
    if (!fs.existsSync(abs)) { missing.push(page + '（页面本身不存在）'); continue; }
    const isJs = page.endsWith('.js');
    const src = fs.readFileSync(abs, 'utf8');
    for (const re of [isJs ? REF_RE_JS : REF_RE_HTML, REF_RE_DYNAMIC]) {
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(src)) !== null) {
      const jsStyle = re !== REF_RE_HTML;
      const rel = jsStyle ? m[3] : m[2];
      if (/^(?:https?:)?\/\//i.test(rel)) continue;
      const absRef = path.resolve(path.dirname(abs), rel.split('?')[0]);
      if (!fs.existsSync(absRef)) {
        missing.push(page + ' → ' + rel);
        continue;
      }
      const newV = '?v=' + sha8(absRef);
      /* next = 原引用形态整体重建（属性形态 m1+rel+newV+m4 / import 形态 m1+q+rel+newV+q） */
      const next = jsStyle ? m[1] + m[2] + rel + newV + m[2] : m[1] + rel + newV + m[4];
      points.push({ page, absPage: abs, full: m[0], rel, oldV: jsStyle ? m[4] : m[3], newV, next });
    }
    }
  }
  return { points, missing };
}

function apply(points) {
  /* 按页面分组整串替换：同页同一引用串（含 ?v=）全部替换 */
  const byPage = new Map();
  for (const p of points) {
    if (p.oldV === p.newV) continue;
    if (!byPage.has(p.absPage)) byPage.set(p.absPage, new Map());
    const map = byPage.get(p.absPage);
    if (!map.has(p.full)) map.set(p.full, p.next);
  }
  const changed = [];
  for (const [absPage, map] of byPage) {
    let src = fs.readFileSync(absPage, 'utf8');
    for (const [full, next] of map) {
      if (src.includes(full)) src = src.split(full).join(next);
    }
    fs.writeFileSync(absPage, src, 'utf8');
    changed.push(path.relative(ROOT, absPage));
  }
  return changed;
}

function refresh(root = ROOT, pages = PAGES) {
  const metaChanged = syncMeta(true);   /* [v1234] meta 版本先同步（改的是页面自身字节，不影响任何 ?v= 目标哈希） */
  const initial = scan(root, pages);
  if (initial.missing.length) throw new Error('引用目标不存在：' + initial.missing.join('；'));
  // Update loaders before hashing their bytes in parent pages. Scan again so
  // changing ui-shell -> bootstrap -> index is consistent in a single command.
  const changed = new Set(apply(initial.points.filter(p => p.page.endsWith('.js'))));
  for (const file of apply(scan(root, pages).points)) changed.add(file);
  for (const f of metaChanged) changed.add(f);
  return [...changed];
}

function checkLineMixing() {
  const mixed = [];
  for (const f of PAGES) {
    const abs = path.join(ROOT, f);
    if (!fs.existsSync(abs)) continue;
    const buf = fs.readFileSync(abs);
    const hasCRLF = buf.includes(Buffer.from('\r\n'));
    const hasLoneLF = /(?<!\r)\n/.test(buf.toString('utf8'));
    if (hasCRLF && hasLoneLF) mixed.push(f);
  }
  return mixed;
}

function main() {
  const mode = process.argv[2] || '--dry-run';
  const { points, missing } = scan();
  if (missing.length) {
    console.error('[version-hash] 引用目标不存在，拒绝通过或写入：');
    for (const l of missing) console.warn('    ' + l);
    process.exitCode = 1;
    return;
  }
  if (mode === '--check') {
    const mixed = checkLineMixing();
    if (mixed.length) console.warn('[version-hash] ⚠ 同文件 CRLF/LF 混用（哈希按字节，不影响正确性，但值得留意）：' + mixed.join('、'));
    const metaBad = syncMeta(false);
    if (metaBad.length) {
      console.log('[version-hash] --check 不符：ry-app-version meta 与 sw.js VERSION 不一致的页面：' + metaBad.join('、'));
      process.exit(1);
    }
    const bad = points.filter(p => p.oldV !== p.newV);
    if (bad.length) {
      for (const p of bad.slice(0, 20)) console.log('[version-hash] 不符: ' + path.relative(ROOT, p.absPage) + ' → ' + p.rel + p.oldV + '（期望 ' + p.newV + '）');
      console.log('[version-hash] --check 不符条目 ' + bad.length + '/' + points.length);
      process.exit(1);
    }
    console.log('[version-hash] --check 通过：' + points.length + ' 条引用全部与文件内容哈希一致');
    return;
  }
  if (mode === '--dry-run') {
    const uniq = new Map();
    for (const p of points) {
      const k = p.rel + '|' + p.oldV;
      if (!uniq.has(k)) uniq.set(k, p);
    }
    let n = 0;
    for (const p of uniq.values()) {
      console.log((p.oldV === p.newV ? '  ok ' : '  chg ') + path.relative(ROOT, p.absPage) + '  ' + p.rel + '  ' + p.oldV + ' → ' + p.newV);
      n++;
      if (n >= 200) { console.log('  …（仅展示前 200 行）'); break; }
    }
    console.log('[version-hash] 引用点 ' + points.length + ' 条（去重 ' + uniq.size + '）');
    return;
  }
  if (mode === '--write') {
    const changed = refresh();
    console.log('[version-hash] --write 已更新页面：' + changed.join('、'));
    return;
  }
  console.error('用法: node scripts/version-hash.cjs --dry-run|--write|--check');
  process.exit(2);
}

if (require.main === module) main();
module.exports = { scan, refresh, syncMeta };
