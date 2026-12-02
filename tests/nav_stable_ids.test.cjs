'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const navText = read('runye-nav.js');
const shellText = read('core/ui-shell.js');
const swText = read('sw.js');
const indexText = read('index.html');

test('v1105 导航：老导航清单必须有稳定 ID', () => {
  ['ai-plan-legacy', 'file', 'online-map', 'zone-split', 'pipe-layout',
    'multi-plot', 'hydraulic-check-legacy', 'material-list-legacy',
    'filter-system-legacy', 'sys-view-legacy', 'driptape-query']
    .forEach((id) => assert.match(navText, new RegExp("id:\\s*'" + id + "'"), '缺少稳定导航 ID：' + id));
});

test('v1105 导航：runye-nav 渲染时必须写 data-ry-nav-id', () => {
  assert.match(navText, /fb\.setAttribute\('data-ry-nav-id', navId\(it\)\)/, '文件菜单按钮缺少稳定 ID');
  assert.match(navText, /a\.setAttribute\('data-ry-nav-id', navId\(it\)\)/, '普通导航项缺少稳定 ID');
});

test('v1105 导航：插件项也带稳定 ID，并保持 data-ry-plugin-nav 不变', () => {
  assert.match(shellText, /b\.setAttribute\('data-ry-plugin-nav', item\.id\)/);
  assert.match(shellText, /b\.setAttribute\('data-ry-nav-id', item\.id\)/);
});

test('v1105 导航：anchorFor 降级链为 beforeId → beforeLabel → before', () => {
  assert.match(shellText, /if \(item && item\.beforeId\)/);
  assert.match(shellText, /getAttribute\('data-ry-nav-id'\) === item\.beforeId/);
  assert.match(shellText, /if \(item && item\.beforeLabel\)/);
  assert.match(shellText, /if \(item && item\.before\)/);
  const idAt = shellText.indexOf('if (item && item.beforeId)');
  const labelAt = shellText.indexOf('if (item && item.beforeLabel)');
  const beforeAt = shellText.indexOf('if (item && item.before)', idAt);
  assert.ok(idAt > 0 && labelAt > idAt && beforeAt > labelAt, 'anchorFor 顺序被改回了文字优先');
});

test('v1105 导航：锁定态与同步中态都按状态装饰归一化', () => {
  const m = shellText.match(/function normLabel\(t\) \{([^\n]+)\}/);
  assert.ok(m, 'normLabel 未找到');
  assert.match(m[1], /锁/);
  assert.match(m[1], /同步中/);
});

test('v1105 导航：registerNav 必须登记 beforeId 字段', () => {
  assert.match(shellText, /beforeId: item\.beforeId \|\| null/);
  assert.match(shellText, /beforeId \|\| item\.before \|\| item\.beforeLabel/);
});

test('v1105 导航：已有插件 beforeLabel 映射为 beforeId，门控字段未删', () => {
  const expected = {
    'plugins/ai-plan/manifest.json': 'file',
    'plugins/sys-view/manifest.json': 'driptape-query',
    'plugins/filter-system/manifest.json': 'driptape-query',
    'plugins/material-list/manifest.json': 'driptape-query',
    'plugins/contour-dxf/manifest.json': 'driptape-query'
  };
  Object.keys(expected).forEach((rel) => {
    const manifest = JSON.parse(read(rel));
    assert.equal(manifest.config.beforeId, expected[rel], rel + ' 的 beforeId 不符合预期');
    assert.ok(manifest.config.beforeLabel, rel + ' 的 beforeLabel 兼容字段不应删除');
    assert.ok(manifest.config.feat, rel + ' 的会员门控 feat 不应删除');
  });

  ['plugins/ai-plan/main.js', 'plugins/sys-view/main.js', 'plugins/filter-system/main.js',
    'plugins/material-list/main.js', 'plugins/contour-dxf/main.js', 'plugins/pipe-assemble/main.js']
    .forEach((rel) => assert.match(read(rel), /beforeId:/, rel + ' 未把 beforeId 传给 registerNav'));
});

test('发布纪律：CORE 文件改动后主版本串与 sw VERSION 已同抬', () => {
  const swVersion = (swText.match(/^const VERSION = 'v([^']+)';/m) || [])[1];
  assert.ok(swVersion, 'sw.js 缺少 VERSION 主版本串');
  const refs = [...indexText.matchAll(/\?v=([0-9]+-[^"'<>\s)]+)/g)].map((m) => m[1]);
  const main = refs.filter((v) => v === swVersion);
  assert.ok(main.length >= 24, 'index.html 主版本串数量不足：' + main.length);
  assert.ok(!indexText.includes('1105-nav-stable-id'), 'index.html 仍有 v1105 主版本串残留');
  assert.ok(!indexText.includes('1104-zone-head-cap-label'), 'index.html 仍有 v1104 主版本串残留');
});

test('发布纪律：改过的 CORE 文件脚本引用已带新版本查询串', () => {
  const swVersion = (swText.match(/^const VERSION = 'v([^']+)';/m) || [])[1];
  assert.ok(swVersion, 'sw.js 缺少 VERSION 主版本串');
  const qv = '?v=' + swVersion;
  assert.ok(indexText.includes('runye-nav.js' + qv), 'runye-nav.js 查询串未同抬');
  assert.ok(indexText.includes('core/bootstrap.js' + qv), 'core/bootstrap.js 查询串未同抬');
  assert.ok(read('core/bootstrap.js').includes('./ui-shell.js' + qv), 'ui-shell.js 查询串未同抬');
  ['terrain/index.html', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'].forEach((rel) => {
    assert.ok(read(rel).includes('runye-nav.js' + qv), rel + ' 的导航脚本查询串未同抬');
  });
});

test('v1108 非核心入口：协议自检/管网优化不再默认加载，但源码保留可恢复', () => {
  const plugins = JSON.parse(read('plugins.json'));
  const ids = (plugins.plugins || []).map((p) => p.id);
  assert.ok(!ids.includes('hello-world'), '协议自检插件仍在默认清单中');
  assert.ok(!ids.includes('pipe-optim'), '管网优化插件仍在默认清单中');

  const moreBlock = (navText.match(/var MORE_ITEMS = \[([\s\S]*?)\];/) || [])[1] || '';
  assert.ok(!moreBlock.includes('协议自检'), 'MORE_ITEMS 中仍有协议自检入口');
  assert.ok(!moreBlock.includes('管网优化'), 'MORE_ITEMS 中仍有管网优化入口');
  assert.ok(!/btn\.title = '[^']*管网优化/.test(navText), '「更多 ▾」提示仍宣传已移除的管网优化');

  const gate = read('scripts/nav-compact-acceptance.cjs');
  assert.ok(!/const MORE_WANT = \[[^\]]*管网优化/.test(gate), '导航闸门仍期望管网优化面板项');
  assert.ok(!/const MORE_WANT = \[[^\]]*协议自检/.test(gate), '导航闸门仍期望协议自检面板项');
  const wantPlugins = (gate.match(/const WANT_PLUGINS = \[([\s\S]*?)\];/) || [])[1] || '';
  assert.ok(!wantPlugins.includes("'pipe-optim'"), '导航闸门仍期望 pipe-optim 插件入口');
  assert.ok(!wantPlugins.includes("'hello-world'"), '导航闸门仍期望 hello-world 插件入口');

  ['plugins/hello-world/main.js', 'plugins/pipe-optim/main.js', 'pipe_optim_ui.js', 'irr_optim.js']
    .forEach((rel) => assert.ok(fs.existsSync(path.join(ROOT, rel)), rel + ' 源码不应删除，需保留可恢复'));
});
