const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const nav = fs.readFileSync(path.join(root, 'runye-nav.js'), 'utf8');
const plugins = fs.readFileSync(path.join(root, 'plugins.json'), 'utf8');

/* [v1371] 数字农业板块彻底剥离（用户拍板）：原 peanut-tool.html / 数字农业.html 两个
   跳转壳 + 根级兼容壳目录（qicai-huasheng/ lajiao-zhibao/ decision-engine/）+
   digital-agriculture/ 本体目录全部删除。本文件改为防回流锁：断言板块文件不存在、
   主入口/导航/插件清单零引用。历史跳转逻辑见 git show fab43d0:tests/irrigation_bridge.test.cjs。 */

const RETIRED = [
  'peanut-tool.html',
  '数字农业.html',
  'qicai-huasheng/index.html',
  'lajiao-zhibao/index.html',
  'decision-engine/index.html',
  'digital-agriculture/index.html',
  'digital-agriculture/peanut-tool.html',
  'digital-agriculture/qicai-huasheng/index.html',
  'digital-agriculture/lajiao-zhibao/index.html',
  'digital-agriculture/decision-engine/index.html'
];

test('数字农业板块已彻底剥离（文件不存在）', () => {
  for (const rel of RETIRED) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, `${rel} 已剥离，不得回流`);
  }
});

test('灌溉主入口不再加载已移除的数字农业桥接脚本', () => {
  assert.equal(fs.existsSync(path.join(root, 'irrigation-bridge.js')), false);
  assert.doesNotMatch(index, /(?:src=["'][^"']*irrigation-bridge\.js|irrigation-bridge\.js)/i);
});

test('主导航不再暴露已解耦的数字农业跳转动作', () => {
  assert.doesNotMatch(nav, /runyeOpenDigitalAgriculture|runyeSharePlotToDigital|runyeBridgeWriteBack/);
  assert.doesNotMatch(index, /runyeOpenDigitalAgriculture|runyeSharePlotToDigital|runyeBridgeWriteBack/);
});

test('灌溉主程序入口、导航和插件清单不挂载种植工具页面', () => {
  const plantingPageRef = /(?:digital-agriculture|qicai-huasheng|lajiao-zhibao|decision-engine|peanut-tool|七彩花生植保|辣椒植保)/i;
  for (const [name, source] of [['index.html', index], ['runye-nav.js', nav], ['plugins.json', plugins]]) {
    assert.doesNotMatch(source, plantingPageRef, `${name} must not link to or register planting tools`);
  }
});
