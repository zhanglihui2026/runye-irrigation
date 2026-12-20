/* v1239-remove-multiplot-ui：山地页两处工具轨改动（用户截图指令）。
   ① 「绘制扣除区域」从左栏「有效灌溉面积」卡迁入顶部工具栏（原位置不显眼）；
   ② 「画总管/画主管/画支管」三钮折叠成一个「画管 ▾」下拉菜单（类似「分区与布管」配件 ▾）。
   关键口径：三个模式钮 id 原样保留（mtnTrunkMode/mtnMainMode/mtnBranchMode 现在是菜单项），
   terrain-ui.js 的模式接线/高亮/撤销清单零改动；左栏 mtnExcludeMode 只允许出现一次（工具轨）。
   防回流：菜单缺失/三钮逃出菜单/左栏复辟旧钮/触发钮无开合逻辑，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const page = fs.readFileSync(path.join(ROOT, 'terrain', 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'terrain', 'terrain.css'), 'utf8');
const icons = fs.readFileSync(path.join(ROOT, 'mod', 'ry-icons.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ① 工具轨触发钮 + 菜单本体在位，默认隐藏 */
assert.ok(page.includes('id="mtnPipeMenuBtn"'), '工具轨必须有「画管 ▾」触发钮');
assert.ok(/aria-haspopup="true" aria-expanded="false"/.test(page), '触发钮必须带 aria-haspopup/aria-expanded 初始态');
assert.ok(page.includes('id="mtnPipeMenuList"'), '必须有画管下拉菜单本体');
assert.ok(/<div class="t-mtn-menu" id="mtnPipeMenuList"[^>]*hidden>/.test(page), '菜单本体默认 hidden');

/* ② 三个模式钮现在是菜单项（id 保留在菜单内，不再作为工具轨直属按钮） */
const menuAt = page.indexOf('id="mtnPipeMenuList"');
assert.ok(menuAt > 0, '菜单本体必须存在');
['mtnTrunkMode', 'mtnMainMode', 'mtnBranchMode'].forEach((id) => {
  const inMenu = page.slice(menuAt).includes('id="' + id + '"');
  assert.ok(inMenu, '模式钮 ' + id + ' 必须在画管菜单内');
});
assert.ok(/class="t-mtn-menu-item" id="mtnTrunkMode"/.test(page) &&
          /class="t-mtn-menu-item" id="mtnMainMode"/.test(page) &&
          /class="t-mtn-menu-item" id="mtnBranchMode"/.test(page), '三钮必须为 .t-mtn-menu-item 菜单项');

/* ③ 左栏旧入口移除、工具轨新入口在位（mtnExcludeMode 全页恰出现 1 次按钮形态） */
const excludeBtns = (page.match(/<button[^>]*id="mtnExcludeMode"/g) || []).length;
assert.strictEqual(excludeBtns, 1, 'mtnExcludeMode 按钮全页只能有一个（工具轨）');
assert.ok(page.indexOf('id="mtnExcludeMode"') < page.indexOf('id="mtnPipeMenuBtn"'), '扣除区域按钮必须在工具轨（园区分组）内');
assert.ok(!page.includes('>绘制扣除区域</button>'), '左栏旧按钮文案「绘制扣除区域」必须随旧钮一并移除');

/* ④ terrain-ui.js 开合逻辑 + 触发钮随激活模式点亮 */
assert.ok(ui.includes("var btn = $('mtnPipeMenuBtn'), menu = $('mtnPipeMenuList');"), '必须有菜单开合接线');
assert.ok(ui.includes("btn.setAttribute('aria-expanded'"), '开合必须同步 aria-expanded');
assert.ok(ui.includes('syncTrigger'), '必须有触发钮随激活模式点亮（MutationObserver syncTrigger）');
assert.ok(ui.includes("menu.addEventListener('click'"), '菜单内点击不得冒泡到 document 关闭逻辑');

/* ⑤ 样式与图标映射 */
assert.ok(css.includes('.t-mtn-menu{') && css.includes('.t-mtn-menu[hidden]{display:none}'), 'terrain.css 必须有 .t-mtn-menu 菜单样式（fixed + hidden）');
assert.ok(css.includes('.t-mtn-menu-item.on{'), '激活菜单项必须有高亮样式');
assert.ok(/mtnExcludeMode:'mask'/.test(icons), 'ry-icons 必须给扣除区域配 mask 图标');
assert.ok(/mtnPipeMenuBtn:'line'/.test(icons), 'ry-icons 必须给画管触发钮配 line 图标');

/* ⑥ 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1235 条目');

console.log('v1235_mtn_pipe_menu: 6 组断言全部通过');
