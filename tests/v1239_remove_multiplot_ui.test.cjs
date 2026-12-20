/* v1239-remove-multiplot-ui：取消多地块遗留 UI（用户指令）——
   「多地块规划功能取消了，大田规划页面里的左侧工具栏关于多地块的也没用了，也一并取消」。
   ① 左工具栏「多地块」分组 #ryCadGrpGr 整组删除（v1143 取消三级分组同款口径）；
   ② 大田规划页「多地块编辑」抽屉面板 #ppPlotPanel + 右缘抽屉标签 #ppPlotDrawerTab
     + 成组接线（inline-13 renderPlotWorkflow / ppCreatePlotGroup）整块摘除；
   ③ 数据兼容不动：#grPipeSection 成组管路页、groupFromLibrary、plot-editor 空值守卫引用全保留。
   防回流：分组/面板/标签/接线任一回流即红；兼容链路误删同样红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const rct = read('mod/ry-cad-toolbar.js');
const i18 = read('mod/inline-18.js');
const i13 = read('mod/inline-13.js');
const icons = read('mod/ry-icons.js');
const css = read('mod/style-01.css');
const sw = read('sw.js');

/* ① 左工具栏「多地块」分组取消 */
assert.ok(!html.includes('id="ryCadGrpGr"'), 'index.html 不得再有 #ryCadGrpGr 分组');
assert.ok(!html.includes('<summary>多地块'), '分组标题「多地块 · 成组总览 / 总管与材料」不得回流');
assert.ok(!rct.includes("grp:'ryCadGrpGr'"), 'HOSTS 不得再有 ryCadGrpGr 条目');
assert.ok(!rct.includes("'grPipeSection':'ryCadGrpGr'"), 'GRP_FOR 不得再有 grPipeSection 映射');
assert.ok(/var ALL_GRPS=\['ryCadGrpPipe'\]/.test(rct), 'ALL_GRPS 必须只剩二级分组');
assert.ok(/var GRP_FOR=\{'pipePlanSection':'ryCadGrpPipe'\}/.test(rct), 'GRP_FOR 必须只剩二级映射');
assert.ok(/sec:'grPipeSection'/.test(rct) === false, 'HOSTS 不得再接管 grPipeSection');

/* ② 大田规划页多地块面板/标签/接线取消 */
for (const dead of ['id="ppPlotPanel"', 'id="ppCreatePlotGroup"', 'id="ppGroupEditWrap"',
  'id="ppGeWhole"', 'id="ppGePerPlot"', 'id="ppBackToGroupBtn"', 'id="ppPlotWorkflow"']) {
  assert.ok(!html.includes(dead), 'index.html 不得再有 ' + dead);
}
assert.ok(!html.includes('>多地块编辑</b>'), '面板标题「多地块编辑」不得回流');
assert.ok(!i18.includes("setAttribute('id','ppPlotDrawerTab')"), 'inline-18 不得再创建 #ppPlotDrawerTab');
assert.ok(!i18.includes('syncPlotDrawer'), 'inline-18 不得再有 syncPlotDrawer 同步链');
assert.ok(!i18.includes('var plannerPanel'), 'inline-18 不得再有 plannerPanel 活变量');
assert.ok(!i13.includes('function renderPlotWorkflow'), 'inline-13 不得再有 renderPlotWorkflow 活函数');
assert.ok(!i13.includes('var groupSelection'), 'inline-13 不得再有 groupSelection 活变量');
assert.ok(!icons.includes('ppCreatePlotGroup:'), 'ry-icons 不得再映射 ppCreatePlotGroup');
assert.ok(!icons.includes('ppPlotPanelToggle:'), 'ry-icons 不得再映射 ppPlotPanelToggle');
assert.ok(!/(^|\n)\s*#(ryDrawingHost )?#ppPlotPanel[\{,\[:.]/.test(css), 'style-01.css 不得再有 #ppPlotPanel 选择器规则');
assert.ok(!/(^|\n)\s*#(ryDrawingHost )?#ppPlotDrawerTab[\{,\n]/.test(css), 'style-01.css 不得再有 #ppPlotDrawerTab 选择器规则');
assert.ok(!/(^|\n)body\.ry-tool #grPipeSection\[data-ry-rail/.test(css) && !/(^|\n)#grPipeSection\[data-ry-rail/.test(css), 'grPipeSection 的 rail 归零规则必须随分组取消删除');

/* ③ 图层控制抽屉与二级工具栏不受影响 */
assert.ok(i18.includes("setAttribute('id','tlWsLayerDrawerTab')"), '图层控制抽屉标签必须原样保留');
assert.ok(/#ryDrawingHost #tlWsLayerDrawerTab\{/.test(css), '图层标签专属规则必须保留且带 12px!important 同段');
assert.ok(html.includes('id="ryCadGrpPipe"'), '二级分组 #ryCadGrpPipe 必须保留');
assert.ok(/sec:'pipePlanSection',\s+side:'ppSide',\s+grp:'ryCadGrpPipe'/.test(rct), '二级 HOSTS 条目必须保留');

/* ④ 数据兼容链路不动（旧工程兼容口径） */
assert.ok(html.includes('id="grPipeSection"'), '成组管路页 #grPipeSection 必须保留（旧工程兼容）');
assert.ok(html.includes('id="grSide"'), '#grSide 必须保留（常驻成组管路页左栏）');
assert.ok(i13.includes('groupFromLibrary'), 'inline-13 数据兼容注释口径：groupFromLibrary API 不删');
const pe = read('mod/plot-editor.js');
assert.ok(pe.includes("getElementById('ppGroupEditWrap')"), 'plot-editor 空值守卫引用保留（元素删除后自动静默）');
assert.ok(/if\(!wrap\)return;/.test(pe), 'ppSyncGroupEditUI 必须保留空值守卫');

/* ⑤ 版本契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1239 条目');

console.log('v1239_remove_multiplot_ui: all assertions passed');
