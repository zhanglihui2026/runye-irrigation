const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const {spawn}=require('node:child_process'),{createHash}=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  let unavailable=false,ws,edge;
  const hash=createHash('sha1').update(fs.readFileSync(path.join(root,'runye-geo.js'))).digest('hex').slice(0,8);
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://local');
    if(url.pathname==='/cache-audit.html'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Cache audit</title>');}
    if(unavailable && url.pathname==='/runye-geo.js'){res.writeHead(503);return res.end('offline simulation');}
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
    if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
    fs.readFile(file,(err,b)=>{if(err){res.writeHead(404);return res.end();}res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(b);});
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    const profile=fs.mkdtempSync(path.join(os.tmpdir(),'ry-cache-audit-'));
    edge=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+profile,origin+'/cache-audit.html'],{windowsHide:true,stdio:'ignore'});
    let target;
    for(let i=0;i<80;i++){
      try{const port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];const list=await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(2000)})).json();target=list.find(t=>t.type==='page'&&t.url.startsWith(origin));if(target)break;}catch{}
      await pause(250);
    }
    assert(target,'page target available');
    ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{const timer=setTimeout(()=>j(Error('websocket timeout')),10000);ws.onopen=()=>{clearTimeout(timer);r();};ws.onerror=j;});
    let seq=0;const pending=new Map();
    ws.onmessage=e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}};
    const send=(method,params={})=>new Promise((r,j)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);j(Error('CDP timeout '+method));},45000);pending.set(id,m=>{clearTimeout(timer);m.error?j(Error(JSON.stringify(m.error))):r(m.result);});ws.send(JSON.stringify({id,method,params}));});
    const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
    let title='';for(let i=0;i<60;i++){title=await evaluate('document.title');if(title==='Cache audit')break;await pause(250);}
    assert.equal(title,'Cache audit');
    const activated=await evaluate(`(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise((resolve,reject)=>{navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true});setTimeout(()=>reject(Error('controller timeout')),30000);});return !!navigator.serviceWorker.controller;})()`);
    assert(activated);console.log('PASS: actual Service Worker installed and controlling an isolated page');
    unavailable=true;
    const read=await evaluate(`fetch('/runye-geo.js?v=${hash}').then(async r=>({status:r.status,body:await r.text()}))`);
    assert.equal(read.status,200);assert.equal(createHash('sha1').update(read.body).digest('hex').slice(0,8),hash);
    console.log('PASS: unavailable server recovers the matching content hash from precached CORE');
    const mismatch=await evaluate(`fetch('/runye-geo.js?v=00000000').then(r=>r.status)`);
    assert.equal(mismatch,503);console.log('PASS: a mismatched hash never receives different cached bytes');
    await send('Browser.close').catch(()=>{});
  }finally{if(ws)ws.close();if(edge)edge.kill();server.closeAllConnections();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
