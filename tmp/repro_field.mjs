import fs from 'fs';
const demo=fs.readFileSync('mod/map-flow-demo.js','utf8');
global.window={};global.document={};
new Function(demo)();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725,LNG0=107.24671,K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540,lng:LNG0+x/K});
const COLS=[0,60,100], BH=60, ROWS=4;
const mains=[],branches=[],valves=[],nodes=[];
for(let row=0;row<ROWS;row++)for(let col=0;col<3;col++){
  const zi=row*3+col,x=COLS[col],yt=row*BH,yb=yt+BH,ym=(yt+yb)/2;
  mains.push([P(x,yt),P(x,yb)]);
  branches.push([P(x,yt),P(x,yb)]);
  valves.push({ll:P(x,ym),anchorLL:P(x,ym),mi:zi,tier:'zone'});
  if(row===0)nodes.push({kind:'main',mi:zi,ll:P(x,yt),pipeKey:'m'+(zi+1)});
}
const trunk=[P(-40,0),P(140,0)];
const d={trunkLL:trunk,trunkLinesLL:[trunk],mainsLL:mains,branchLL:branches,valves,
 fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
for(const zi of [0,3,6,9,11]){
  const o=D.routeSegments(zi,d);
  console.log('--- 图上第'+(zi+1)+'区 (zi='+zi+') routes='+o.routes.length);
  o.routes.forEach((r,i)=>console.log('   r'+i+(r.redundant?' [REDUNDANT]':'')+'  '+r.segs.map(s=>s.dir+'('+s.key+')').join(' > ')));
}
