'use strict';
/* tests/v1328_pipe_apply_fig_selfheal.test.cjs —— 规划页改径「应用」置顶 + 图面路径自愈
 * （用户 2026-12-22 报障「改某段管径没见到应用按钮」+「画面路径未就绪 暂无法校核水泵扬程」，
 * 并指令「改径菜单如果是三级的就移到规划页……二级三级合并，彻底整改」第一期）。
 *
 * 诊断（改前先读）：
 *   ① 「应用」按钮在 19 档管径列表+遮蔽项之后，菜单 max-height:62vh 内部滚动截断在屏外
 *      （od 打勾证明按钮已渲染，纯可见性问题）→ 置顶到菜单标题正下方；
 *   ② 「画面路径未就绪」= tlCalSummaryText EMPTY 兜底 / tlPumpUpdateRun 拦截 return false
 *      （routesAll 门禁：需发布快照或手绘总管与主管接通）→ 应用时自动重发布（v1304 同款，
 *      同布局 geometryKey 不变 ⇒ AE.cals 保留），仍不就绪给 whyNot 一句话诊断。
 * 防回流：应用按钮退回菜单底部 / 自愈链被拆 / EMPTY 文案退回无指引，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const i27 = read('mod/inline-27.js');
const sw = read('sw.js');
const idxHtml = read('index.html');
const terrainHtml = read('terrain/index.html');

/* ---------- ① 应用按钮置顶：在标题行之后、档位列表之前 ---------- */
test('① 「应用改径」按钮置顶：先于 CAL_SERIES 档位列表渲染', () => {
  const openMenuAt = i27.indexOf('function openMenu(');
  assert.ok(openMenuAt >= 0, 'openMenu 必须存在');
  const body = i27.slice(openMenuAt, i27.indexOf('CAL_SERIES.forEach', openMenuAt) + 400);
  const applyBtnAt = body.indexOf("data-apply=\"1\"");
  const calLoopAt = body.indexOf('CAL_SERIES.forEach');
  assert.ok(applyBtnAt >= 0 && applyBtnAt < calLoopAt,
    '应用按钮必须在档位列表之前渲染（置顶可见，不再被 62vh 截断）');
  /* 显示条件与收口保持 v1324 契约 */
  assert.match(i27, /stApply && stApply\.n > 0/, '显示条件不变：图面有改径才出现');
  assert.match(i27, /data-apply'\) != null\)[\s\S]{0,120}window\.tlPumpUpdateRun/, '点击收口不变：tlPumpUpdateRun');
});

/* ---------- ② tlPumpUpdateRun 自愈：路径未就绪先重发布，再复查，最后给诊断 ---------- */
test('② 应用自愈链：未就绪 → tlAutoGenerate 重发布 → 复查 → whyNot 诊断', () => {
  assert.match(i27, /tlAutoGenerate\(\{ scroll: false, publishSnapshot: true, rethrowError: true \}\) === true/,
    '自愈必须走 v1304 同款重发布（同布局 geometryKey 不变，改径标注保留）');
  assert.match(i27, /!healed \|\| !tlWorstPathLen\(\)\.fromFigure/, '重发布后必须复查 fromFigure，不得盲信自愈成功');
  assert.match(i27, /RyMapFlowDemo\.whyNot\(\)/, '拒绝时必须给 whyNot 一句话诊断');
  assert.match(i27, /图面路径未就绪，暂无法校核扬程：/, '拒绝提示必须带可操作指引');
});

/* ---------- ③ 汇总条 EMPTY 文案可操作化 ---------- */
test('③ 「画面路径未就绪」文案必须带诊断指引', () => {
  assert.match(i27, /return '图面路径未就绪，暂无法校核水泵扬程 —— ' \+ hintSum;/,
    'EMPTY 分支必须拼接 whyNot 诊断或缺总管指引');
});

/* ---------- ④ 版本契约 ---------- */
test('④ 版本契约：v1328 沿革在案（当前版本 v1329，meta 断言见 v1329 测试）', () => {
  assert.ok(/VERSION 沿革：v1328-pipe-apply-fig-selfheal/.test(sw), 'sw.js 沿革必须含 v1328 条目');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});
