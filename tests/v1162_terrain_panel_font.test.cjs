#!/usr/bin/env node
/* v1162 —— 山地规划左栏字号断层（用户 2026-12-12）
   「山地规划左侧面板的文字格式不对，按照分区与管路左侧面板的格式改到位，比如说
     计算分区流量 设置组别 这些按钮 怎么能比其他文字大呢，那是不对的，看起来不整体。」

   实测（真机 computed style）：
     左栏正文 .t-sprow label / .t-spgroup / 结果区 / summary = 11px
     #mtnFlowApply / #mtnGroupApply / #mtnSizeApply / #mtnHeadApply / #mtnHydraulicVerify
     / #btnSendHome / #btnClear = 13px  ← 断层就出在这里
   根因：这些按钮只写了 font-size:11px（无 !important），被 runye-typography.css 的
   `button:where(:not(.topbar *)){font-size:13px!important}` 顶回去了。
   参照口径 = 「② 分区与布管」左栏：按钮 11px / 最小高 26px。

   这里锁的是「左栏按钮不许比左栏正文大」这一条，以及它为什么必须带 !important。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'terrain/terrain.css'), 'utf8');
/* [v1332-terrain-merge] 山地并入主页：断言宿主移交 index.html */
const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function ruleBody(selector) {
  const i = css.indexOf(selector);
  assert.ok(i >= 0, '找不到选择器：' + selector);
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('① 左栏按钮统一 11px，且必须带 !important（否则被全局 13px 兜底顶回去）', () => {
  /* [v1373] body.t-page 死宿主分支删除（独立页退役为重定向壳、不装载 terrain.css），
     断言宿主演进为 #terrainSection 活分支（规则体不变）。 */
  const body = ruleBody('#terrainSection .t-side .t-btn,');
  assert.match(body, /font-size:\s*11px\s*!important/, '字号必须 11px 且带 !important');
  assert.match(body, /min-height:\s*26px/, '最小高对齐「② 分区与布管」左栏（26px）');
  /* 三种写法都要覆盖：.t-btn 本体、.t-btnrow 里、以及嵌入形态 #terrainSection */
  assert.match(css, /#terrainSection \.t-side \.t-btn,/, '嵌入形态 #terrainSection 也要管');
  assert.match(css, /#terrainSection \.t-side \.t-btnrow \.t-btn\{/, '嵌入形态的 .t-btnrow');
  assert.ok(!/\nbody\.t-page \.t-side/.test(css), 'body.t-page 死宿主分支不得回流（v1373 清理）');
});

test('② 正文基准仍是 11px：按钮不得高于同栏文字', () => {
  /* 左栏正文的三处字号来源（改任何一处都会让「同号」不成立）。
     [v1220-mtn-side-font] 字号口径已收敛进基础规则（v1174 覆盖层删除），
     改锁基础规则本体（.t-sprow label 现在 11px 无需覆盖层）。 */
  assert.match(ruleBody('.t-sprow label'),
    /font-size:\s*11px/, '参数行标签是 11px（按钮对齐它）');
  assert.match(ruleBody('.t-sprow input, .t-sprow select'),
    /font-size:\s*11px\s*!important/, '参数行输入框 11px!important（顶住全局 13px）');
  assert.match(ruleBody('.t-side .t-spgroup'),
    /font-size:\s*11px/, '分组小标题是 11px');
  assert.match(ruleBody('#mtnFlowSummary'), /font-size:\s*11px/, '结果区是 11px');
  /* 死选择器守卫：#mtnDesignCard 元素已在 v1211 退役，规则不得回流 */
  assert.ok(!css.includes('#mtnDesignCard'), '#mtnDesignCard 死选择器不得回流 terrain.css');
  assert.ok(!page.includes('mtnDesignCard'), '#mtnDesignCard 死元素不得回流山地区块');
});

test('③ [v1211 接手山地简化批次] 左栏按钮名单更新：退役四钮不得回流，现存按钮吃同一条字号规则', () => {
  /* v1211 退役：mtnFlowApply/mtnSizeApply/mtnHeadApply/mtnHydraulicVerify（专家面板撤下） */
  ['mtnFlowApply', 'mtnSizeApply', 'mtnHeadApply', 'mtnHydraulicVerify', 'mtnPumpBtn']
    .forEach((id) => assert.ok(!page.includes('id="' + id + '"'), '退役按钮不得回流：' + id));
  /* 现存按钮必须落在 .t-side 里（字号规则按 .t-side 作用域） */
  /* [v1255] mtnBatchApply 已随灌溉参数彻底精简退役 */
  ['mtnGroupApply', 'mtnZoneParamApply', 'mtnQuickEstimate', 'mtnCalculateNetwork']
    .forEach((id) => {
      assert.ok(page.includes('id="' + id + '"'), '按钮不在页面上：' + id);
      const sideAt = page.indexOf('<aside class="t-side">');
      const endAt = page.indexOf('</aside>', sideAt);
      const idx = page.indexOf('id="' + id + '"');
      assert.ok(sideAt > 0 && idx > sideAt && idx < endAt, id + ' 不在左栏 <aside class="t-side"> 内');
    });
});

test('④ 不许在左栏写死 13px 按钮（防止有人「调回去」）', () => {
  /* 遍历 .t-side 相关的按钮规则，任何一条 13px 都算回归 */
  const bad = [];
  const re = /([^{}]*\.t-side[^{}]*\.t-btn[^{}]*)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (/font-size:\s*13px/.test(m[2])) bad.push(m[1].trim().slice(0, 60));
  }
  assert.deepEqual(bad, [], '左栏按钮出现 13px：' + bad.join(' | '));
});
