'use strict';
/* tests/storage_keys.test.cjs —— [2026-11-28] 存储键单一清单契约
 *
 * 背景：润野 80+ 存储键散落 30+ 文件，新增键无登记入口，拼写漂移/重复 owner/
 * 一次性槽不回收无人发现。core/storage-keys.js 是声明式单一真相源，本测试守五件事：
 *  ① 清单结构完整：三类非空、每键有 owner/purpose、无重复键；
 *  ② 已知缺口必须登记：reclaimed=gap 的键 ∈ knownGaps，反之亦然；
 *  ③ 回收守卫覆盖：所有 reclaimed=guard-exact/guard-slot 的槽都在 storage-guard 清单里；
 *  ④ CI 守护键无裸写：ciGuardedExact() 的键在消费页没有绕过 store 的 getItem/setItem；
 *  ⑤ 清单不空转：抽样的精确键能在源码中找到读写点（防清单与实现脱节）。
 *
 * 本测试不改任何运行时行为，纯静态核对。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const keys = require(path.join(ROOT, 'core', 'storage-keys.js'));

test('① 清单结构完整：三类非空、每键有 owner/purpose、无重复', () => {
  for (const name of ['persistent', 'slots', 'bridge', 'session']) {
    assert.ok(Array.isArray(keys[name]) && keys[name].length > 0, name + ' 必须非空');
  }
  const entries = keys.persistent.concat(keys.slots, keys.bridge, keys.session);
  for (const e of entries) {
    const id = e.key || e.prefix;
    assert.ok(id, '条目必须有 key 或 prefix');
    assert.ok(e.owner, id + ' 缺 owner');
    assert.ok(e.purpose, id + ' 缺 purpose');
  }
  const ids = entries.map((e) => e.key || e.prefix);
  assert.equal(new Set(ids).size, ids.length,
    '存在重复键：' + ids.filter((k, i) => ids.indexOf(k) !== i).join(', '));
});

test('② 生命周期核实说明：看似泄漏的键都有 verdict + 源码证据，防误判修复', () => {
  const allEntries = keys.persistent.concat(keys.bridge, keys.session);
  const allIds = allEntries.map((e) => e.key || e.prefix);
  const notes = keys.lifecycleNotes;

  assert.ok(Array.isArray(notes) && notes.length > 0, 'lifecycleNotes 必须非空');
  const noted = notes.map((g) => g.key);
  for (const k of noted) {
    assert.ok(allIds.includes(k), 'lifecycleNote 的 ' + k + ' 不在任何清单分类里');
  }
  for (const g of notes) {
    assert.ok(g.verdict, g.key + ' 缺 verdict（结论）');
    assert.ok(g.evidence && /\.js:\d+|\.html:\d+/.test(g.evidence),
      g.key + ' 的 evidence 必须带源码文件:行号证据，防凭猜测登记');
  }
  assert.equal(new Set(noted).size, noted.length, 'lifecycleNotes 有重复键');
  /* 反向：bridge 里不再允许 reclaimed=gap（都已核实为有意设计，不再是缺口） */
  const strayGaps = keys.bridge.filter((x) => x.reclaimed === 'gap').map((x) => x.key);
  assert.deepEqual(strayGaps, [], 'bridge 仍有未核实的 reclaimed=gap：' + strayGaps.join(', '));
});

test('③ 回收守卫覆盖：guard-exact/guard-slot 槽都在 storage-guard 清单', () => {
  const guardSrc = read('core/storage-guard.js');
  const exactBlock = guardSrc.slice(guardSrc.indexOf('EXACT_KEYS = ['), guardSrc.indexOf('/* 一次性交接槽'));
  const slotBlock = guardSrc.slice(guardSrc.indexOf('SLOT_PREFIXES = ['), guardSrc.indexOf('function ls()'));

  const guardExact = new Set((exactBlock.match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)));
  const guardSlot = new Set((slotBlock.match(/prefix:\s*'([^']+)'/g) || []).map((m) => m.match(/'([^']+)'/)[1]));

  for (const e of keys.bridge.filter((x) => x.reclaimed === 'guard-exact')) {
    assert.ok(guardExact.has(e.key), e.key + ' 标记 guard-exact 但不在 EXACT_KEYS');
  }
  for (const e of keys.bridge.filter((x) => x.reclaimed === 'guard-slot')) {
    const covered = guardSlot.has(e.key + ':') || [...guardSlot].some((p) => e.key.indexOf(p) === 0);
    assert.ok(covered, e.key + ' 标记 guard-slot 但不在 SLOT_PREFIXES');
  }
});

test('④ CI 守护键无裸写：ciGuardedExact() 键在消费页没有绕过 store', () => {
  const consumerSources = [
    'index.html', 'mod/inline-09.js', 'mod/inline-12.js', 'mod/inline-13.js',
    'mod/inline-16.js', 'mod/online-map.js', 'runye-map-enhance.js',
    'runye-map-partition.js', 'runye-hydraulics-page.js', 'terrain/terrain-ui.js',
    'plugins/sprinkler/main.js'
  ].map((f) => [f, read(f)]);

  const raw = [];
  for (const [name, src] of consumerSources) {
    for (const key of keys.ciGuardedExact()) {
      const lit = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp("(?:\\bwindow\\s*\\.\\s*|\\broot\\s*\\.\\s*|\\bglobal(?:This)?\\s*\\.\\s*)?(?:localStorage|sessionStorage)\\s*\\.\\s*(?:getItem|setItem|removeItem)\\s*\\(\\s*([\"'`])" + lit + "\\1");
      if (re.test(src)) raw.push(name + ' → ' + key);
    }
  }
  assert.deepEqual(raw, [], '受守护桥键出现裸写：' + raw.join(' | '));
});

test('⑤ 清单不空转：抽样精确键能在源码中找到读写点', () => {
  /* 汇总所有非归档、非测试源码（排除清单自身与文档） */
  const skip = (f) => /feature-archive|node_modules|^tmp\/|project-planning|\.md$|^tests\/|storage-keys/.test(f);
  function walk(dir, out) {
    for (const name of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir === '' ? name.name : dir + '/' + name.name;
      if (name.isDirectory()) { if (!skip(rel + '/')) walk(rel, out); }
      else if (/\.(js|cjs|html)$/.test(name.name) && !skip(rel)) out.push(rel);
    }
  }
  const sources = [];
  walk('', sources);
  const corpus = sources.map((f) => { try { return read(f); } catch (e) { return ''; } }).join('\n');

  /* 抽 12 个代表性键（覆盖三类），逐个确认在语料中出现 */
  const sample = [
    'runye_plot_library', 'runye_irrigation_saved_project_v1', 'runye_tlEconAssum',
    'runyeMeasuredArea', 'runye_ai_plot_handoff_v1', 'ry_plugin_capture_tmp_v1',
    'runye_terrain_incoming', 'runyeSprinklerResult', 'runye_current_plot_tab_v1',
    'runye_ai_conversation_v1', 'runye_design_inputs_v1', 'runye_tlNodes_v1'
  ];
  for (const k of sample) {
    assert.ok(corpus.includes(k), '清单键 ' + k + ' 在源码中找不到任何读写点（可能已废弃，请从清单移除）');
  }
});
