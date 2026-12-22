'use strict';
/* tests/v1324_pipe_cal_apply.test.cjs —— 大田规划右键改径「应用」按钮（用户 2026-12-22）。
 * 用户原话（语义）：右键管道改管径后，「我想直接应用用于测算扬程……把较远的区的管道直径加大，
 * 从而降低水头损失……需要增加个应用按钮，跟管径反推明细面板中的用按钮功能一样，
 * 应用之后直接驱动轮灌区动画演示卡片的验算数值」。用户确认：单管生效（非批量）、随方案存档。
 *
 * 实现口径（inline-27.js #tlPipeCalMenu 右键改径菜单）：
 *   ① 点管径档后菜单**保持打开**并原位重绘（当前档打勾 + 出现「应用」按钮）——不再点完即关；
 *   ② 「✔ 应用改径 · 重算扬程」按钮 = window.tlPumpUpdateRun()（与「⇧ 更新水泵扬程」/
 *      管径反推面板「用」同一收口，v307 注释三路收口既有约定）；
 *   ③ 显示条件 = tlPumpOverrideStat().n>0（图面有改径才出现；未改径不出现）；
 *   ④ 存档链路零改动：save data.pipeOdOverride=tlAppliedPipeOverride()（inline-12:655 既有）。
 * 防回流：删「应用」按钮 / 恢复点档即关菜单 / 旁路 tlPumpUpdateRun 自造重算，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const i27 = read('mod/inline-27.js');
const sw = read('sw.js');

test('① 右键改径菜单含「应用」按钮：data-apply + 调 tlPumpUpdateRun（与反推「用」同收口）', () => {
  assert.match(i27, /data-apply="1"/, '菜单必须有 data-apply 应用按钮');
  assert.match(i27, /data-apply'\) != null\)[\s\S]{0,120}window\.tlPumpUpdateRun/, '点应用必须走 tlPumpUpdateRun 收口，不得自造重算');
  assert.match(i27, /已按新管径重算扬程，轮灌演示与损失卡已同步刷新/, '应用成功提示（轮灌演示已刷新）');
  assert.match(i27, /无图面路径，未能重算（请先生成管线图）/, '无图面路径的失败提示');
});

test('② 显示条件：图面有改径（tlPumpOverrideStat().n>0）才出现「应用」；未改径不出现', () => {
  assert.match(i27, /stApply && stApply\.n > 0/, '应用按钮必须以图面改径统计为显示条件');
  assert.match(i27, /✔ 应用改径 · 重算扬程/, '未应用态按钮文案');
  assert.match(i27, /✔ 重新校核扬程（已应用 /, '已应用态按钮文案（可重新校核）');
});

test('③ 点管径档后菜单保持打开并原位重绘（改径→应用两步流程的载体）', () => {
  assert.ok(!/data-od'\)\)[\s\S]{0,40}apply\([\s\S]{0,120}\);[\s\S]{0,10}hide\(\); return;/.test(i27.replace(/\/\*[\s\S]*?\*\//g, '')),
    '点管径档不得直接 hide()（v1324 前的旧行为）');
  assert.match(i27, /openMenu\(target\.view, target\.pid, target\.x, target\.y\)/, '改径后必须原位重绘菜单');
  assert.match(i27, /改径后菜单保持打开并原位重绘/, '重绘意图注释在位');
});

test('④ 存档链路零改动：方案序列化仍写 pipeOdOverride=tlAppliedPipeOverride()', () => {
  const i12 = read('mod/inline-12.js');
  assert.match(i12, /pipeOdOverride:_groupActive\?null:tlAppliedPipeOverride\(\)/, '存档序列化不得被改动');
});

test('⑤ 版本契约', () => {
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
  assert.ok(/VERSION 沿革：v1324-pipe-cal-apply/.test(sw), 'VERSION 沿革必须含 v1324 条目');
});
