import fs from 'fs';
const demo = fs.readFileSync('mod/map-flow-demo.js','utf8');
global.window={}; global.document={};
new Function(demo)();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725,LNG0=107.24671,K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540,lng:LNG0+x/K});
const COLW=45,ROWH=60;
const mains=[],branches=[],valves=[],nodes=[];
for(let row=0;row<4;row++)for(let col=0;col<3;col++){
  const zi=row*3+col,xC=col*COLW+COLW/2,yTop=row*ROWH,yBot=yTop+ROWH;
  mains.push([P(xC,yTop),P(xC,yBot)]);
  branches.push([P(col*COLW,yTop+ROWH/2),P(col*COLW+COLW,yTop+ROWH/2)]);
  valves.push({ll:P(xC,yTop+ROWH/2),anchorLL:null,mi:zi,tier:'zone'});
  if(row===0)nodes.push({kind:'main',mi:zi,ll:P(xC,yTop),pipeKey:'m'+(zi+1)});
}
const trunk=[P(-40,0),P(160,0)];
const d={trunkLL:trunk,trunkLinesLL:[trunk],mainsLL:mains,branchLL:branches,valves,fittings:[],nodesLL:nodes,couplersLL:[],segLL:null,total:12,manual:null,nPer:1,gCount:4};
[3,6,0].forEach(zi=>{
  const r=D.routeSegments(zi,d);
  console.log('\n第'+(zi+1)+'区 group='+r.group+' err='+(r.error||'-'));
  r.routes.forEach((rt,i)=>{
    console.log(' route'+i+(rt.redundant?' [冗余]':'')+': '+rt.segs.map(s=>s.dir+' '+s.key+' '+s.lenM+'m').join(' | '));
  });
});
