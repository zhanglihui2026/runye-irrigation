#!/usr/bin/env node
/* ============================================================
   task-baseline.cjs —— 任务书基线复算器（审核工具，不进产品、不进 CORE、不被 check 闸门扫）
   ------------------------------------------------------------
   用途：
     TASK_软件化阶段1_20261219.md 正文里所有"处数 / 字段数 / 行号"都是**基线**，
     随时可能因并发开发漂移。执行前后各跑一次本脚本，把输出贴进执行记录表。

   为什么要有它：
     数字漂移过三次（payload 24→27、存储键 79→99、666 常量 199→86），
     每次都是"任务书写了个数，仓库对不上"。根因是把**测量值**写进了**规格**。
     规格不该变；测量值应该由脚本现算。这个脚本就是"测量值"的唯一出口。

   用法：
     node project-planning/审核工具/task-baseline.cjs
     node project-planning/审核工具/task-baseline.cjs --json   （机器可读）

   退出码：0 = 全部锚点命中；1 = 有锚点未命中（说明代码动过，需人看）
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const JSON_OUT = process.argv.includes('--json');

/* ---------- 口径（写死在这里，正文引用它） ---------- */
const SCAN_DIRS = ['.', 'mod', 'core', 'terrain', 'plugins', 'hydraulic-calc', 'filter-system', 'sprinkler', 'pipe-optim'];
const EXCLUDE_PATH = /\\(_backup_|_archive_|feature-archive|_tmp_|tmp|node_modules|\.git|_p1)\\/i;
const EXCLUDE_NAME = /^(verify_.*|.*\.min\.js|.*\.test\.cjs|.*\.smoke\.cjs)$/i;

function walk(dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (EXCLUDE_PATH.test(full)) continue;
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js') && !EXCLUDE_NAME.test(ent.name)) out.push(full);
  }
}

function jsFiles() {
  const out = [];
  for (const d of SCAN_DIRS) {
    const target = path.join(ROOT, d);
    if (!fs.existsSync(target)) continue;
    if (d === '.') {
      for (const ent of fs.readdirSync(target, { withFileTypes: true })) {
        if (ent.isFile() && ent.name.endsWith('.js') && !EXCLUDE_NAME.test(ent.name)) out.push(path.join(target, ent.name));
      }
    } else {
      walk(target, out);
    }
  }
  return [...new Set(out)];
}

const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const readOr = (p) => { try { return fs.readFileSync(path.join(ROOT, p), 'utf8'); } catch (e) { return null; } };

/* ---------- 1. 666 常量（三种写法） ---------- */
function muConstants(files) {
  let c84 = 0, c667 = 0, c6667 = 0;
  const perFile = {};
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    const a = (t.match(/666\.67(?![0-9])/g) || []).length;
    const b = (t.match(/666\.667(?![0-9])/g) || []).length;
    const c = (t.match(/666\.6667/g) || []).length;
    c84 += a; c667 += b; c6667 += c;
    if (a + b + c > 0) perFile[rel(f)] = a + b + c;
  }
  return { '666.67': c84, '666.667': c667, '666.6667': c6667, total: c84 + c667 + c6667, files: Object.keys(perFile).length, perFile };
}

