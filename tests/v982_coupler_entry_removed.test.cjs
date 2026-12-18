'use strict';
/* tests/v982_coupler_entry_removed.test.cjs —— [v982] 接驳节点入口下线锁
 *                                      [v1057 M13 反转] 入口回归二级页
 *
 * v982 原拍板（2026-11-05）：「这个接驳点似乎没什么用了，取消吧」——只删入口、
 * 底层全保留，恢复入口零成本。
 * M13 2026-11-13 主线拍板反转：「加节点放在② 分区与布管页。接驳节点按主管身份和
 * 沿线桩号绑定；分区、切线或角度变化后，节点随管线重算并重新投影。不要把地图
 * 手绘总管或轮灌动画节点编辑挪进来。」——入口与面板回归 index.html（v982 预留
 * 的「恢复零成本」路径兑现），底层数据链与绑定守卫不变。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const pe = fs.readFileSync(path.join(ROOT, 'mod', 'plot-editor.js'), 'utf8');

test('[M14] 接驳节点入口保持下线（单一节点源 RyTlNodes N-xx）', () => {
  /* M13 曾一度恢复入口，M14 拍板「唯一节点源为三级工作区 N-xx，旧 dd.couplerNodes
     不再绘制」——入口二次下线，避免两套节点重影。底层数据链保留（见下两条测试）。
     本锁守护 M14 口径：入口不得重现；若产品再次反转，需同步改本锁与规划文档。 */
  assert.ok(!html.includes('id="ppCouplerBtn"'), '⚓ 接驳节点按钮必须保持下线');
  assert.ok(!html.includes('id="ppCouplerPanel"'), '接驳节点定位面板必须保持下线');
  assert.ok(html.includes('[M14] 单一节点源'), '必须留 M14 单一节点源存照注释');
});

test('[v982→M13] plot-editor 绑定保留 if 守卫（原锁不变）', () => {
  assert.ok(pe.includes("var btn=document.getElementById('ppCouplerBtn');\n    if(btn)"), '按钮绑定必须 if(btn) 守卫');
  assert.ok((pe.match(/var panel=document\.getElementById\('ppCouplerPanel'\);\n    if\(panel\)/g) || []).length >= 2,
    '面板绑定必须全部 if(panel) 守卫');
});

test('[v982→M13] 底层数据链保留（pipeKey+桩号绑定）', () => {
  assert.ok(pe.includes('ppState.couplerNodes'), 'couplerNodes 数据层必须保留');
  assert.ok(pe.includes('function ppCouplerSetPlacing('), '放置模式函数必须保留');
  assert.ok(fs.existsSync(path.join(ROOT, 'tests', 'coupler_nodes.test.cjs')), '底层落点锁仍在');
});

test('[v982→M13] 版本同抬：14 处主版本串动态等于 sw VERSION', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const v = sw.match(/^const VERSION = '([^']+)';/m);
  const want = v[1].replace(/^v/, '');
  assert.ok(html.split('?v=' + want).length - 1 >= 24, '主串引用数不得因漏抬而减少（下限 24）');
});
