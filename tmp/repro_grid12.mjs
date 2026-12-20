import fs from 'fs';
global.window={}; global.document={};
new Function(fs.readFileSync('mod/map-flow-demo.js','utf8'))();
const D=global.window.RyMapFlowDemo;

const LAT0=38.72500, LNG0=107.24671;
const M_PER_DEG_LAT=110540, M_PER_DEG_LNG=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/M_PER_DEG_LAT, lng:LNG0+x/M_PER_DEG_LNG});

/* 3 列 × 4 行 12 区；列宽 45m，行高 60m；主管=每区竖线（沿列），支管=每区横线（行中） */
const COLW=45, ROWH=60;
const mains=[],branches=[],valves=[],nodes=[];
for(let row=0;row<4;row++){
  for(let col=0;col<3;col++){
    const zi=row*3+col;
    const xC=col*COLW+COLW/2, yTop=row*ROWH, yBot=yTop+ROWH;
    mains.push([P(xC,yTop),P(xC,yBot)]);                       // 主管：竖，跨本区
    branches.push([P(col*COLW, yTop+ROWH/2), P(col*COLW+COLW, yTop+ROWH/2)]); // 支管：横，过中点
    valves.push({ll:P(xC,yTop+ROWH/2), anchorLL:null, mi:zi, tier:'zone'});
    if(row===0) nodes.push({kind:'main', mi:zi, ll:P(xC,yTop), pipeKey:'m'+(zi+1)});
  }
}
const trunk=[[P(-60,0),P(150,0)]];
const d={trunkLL:trunk[0],trunkLinesLL:trunk,mainsLL:mains,branchLL:branches,valves,
  fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:mains.length,manual:null,nPer:1,gCount:4};

const v=D.whyNot(0,d);
console.log('whyNot:',JSON.stringify({gate:v.gate,code:v.code,hint:v.hint,counts:v.counts}));
const routes=D.buildRoutes(d,0,true);
console.log('routes:', routes?routes.length:null);
const diag=D.lastDiagnostics();
console.log('diag.zones:', diag.zones.length, JSON.stringify(diag.zones.slice(0,4)));
console.log('diag.debug:', JSON.stringify(diag.debug));
console.log('diag.routes/keys:', diag.routes, JSON.stringify(diag.routeKeys));
console.log('graph:', diag.graphNodes, 'rootDeg:', diag.rootDeg, 'targetsInGraph:', diag.targetsInGraph, 'targets:', diag.targets, 'feeds:', diag.feeds);
