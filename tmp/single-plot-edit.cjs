const fs=require('fs');
function edit(path,fn){let s=fs.readFileSync(path,'utf8');s=fn(s);fs.writeFileSync(path,s);}
function replace(s,a,b){if(!s.includes(a))throw Error('missing '+a.slice(0,100));return s.replace(a,b);}
edit('runye-nav.js',s=>{
 const start=s.indexOf('    /* [v949'),end=s.indexOf("    { id: 'mountain-plan'",start);
 if(start<0||end<0)throw Error('nav anchor');
 return s.slice(0,start)+'    // 当前规划以一个大地块及内部不规则分区为单位；旧组工程仍可读取。\n'+s.slice(end).replace('（第⑤步）','');
});
edit('index.html',s=>replace(s,'id="btnMerge"','id="btnMerge" hidden disabled').replace('id="btnMergeExit" hidden','id="btnMergeExit" hidden disabled'));
edit('mod/online-map.js',s=>{
 s=replace(s,'onMergeMode:onMergeModeChange','allowGrouping:false, onMergeMode:onMergeModeChange');
 s=replace(s,'function setMergeMode(on){','function setMergeMode(on){\n    if(on) { tip("请规划一个大地块，在山地规划中划分分区及扣除不可灌溉区域"); return; }');
 return s;
});
edit('runye-map-enhance.js',s=>{
 s=replace(s,'state.mergePick = !!(opts && opts.mergePick);','state.mergePick = !!(opts && opts.allowGrouping !== false && opts.mergePick);');
 s=replace(s,'state.mergeSetPick = function (on) {','state.mergeSetPick = function (on) {\n        if (state.mergeOpts.allowGrouping === false) on = false;');
 s=replace(s,"var hasMergeRow = !!(opts && typeof opts.onMergeMode === 'function');","var hasMergeRow = !!(opts && opts.allowGrouping !== false && typeof opts.onMergeMode === 'function');");
 s=replace(s,"if (k === 'mergepick') {","if (k === 'mergepick') {\n        if (opts && opts.allowGrouping === false) on = false;");
 s=replace(s,'if (!state.mergePick || !ids || !ids.length) {','if (state.mergeOpts.allowGrouping === false || !state.mergePick || !ids || !ids.length) {');
 s=replace(s,'function doMergeSelected(state, o) {','function doMergeSelected(state, o) {\n    if (state.mergeOpts && state.mergeOpts.allowGrouping === false) return {ok:false, reason:"grouping-retired"};');
 return s;
});
edit('terrain/mountain-flow-demand.js',s=>{
 s=replace(s,'function calculate(zones, agronomy, groups, zoneParams) {','function calculate(zones, agronomy, groups, zoneParams, site) {');
 s=replace(s,'var zone = zones[i], area = zone && Geometry.areaM2(zone.polygon);','var zone = zones[i], area = zone && (site ? Geometry.irrigationArea(zone.polygon, site) : Geometry.areaM2(zone.polygon));');
 return s;
});
edit('terrain/mountain-network-flow.js',s=>replace(s,'operation.groups, operation.zoneParams);','operation.groups, operation.zoneParams, draft.site);'));
edit('terrain/mountain-head-loss.js',s=>replace(s,'draft.operation.groups, params);','draft.operation.groups, params, draft.site);'));
edit('terrain/terrain-ui.js',s=>{
 s=replace(s,'operation.groups, operation.zoneParams);','operation.groups, operation.zoneParams, draft.site);');
 s=replace(s,'op.agronomy, op.groups, op.zoneParams);','op.agronomy, op.groups, op.zoneParams, draft.site);');
 s=replace(s,'calculate(zones, globals, groups, out);','calculate(zones, globals, groups, out, state.mountain.site);');
 s=replace(s,'currentOperation.groups, currentOperation.zoneParams);','currentOperation.groups, currentOperation.zoneParams, state.mountain.site);');
 s=replace(s,'draft.operation && draft.operation.zoneParams) : null;','draft.operation && draft.operation.zoneParams, draft.site) : null;');
 // 原始几何用于编辑；显示、面积和流量均采用同一扣除规则。
 s=s.replaceAll('MountainG.areaM2(shownPolygon)', 'MountainG.irrigationArea(shownPolygon, state.mountain.site)');
 s=s.replaceAll('MountainG.areaM2(z.polygon)', 'MountainG.irrigationArea(z.polygon, state.mountain.site)');
 s=s.replaceAll('MountainG.areaM2(object.polygon)', 'MountainG.irrigationArea(object.polygon, draft.site)');
 s=replace(s,"if (mountainMode === 'road') {","if (mountainMode === 'road' || mountainMode === 'exclude') {");
 s=replace(s,'mountainRoad = { points: [], cursor: null, pendingDbl: false };','mountainRoad = { points: [], cursor: null, pendingDbl: false, exclusion: mountainMode === \'exclude\' };');
 s=replace(s,'var drawing = mountainRoad;\n', 'var drawing = mountainRoad;\n'); // LF/CRLF normalize below
 s=s.replaceAll("'mtnRoadMode', 'mtnSplitMode'", "'mtnRoadMode', 'mtnExcludeMode', 'mtnSplitMode'");
 s=replace(s,"bar.hidden = !drawing && !pipeMode && mountainMode !== 'road';","bar.hidden = !drawing && !pipeMode && mountainMode !== 'road' && mountainMode !== 'exclude';");
 s=replace(s,"$('mtnDrawFinish').disabled = !drawing || drawing.points.length < 2;","$('mtnDrawFinish').disabled = !drawing || drawing.points.length < (drawing.exclusion ? 3 : 2);");
 s=replace(s,"mountainRoad ? '绘制道路'", "mountainRoad ? (mountainRoad.exclusion ? '扣除区域（闭合面）' : '绘制道路')");
 s=s.replaceAll("mountainMode === 'road' || mountainMode === 'split'", "mountainMode === 'road' || mountainMode === 'exclude' || mountainMode === 'split'");
 // 在现有道路提交入口分派扣除面，保留绘制完成/撤点/Esc/双击事件链。
 s=replace(s,'function mountainFinishRoad() {','function mountainFinishRoad() {\n    if (mountainRoad && mountainRoad.exclusion) { mountainFinishExclusion(); return; }');
 return s;
});
