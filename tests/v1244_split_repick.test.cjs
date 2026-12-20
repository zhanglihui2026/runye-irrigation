'use strict';
/* v1244-split-repick 防回流：折线分区两阶段视觉 + 「重选分区」纠错按钮。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'terrain/terrain-ui.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'terrain/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'terrain/terrain.css'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');

/* ① 版本契约 */
require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1244);
assert.ok(/VERSION 沿革：v1244-split-repick/.test(sw), 'VERSION 沿革必须含 v1244 条目');

/* ② 按钮：结束栏必须有「重选分区」且默认隐藏 */
assert.ok(/<button id="mtnDrawRepick" type="button" hidden>重选分区<\/button>/.test(html), '结束栏必须包含隐藏的 mtnDrawRepick 按钮');

/* ③ 接线：repick 必须清折线/预览/拾取态并回到选目标 */
assert.ok(/\$\('mtnDrawRepick'\)\.addEventListener\('click'/.test(ui), 'mtnDrawRepick 必须接线 click');
const wiring = ui.slice(ui.indexOf("if ($('mtnDrawRepick'))"));
assert.ok(/mountainCut = null[\s\S]{0,200}mountainCutPreview = null[\s\S]{0,120}mountainSplitTargetPicked = false/.test(wiring.slice(0, 600)), 'repick 必须清空折线、预览与目标拾取态');

/* ④ 两阶段视觉：refresh 内同步 mtn-picking / mtn-drawing class */
assert.ok(/classList\.toggle\('mtn-picking', picking\)/.test(ui), '必须同步 mtn-picking class');
assert.ok(/classList\.toggle\('mtn-drawing', splitMode && !picking\)/.test(ui), '必须同步 mtn-drawing class');
assert.ok(/repick\.hidden = !\(splitMode && \(mountainSplitTargetPicked \|\| mountainCut\) && !mountainCutPreview\)/.test(ui), 'repick 仅在已选目标且非预览态显示');

/* ⑤ CSS：hover 高亮、非目标淡化、目标保持、按钮隐藏规则 */
assert.ok(/#tCanvas\.mtn-picking polygon\[data-mtn-zone\]:hover\{stroke-width:3\}/.test(css), 'picking 阶段必须有 hover 高亮');
assert.ok(/#tCanvas\.mtn-drawing polygon\[data-mtn-zone\]\{opacity:\.35\}/.test(css), 'drawing 阶段必须淡化非目标分区');
assert.ok(/#tCanvas\.mtn-drawing polygon\[data-mtn-zone\]\.selected\{opacity:1\}/.test(css), '目标分区必须保持不淡化');
assert.ok(/#mtnDrawRepick\[hidden\]\{display:none\}/.test(css), 'mtnDrawRepick 必须有 hidden 显示规则');

/* ⑥ 提示文案点明「只选目标不落点」与「重选分区」 */
assert.ok(/这一下只选目标、不落点/.test(ui), '①阶段提示必须点明不落点');
assert.ok(/选错分区可点“重选分区”/.test(ui), '提示必须引导用「重选分区」纠错');

/* ⑦ .gitignore 白名单 */
assert.ok(gitignore.includes('!tests/v1244_split_repick.test.cjs'), '.gitignore 必须白名单本测试文件');

console.log('v1244_split_repick: all assertions passed');
