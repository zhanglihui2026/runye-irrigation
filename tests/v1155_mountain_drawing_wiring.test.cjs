#!/usr/bin/env node
/* v1155-mountain-drawing：把工作包 D（出图适配器 terrain/mountain-drawing.js）接进山地页。
   模块原声明：「独立模块代码与样本验收；尚未接入主站」——本版只做接线，不改它的计算/表达语义。

   接线的三条硬口径（本文件锁的就是这三条）：
     ① 门槛：出图必须过 RyMountainPlanAssembly.planReadiness（项目身份 + 园区 + 底图校准 + 几何有效），
        缺项如实报缺，不拿半成品出图；
     ② 水力：C（管网水力）尚未接线 ⇒ build(plan, null) ⇒ status='schematic-unverified'，
        图纸**必须**带「规划示意图 · 水力未校核」，绝不允许冒充工程图；
     ③ 导出：预览走 printHtml（单页 PDF）、DXF 走 dxf（AC1018 / $INSUNITS=6 米），
        修订不一致时 DXF 返回 null（拒绝导出旧修订）。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const D = require(path.join(ROOT, 'terrain/mountain-drawing.js'));
const A = require(path.join(ROOT, 'core/mountain-plan-assembly.js'));

/* 复用模块自带测试的八区夹具（同一份样本，避免第二套夹具漂移） */
function fixture() {
  const src = read('tests/mountain_drawing.test.cjs');
  const at = src.indexOf('function fixture()');
  assert.ok(at > 0, '找不到 mountain_drawing.test.cjs 的 fixture');
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return new Function(src.slice(at, j + 1) + '; return fixture();')(); }
  }
  throw new Error('fixture 不闭合');
}

test('① 装载接线：脚本顺序在契约校验器之后，且进 Service Worker CORE 预缓存', () => {
  /* [v1332-terrain-merge] 装载宿主由 terrain/index.html 移交主页 index.html，
     路径由地形页相对形式（../core、同级裸名）改为主页根相对形式（core/、terrain/）。 */
  const html = read('index.html');
  /* 只在 <script src> 上比先后——工具轨注释里也提到模块文件名，按裸串 indexOf 会比错位置 */
  const contractAt = html.indexOf('<script src="core/mountain-plan-contract.js');
  const drawingAt = html.indexOf('<script src="terrain/mountain-drawing.js');
  assert.ok(contractAt > 0, '未引契约校验器');
  assert.ok(drawingAt > contractAt, '出图模块必须在契约校验器之后加载（UMD 依赖 RyMountainPlanContract）');
  assert.ok(html.indexOf('<script src="terrain/mountain-drawing.js?v=') > 0, '出图脚本缺版本串（缓存破不了）');
  const sw = read('sw.js');
  assert.ok(sw.includes('"terrain/mountain-drawing.js"'), '未进 sw.js CORE 预缓存（离线会 404）');
});

test('② 工具轨：出图组三控件（纸张 + 预览 + DXF），文案锁「示意图」语义', () => {
  /* [v1332-terrain-merge] 工具轨 DOM 宿主移交主页 index.html */
  const html = read('index.html');
  assert.match(html, /<select id="mtnDrawingPaper"[^>]*title="[^"]*横向/);
  ['A4', 'A3', 'A1'].forEach((p) => assert.match(html, new RegExp('<option value="' + p + '"'), '缺纸张 ' + p));
  assert.match(html, /id="mtnDrawingPreview"/);
  assert.match(html, /id="mtnDrawingDxf"/);
  assert.match(html, /规划示意图 · 水力未校核/, '按钮说明必须写明未校核语义');
});

test('③ 门槛：planReadiness 未通过就拒绝出图（不留半成品）', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.ok(ui.includes('var MountainD = window.RyMountainDrawing;'), '出图模块未取用');
  assert.match(ui, /function mountainDrawingPlan\(\)\s*\{[\s\S]{0,700}?planReadiness\(state\.mountain, plotId\)/,
    '出图未走 planReadiness 门槛');
  const empty = A.planReadiness({}, null);
  assert.equal(empty.ok, false, '空草稿必须被判未就绪');
  assert.deepEqual(empty.blockers, ['missing-project-id', 'missing-site', 'basemap-not-calibrated', 'plan-not-geometry-valid']);
});

test('④ 水力门槛：拿不到同修订已校核结果时一律示意图，且图上明确标注未校核', () => {
  const ui = read('terrain/terrain-ui.js');
  /* [v1156 口径移交] C（管网水力）已接线，页面不再固定 build(plan, null)，改为
     「同修订 + hydraulics-verified 才交给 D」。本用例锁的是降级分支仍然存在：
     门槛函数拿不到合格水力就返回 null ⇒ 图纸降级并自带未校核标注。 */
  assert.ok(ui.includes('mountainHydraulicsForDrawing(ready.plan)'), '出图未经过同修订已校核门槛');
  assert.match(ui, /function mountainHydraulicsForDrawing\(plan\)[\s\S]{0,600}?if \(!plan \|\| !mountainHydraulicsResult/,
    '门槛函数必须先判「有没有结果」');
  const plan = fixture();
  const drawing = D.build(plan, null, { paper: 'A3', title: '山地灌溉规划总图' });
  assert.equal(drawing.ok, true, '夹具方案应能出图：' + JSON.stringify(drawing.errors));
  assert.equal(drawing.status, 'schematic-unverified', '无水力结果必须降级为示意图');
  assert.equal(drawing.page.scaleDenominator > 0, true);
  const svg = D.renderSvg(drawing);
  assert.ok(svg && svg.indexOf('水力未校核') >= 0, '图上缺「水力未校核」标注');
  /* 自报校核但无同版结果的输入也不能被采信（'hydraulics-incomplete' 降级） */
  const bogus = D.build(plan, { schema: 'runye-mountain-hydraulics', version: '0.1', designRevision: plan.revision,
    status: 'hydraulics-verified', errors: [], zoneRows: [], segmentRows: [], groupRows: [] }, { paper: 'A3' });
  assert.notEqual(bogus.status, 'hydraulics-verified', '无完整计算行不得标工程图');
});

test('⑤ 导出：预览走 printHtml（单页纸张），DXF 走 AC1018 / 米制，修订不一致拒绝', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.ok(ui.includes('MountainD.printHtml(result.drawing)'), '预览未走 printHtml');
  assert.ok(/window\.open\('', '_blank'\)/.test(ui), '预览未开新窗口（打印视图）');
  assert.ok(ui.includes('MountainD.dxf(result.drawing, result.plan)'), 'DXF 未走适配器');
  assert.ok(/URL\.createObjectURL\(new Blob\(\[text\]/.test(ui), 'DXF 未走 Blob 下载');
  const plan = fixture();
  const drawing = D.build(plan, null, { paper: 'A1' });
  const html = D.printHtml(drawing);
  assert.ok(html.indexOf('@page{size:' + drawing.page.widthMm + 'mm') === 0 || html.indexOf('@page{size:' + drawing.page.widthMm + 'mm') > 0,
    '打印视图缺纸张尺寸');
  const dxf = D.dxf(drawing, plan);
  assert.ok(dxf.startsWith('0\nSECTION'), 'DXF 头不合法');
  assert.ok(dxf.includes('AC1018'), 'DXF 版本应为 AC1018');
  assert.ok(/\$INSUNITS\n\s*70\n\s*6/.test(dxf), 'DXF 单位应为米（$INSUNITS=6）');
  assert.equal(D.dxf(drawing, Object.assign({}, plan, { revision: plan.revision + 1 })), null,
    '修订不一致必须拒绝导出（防旧图纸冒充新方案）');
});
