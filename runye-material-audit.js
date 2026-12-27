(function(root){
 'use strict';
 function pipeKey(k){return /^(frontPipe|mainPipe|branchPipe)(?:-od-[\d.]+)?$/.test(k);}
 function length(a){var s=0;for(var i=1;i<(a||[]).length;i++)s+=Math.hypot(a[i].x-a[i-1].x,a[i].y-a[i-1].y);return s;}
 function buckets(d,r,A,hidden,ratio,manual){
  var out={front:[],main:[],branch:[]},c=A&&A.calibersMap?A.calibersMap():{},defaults={front:r.frontPipe.od,main:r.mainPipe.od,branch:r.branchPipe.od};
  function add(k,od,len){if(!(len>0))return;od=Number(od)||defaults[k];var b=out[k].find(function(q){return q.od===od;});if(!b){b={od:od,len:0};out[k].push(b);}b.len+=len;}
  /* [v605] 每个 branch-* 是每区的一条示意管线，但代表该区全部并联支管。
     单根长度 = 满跨 ÷（每侧根数 × 敷设边数），物理根数 = 每侧根数 × 敷设边数，
     所以每区总材料量 = 满跨；手动改长仅把图面增量叠加一次。
     这是材料表「支管 Øxx」那一行 qty 的唯一来源（pipeMaterialRows ← buckets），必须与
     tlFigParamLines().lens.branch、最不利路径水损同口径。 */
  function branchCalcLen(i,q){
    var info=(typeof root.tlBranchSpanInfo==='function')?root.tlBranchSpanInfo(i):null;
    if(!info||!(info.full>0))return 0;
    var now=length(q);
    return info.full+Math.max(0,now-info.base);
  }
  /* [v1393 用户拍板「材料清单与左下角完全一致」] 主管材料量 = 图面有效几何逐段累加
     （与 tlFigParamLines().lens.main / plotLen('main') 同源），不再优先 inversePath
     设计理论值；水力最不利路径口径不受影响。图面无有效几何时回退设计值（fail-safe）。 */
  function mainCalcLen(i,q){
    var drawn=length(q);
    if(drawn>0)return drawn;
    var zones=r&&r.inversePath&&r.inversePath.zones||[];
    for(var j=0;j<zones.length;j++){
      if(zones[j].zi===i&&Number(zones[j].main)>0)return Number(zones[j].main);
    }
    return drawn;
  }
  /* [v1351 段级拆行] 主管线 i 的图面路由段长表：key='main:<i>' 的段按 seg 去重取 max
     （同一物理段被多区路由共享，v1350 segLenOf 同口径）。返回 {seg号:len}；无路由数据 → {}。 */
  function mainSegLensOf(i){
    var zones=r&&r.wp&&Array.isArray(r.wp.zones)?r.wp.zones:[],m={};
    zones.forEach(function(z){(z&&Array.isArray(z.mainSegs)?z.mainSegs:[]).forEach(function(g){
      if(g&&g.key==='main:'+i&&Number(g.seg)>=0){var L=Number(g.len)||0;if(L>(m[g.seg]||0))m[g.seg]=L;}
    });});
    return m;
  }
  ['front','main','branch'].forEach(function(k){var arr=k==='front'?[d.frontPipe]:(d[k+'Pipes']||[]);arr.forEach(function(p,i){var id=k==='front'?'front':k+'-'+i;if(hidden(id))return;var q=A&&A.effPts?A.effPts(id,d):p;if(!q)return;
    /* 最不利路径模型中的主管长度含主管端到总管的接入短管；材料统计也用同一总长。 */
    var len=(k==='branch')?branchCalcLen(i,q):(k==='main'?mainCalcLen(i,q):0);
    if(!(len>0))len=length(q)*(k==='front'&&ratio!=null?ratio:1);
    /* [v1351 段级拆行] 主管有段级改径键（'main-<i>:<k>'，均衡引擎唯一写入方）时按段拆档：
       每段 od = 段级键 → 整管覆盖 → 设计档（与 pipe-path-loss v1345 段级取径同优先级），
       段长 = 路由段长（mainSegLensOf，max 去重）；未被段覆盖的余量按整管档补桶。
       红线：**总量守恒**——Σ段长+余量 = 原整管口径长 len，材料总用量与拆行前逐位一致，
       只改档位分布（「主管 Ø160×100m + Ø180×20m」效果，同 od 桶由 add 自动合并）。
       fail-safe：段长和超出整管口径长（多线串联路由口径异常）→ 整根按原整管档计，
       不拆行、不丢量。front/branch 无段级口径，走原逻辑零改动。 */
    if(k==='main'){
      var segMap=mainSegLensOf(i),segNos=Object.keys(segMap).map(Number).sort(function(a,b){return a-b;}),hasSegKey=false,kk;
      for(kk in c){if(Object.prototype.hasOwnProperty.call(c,kk)&&String(kk).indexOf(id+':')===0){hasSegKey=true;break;}}
      if(hasSegKey&&segNos.length){
        var used=0;segNos.forEach(function(sg){used+=segMap[sg];});
        if(used<=len+0.05){
          segNos.forEach(function(sg){add(k,c[id+':'+sg]||c[id]||defaults[k],segMap[sg]);});
          var rest=len-used;
          if(rest>0.05)add(k,c[id]||defaults[k],rest);
        } else add(k,c[id]||defaults[k],len);
      } else add(k,c[id]||defaults[k],len);
    } else add(k,c[id]||defaults[k],len);});});
  (manual||[]).forEach(function(p){if(p.kind==='main'||p.kind==='branch')add(p.kind,p.od||defaults[p.kind],length(p.pts));});
  return out;
 }
 function refs(expr){expr=expr.toUpperCase();var out=[];expr.replace(/SUM\(\s*([A-Z]+)(\d+)\s*:\s*([A-Z]+)(\d+)\s*\)/g,function(_,a,r,b,s){function col(x){var n=0;for(var i=0;i<x.length;i++)n=n*26+x.charCodeAt(i)-64;return n;}function name(n){var x='';while(n){var k=(n-1)%26;x=String.fromCharCode(65+k)+x;n=Math.floor((n-1)/26);}return x;}for(var c=Math.min(col(a),col(b));c<=Math.max(col(a),col(b))&&out.length<10000;c++)for(var i=Math.min(+r,+s);i<=Math.max(+r,+s)&&out.length<10000;i++)out.push(name(c)+i);return '';});(expr.match(/[A-Z]+\d+/g)||[]).forEach(function(k){if(out.indexOf(k)<0)out.push(k);});return out;}
 function nodeHidden(nd){
  if(!nd||!nd.pid)return false;if(root.tlIsPipeHidden&&root.tlIsPipeHidden(nd.pid))return true;
  var A=root.RyTlAutoEdits,d=root.tlDiagramData,p=A&&d&&A.effPts(nd.pid,d);if(!p||p.length<2)return true;
  if(nd.pid!=='front')return false;
  var cuts=root.RyTlPathMeasure&&root.RyTlPathMeasure.frontRatios();if(!cuts||cuts.length<2)return false;
  var ratio=length(p)>0?Math.max(0,Math.min(1,nd.atM/length(p))):0,seen=false;
  for(var i=0;i<cuts.length-1;i++)if(ratio>=cuts[i]-1e-8&&ratio<=cuts[i+1]+1e-8){seen=true;if(!root.tlIsPipeSegHidden('front-'+i))return false;}
  return seen;
 }
 function autoFittings(d,r,A){
  /* [v553] 最外一排分区主管末端 = 90°弯头（不再向下延伸），该处不装分区三通 ⇒ 分桶新增 zoneElbow */
  var out={zoneTee:[],zoneElbow:[],zoneValve:[],teeJoint:[],frontValve:[]},c=A&&A.calibersMap?A.calibersMap():{},lines={},front=A&&A.effPts?A.effPts('front',d):d.frontPipe;
  function od(pid,k){return Number(c[pid])||r[k+'Pipe'].od;}
  function add(key,spec){var b=out[key].find(q=>q.spec===spec);if(!b){b={spec:spec,qty:0};out[key].push(b);}b.qty++;}
  function nearest(p){var best={dist:Infinity,atM:0},sum=0;for(var j=1;j<(front||[]).length;j++){var a=front[j-1],b=front[j],dx=b.x-a.x,dy=b.y-a.y,L=Math.hypot(dx,dy),t=L?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(L*L))):0,v=Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);if(v<best.dist)best={dist:v,atM:sum+t*L};sum+=L;}return best;}
  (d.mainPipes||[]).forEach(function(raw,i){var id='main-'+i;if(root.tlIsPipeHidden(id))return;var l=A&&A.effPts?A.effPts(id,d):raw;if(!l||l.length<2)return;
    var mo=od(id,'main');
    var a=l[0],b=l[l.length-1],dx=Math.abs(a.x-b.x),dy=Math.abs(a.y-b.y),key=dy<=dx*0.25?'H'+Math.round((a.y+b.y)*2)/2:dx<=dy*0.25?'V'+Math.round((a.x+b.x)*2)/2:'S'+a.x.toFixed(1)+','+a.y.toFixed(1),na=nearest(a),nb=nearest(b),near=na.dist<nb.dist?na:nb;
    if(!lines[key]||near.dist<lines[key].near.dist)lines[key]={mo:mo,near:near};
  });
  (d.branchPipes||[]).forEach(function(raw,i){
    var id='branch-'+i;if(root.tlIsPipeHidden(id))return;var bp=A&&A.effPts?A.effPts(id,d):raw;if(!bp||bp.length<2)return;
    var v=(d.valves||[])[i],q=v&&Number.isFinite(v.ax)&&Number.isFinite(v.ay)?{x:v.ax,y:v.ay}:bp[Math.floor(bp.length/2)],best=Infinity,mi=-1;
    (d.mainPipes||[]).forEach(function(l,j){l=A&&A.effPts?A.effPts('main-'+j,d):l;for(var t=1;t<(l||[]).length;t++){var a=l[t-1],b=l[t],dx=b.x-a.x,dy=b.y-a.y,D=dx*dx+dy*dy,k=D?Math.max(0,Math.min(1,((q.x-a.x)*dx+(q.y-a.y)*dy)/D)):0,L=Math.hypot(q.x-a.x-k*dx,q.y-a.y-k*dy);if(L<best){best=L;mi=j;}}});
    if(mi<0||root.tlIsPipeHidden('main-'+mi))return;var mo=od('main-'+mi,'main'),bo=od(id,'branch');
    /* [v553] 末端弯头分区：主管末端 90°弯头（Ø 主管）+ 阀门，不再算分区三通 */
    if(v&&v.elbow){add('zoneElbow','Ø '+mo+' mm');}else{add('zoneTee','Ø '+mo+' × Ø '+bo+' mm');}
    /* [v1126] zoneValve 规格去掉「· 电动」后缀——行名已随组件样式（分区电动阀/球阀/…），后缀过时 */
    add('zoneValve','Ø '+bo+' mm');
  });
  Object.keys(lines).forEach(function(k){var l=lines[k];if(nodeHidden({pid:'front',atM:l.near.atM}))return;add('teeJoint','Ø '+od('front','front')+' × Ø '+l.mo+' mm');add('frontValve','Ø '+l.mo+' mm');});return out;
 }

 function nodeFittingBuckets(d,r,A){
  var out={},nodes=root.RyTlNodes&&typeof root.RyTlNodes.list==='function'?(root.RyTlNodes.list()||[]):[];
  var c=A&&A.calibersMap?A.calibersMap():{};
  function od(pid){if(c[pid])return c[pid];var ps=String(pid||'');if(ps==='front')return r.frontPipe&&r.frontPipe.od;if(ps.indexOf('main-')===0)return r.mainPipe&&r.mainPipe.od;if(ps.indexOf('branch-')===0)return r.branchPipe&&r.branchPipe.od;return null;}
  function add(k,label,spec,qty){var key=k+'|'+spec;if(!out[key])out[key]={type:'nodeFit-'+k,label:label,spec:spec,qty:0,unit:'套'};out[key].qty+=qty;}
  nodes.forEach(function(nd){
   if(!nd||!nd.pid||nodeHidden(nd))return;
   var host=od(nd.pid);if(host==null)return;
   var ps=String(nd.pid),role=ps==='front'?'front':(ps.indexOf('main-')===0?'main':(ps.indexOf('branch-')===0?'branch':''));
   var f=nd.fittings||{},nT=f.tee||0,nX=f.cross||0,nV=f.valve||0,n45=f.elbow45||0,n90=f.elbow90||0;
   var teeSpec=role==='branch'?('Ø '+((c['main-'+ps.slice(7)])||(r.mainPipe&&r.mainPipe.od))+' × Ø '+host+' mm'):('Ø '+((r.frontPipe&&r.frontPipe.od)||host)+' × Ø '+host+' mm');
   if(nT>0)add('tee','三通（节点）',teeSpec,nT);
   /* [v1163] 四通是材料表第二真源，必须与 inline-09 同步：同样吃 fittings.cross 显式计数。 */
   if(nX>0)add('cross','四通（节点）',teeSpec,nX);
   if(nV>0)add('valve','阀门（节点）','Ø '+host+' mm',nV);
   if(n45>0)add('elbow45','45°弯头（节点）','Ø '+host+' mm',n45);
   if(n90>0)add('elbow90','90°弯头（节点）','Ø '+host+' mm',n90);
   if(role==='main'&&Math.abs(Number(nd.atM)||0)<0.01&&Number(r.frontPipe&&r.frontPipe.od)!==Number(host)&&(nV+n45+n90)>0)add('reducer','变径（节点）','Ø '+(r.frontPipe&&r.frontPipe.od)+' → Ø '+host+' mm',1);
  });
  return Object.keys(out).map(function(k){return out[k];});
 }
 function nodeLinkBuckets(){
  if(!root.RyTlNodes||typeof root.RyTlNodes.linkStats!=='function')return [];
  var b={},order=[];
  (root.RyTlNodes.linkStats()||[]).forEach(function(st){
   if(!st||!(st.len>0))return;
   if(nodeHidden({pid:st.pidA||st.pid,atM:st.atA})||nodeHidden({pid:st.pidB||st.pid,atM:st.atB}))return;
   var key=st.od==null?'na':String(st.od);
   if(!b[key]){b[key]={od:st.od,len:0};order.push(key);}
   b[key].len+=st.len;
  });
  return order.map(function(key){var x=b[key];return {type:'nodeLink-'+key,label:'连接管（节点连线）',spec:x.od==null?'未定径（点连线可选 Ø）':('Ø '+x.od+' mm'),qty:Math.round(x.len*10)/10,unit:'m'};}); /* [v1393] 净长，与页面材料表一致 */
 }
 root.RyMaterialAudit={pipeKey:pipeKey,buckets:buckets,refs:refs,nodeHidden:nodeHidden,autoFittings:autoFittings,nodeFittingBuckets:nodeFittingBuckets,nodeLinkBuckets:nodeLinkBuckets};
})(typeof window==='undefined'?globalThis:window);
