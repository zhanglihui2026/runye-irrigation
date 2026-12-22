/* v1251-pp-trunk：规划页手绘总管恢复（v194 移除的 trunk 模式回归，用户指令）。
 *
 * 契约（改之前先读）：
 *  · 数据唯一权威 = 地块库 plot.trunk（RyTrunkSchema v2，GCJ-02）。规划页画线 →
 *    m2ll(autoSign 实测符号) 反投 → validate 自查 → RyPlotLibraryStore.update →
 *    revision = 库内当前+1（对齐 online-map commitTrunks 口径）。在线地图读同一字段，
 *    两页一份真相；地图页 trunkHistory 撤销栈不受影响（规划页不进 ppUndo）。
 *  · 零改动保证（用户关切链路）：本测试锁 online-map commitTrunks / ppFinishCurrentLine
 *    manualMain 分支 / ppAddPipe 等既有路径字面不变；既有 20+ trunk/演示回归测试保持原样。
 *  · 落点/撤点/收线交互完全镜像 manualMain 骨架（mouseup 落点、contextmenu 右键撤点、
 *    Esc 草稿丢弃/退出、Enter/dblclick 收线）。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'mod', 'plot-editor.js'), 'utf8');
const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* ---------- ① 按钮在位 ---------- */
const trunkBtns = html.match(/<button[^>]*data-mode="trunk"[^>]*>[\s\S]*?<\/button>/g) || [];
assert.strictEqual(trunkBtns.length, 1, '「手绘总管」按钮应恰 1 个（data-mode=trunk）');
assert.ok(/>[^<]*手绘总管<\/button>/.test(trunkBtns[0]), '按钮文字应为「手绘总管」');
assert.ok(trunkBtns[0].indexOf('display:none') < 0, '手绘总管按钮不得隐藏（v96 隐藏语义不适用于新入口）');
/* 在线地图手绘总管入口不受影响 */
assert.ok(html.includes('id="btnDrawTrunk"') && html.includes('id="btnEditTrunk"'),
  '在线地图「绘制/编辑总管」入口必须原样保留（v844 口径 + v1251 互通）');

