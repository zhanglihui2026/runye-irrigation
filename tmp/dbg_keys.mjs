import fs from 'fs';
global.window={}; global.document={};
new Function(fs.readFileSync('mod/map-flow-demo.js','utf8'))();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725, LNG0=107.24671, K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540, lng:LNG0+x/K});
const mains=[],branches=[],valves=[],nodes=[];
const COLW=45, ROWH=60;
for(let row=0;row<4;row++)for(let col=0;col<3;col++){
  const zi=row*3+col, xC=col*COLW+COLW/2, yTop=row*ROWH, yBot=yTop+ROWH;
  mains.push([P(xC,yTop),P(xC,yBot)]);
  branches.push([P(xC,yTop+2),P(xC,yBot-2)]);
  valves.push({ll:P(xC,yTop+ROWH/2),anchorLL:null,mi:zi,tier:'zone'});
  if(row===0) nodes.push({kind:'main',mi:zi,ll:P(xC,yTop),pipeKey:'m'+(zi+1)});
}
const trunk=[P(-40,0),P(160,0)];
const d={trunkLL:trunk,trunkLinesLL:[trunk],mainsLL:mains,branchLL:branches,valves,
  fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
const r=D.buildRoutes(d,0,true);
const dg=D.lastDiagnostics();
console.log('routes',r&&r.length,'diag.zones',dg.zones.length,JSON.stringify(dg.zones.slice(0,2)));
if(r&&r[0]) console.log('route[0] keys: trunk=',r[0].trunk.map(s=>s.key),'main=',r[0].main.map(s=>s.key),'branch=',r[0].branch.map(s=>s.key));
if(r&&r[1]) console.log('route[1] keys: branch=',r[1].branch.map(s=>s.key));
console.log('probe',JSON.stringify(dg.nodeProbe),'couplers',dg.couplers);
