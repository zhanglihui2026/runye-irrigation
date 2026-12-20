const fs=require('node:fs');
let p='tests/mountain_draw_to_head_chain.test.cjs',s=fs.readFileSync(p,'utf8');
s=s.replace('const c={state:{mountain:draft},mountainInspect:null,$:()=>box,','const c={state:{mountain:draft},mountainInspect:null,mountainPendingInputs:{},$:id=>id===\'mtnEstimateSummary\'?box:null,');
s=s.replace('/最大同时供水流量 30.00/','/水泵所需流量（最大同时供水） 30.00/').replace('/最大需求扬程/','/水泵所需扬程/');
s=s.replace('assert.match(box.innerHTML,/data-zp-flow value="2"/);','assert.match(box.innerHTML,/data-zp-flow value=""/); // inherit the current global default rather than freezing it');
let a=s.indexOf("test('zone form reads actual sprinkler"),b=s.indexOf("\ntest(",a+6);
s=s.slice(0,a)+`test('drip-only form replaces retired sprinkler settings only after explicit save and rejects partial overrides', () => {
  const source=require('node:fs').readFileSync(require.resolve('../terrain/terrain-ui.js'),'utf8');
  const code=source.slice(source.indexOf('  function mountainZoneParamsFromUI()'),source.indexOf('  function mountainSyncGroupInput()'));
  const fields={'[data-zp-tape]':'','[data-zp-emitter]':'','[data-zp-flow]':''};
  const row={getAttribute:()=> 'a',querySelector:q=>({value:fields[q]||''})};
  const draft={zones:[{id:'a',polygon:{outer:[[0,0],[10,0],[10,10],[0,10]],holes:[]}}],operation:{groups:[],zoneParams:{a:{mode:'sprinkler',headCount:7,headFlowM3h:.3}}}};
  const before=JSON.stringify(draft);
  const controls={mtnTapeSpacing:{value:'1'},mtnEmitterSpacing:{value:'.5'},mtnEmitterFlow:{value:'2'},mtnZoneParamList:{querySelectorAll:()=>[row]}};
  const ctx={$:id=>controls[id],state:{mountain:draft},MountainF:Demand};
  vm.createContext(ctx);vm.runInContext(code,ctx);
  let read=ctx.mountainZoneParamsFromUI();assert.equal(read.ok,true);assert.equal(read.flow.zoneFlows[0].mode,'drip');
  assert.equal(read.flow.zoneFlows[0].flowM3h,.4);assert.deepEqual(JSON.parse(JSON.stringify(read.zoneParams)),{});
  assert.equal(JSON.stringify(draft),before,'read alone must not erase legacy project data');
  fields['[data-zp-tape]']='2';assert.equal(ctx.mountainZoneParamsFromUI().ok,false);
  fields['[data-zp-emitter]']='.5';fields['[data-zp-flow]']='4';
  read=ctx.mountainZoneParamsFromUI();assert.equal(read.ok,true);assert.equal(read.zoneParams.a.mode,'drip');
  assert.equal(read.flow.zoneFlows[0].flowM3h,.4);
});
`+s.slice(b);
s=s.replace("operation: { zoneParams: { a: { mode: 'sprinkler', spacingM: 10, headFlowM3h: 0.2 } } } };", "operation: { zoneParams: { a: { mode: 'drip', tapeSpacingM: 1, emitterSpacingM: .5, emitterFlowLh: 2 } } } };");
s=s.replace('draft.operation.zoneParams.a.headFlowM3h = 0.4;','draft.operation.zoneParams.a.emitterFlowLh = 4;').replace('/data-zp-headflow value="0.4"/','/data-zp-flow value="4"/');
a=s.indexOf("test('batch parameters preserve per-zone quantities" ); b=s.indexOf("\ntest(",a+6);
s=s.slice(0,a)+`test('batch copies only drip overrides, skips locked zones and preserves groups without saving', () => {
  function row(id,checked,values) {
    const fields=Object.fromEntries(['tape','emitter','flow','group'].map(k=>[k,{value:values[k]||'',validity:{badInput:false}}]));
    fields.batch={checked};return {fields,getAttribute:()=>id,querySelector:q=>fields[q.slice(9,-1)],querySelectorAll:()=>Object.values(fields).filter(f=>f.validity)};
  }
  const a=row('a',false,{tape:'1',emitter:'.25',flow:'.8',group:'g1'}),b=row('b',true,{flow:'2',group:'g2'}),c=row('c',true,{flow:'3',group:'g3'});
  const draft={revision:7,selectedZoneId:'a',zones:[{id:'a'},{id:'b'},{id:'c',locked:true}]},before=JSON.stringify(draft);
  const ctx={state:{mountain:draft},root:{querySelectorAll:()=>[a,b,c]},mountainPendingInputs:{},mountainStatus(){},mountainHydraulicSummaryRefresh(){}};
  vm.createContext(ctx);vm.runInContext(section('mountainBatchZoneParams()', 'mountainConnectionState('),ctx);
  ctx.mountainBatchZoneParams();assert.equal(b.fields.flow.value,'.8');assert.equal(b.fields.tape.value,'1');assert.equal(b.fields.emitter.value,'.25');
  assert.equal(b.fields.group.value,'g2');assert.equal(c.fields.flow.value,'3');assert.equal(JSON.stringify(draft),before);assert.equal(ctx.mountainPendingInputs.zones,true);
  a.fields.flow.validity.badInput=true;a.fields.flow.value='bad';ctx.mountainBatchZoneParams();assert.equal(b.fields.flow.value,'.8');
});
`+s.slice(b);
fs.writeFileSync(p,s);
p='tests/v1211_terrain_simplify.test.cjs';s=fs.readFileSync(p,'utf8');
s=s.replaceAll("p.groupId === 'group:g1'","p.groupId === 'g1'").replace("/^group:single:z\\d$/","/^single:z\\d$/");
s=s.replace("assert.match(loss, /\\[v1211 接手山地简化批次\\]/, 'zones 转换块带批次溯源');", "assert.match(loss, /保留工况身份，不转换或重复汇流/, '需求不应经历第二次分组');");
s=s.replace("assert.match(loss, /pressureAssumedForEstimate: zPressure === null/, '分区已设压头不冒充假设');", "assert.match(loss, /p.requiredInletPressureM == null/, '分区已设压头不冒充假设');");
fs.writeFileSync(p,s);
