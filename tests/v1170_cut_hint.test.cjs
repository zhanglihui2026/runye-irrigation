#!/usr/bin/env node
/* v1170-cut-hint：折线切分拖画中实时反馈——「松开左键＝提交」，用户不再找不到确认键。
   用户报「点击折线分区后一直画虚线，也没有确认键」：折线是按住拖画、松手即提交，
   与多边形的逐点点击模式不同；补拖画中状态栏实时进度（svg + document fallback 两处）。 */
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

const HINT = "折线切分：已画 ' + mountainCut.points.length + ' 点 · 松开左键提交（两端要画出分区边界外）· Esc 取消";
const count = ui.split("if (mountainCut) mountainStatus('" + HINT + "')").length - 1;
t('拖画实时提示出现两处（svg pointermove + document fallback）', count === 2);

t('提示只在 mountainCut 时显示（road/pipe 不受影响）',
  ui.includes("if (mountainCut) mountainStatus('折线切分："));

/* 折线提交语义未被改动：pointerup → mountainFinishCut；dblclick 也可提交 */
t('pointerup 仍走 mountainFinishCut（松手即提交）',
  /if \(mountainVertexDrag\) mountainFinishVertexDrag\(\); else if \(mountainRoad\) mountainFinishRoad\(\); else if \(mountainPipe\) mountainFinishPipe\(\); else mountainFinishCut\(\);/.test(ui));

/* 语法门 */
let syntaxOk = true;
try { execFileSync(process.execPath, ['--check', path.join(R, 'terrain/terrain-ui.js')], { stdio: 'pipe' }); }
catch (e) { syntaxOk = false; console.log('  syntax error: ' + String(e.stderr).slice(0, 200)); }
t('terrain-ui.js 语法检查通过（node --check）', syntaxOk);

console.log('\n# pass ' + pass + ' / fail ' + fail);
process.exit(fail ? 1 : 0);
