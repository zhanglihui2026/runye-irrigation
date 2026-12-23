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
    'hydraulic-check-legacy', 'material-list-legacy',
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

test('发布纪律：CORE 文件改动后引用串已内容哈希化（H09）', () => {
  /* [H09·2026-12-18] 「同抬」退役：串=内容哈希，一致性由 version-hash --check 全量接管；
     这里保留数量下限与旧串残留检查（防引用意外丢失/旧串回流） */
  const { countHashRefs } = require('./_verhash_lib.cjs');
  assert.ok(countHashRefs(indexText) >= 24, 'index.html 主串引用数不足：' + countHashRefs(indexText));
  assert.ok(!indexText.includes('1105-nav-stable-id'), 'index.html 仍有 v1105 主版本串残留');
  assert.ok(!indexText.includes('1104-zone-head-cap-label'), 'index.html 仍有 v1104 主版本串残留');
});

test('发布纪律：改过的 CORE 文件脚本引用已带内容哈希查询串（H09）', () => {
  const { refSha8 } = require('./_verhash_lib.cjs');
  const qvNav = '?v=' + refSha8(path.join(ROOT, 'runye-nav.js'));
  const qvBoot = '?v=' + refSha8(path.join(ROOT, 'core/bootstrap.js'));
  const qvShell = '?v=' + refSha8(path.join(ROOT, 'core/ui-shell.js'));
  assert.ok(indexText.includes('runye-nav.js' + qvNav), 'runye-nav.js 查询串与内容哈希不符');
  assert.ok(indexText.includes('core/bootstrap.js' + qvBoot), 'core/bootstrap.js 查询串与内容哈希不符');
  assert.ok(read('core/bootstrap.js').includes('./ui-shell.js' + qvShell), 'ui-shell.js 查询串与内容哈希不符');
  /* [v1332-terrain-merge] terrain/index.html 退役为重定向页（不装载导航脚本），
     导航脚本哈希契约由主页与其余辅助页继续锁。 */
  ['管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'].forEach((rel) => {
    assert.ok(read(rel).includes('runye-nav.js' + qvNav), rel + ' 的导航脚本查询串与内容哈希不符');
  });
});

test('v1108/v1109 非核心入口：四个旁支插件不再默认加载，但源码保留可恢复', () => {
  const plugins = JSON.parse(read('plugins.json'));
  const ids = (plugins.plugins || []).map((p) => p.id);
  ['hello-world', 'pipe-optim', 'calib', 'sprinkler'].forEach((id) => {
    assert.ok(!ids.includes(id), '插件仍在默认清单中：' + id);
  });

  const moreBlock = (navText.match(/var MORE_ITEMS = \[([\s\S]*?)\];/) || [])[1] || '';
  ['协议自检', '管网优化', '参数标定', '喷灌成果'].forEach((label) => {
    assert.ok(!moreBlock.includes(label), 'MORE_ITEMS 中仍有入口：' + label);
  });
  assert.ok(!/btn\.title = '[^']*(?:管网优化|协议自检|参数标定|喷灌成果)/.test(navText), '「更多 ▾」提示仍宣传已移除入口');
  /* 喷灌成果是顶层插件项，不在 MORE_ITEMS；额外锁定 runye-nav.js 不自己注册它 */
  assert.ok(!/label:\s*'喷灌成果'/.test(navText), 'runye-nav.js 仍自带喷灌成果入口');

  const gate = read('scripts/nav-compact-acceptance.cjs');
  const moreWant = (gate.match(/const MORE_WANT = \[([\s\S]*?)\];/) || [])[1] || '';
  ['管网优化', '协议自检', '参数标定', '喷灌成果'].forEach((label) => {
    assert.ok(!moreWant.includes(label), '导航闸门仍期望面板项：' + label);
  });
  const wantPlugins = (gate.match(/const WANT_PLUGINS = \[([\s\S]*?)\];/) || [])[1] || '';
  ["'pipe-optim'", "'hello-world'", "'calib'", "'sprinkler'"].forEach((id) => {
    assert.ok(!wantPlugins.includes(id), '导航闸门仍期望插件入口：' + id);
  });

  ['plugins/hello-world/main.js', 'plugins/pipe-optim/main.js', 'pipe_optim_ui.js', 'irr_optim.js',
    'plugins/calib/main.js', 'plugins/calib/manifest.json', 'plugins/calib/style.css',
    'plugins/sprinkler/main.js', 'plugins/sprinkler/manifest.json', 'core/sprinkler-bridge-store.js']
    .forEach((rel) => assert.ok(fs.existsSync(path.join(ROOT, rel)), rel + ' 源码不应删除，需保留可恢复'));
});

