import fs from 'fs';
global.window={}; global.document={};
new Function(fs.readFileSync('mod/map-flow-demo.js','utf8'))();
const D=global.window.RyMapFlowDemo;
const LAT0=38.72500, LNG0=107.24671;
const P=(x,y)=>({lat:LAT0+y/110540, lng:LNG0+x/(111320*Math.cos(LAT0*Math.PI/180))});
const COLW=45, ROWH=60;
function build(mainPerZone, trunkPoints){
  const mains=[],branches=[],valves=[],nodes=[];
  for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const zi=row*3+col, xC=col*COLW+COLW/2, yTop=row*ROWH, yBot=yTop+ROWH;
    if(mainPerZone) mains.push([P(xC,yTop),P(xC,yBot)]);
    branches.push([P(col*COLW,yTop+ROWH/2),P(col*COLW+COLW,yTop+ROWH/2)]);
    valves.push({ll:P(xC,yTop+ROWH/2),anchorLL:null,mi:zi,tier:'zone'});
    if(row===0) nodes.push({kind:'main',mi:zi,ll:P(xC,yTop),pipeKey:'m'+(zi+1)});
  }
  if(!mainPerZone){for(let col=0;col<3;col++){const xC=col*COLW+COLW/2;mains.push([P(xC,0),P(xC,4*ROWH)]);}}
  return {trunkLL:trunkPoints,trunkLinesLL:[trunkPoints],mainsLL:mains,branchLL:branches,valves,
    fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
}
const trunkVertexAtNodes=[P(-40,0),P(22.5,0),P(67.5,0),P(112.5,0)];
const trunkStraight=[P(-40,0),P(160,0)];

for(const [name,d] of [
  ['每区主管 + 总管在3个节点处有折点', build(true, trunkVertexAtNodes)],
  ['每区主管 + 总管一条直线（穿过不吸附）', build(true, trunkStraight)],
  ['整列主管(3根) + 总管在节点有折点', build(false, trunkVertexAtNodes)],
]){
  const v=D.whyNot(0,d);
  const r=D.buildRoutes(d,0,true);
  const dg=D.lastDiagnostics();
  const covered={};(r||[]).forEach(rt=>{if(rt.branch&&rt.branch.some(s=>s.key.indexOf('branch:')===0))covered[rt.zi]=(covered[rt.zi]||0)+1;});
  const bad=[];for(let i=0;i<12;i++)if(covered[i]!==2)bad.push((i+1)+'区');
  console.log('▶',name);
  console.log('   gate=',v.gate,'code=',v.code,'| routes=',r?r.length:null,'| 未覆盖=',bad.length?bad.join(','):'无');
  console.log('   diagZones=',dg.zones.length, dg.zones.slice(0,2).map(z=>z.reason).join(' / '));
}
