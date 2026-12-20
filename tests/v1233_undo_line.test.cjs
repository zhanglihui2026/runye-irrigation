/* v1239-remove-multiplot-ui：撤销模型升级为「全局一条线」（用户决策：「全局一条线更有利于后续软件发展」）。
   ① runye-undo.js 补 redo()（游标前移 + 跳过同态快照）与 Ctrl+Shift+Z / Ctrl+Y；
   ② 包装 runyeSaveProject 写库出口自动捕获（__ryUndoWrapped 标记 + __ryUndoQuiet 防自递归 + key!==KEY）；
   ③ registerSource 状态源机制：栈条目支持 __composite 复合格式（p=工程快照 + src=各源），无源时保持纯字符串；
   ④ 面积工具页 #areaTool 并入目标页 SECS，inline-10 私有 Ctrl+Z 弹点撤除、改经 registerSource 入线。
   防回流：redo 接口/键位分支、出口包装标记、SECS 缺 areaTool、inline-10 复辟私有 Ctrl+Z，任一即红。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const undoJs = fs.readFileSync(path.join(ROOT, 'runye-undo.js'), 'utf8');
const in10 = fs.readFileSync(path.join(ROOT, 'mod', 'inline-10.js'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

/* ① redo 闭环：导出 redo + 游标前移语义 + 同态快照跳过（与 undo 对称） */
assert.ok(undoJs.includes('redo: redo'), 'RyUndo 必须导出 redo');
assert.ok(undoJs.includes('redoDepth: function'), 'RyUndo 必须导出 redoDepth');
assert.ok(/function redo\(\) \{[\s\S]{0,200}S\.top >= S\.stack\.length - 1/.test(undoJs), 'redo 必须以「游标 < 栈尾」为前置判断');
assert.ok(/var i = S\.top \+ 1;[\s\S]{0,120}while \(i < n && S\.stack\[i\] === cur\) i\+\+;/.test(undoJs), 'redo 必须向前跳过与当前状态相同的快照');
assert.ok(/var cur = snapshotAll\(\);[\s\S]{0,200}var i = S\.top - 1;/.test(undoJs), 'undo 的同态比较必须走 snapshotAll（含状态源）');

/* ② 键位：Ctrl+Shift+Z / Ctrl+Y → redo；Ctrl+Z → undo */
assert.ok(!/e\.altKey \|\| e\.shiftKey\) return;/.test(undoJs), 'keydown 不得再因 shiftKey 早退（否则重做永远进不来）');
assert.ok(/k === 'y' \|\| e\.shiftKey\) \{[\s\S]{0,80}if \(!redo\(\)\)/.test(undoJs), 'Ctrl+Shift+Z / Ctrl+Y 必须路由到 redo()');
assert.ok(/\} else \{[\s\S]{0,80}if \(!undo\(\)\)/.test(undoJs), 'Ctrl+Z 必须路由到 undo()');

/* ③ 写库出口自动捕获：包装 runyeSaveProject */
assert.ok(undoJs.includes('wrapped.__ryUndoWrapped = true;'), '包装函数必须挂 __ryUndoWrapped 标记防重复包装');
assert.ok(/r === true && !global\.__ryUndoQuiet && key !== KEY && isTarget\(\)/.test(undoJs), '出口捕获必须同时满足：写入成功 + 非 quiet + 非本模块临时 key + 目标页');
assert.ok(/saveExitT = setTimeout\(function \(\) \{ saveExitT = 0; push\(snapshotAll\(\), 'save\.exit'\); \}, 150\)/.test(undoJs), '出口捕获必须防抖 150ms 后 push snapshotAll');

/* ④ 状态源机制：registerSource + 复合快照 + applySnap 恢复 */
assert.ok(undoJs.includes('registerSource: registerSource'), 'RyUndo 必须导出 registerSource');
assert.ok(/JSON\.stringify\(\{ __composite: 1, p: s, src: regs \}\)/.test(undoJs), '有活跃源时快照必须为 __composite 复合格式');
assert.ok(/if \(!o \|\| o\.__composite !== 1\) return restore\(str\);/.test(undoJs), 'applySnap 必须兼容旧纯字符串条目（无源快照逐字节不变）');
assert.ok(/var SOURCES = \[\];/.test(undoJs), 'SOURCES 必须初始化为空数组');

/* ⑤ areaTool 并入目标页 + inline-10 收编 */
assert.ok(undoJs.includes("var SECS = ['pipePlanSection', 'tlPipePlanSection', 'grPipeSection', 'areaTool'];"), 'SECS 必须含 areaTool');
assert.ok(!in10.includes("e.ctrlKey&&e.code==='KeyZ'"), 'inline-10 私有 Ctrl+Z 弹点必须撤除（防止与全局线抢键）');
assert.ok(in10.includes("window.RyUndo.registerSource({") && inJs_has(in10, "id:'areaTool'"), 'inline-10 必须经 registerSource 注册 areaTool 状态源');
assert.ok(in10.includes('atRender();atCalculateArea();'), 'areaTool 源恢复后必须重绘+重算面积');

/* ⑥ onlineMapSection 有意不并入（该页已有 RyTrunkHistory 完整 undo+redo 引擎） */
assert.ok(!/SECS = \[[^\]]*onlineMapSection/.test(undoJs), 'onlineMapSection 不得并入 RyUndo SECS（独立一条线）');
assert.ok(fs.existsSync(path.join(ROOT, 'mod', 'trunk-history.js')), 'RyTrunkHistory 引擎必须存在（在线地图页撤销/重做）');

/* ⑦ 版本与加载契约 */
assert.ok(/const VERSION = 'v1239-remove-multiplot-ui';/.test(sw), 'VERSION 必须抬到 v1239-remove-multiplot-ui');
assert.ok(/VERSION 沿革：v1239-remove-multiplot-ui/.test(sw), 'VERSION 沿革必须含 v1233 条目');
assert.ok(/<script src="runye-undo\.js\?v=[0-9a-f]{8}"><\/script>/.test(idx), 'index.html 必须以 ?v= 哈希引用 runye-undo.js');

function inJs_has(src, s) { return src.includes(s); }
console.log('v1233_undo_line: 7 组断言全部通过');