test('v1110「更多」常驻展开：折叠机制退役，插件锚点/容器类名保留', () => {
  const build = (navText.match(/function buildMore\([\s\S]*?\n  \}/) || [])[0] || '';
  assert.ok(build, '未找到 buildMore()');
  assert.ok(!/fn-more-btn/.test(build), 'buildMore 仍在创建「更多 ▾」折叠触发钮');
  assert.ok(!/\.hidden\s*=\s*true/.test(build), 'buildMore 仍把面板设为隐藏');
  assert.match(build, /panel\.setAttribute\('role', 'group'\)/, '面板未标记为常驻 group');
  /* 折叠函数外壳为空实现（旧调用点仍在，保留空壳避免报错） */
  assert.match(navText, /function closeAll\(\) \{ \}/, 'closeAll 仍含收起逻辑，未退役');
  assert.match(navText, /function placeLast\(\) \{ \}/, 'placeLast 仍含浮层定位逻辑，未退役');
  /* ★ 类名必须保留：ai-plan/hydraulics 用 before:'.fn-more' 锚点，
     filter-system/sys-view/contour-dxf 用 container:'.fn-more-panel'，删了会丢入口或双份 */
  assert.match(navText, /wrap\.className = 'fn-more'/, '.fn-more 锚点类名不可删');
  assert.match(navText, /panel\.className = 'fn-more-panel'/, '.fn-more-panel 容器类名不可删');
  assert.match(navText, /getMorePanel: function \(\) \{ return morePanelEl; \}/, 'getMorePanel 兼容接口不可删');
});

test('v1110 常驻展开：CSS 为 position:static 横排，非 fixed 浮层', () => {
  const css = read('runye-nav.css');
  const block = (css.match(/\.fn-nav \.fn-more-panel\{([\s\S]*?)\}/) || [])[1] || '';
  assert.ok(block, '未找到 .fn-more-panel 规则');
  assert.match(block, /position:static/, '面板仍是 fixed 浮层');
  assert.match(block, /flex-direction:row/, '面板未改为横排');
  assert.ok(!/position:fixed/.test(block), '面板仍含 fixed 定位');
});

test('v1110 导航闸门：WANT_ITEMS 无「更多 ▾」，MORE_WANT 仍 4 项且锁定常驻契约', () => {
  const gate = read('scripts/nav-compact-acceptance.cjs');
  const wantItems = (gate.match(/const WANT_ITEMS = \[([\s\S]*?)\];/) || [])[1] || '';
  assert.ok(wantItems, '未找到 WANT_ITEMS');
  assert.ok(!wantItems.includes('更多 ▾'), '闸门仍期望「更多 ▾」折叠触发钮');
  const moreWant = (gate.match(/const MORE_WANT = \[([\s\S]*?)\];/) || [])[1] || '';
  ['过滤系统', '系统图', '滴灌带查询', '等高线解析'].forEach((t) =>
    assert.ok(moreWant.includes(t), 'MORE_WANT 缺少常驻项：' + t));
  assert.match(gate, /M1 「更多」不再折叠/, 'M1 断言退回折叠组');
  assert.match(gate, /panelPos === 'static'/, 'M3 未锁定 position:static 布局契约');
});
