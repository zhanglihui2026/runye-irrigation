const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const R = require('../terrain/mountain-network-draft.js');
let draft = {projectId:'outlet-ui-preview',revision:0,boundPlotId:null,
  site:{id:'site',boundary:{outer:[[-20,-10],[80,-10],[80,50],[-20,50]],holes:[]},features:[]},
  zones:[],devices:[],network:{nodes:[],segments:[],zoneInlets:[]},operation:{flowMode:'zones',groups:[]},drawing:{annotations:[],visibleLayers:[]}};
for (const [kind,id,points] of [['trunk','t',[[-10,0],[0,0]]],['main','m',[[0,0],[60,0]]],['branch','b1',[[20,0],[20,30]]],['branch','b2',[[40,0],[40,30]]]]) {
  const r=R.addRoute(draft.network,kind,points,{id,snapToleranceM:.01});if(!r.ok)throw Error(r.error);draft.network=r.network;
}
draft=R.markSource(draft,draft.network.segments.find(s=>s.id==='t').fromNodeId).draft;
for(const [id,flow] of [['b1',12],['b2',18]]){const seg=draft.network.segments.find(s=>s.id===id);draft=R.setOutletDemand(draft,id,seg.toNodeId,{flowM3h:flow,requiredInletPressureM:0,groupId:'',pressureAssumedForEstimate:true}).draft;}
draft.operation.flowMode='zones';
const root=path.resolve(__dirname,'..');
const injection='<script>setTimeout(function(){const s=RyTerrainUI.state;s.plots=[{id:"preview-plot",name:"测试地块",poly:[{x:-20,y:-10},{x:80,y:-10},{x:80,y:50},{x:-20,y:50}]}];s.mountain='+JSON.stringify(draft)+';RyTerrainUI.refresh();document.querySelectorAll("[data-mtn-goto]")[2].click();},100);</script>';
const isolated='<script>(function(){const m={};Storage.prototype.getItem=function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null};Storage.prototype.setItem=function(k,v){m[k]=String(v)};Storage.prototype.removeItem=function(k){delete m[k]};Storage.prototype.clear=function(){Object.keys(m).forEach(k=>delete m[k])};window.__outletPreviewIsolated=true;})();</script>';
fs.writeFileSync(path.join(__dirname,'outlet-table-preview.html'),fs.readFileSync(path.join(root,'terrain/index.html'),'utf8').replace('<head>','<head><base href="file:///'+root.replace(/\\/g,'/')+'/terrain/">'+isolated).replace('</body>',injection+'</body>'));
const server=http.createServer((req,res)=>{
  const file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(404).end();return;}
    if(file.endsWith(path.join('terrain','index.html')))data=Buffer.from(data.toString('utf8').replace('</body>',injection+'</body>'));
    res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html;charset=utf-8':'application/octet-stream');res.end(data);
  });
});
server.listen(0,'127.0.0.1',()=>{const url='http://127.0.0.1:'+server.address().port+'/terrain/index.html';fs.writeFileSync(path.join(__dirname,'outlet-table-preview-url.txt'),url);console.log(url);});
