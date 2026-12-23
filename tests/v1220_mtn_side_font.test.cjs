'use strict';
/* tests/v1220_mtn_side_font.test.cjs —— 山地页左栏字号一次性收敛（用户 2026-12-19：
   「山地页面中，左侧面板的文字大小不一，请按照分区与布管页面左侧工具栏的样式，
   修改到位，注意多层覆盖嵌套的取消，一次性改到位。」）
   做法：v1174 逐类覆盖层删除，口径落进基础规则 + 左栏根规则一条兜底。
   headless 实测改前：左栏 58 处 13px（容器继承 body）/107 处 11px/4 处 10.5px。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'terrain/terrain.css'), 'utf8');

function ruleBody(selector) {
  const i = css.indexOf(selector);
  assert.ok(i >= 0, '找不到选择器：' + selector);
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('① 左栏根规则兜底：#terrainSection .t-side 直接 11px（容器不再继承 body 13px）', () => {
  assert.match(css, /#terrainSection \.t-side\{font-size:11px;line-height:16px\}/, '左栏根规则缺失');
  /* 输入控件兜底：全局排版层 input{13px!important} 必须在左栏被整条顶回 */
  assert.match(css, /#terrainSection \.t-side input,\n#terrainSection \.t-side select,\n#terrainSection \.t-side textarea\{font-size:11px!important\}/,
    '左栏裸 input/select/textarea 兜底规则缺失（headless 实测 8 处 13px）');
});

test('② v1174 逐类覆盖层已删（多层覆盖嵌套取消，防回流）', () => {
  assert.ok(!css.includes('#terrainSection .t-side .t-sprow{font-size:11px}'),
    'v1174 覆盖层不得回流（口径已进基础规则）');
  assert.ok(!css.includes('#terrainSection .t-side .t-sprow label{font-size:11px}'),
    'v1174 覆盖层不得回流');
  assert.ok(!css.includes('#terrainSection .t-side .t-tabs button,\n#terrainSection .t-side .t-unit button{font-size:11px!important}'),
    'v1174 覆盖层不得回流');
});

test('③ 基础规则全部落到 11px（分区与布管左栏口径）', () => {
  assert.match(ruleBody('.t-sprow label'), /font-size:\s*11px/, '.t-sprow label 11px');
  assert.match(ruleBody('.t-sprow input, .t-sprow select'), /font-size:\s*11px\s*!important/, '.t-sprow input/select 11px!important');
  assert.match(ruleBody('.t-spresult {'), /font-size:\s*11px/, '.t-spresult 11px');
  assert.match(ruleBody('.t-spwarn {'), /font-size:\s*11px/, '.t-spwarn 11px');
  assert.match(ruleBody('.t-plot {'), /font-size:\s*11px/, '.t-plot 11px');
  assert.match(ruleBody('.t-empty {'), /font-size:\s*11px/, '.t-empty 11px');
  assert.match(ruleBody('.t-elev {'), /font-size:\s*11px/, '.t-elev 11px');
  assert.match(ruleBody('.t-cs {'), /font-size:\s*11px/, '.t-cs 11px');
  assert.match(ruleBody('.t-unit button {'), /font-size:\s*11px\s*!important/, '.t-unit button 11px!important');
  assert.match(ruleBody('.t-tabs button {'), /font-size:\s*11px\s*!important/, '.t-tabs button 11px!important');
  assert.match(ruleBody('.t-btn {'), /font-size:\s*11px/, '.t-btn 基础 11px');
  assert.match(ruleBody('.t-stepnav button{'), /font-size:\s*11px\s*!important/, '步骤导航条 11px（原 10.5px）');
});

test('④ 弹窗正文与计算面板头同步 11px（同页不再有 12px 级正文）', () => {
  assert.match(ruleBody('.mp-body{'), /font-size:\s*11px/, '园区弹窗正文 11px');
  assert.match(ruleBody('.mp-info b{'), /font-size:\s*11px/, '园区弹窗信息 11px');
  assert.match(ruleBody('.ms-body{'), /font-size:\s*11px/, '设置弹窗正文 11px');
  assert.match(ruleBody('.t-mtn-cal-head span{'), /font-size:\s*11px/, '配准面板头 11px');
});

test('⑤ 强调与小注层级保留（不是一刀切抹平）', () => {
  assert.match(ruleBody('.t-arearow .t-big {'), /font-size:\s*17px/, '面积数字 17px 保留');
  assert.match(ruleBody('.t-del {'), /font-size:\s*14px/, '清单 × 图标 14px 保留');
  /* [v1315] 用户指令 B 口径：10px 档全部归 11px，全栏只留正文 11px + 大数字 17px 两档，
     卡片头 small 同步归 11px（terrain.css 行内注释有记录），本断言随口径更新。 */
  assert.match(ruleBody('#terrainSection .t-side>details.t-fold>summary small'),
    /font-size:\s*11px\s*!important/, '卡片头 small 11px（v1315 口径）');
  /* [v1255] .t-zone-param-row label 小注规则已随灌溉参数彻底精简整块删除 */
  assert.match(css, /#terrainSection \.t-side #mtnZoneParamSummary,\n#terrainSection \.t-side #mtnStep3Summary\{font-size:11px/,
    '状态摘要行补规则保留（11px）');
});
