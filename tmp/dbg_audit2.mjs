import fs from 'fs';
const demo=fs.readFileSync('mod/map-flow-demo.js','utf8');
global.window={};global.document={};
global.console={log:(...a)=>process.stdout.write(a.join(' ')+'\n'),warn:()=>{}};
new Function(demo)();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725,LNG0=107.24671,K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540,lng:LNG0+x/K});
// 模拟「快照里 12 区、管路整体上移 12m」的网络快照
const parts=[],mains=[],branches=[],vals=[];
const COLS=[0,60,100];
for(let r=0;r<4;r++)for(let c=0;c<3;c++){
  const zi=r*3+c,x=COLS[c],yt=r*60,yb=yt+60,hw=18;
  parts.push({zoneIndex:zi,latLng:[P(x-hw,yt),P(x+hw,yt),P(x+hw,yb),P(x-hw,yb)].map(p=>[p.lat,p.lng])});
  mains.push([P(x,yt-12),P(x,yb-12)].map(p=>[p.lat,p.lng]));
  branches.push([P(x,yt-12),P(x,yb-12)].map(p=>[p.lat,p.lng]));
  vals.push({ll:[P(x,yt+18).lat,P(x,yt+18).lng],mi:zi});
}
const net={partitions:parts,routeGeometry:{mains,branches,valves:vals}};
const a=D.auditSnapshot(net);
console.log(a.text);
console.log('counts:',JSON.stringify(a.counts));
console.log('verdict:',a.verdict.systematic,a.verdict.off,a.verdict.medianStartOver);
