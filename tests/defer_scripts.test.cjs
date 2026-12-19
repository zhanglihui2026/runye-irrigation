#!/usr/bin/env node
/* v1217-l2-lazy-panels —— 首屏按需注入（TASK_首屏按需_20261219.md §S5，经实测修正后实施）
   修正记录：任务书原列 material-table 可延后，实测不成立（inline-09 首屏 render 微任务
   调 getMaterialPipeSpecs + TL_PIPE_PRICE_DEF 被 verify_settings S7 源码匹配），故本测试
   同时锁两个方向：deferred 不得回流静态标签，material-table 静态标签不得被摘。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ---------- vm 假环境 ---------- */
function makeEnv(opts = {}) {
  const appended = [];
  const listeners = {};
  const doc = {
    readyState: opts.readyState || 'complete',
    addEventListener: function (t, f) { (listeners[t] = listeners[t] || []).push(f); },
    createElement: function () { return { src: '', async: false, onload: null, onerror: null }; },
    head: { appendChild: function (s) { appended.push(s); } },
    getElementById: function (id) { return (opts.sections || {})[id] || null; }
  };
  const win = {
    document: doc,
    navigator: opts.connection ? { connection: { effectiveType: opts.connection } } : {},
    alert: function () {}
  };
  const sandbox = { window: win };
  vm.createContext(sandbox);
  vm.runInContext(read('core/defer-scripts.js'), sandbox, { filename: 'defer-scripts.js' });
  return { win, doc, appended, listeners, sandbox };
}

function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

/* ---------- 断言 ---------- */

test('① index.html：deferred 两件不得有静态标签（注释回滚标签除外）；material-table 静态标签必须在', () => {
  const raw = read('index.html');
  const html = stripComments(raw);
  assert.ok(!/<script\s+src="filter-system\/filter-system\.js"/.test(html),
    'filter-system.js 不得以静态标签回流');
  assert.ok(!/<script\s+src="hydraulic-calc\/hydraulic-calc\.js"/.test(html),
    'hydraulic-calc.js 不得以静态标签回流');
  assert.ok(/<script\s+src="mod\/material-table\.js\?v=[0-9a-f]{8}"><\/script>/.test(html),
    'material-table.js 必须保持静态标签（inline-09 首屏 render + TL_PIPE_PRICE_DEF S7 契约）');
  /* 注释里保留回滚标签（任务书 §7 软回滚） */
  assert.ok(/<!--\s*defer:\s*<script src="filter-system\/filter-system\.js">/.test(raw),
    '回滚注释标签必须保留（filter-system）');
  assert.ok(/<!--\s*defer:\s*<script src="hydraulic-calc\/hydraulic-calc\.js">/.test(raw),
    '回滚注释标签必须保留（hydraulic-calc）');
  /* 注入器两件必须在 runye-nav.js 之前（拦截先于导航渲染挂上） */
  const i1 = html.indexOf('src="core/defer-scripts.js?v=');
  const i2 = html.indexOf('src="core/defer-manifest.js?v=');
  const i3 = html.indexOf('src="runye-nav.js?v=');
  assert.ok(i1 > 0 && i2 > i1 && i3 > i2, '加载顺序须为 defer-scripts → defer-manifest → runye-nav');
});

