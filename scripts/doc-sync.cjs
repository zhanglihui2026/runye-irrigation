#!/usr/bin/env node
/* ============================================================
   scripts/doc-sync.cjs —— [H08] 文档真相：生成式结构快照（零依赖 Node）
   ------------------------------------------------------------
   任务书：TASK_工程卫生整改_20261218.md §2。
   三份入口文档漂移的根因是「叙述型、人肉维护」；本脚本把**可从仓库
   机械推导的事实**（资源清单/插件/导航/测试/存储键/门禁命令）变成
   生成式快照，人只维护判断性叙述。

   输出（只写标记块之间，块外一字不动 —— 用切片替换，不做全文正则）：
     · AGENT_HANDOFF.md   <!-- AUTO-SNAPSHOT:BEGIN --> … END  六张表
     · 架构结构图.md      <!-- AUTO:STRUCT:BEGIN -->    … END  三张表

   模式：
     --check   生成内容与文档现值不一致 ⇒ 退出码 1（不写文件）
     --write   写回（幂等：连跑两次，第二次 git diff 必须为空）
     缺标记块 ⇒ 报错退出、不写文件（防误改）。

   数据源（全部只读）：index.html 外链、plugins.json、runye-nav.js ITEMS、
   tests/*.test.cjs 计数与 mtime、core/storage-keys.js（require）、
   package.json scripts、git HEAD/分支/日期。
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = f => fs.existsSync(path.join(ROOT, f));

function git(args) {
  try { return execSync('git ' + args, { cwd: ROOT, encoding: 'utf8' }).trim(); }
  catch (e) { return '(git 不可用: ' + e.message.split('\n')[0] + ')'; }
}

/* ---------- 采集 ---------- */
function collect() {
  const d = {};
  d.date = new Date().toISOString().slice(0, 10);
  d.head = git('rev-parse --short HEAD');
  d.branch = git('rev-parse --abbrev-ref HEAD');

  /* index.html 外链（script src / link href，含 ?v=） */
  const html = read('index.html');
  const refs = [];
  const reTag = /<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"[^>]*>/gi;
  let m;
  while ((m = reTag.exec(html)) !== null) refs.push(m[1]);
  d.indexRefs = refs;
  d.indexLocal = refs.filter(u => !/^https?:/.test(u));
  d.indexVersioned = refs.filter(u => /[?&]v=/.test(u));
  d.indexCdn = refs.filter(u => /^https?:/.test(u));

  /* 全站页面外链合计 */
  let siteLocal = 0, siteVersioned = 0;
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'))
    .concat(['terrain/index.html']).filter(f => exists(f));
  d.pages = pages.sort();
  for (const p of pages) {
    const src = read(p);
    const rr = [];
    const re2 = /(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/gi;
    while ((m = re2.exec(src)) !== null) {
      if (/^https?:/.test(m[1])) continue;
      rr.push(m[1]);
    }
    siteLocal += rr.length;
    siteVersioned += rr.filter(u => /[?&]v=/.test(u)).length;
  }
  d.siteLocal = siteLocal;
  d.siteVersioned = siteVersioned;

  /* 插件 */
  try { d.plugins = JSON.parse(read('plugins.json')).plugins || []; }
  catch (e) { d.plugins = []; }

  /* 导航（runye-nav.js ITEMS，抽 id/label/hash） */
  const nav = read('runye-nav.js');
  const navSrc = nav.slice(nav.indexOf('var ITEMS'), nav.indexOf('var MORE_ITEMS') > 0 ? nav.indexOf('var MORE_ITEMS') : undefined);
  d.navItems = [];
  const reNav = /\{\s*id:\s*'([^']+)'[^}]*?label:\s*'([^']+)'[^}]*?(?:hash:\s*'([^']+)'|href:\s*'([^']+)')/g;
  while ((m = reNav.exec(navSrc)) !== null) {
    d.navItems.push({ id: m[1], label: m[2], target: m[3] || m[4] || '' });
  }

  /* 测试 */
  const tdir = path.join(ROOT, 'tests');
  const tfiles = fs.readdirSync(tdir).filter(f => f.endsWith('.test.cjs')).sort();
  d.testCount = tfiles.length;
  d.testNewest = tfiles.map(f => {
    const st = fs.statSync(path.join(tdir, f));
    return { f, mtime: st.mtime.toISOString().slice(0, 10) };
  }).sort((a, b) => b.mtime.localeCompare(a.mtime)).slice(0, 5);

  /* 存储键（storage-keys.js 是 UMD，可直接 require） */
  try {
    const sk = require(path.join(ROOT, 'core/storage-keys.js'));
    const cnt = obj => Array.isArray(obj) ? obj.length : 0;
    d.keys = {
      persistent: cnt(sk.persistent), bridge: cnt(sk.bridge), session: cnt(sk.session),
      slots: cnt(sk.slots)
    };
  } catch (e) { d.keys = null; }

  /* package.json scripts */
  d.scripts = JSON.parse(read('package.json')).scripts || {};
  return d;
}

/* ---------- 渲染 ---------- */
function renderHandoff(d) {
  const L = [];
  L.push('| 项 | 值 |');
  L.push('|---|---|');
  L.push('| 快照日期 | ' + d.date + ' |');
  L.push('| HEAD | `' + d.head + '`（' + d.branch + '） |');
  L.push('| index.html 外链 | ' + d.indexRefs.length + ' 条（本地 ' + d.indexLocal.length + ' + CDN ' + d.indexCdn.length + '） |');
  L.push('| index.html 带 ?v= | ' + d.indexVersioned.length + ' 条 |');
  L.push('| 全站页面 | ' + d.pages.length + ' 个 html，本地引用 ' + d.siteLocal + ' 条 / 带 ?v= ' + d.siteVersioned + ' 条 |');
  L.push('| 插件（plugins.json） | ' + d.plugins.length + ' 个：' + d.plugins.map(p => p.id).join('、') + ' |');
  L.push('| 导航项（runye-nav ITEMS） | ' + d.navItems.length + ' 个：' + d.navItems.map(n => n.label).join('、') + ' |');
  L.push('| 测试文件 | ' + d.testCount + ' 个 *.test.cjs（最近改：' + d.testNewest.map(t => t.f + '@' + t.mtime).join('、') + '） |');
  if (d.keys) L.push('| 存储键（core/storage-keys.js） | persistent ' + d.keys.persistent + ' / bridge ' + d.keys.bridge + ' / session ' + d.keys.session + ' / slots ' + d.keys.slots + ' |');
  L.push('| 门禁命令 | `npm run lint` → `npm run check` → `npm test`（scripts: ' + Object.keys(d.scripts).join('、') + '） |');
  L.push('');
  return '\n' + L.join('\n');
}

function renderStruct(d) {
  const L = [];
  /* 入口表 */
  L.push('### 入口页面（' + d.pages.length + ' 个）');
  L.push('');
  L.push('| 页面 | 说明 |');
  L.push('|---|---|');
  for (const p of d.pages) {
    let title = '';
    try { title = (read(p).match(/<title>([^<]*)<\/title>/) || [])[1] || ''; } catch (e) {}
    L.push('| `' + p + '` | ' + title + ' |');
  }
  L.push('');
  /* 插件表 */
  L.push('### 插件（plugins.json ×' + d.plugins.length + '）');
  L.push('');
  L.push('| id | path |');
  L.push('|---|---|');
  for (const p of d.plugins) L.push('| ' + p.id + ' | `' + p.path + '` |');
  L.push('');
  /* 页面级外挂 = 入口页里非 index / 非 terrain / 非插件壳的独立页 */
  L.push('### 独立页清单（工作树根目录 *.html，' + d.pages.length + ' 个全部实测在盘）');
  L.push('');
  L.push('> 以生成清单为准；「某某已并入/已删除」的叙述见 §6。');
  L.push('');
  L.push(d.pages.map(p => '`' + p + '`').join('、'));
  L.push('');
  return '\n' + L.join('\n');
}

/* ---------- 标记块替换（切片，不动块外） ---------- */
function splice(doc, beginMark, endMark, next) {
  const b = doc.indexOf(beginMark), e = doc.indexOf(endMark);
  if (b < 0 || e < 0 || e < b) {
    throw new Error('缺少标记块 ' + beginMark + ' … ' + endMark + '（拒绝写入，防误改）');
  }
  return doc.slice(0, b + beginMark.length) + next + doc.slice(e);
}

/* [2026-12-18] HEAD 行是「快照生成时点」元信息：每次提交后必然落后一拍，
   若纳入严格比对会形成"刷快照→新提交→又过期"的死循环。
   [2026-12-19 G01] 同性质的还有「快照日期」行：跨一天快照必然"有差异"（每天必红一次），
   但 --write 仍写真实日期（人读文档要有时间感）。--check 时把两行都归一化后再比。
   --write 仍如实刷新这两行，不算漂移。 */
function stripVolatile(s) {
  return s
    .replace(/^\| HEAD \| `[^`]*`（[^）]*） \|$/mg, '| HEAD | · |')
    .replace(/^\| 快照日期 \| \d{4}-\d{2}-\d{2} \|$/mg, '| 快照日期 | · |');
}

function syncDocuments(targets, mode, io = fs) {
  // Preflight every document before writing the first: a missing marker in the
  // second document must not leave the first one partly updated.
  const prepared = targets.map(t => {
    const p = path.join(ROOT, t.file), doc = io.readFileSync(p, 'utf8');
    const out = splice(doc, t.begin, t.end, t.body);
    return { ...t, p, doc, out, dirty: stripVolatile(out) !== stripVolatile(doc) };
  });
  for (const t of prepared) {
    if (mode === '--write' && t.out !== t.doc) io.writeFileSync(t.p, t.out, 'utf8');
    console.log('[doc-sync] ' + t.file + (t.dirty ? (mode === '--write' ? ' 已写回（块外未动）' : ' 有差异（--check，未写入）') : ' 已是最新（HEAD 为快照时点）'));
  }
  return prepared.filter(t => t.dirty).length;
}

function main() {
  const mode = process.argv[2] || '--check';
  /* [2026-12-19 G01] --soft 旁路：仅「并行开发中、文档暂时来不及刷」时手工用，
     默认（npm run check / pre-push 钩子）必须硬——钩子显式不传 --soft、不跟随环境变量。 */
  const soft = process.argv.includes('--soft') || process.env.RY_HYGIENE_SOFT === '1';
  if (mode !== '--check' && mode !== '--write') {
    console.error('用法: node scripts/doc-sync.cjs --check|--write [--soft]');
    process.exit(2);
  }
  const d = collect();
  const targets = [
    { file: 'AGENT_HANDOFF.md', begin: '<!-- AUTO-SNAPSHOT:BEGIN -->', end: '<!-- AUTO-SNAPSHOT:END -->', body: renderHandoff(d) },
    { file: '架构结构图.md', begin: '<!-- AUTO:STRUCT:BEGIN -->', end: '<!-- AUTO:STRUCT:END -->', body: renderStruct(d) }
  ];
  let dirty;
  try { dirty = syncDocuments(targets, mode); }
  catch (e) { console.error('ERROR: ' + e.message); process.exit(2); }
  /* 摘要行（给 npm run check 用） */
  console.log('[doc-sync] index 本地引用 ' + d.indexLocal.length + '（带 ?v= ' + d.indexVersioned.length + '）· 插件 ' + d.plugins.length + ' · 导航 ' + d.navItems.length + ' · 测试 ' + d.testCount + ' · HEAD ' + d.head);
  if (mode === '--check' && dirty && soft) {
    console.log('[doc-sync] --soft 旁路生效：' + dirty + ' 份文档有差异但不阻断（记得尽快 --write）');
    process.exit(0);
  }
  process.exit(mode === '--write' ? 0 : (dirty ? 1 : 0));
}

if (require.main === module) main();
/* [H08 S1] 导出纯函数供 tests/doc_sync.test.cjs 单测（幂等/块外不变/缺标记报错） */
module.exports = { splice, collect, renderHandoff, renderStruct, syncDocuments };
