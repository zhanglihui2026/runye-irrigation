import fs from 'fs';
global.window={}; global.document={};
new Function(fs.readFileSync('mod/map-flow-demo.js','utf8'))();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725, LNG0=107.24671, K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540, lng:LNG0+x/K});
const COLW=45, ROWH=60;
/* 关键：节点坐标落在显示世界（离实体主管 0.96m），总管画在节点位置 */
function build(nodeOffMain){
  const mains=[],branches=[],valves=[],nodes=[];
  for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const zi=row*3+col, xC=col*COLW+COLW/2, yTop=row*ROWH, yBot=yTop+ROWH;
    mains.push([P(xC,yTop),P(xC,yBot)]);
    branches.push([P(xC,yTop+2),P(xC,yBot-2)]);
    valves.push({ll:P(xC,yTop+ROWH/2),anchorLL:null,mi:zi,tier:'zone'});
    if(row===0) nodes.push({kind:'main',mi:zi,ll:P(xC+nodeOffMain,yTop),pipeKey:'m'+(zi+1)});
  }
  const trunk=[P(-40+0.0,0),P(160,0)];   /* 直线，穿过三个节点（节点在 y=0，x 偏移） */
  return {trunkLL:trunk,trunkLinesLL:[trunk],mainsLL:mains,branchLL:branches,valves,
    fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
}
for(const off of [0, 0.6, 0.96, 2.5, 5]){
  const d=build(off);
  const v=D.whyNot(0,d);
  const r=D.buildRoutes(d,0,true);
  const dg=D.lastDiagnostics();
  const cov={};(r||[]).forEach(rt=>{if(rt&&rt.zi!=null)cov[rt.zi]=(cov[rt.zi]||0)+1;});
  let bad=0;for(let i=0;i<12;i++)if(cov[i]!==2)bad++;
  console.log(`节点离主管 ${off}m → validation=${v.code} couplers=${dg.couplers}/${dg.nodeTotal} loose=${dg.couplersLoose||0} routes=${r?r.length:'null'} 未覆盖=${bad} | probe: 主管${dg.nodeProbe&&dg.nodeProbe.minMainD.toFixed(2)}m 总管${dg.nodeProbe&&dg.nodeProbe.minTrunkD.toFixed(2)}m`);
}
