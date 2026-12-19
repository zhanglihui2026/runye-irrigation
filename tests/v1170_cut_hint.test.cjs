#!/usr/bin/env node
/* v1170-cut-hint → [v1171 契约已移交]：
   本文件原锁「折线＝拖画、松开左键提交 + 拖画中实时提示」语义。
   v1171 用户拍板折线改成与多边形一致的「逐点点击 + 双击/Enter 提交」，旧语义整体退役。
   本文件改为验证「旧拖画语义确已移除、新逐点语义已由 v1171 测试接管」，避免旧断言永久报红。
   新语义的完整回归见 tests/v1171_polyline_click_edit.test.cjs。 */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const R = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('ok - ' + name); }
  else { fail++; console.log('FAIL - ' + name); }
}
const ui = fs.readFileSync(path.join(R, 'terrain/terrain-ui.js'), 'utf8');

t('旧「松开左键提交」提示串已移除',
  !ui.includes('松开左键提交') && !ui.includes('折线切分：已画 '));

t('旧 pointerup 末端 mountainFinishCut 提交分支已移除（逐点抬起不提交）',
  !/else mountainFinishCut\(\);/.test(ui));

t('新逐点语义已就位（Enter 提交、pointermove 逐点提示）——由 v1171 接管',
  ui.includes("if (mountainCut) { e.preventDefault(); mountainFinishCut(!!mountainCutPreview); return; }") &&
  ui.includes('折线分区：\' + mountainCut.points.length + \' 点'));

/* 语法门 */
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
