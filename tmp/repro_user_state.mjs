import fs from 'fs';
global.window={}; global.document={};
new Function(fs.readFileSync('mod/map-flow-demo.js','utf8'))();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725, LNG0=107.24671, K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540, lng:LNG0+x/K});
const COLW=45, ROWH=60;

/* 用截图实测值反推：支管长 118.6m、阀门桩号 59.9m、阀离支管 0.96m、阀到主管 0.03m */
function build(nodeOffMain){
  const mains=[],branches=[],valves=[],nodes=[];
  for(let row=0;row<4;row++)for(let col=0;col<3;col++){
    const zi=row*3+col, xC=col*COLW+COLW/2, yTop=row*ROWH, yBot=yTop+ROWH;
    mains.push([P(xC,yTop),P(xC,yBot)]);
    /* 支管与主管平行、错开 0.96m（正是显示副本平移量） */
    branches.push([P(xC+0.96,yTop+2),P(xC+0.96,yBot-2)]);
    valves.push({ll:P(xC+0.03,yTop+ROWH/2),anchorLL:null,mi:zi,tier:'zone'}); /* 阀在主管上 */
    if(row===0) nodes.push({kind:'main',mi:zi,ll:P(xC+nodeOffMain,yTop),pipeKey:'m'+(zi+1)});
  }
  const trunk=[P(-40,0),P(160,0)];
  return {trunkLL:trunk,trunkLinesLL:[trunk],mainsLL:mains,branchLL:branches,valves,
    fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
}

for(const off of [0, 0.3, 0.6, 0.96]){
  const d=build(off);
  const v=D.whyNot(0,d);
  const r=D.buildRoutes(d,0,true);
  const dg=D.lastDiagnostics();
  const cov={};(r||[]).forEach(rt=>{if(rt.branch&&rt.branch.some(s=>s.key.indexOf('branch:')===0))cov[rt.zi]=(cov[rt.zi]||0)+1;});
  let bad=0;for(let i=0;i<12;i++)if(cov[i]!==2)bad++;
  console.log(`节点离主管 ${off}m → code=${v.code} couplers=${dg.couplers}/${dg.nodeTotal} routes=${r?r.length:'null'} 未覆盖区=${bad}`);
  if(off===0.96) console.log('   首路线支管边:', JSON.stringify(dg.routeKeys), 'graphNodes=',dg.graphNodes,'rootDeg=',dg.rootDeg,'targetsInGraph=',dg.targetsInGraph);
}
