'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

test('主程序装载山地全套模块，导航 hash 化，独立页退役为重定向（[v1332-terrain-merge]）', () => {
  const nav = read('runye-nav.js');
  const main = read('index.html');
  const terrain = read('terrain/index.html');
  const sw = read('sw.js');
  /* [v1332-terrain-merge] 用户拍板「彻底并入」（反向 v974）：导航项由外跳独立页
     改为主页 hash 切换（terrain/index.html 退役为兼容旧链接的重定向页）。 */
  assert.match(nav, /id:\s*'mountain-plan'[^\n]*hash:\s*'terrainSection'/);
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
  /* [v1332] 原「独立页装载」断言移交主页：山地业务模块全套由 index.html 装载 */
  for (const file of [
    'mountain-network-draft.js', 'mountain-flow-demand.js', 'mountain-network-flow.js',
    'mountain-pipe-sizing.js', 'mountain-head-loss.js', 'terrain-ui.js'
  ]) {
    assert.ok(main.includes('src="terrain/' + file + '?v='), file + ' 必须由主页装载');
    assert.ok(sw.includes('"terrain/' + file + '"'), file + ' 必须进入离线清单');
  }
  /* 独立页退役为重定向：旧链接一键直达主页山地工作区（原 RY_MEMBERSHIP_PAUSED
     断言随独立页退役——权益门控由 terrain-ui 双宿主遮罩在区块内承接）。 */
  assert.match(terrain, /location\.replace\('\.\.\/index\.html#terrainSection'\)/,
    'terrain/index.html 必须重定向到主页山地工作区');
});