test('② docs/first-paint.json 与 core/defer-manifest.js 同源一一对应；blocked.material-table 有理由', () => {
  const fp = JSON.parse(read('docs/first-paint.json'));
  const env = makeEnv();
  vm.runInContext(read('core/defer-manifest.js'), env.sandbox, { filename: 'defer-manifest.js' });
  const reg = env.win.RyDeferScripts._reg;
  assert.deepEqual(Object.keys(reg).sort(), Object.keys(fp.deferred).sort(),
    'manifest 登记项与 first-paint.json deferred 键集一致');
  for (const [k, v] of Object.entries(fp.deferred)) {
    /* manifest src 带 '../' 前缀（version-hash 按 core/ 目录解析），剥掉后与 json 根相对路径比对 */
    assert.equal(reg[k].src.replace(/^(\.\.\/)+/, '').split('?')[0], v.src, k + ' src 路径一致');
    assert.ok(/^\.\.\//.test(reg[k].src), k + ' src 必须以 ../ 开头（version-hash 从 core/ 解析到仓库根）');
    assert.equal(reg[k].section, v.entry.replace(/.*=/, ''), k + ' 入口区块一致');
  }
  assert.ok(fp.blocked && fp.blocked['material-table'] && fp.blocked['material-table'].reason.length > 40,
    'blocked.material-table 必须带完整理由（防止后人再算一遍）');
});

test('③ manifest 的 src 全部带 8 位内容哈希 ?v=（version-hash 管理，禁手写版本号）', () => {
  const src = read('core/defer-manifest.js');
  const urls = src.match(/\w+\.src\s*=\s*'[^']+?\.js\?v=([^']+)'/g) || [];
  assert.ok(urls.length >= 2, '登记表至少 2 个 src 赋值');
  for (const u of urls.match ? urls : urls) {
    const m = u.match(/\?v=([0-9a-f]{8})'/);
    assert.ok(m, 'src 必须是 8 位 hex 内容哈希（version-hash --write 生成）：' + u);
  }
  assert.ok(!/\?v=(?:1202|1205|1216|1217)/.test(src), '禁手写发布号当版本串');
  const injector = read('core/defer-scripts.js');
  assert.match(injector, /i\.src\.replace\(/, '注入器对 manifest src 做 ../ 前缀还原（version-hash 按 core/ 目录解析）');
});

test('④ sw.js CORE：三件老契约不删 + 注入器两件追加；VERSION 抬 v1217', () => {
  const sw = read('sw.js');
  ['filter-system/filter-system.js', 'hydraulic-calc/hydraulic-calc.js', 'mod/material-table.js']
    .forEach((f) => assert.ok(sw.includes('"' + f + '"'), 'CORE 离线契约不许删：' + f));
  ['core/defer-scripts.js', 'core/defer-manifest.js']
    .forEach((f) => assert.ok(sw.includes('"' + f + '"'), '注入器两件必须在 CORE：' + f));
  assert.ok(/const VERSION = 'v1221-estimate-plain-list';/.test(sw), 'VERSION 抬号');
});

test('⑤ isSlow()：2g/3g/slow-2g 为 true；4g/无 connection 为 false', () => {
  for (const [type, expect] of [['2g', true], ['3g', true], ['slow-2g', true], ['4g', false], [null, false]]) {
    const env = makeEnv({ connection: type });
    assert.equal(env.win.RyDeferScripts.isSlow(), expect, 'effectiveType=' + type);
  }
});

test('⑥ ensure() 同名只 appendChild 一次；拦截器以捕获阶段挂 document；isReady 探针可用', () => {
  const env = makeEnv({ sections: { filterSystemSection: { dataset: {} } } });
  vm.runInContext(read('core/defer-manifest.js'), env.sandbox, { filename: 'defer-manifest.js' });
  const D = env.win.RyDeferScripts;
  /* isReady 探针：模块自身全局 */
  assert.equal(D.isReady('filter-system'), false, 'RyFilterSystem 未到位 → 未就绪');
  env.win.RyFilterSystem = {};
  assert.equal(D.isReady('filter-system'), true, 'RyFilterSystem 到位 → 就绪');
  env.win.RyFilterSystem = undefined;
  /* ensure 同名只注入一次 */
  const p1 = D.ensure('filter-system');
  const p2 = D.ensure('filter-system');
  assert.equal(p1, p2, '同名 ensure 返回同一 Promise');
  assert.equal(env.appended.length, 1, '只 appendChild 一次');
  assert.match(env.appended[0].src, /filter-system\/filter-system\.js\?v=[0-9a-f]{8}$/, '注入 URL 带内容哈希');
  assert.equal(env.appended[0].async, false, 's.async=false 保持注入顺序');
  /* 拦截器捕获阶段挂 document */
  const clicks = (env.doc.addEventListener && env.listeners.click) || [];
  assert.equal(clicks.length, 1, 'install 只挂一次 click 拦截');
});

test('⑦ check.cjs 接入 first-paint 软门（D-4 节奏：先提示后硬门）', () => {
  const ck = read('scripts/check.cjs');
  assert.match(ck, /first-paint\.cjs/, 'check.cjs 必须调 first-paint');
  assert.match(ck, /--check/, '必须带 --check 模式');
  assert.match(ck, /不阻断/, '当前为软提示（照 H11-P5 先例）');
  /* first-paint --check 自身的两条方向性校验 */
  const fp = read('scripts/first-paint.cjs');
  assert.match(fp, /deferred 模块回流/, '防回流校验');
  assert.match(fp, /blocked 模块被摘/, '防误摘 material-table 校验');
});
