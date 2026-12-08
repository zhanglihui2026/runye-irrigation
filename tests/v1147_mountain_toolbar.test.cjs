'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const version = '1147-mountain-integration';

test('山地工具栏版本与主程序缓存同步', () => {
  const main = read('index.html');
  const terrain = read('terrain/index.html');
  assert.match(read('sw.js'), /const VERSION = 'v1147-mountain-integration';/);
  assert.equal((main.match(/1147-mountain-integration/g) || []).length, 30);
  for (const file of ['core/bootstrap.js', '管路接驳拼装.html', '耐特菲姆滴灌带长度查询器.html'])
    assert.ok(read(file).includes(version), file + ' 未更新导航脚本缓存');
  for (const file of ['terrain.css', 'terrain-ui.js'])
    assert.ok(terrain.includes(file + '?v=' + version), file + ' 未更新山地页缓存');
});

test('山地页采用分组文字工具栏和连续特性侧栏', () => {
  const html = read('terrain/index.html');
  const css = read('terrain/terrain.css');
  assert.match(html, /class="t-mountain-tools" role="toolbar"/);
  assert.equal((html.match(/class="t-mountain-group"/g) || []).length, 3);
  assert.match(css, /body\.t-page \.t-mountain-tools \.t-btn\.ghost\{/);
  assert.match(css, /font-size:11px!important/);
  assert.match(css, /\.t-side>details\.t-fold\.t-card\{padding:0;margin:0/);
  assert.match(css, /background:#dcdfdd/);
});
