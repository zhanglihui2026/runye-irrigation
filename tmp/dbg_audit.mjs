import fs from 'fs';
const demo=fs.readFileSync('mod/map-flow-demo.js','utf8');
global.window={};global.document={};global.console={log:(...a)=>process.stdout.write(a.join(' ')+'\n'),warn:()=>{}};
new Function(demo)();
const D=global.window.RyMapFlowDemo;
const LAT0=38.725,LNG0=107.24671,K=111320*Math.cos(LAT0*Math.PI/180);
const P=(x,y)=>({lat:LAT0+y/110540,lng:LNG0+x/K});
// 4 行 × 3 列；分区框按 60m 行高；支管故意整体上移 16m（模拟现场）
function build(shiftY){
  const mains=[],branches=[],vals=[],polys=[];
  const COLS=[0,60,100];
  for(let r=0;r<4;r++)for(let c=0;c<3;c++){
    const zi=r*3+c,x=COLS[c],yt=r*60,yb=yt+60;
    mains.push([P(x,yt+shiftY),P(x,yb+shiftY)]);
    branches.push([P(x,yt+shiftY),P(x,yb+shiftY)]);
    vals.push({ll:P(x,yt+30+shiftY),anchorLL:P(x,yt+30+shiftY),mi:zi});
    const hw=18;
    polys.push({zi:zi,ll:[P(x-hw,yt),P(x+hw,yt),P(x+hw,yb),P(x-hw,yb)]});
  }
  return {mainsLL:mains,branchLL:branches,zonePolygons:polys,valves:vals,total:12};
}
for(const s of [0,-16,16]){
  const d=build(s);
  const a=D.auditZones(undefined,d);
  console.log('--- 管路整体偏移 shiftY='+s+'m');
  console.log(a.rows[3]&&!a.rows[3].skip?('第4区 '+a.text.split('\n')[3]):a.text.split('\n')[3]);
  console.log('verdict:',JSON.stringify({systematic:a.verdict.systematic,off:a.verdict.off,med:a.verdict.medianStartOver.toFixed(1)}));
}