/* ---------- ② 落点分支：currentLine 草稿，无吸附、不进 ppUndo ---------- */
assert.ok(/if\(ppState\.mode==='trunk'\)\{\s*\n\s*if\(window\.__runyeGroupEdit&&window\.__runyeGroupEdit\.active\)\{ppMouseDownPos=null;return;\}/.test(js),
  'trunk 落点必须拒绝整组态（跨块总管仍走成组页，v844 口径不变）');
assert.ok(/if\(ppState\.mode==='trunk'\)\{[\s\S]{0,400}?tSnap=ppSnapMainAt\(tRaw\)[\s\S]{0,260}?ppState\.currentLine\.push\(tLinePt\)/.test(js),
  'trunk 落点应进 currentLine 草稿（优先节点捕捉，否则正交约束）');
assert.ok(!/mode==='trunk'\)\{[\s\S]{0,400}\}[\s\S]{0,20}ppPushHistory/.test(js.slice(js.indexOf("ppState.mode==='trunk'){\n          if(window.__runyeGroupEdit"), js.indexOf("ppState.mode==='trunk'){\n          if(window.__runyeGroupEdit") + 600)),
  'trunk 落点不得进 ppPushHistory（总管撤销走地图页 trunkHistory，不混 ppUndo 线）');

/* ---------- ③ 收线写库口径 ---------- */
/* v1267：管道编辑复用同一写库口径，签名扩为 (ptsOverride)；原手绘收线路径不变。 */
assert.ok(js.includes('function ppCommitPlotTrunk(ptsOverride)'),
  'ppCommitPlotTrunk 必须存在（v1267 支持总管草稿覆盖）');
assert.ok(/var ptsSrc=ptsOverride\|\|ppState\.currentLine;/.test(js),
  'v1267：无 override 时仍走 ppState.currentLine（手绘收线路径不变）');
const commit = js.slice(js.indexOf('function ppCommitPlotTrunk(ptsOverride)'),
  js.indexOf('function ppCommitPlotTrunk(ptsOverride)') + 9500);  /* v1327：重建块/孤儿自愈后函数约 9.1k 字符 */
assert.ok(commit.includes('G.autoSign(poly,plot.polyLatLng,base)'),
  '反投前必须 autoSign 实测 ±y 符号（与 v1250 底图同一对齐链，绝不硬编码方向）');
assert.ok(commit.includes('G.m2ll(pts[k].x,pts[k].y,base,asr.sign)'),
  '落点必须经 m2ll 反投 GCJ-02（画布米 → 权威经纬度）');
assert.ok(commit.includes('S.validate(out)'), '写库前必须 RyTrunkSchema.validate 自查');
assert.ok(commit.includes("out.revision=(Number(plot.trunk&&plot.trunk.revision)||0)+1"),
  'revision 必须从库里当前那份 +1（对齐 commitTrunks，防「号没变内容变了」静默故障）');
assert.ok(commit.includes('store.replace(nextPlots,state.revision)'), '写库必须走 RyPlotLibraryStore.update（内置 revision 冲突检查）');
assert.ok(commit.includes('window.__runyeImportedTrunk={plotId:pid'),
  '写库成功后必须同步 __runyeImportedTrunk（三级页 tlAutoGenerate 总管输入判断 + 本页常驻显示）');
assert.ok(commit.includes('Math.hypot(q.x-prev.x,q.y-prev.y)>=0.5'),
  '相邻近重合点 <0.5m 必须去重（双击收线第二击落点，v242 已知行为兜底）');
assert.ok(commit.includes("plot.merged||plot.grouped"), '成组地块必须拒绝（跨块总管走成组页）');
assert.ok(commit.includes("if(!base)"), '无 geo 基准必须拒绝（提示先回传地块）');

/* ---------- ④ 交互：Esc / Enter / dblclick / 右键 ---------- */
assert.ok(/if\(e\.code==='Escape'&&ppState\.mode==='trunk'/.test(js), 'Esc 必须处理 trunk（草稿丢弃/退出）');
assert.ok(/if\(e\.code==='Enter'&&ppState\.mode==='trunk'&&ppState\.currentLine\.length>=2[\s\S]{0,80}ppFinishPlotTrunk\(\)/.test(js),
  'Enter 经成功检查后才清线');
assert.ok(/if\(ppState\.mode==='trunk'\)\{\s*\n\s*ppFinishPlotTrunk\(\);/.test(js.slice(js.indexOf("ppCanvas.addEventListener('dblclick'"), js.indexOf("ppCanvas.addEventListener('dblclick'") + 700)),
  'dblclick 与 Enter 共用失败保留入口');
assert.ok(js.includes("if(ppState.mode==='trunk')return false;\n    ppPushHistory();"),
  '通用收线拒绝 trunk；总管只由独立提交入口记录历史');

/* ---------- ⑤ 常驻显示 ---------- */
assert.ok(/__runyeImportedTrunk[\s\S]{0,300}ppDrawLine\(tk,'#7c3aed',5\)/.test(js),
  'ppRender 必须常驻显示 plot.trunk 主干（v1296 紫色 #7c3aed 粗线，区别主管浅蓝）');
assert.ok(/ppState\.mode==='trunk'\?'#a78bfa'/.test(js), '草稿渲染用浅紫 #a78bfa（与已保存总管紫区分）');
assert.ok(/ppState\.mode==='trunk'\?'crosshair'/.test(js), 'trunk 模式画布光标必须 crosshair');

/* ---------- ⑥ 零改动锁（用户关切链路的字面契约） ---------- */
const om = fs.readFileSync(path.join(ROOT, 'mod', 'online-map.js'), 'utf8');
assert.ok(om.includes('out.revision=(Number(ctx.plot.trunk&&ctx.plot.trunk.revision)||0)+1'),
  'online-map commitTrunks 的 revision 口径不得被改动');
assert.ok(om.includes('copy.trunk=payload;'), 'online-map 写 plot.trunk 的唯一写入点必须原样');
assert.ok(js.includes("else if(ppState.mode==='manualMain'){"), 'manualMain 收线分支必须原样（手绘主管链路）');
assert.ok(js.includes('ppState.manualMeta') || js.includes('manualMeta'), '手绘主管吸附注册表引用不受影响');

/* ---------- ⑦ 版本 ---------- */
assert.ok(/VERSION 沿革：v1251-pp-trunk/.test(swSrc), 'sw.js 沿革必须含 v1251 条目');

console.log('v1251_pp_trunk: 断言全部通过');