/* ---------- 2. 存储键登记表 ---------- */
function storageKeys() {
  const t = readOr('core/storage-keys.js');
  if (!t) return null;
  return {
    exact: (t.match(/\{\s*key:\s*'/g) || []).length,
    prefix: (t.match(/\{\s*prefix:/g) || []).length,
    get total() { return this.exact + this.prefix; }
  };
}

/* ---------- 3. payload 字段 ---------- */
function payloadFields() {
  const t = readOr('mod/inline-12.js');
  if (!t) return null;
  const lines = t.split(/\r?\n/);
  const start = lines.findIndex(l => /var data\s*=\s*\{/.test(l));
  if (start < 0) return { error: '未找到 var data = {' };
  const keys = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s{0,6}\};?\s*$/.test(line)) break;
    const m = line.match(/^\s{4,8}([A-Za-z_][A-Za-z0-9_]*)\s*:/);
    if (m) keys.push(m[1]);
  }
  const META = ['savedAt', 'currentPlotId'];
  return {
    total: keys.length,
    meta: keys.filter(k => META.includes(k)),
    design: keys.filter(k => !META.includes(k)).length,
    startLine: start + 1,
    keys
  };
}

/* ---------- 4. 关键锚点（按内容，不按行号） ---------- */
function anchors() {
  const out = [];
  const add = (file, label, test) => {
    const t = readOr(file);
    if (t === null) { out.push({ file, label, ok: false, note: '文件不存在' }); return; }
    const lines = t.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (test(lines[i])) {
        out.push({ file, label, ok: true, line: i + 1, text: lines[i].trim().slice(0, 90) });
        return;
      }
    }
    out.push({ file, label, ok: false, note: '未命中' });
  };

  add('runye-undo.js', 'SECS 三槽', l => /var SECS\s*=/.test(l));
  add('runye-undo.js', 'MAX=30', l => /var MAX\s*=\s*30/.test(l));
  add('runye-undo.js', 'INPUT_MERGE_MS=600', l => /INPUT_MERGE_MS\s*=\s*600/.test(l));
  add('runye-undo.js', 'stripVolatile', l => /function stripVolatile/.test(l));
  add('runye-undo.js', 'capture()', l => /function capture\s*\(/.test(l));
  add('runye-undo.js', 'pushTo 里 top 重设（⇒ 不许 top--）', l => /S\.top\s*=\s*S\.stack\.length\s*-\s*1/.test(l));
  add('core/storage-guard.js', 'SLOT_PREFIXES', l => /var SLOT_PREFIXES\s*=/.test(l));
  add('core/data-service.js', 'applyProject 丢弃返回值', l => /w\.runyeLoadProject\(\{/.test(l));
  add('core/data-service.js', 'computeDeviation（造价，不是面积）', l => /function computeDeviation\(baseCost/.test(l));
  add('mod/inline-12.js', '成组保存守卫 return false', l => /canonical group snapshot unavailable; save refused/.test(l));
  add('mod/inline-12.js', '代际校验 singleGenerationSignatureMismatch', l => /^\s*if\s*\(singleGenerationSignatureMismatch\(/.test(l));
  add('mod/inline-12.js', '地块归属 resolveProjectPlotBinding', l => /var plotBinding\s*=\s*resolveProjectPlotBinding/.test(l));
  add('mod/inline-12.js', '恢复失败回滚后 return false', l => /方案恢复失败，已恢复载入前状态/.test(l));
  add('mod/zone-geometry.js', 'zoneAreaDrift', l => /function zoneAreaDrift/.test(l));
  add('terrain/terrain-core.js', 'MU_SQM=666.67（唯一契约）', l => /MU_SQM\s*=\s*666\.67/.test(l));
  add('terrain/terrain-core.js', 'sqmToMu（2 位亩）', l => /function sqmToMu/.test(l));
  add('mod/online-map.js', '导出按钮 btnExportProj', l => /btnExportProj'\)\.onclick/.test(l));
  add('mod/online-map.js', '亩用 toLocaleString（千分位逗号）', l => /maximumFractionDigits:\s*2/.test(l));
  add('runye-map-enhance.js', '把圆整 p.mu 当权威', l => /\(p\.mu\s*!=\s*null\)\s*\?\s*p\.mu/.test(l));

  return out;
}

/* ---------- 5. runyeLoadProject 返回点 ---------- */
function returnPoints() {
  const t = readOr('mod/inline-12.js');
  if (!t) return null;
  const lines = t.split(/\r?\n/);
  const start = lines.findIndex(l => /window\.runyeLoadProject\s*=\s*function/.test(l));
  if (start < 0) return { error: '未找到 runyeLoadProject' };
  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s{2}\};?\s*$/.test(lines[i])) { end = i; break; }
  }
  const falses = [], trues = [], throws = [];
  for (let i = start; i <= end; i++) {
    if (/return false;/.test(lines[i])) falses.push(i + 1);
    if (/return true;/.test(lines[i])) trues.push(i + 1);
    if (/\bthrow\b/.test(lines[i])) throws.push(i + 1);
  }
  return { from: start + 1, to: end + 1, false: falses.length, falseLines: falses, true: trues.length, trueLines: trues, throw: throws.length, throwLines: throws };
}

/* ---------- 6. 测试三层口径 ---------- */
function testCounts(files) {
  const all = [];
  (function w(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (EXCLUDE_PATH.test(full)) continue;
      if (ent.isDirectory()) w(full);
      else all.push(full);
    }
  })(ROOT);
  let tracked = null;
  try {
    tracked = execSync('git ls-files "tests/*.test.cjs"', { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean).length;
  } catch (e) { tracked = null; }
  return {
    diskTest: all.filter(f => f.endsWith('.test.cjs')).length,
    diskSmoke: all.filter(f => f.endsWith('.smoke.cjs')).length,
    gitTrackedTest: tracked
  };
}

/* ---------- 7. 任务书里的 文件:行 引用可定位 ---------- */
function docRefs(mdPath) {
  const t = fs.readFileSync(mdPath, 'utf8');
  const refs = [...t.matchAll(/`([A-Za-z0-9_./\\\-]+\.(?:js|cjs|md)):(\d+)`/g)]
    .map(m => ({ file: m[1].replace(/\\/g, '/'), line: Number(m[2]) }));
  const uniq = [...new Map(refs.map(r => [r.file + ':' + r.line, r])).values()];

  /* 建 文件名 → 实际路径 索引（任务书里常写裸名，如 inline-09.js 其实在 mod/ 下） */
  const index = new Map();
  (function idx(dir) {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (EXCLUDE_PATH.test(full)) continue;
      if (ent.isDirectory()) idx(full);
      else if (/\.(js|cjs|md)$/i.test(ent.name)) {
        index.set(rel(full).toLowerCase(), full);
        const base = ent.name.toLowerCase();
        if (!index.has(base)) index.set(base, full);
        else {
          const prev = index.get(base);
          if (path.relative(ROOT, full).length < path.relative(ROOT, prev).length) index.set(base, full);
        }
      }
    }
  })(ROOT);

  const resolve = (ref) => {
    const direct = path.join(ROOT, ref);
    if (fs.existsSync(direct)) return direct;
    /* 裸文件名优先取标准位置 mod/ core/ terrain/ */
    const bare = path.basename(ref);
    for (const d of ['mod', 'core', 'terrain', 'plugins']) {
      const cand = path.join(ROOT, d, bare);
      if (fs.existsSync(cand)) return cand;
    }
    const byPath = index.get(ref.toLowerCase());
    if (byPath) return byPath;
    const base = path.basename(ref).toLowerCase();
    return index.get(base) || null;
  };

  const fails = [];
  for (const r of uniq) {
    const p = resolve(r.file);
    if (!p) { fails.push({ ...r, why: '文件不存在' }); continue; }
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    if (r.line > lines.length) fails.push({ ...r, why: `超出总行数 ${lines.length}` });
    else if (!lines[r.line - 1].trim()) fails.push({ ...r, why: '该行为空' });
  }
  return { total: uniq.length, ok: uniq.length - fails.length, fails };
}

/* ---------- 汇总 ---------- */
const files = jsFiles();
const result = {
  generatedAt: new Date().toISOString(),
  scope: {
    dirs: SCAN_DIRS,
    excludePath: EXCLUDE_PATH.source,
    excludeName: EXCLUDE_NAME.source,
    jsFiles: files.length
  },
  muConstants: muConstants(files),
  storageKeys: storageKeys(),
  payload: payloadFields(),
  loadProjectReturns: returnPoints(),
  tests: testCounts(),
  anchors: anchors(),
  docRefs: docRefs(path.join(ROOT, 'TASK_软件化阶段1_20261219.md'))
};

if (JSON_OUT) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const out = [];
  out.push('# 任务书基线复算（' + result.generatedAt + '）');
  out.push('');
  out.push('口径：扫描 ' + result.scope.dirs.join(' / ') + '，' + result.scope.jsFiles + ' 个 .js；');
  out.push('排除路径 ' + result.scope.excludePath + '；排除文件名 ' + result.scope.excludeName);
  out.push('');
  out.push('## 1. 亩常量（666 系）');
  out.push('- 666.67 = **' + result.muConstants['666.67'] + '**');
  out.push('- 666.667 = **' + result.muConstants['666.667'] + '**');
  out.push('- 666.6667 = **' + result.muConstants['666.6667'] + '**');
  out.push('- 合计 = **' + result.muConstants.total + '**，涉及 **' + result.muConstants.files + '** 个文件');
  out.push('');
  out.push('## 2. 存储键登记表');
  if (result.storageKeys) out.push('- 精确键 **' + result.storageKeys.exact + '** + 前缀族 **' + result.storageKeys.prefix + '** = **' + result.storageKeys.total + '** 条');
  out.push('');
  out.push('## 3. payload 字段');
  if (result.payload && !result.payload.error) {
    out.push('- 字段总数 **' + result.payload.total + '**（元字段 ' + result.payload.meta.join('/') + ' ⇒ 设计相关 **' + result.payload.design + '**），起点 L' + result.payload.startLine);
    out.push('- 字段：' + result.payload.keys.join(', '));
  } else out.push('- ' + (result.payload && result.payload.error));
  out.push('');
  out.push('## 4. runyeLoadProject 返回点');
  const lp = result.loadProjectReturns;
  if (lp && !lp.error) {
    out.push('- 边界 L' + lp.from + '–L' + lp.to);
    out.push('- return false **' + lp.false + '** 处：' + lp.falseLines.join('/'));
    out.push('- return true ' + lp.true + ' 处：' + lp.trueLines.join('/'));
    out.push('- throw ' + lp.throw + ' 处：' + lp.throwLines.join('/'));
    out.push('- ⇒ `applyProject` 只捕获 throw，所以 **' + lp.false + ' 个失败分支全部被报成 true**');
  } else out.push('- ' + (lp && lp.error));
  out.push('');
  out.push('## 5. 测试三层口径');
  out.push('- 磁盘 .test.cjs **' + result.tests.diskTest + '** / .smoke.cjs **' + result.tests.diskSmoke + '** / 入库 `git ls-files tests/*.test.cjs` **' + result.tests.gitTrackedTest + '**');
  out.push('');
  out.push('## 6. 关键锚点（按内容匹配，抗行号漂移）');
  let miss = 0;
  for (const a of result.anchors) {
    if (a.ok) out.push('- ✓ ' + a.file + ':' + a.line + '  ' + a.label);
    else { miss++; out.push('- ✗ **' + a.file + '  ' + a.label + '（' + a.note + '）**'); }
  }
  out.push('');
  out.push('## 7. 任务书引用可定位');
  out.push('- ' + result.docRefs.total + ' 条引用，可定位 **' + result.docRefs.ok + '**，失败 **' + result.docRefs.fails.length + '**');
  for (const f of result.docRefs.fails) out.push('  - ✗ `' + f.file + ':' + f.line + '` → ' + f.why);
  out.push('');
  out.push(miss === 0 && result.docRefs.fails.length === 0
    ? '**结论：全部锚点命中，任务书与仓库一致。**'
    : '**结论：有 ' + (miss + result.docRefs.fails.length) + ' 处不一致，见上方 ✗。数字类以本脚本为准，规格类需人判断。**');

  console.log(out.join('\n'));
}

const anchorFail = result.anchors.filter(a => !a.ok).length + result.docRefs.fails.length;
process.exit(anchorFail === 0 ? 0 : 1);
