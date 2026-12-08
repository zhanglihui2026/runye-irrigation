'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('主程序入口、接收器与独立山地页形成可装载链', () => {
  const nav = read('runye-nav.js');
  const main = read('index.html');
  const terrain = read('terrain/index.html');
  const sw = read('sw.js');
  assert.match(nav, /id:\s*'mountain-plan'[^\n]*href:\s*'terrain\/index\.html'/);
  const receiver = main.indexOf('mod/inline-16.js?v=');
  assert.ok(receiver > 0, '主页应装载山地回传接收器');
  for (const file of [
    'terrain/mountain-basemap.js', 'terrain/mountain-zone-geometry.js',
    'core/mountain-plan-contract.js', 'core/mountain-plan-assembly.js'
  ]) {
    assert.ok(main.indexOf(file + '?v=') > 0 && main.indexOf(file + '?v=') < receiver,
      file + ' 必须先于接收器装载');
    assert.ok(sw.includes('"' + file + '"'), file + ' 必须进入离线清单');
  }
  for (const file of [
    'mountain-network-draft.js', 'mountain-flow-demand.js', 'mountain-network-flow.js',
    'mountain-pipe-sizing.js', 'mountain-head-loss.js', 'terrain-ui.js'
  ]) {
    assert.ok(terrain.includes('src="' + file + '?v='), file + ' 必须由独立页装载');
    assert.ok(sw.includes('"terrain/' + file + '"'), file + ' 必须进入离线清单');
  }
  assert.match(terrain, /RY_MEMBERSHIP_PAUSED\s*=\s*true/);
});
