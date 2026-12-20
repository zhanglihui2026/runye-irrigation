const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const pause = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const server = http.createServer((req, res) => {
    const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, bytes) => {
      if (err) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');
      if(file.endsWith(path.join('terrain','index.html'))) bytes=Buffer.from(bytes.toString('utf8').replace(/<script[^>]*src="[^"\n]*(?:runye-nav|cloud-sync|runye-member-ui|core\/bootstrap)\.js[^"\n]*"[^>]*><\/script>/g,'')); res.end(bytes);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ry-mtn-fixes-'));
  const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let ws;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let targets;
    for (let i = 0; i < 120; i++) {
      try {
        const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
        targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
        if (targets.some(t => t.type === 'page')) break;
      } catch {}
      await pause(250);
    }
    ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let seq = 0;
    const waiting = new Map();
    ws.onmessage = ev => { const m = JSON.parse(ev.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
    const send = (method, params = {}) => new Promise((r, j) => {
      const id = ++seq, timer = setTimeout(() => { waiting.delete(id); j(Error('CDP timeout ' + method)); }, 15000);
      waiting.set(id, m => { clearTimeout(timer); m.error ? j(Error(JSON.stringify(m.error))) : r(m.result); });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true });
      if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
      return r.result.value;
    };
    await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['*://beacon.cdn.qq.com/*', '*://cdn.jsdelivr.net/*', '*://*.tencentcloudapi.com/*'] });
    await send('Runtime.evaluate', { expression: '1+1' });
    try { await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/terrain/index.html' }); } catch(e) { console.log('navigate acknowledgement: '+e.message); }
    let ready = false;
    for (let i = 0; i < 90; i++) { if (await evaluate('!!(window.RyTerrainUI && window.RyMountainFlowDemand && window.RyMountainPipeSizing)')) { ready = true; break; } await pause(500); }
    assert(ready, 'terrain page ready');

    const seed=async()=>evaluate('('+function(){
      const state=RyTerrainUI.state, previous=RyTerrainData.loadMountainDraft('unbound'), draft=RyTerrainData.createMountainDraft();
      draft.revision=previous.revision+1;
      draft.site={boundary:{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]},features:[]};
      draft.zones=[{id:'a',name:'测试区',locked:false,status:'geometry-valid',polygon:JSON.parse(JSON.stringify(draft.site.boundary))}];
      const saved=RyTerrainData.saveMountainDraft('unbound',draft,previous.revision);if(!saved.ok)throw Error(saved.error);
      state.plots=[{id:'test-plot',name:'test',poly:[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}]}];
      RyTerrainUI.loadMountainPlan(null,null);RyTerrainUI.refresh();return true;
    }.toString()+')()');
    const click=async(x,y)=>{await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});};
    const button=async(id)=>{const r=await evaluate('(()=>{const r=document.getElementById('+JSON.stringify(id)+').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()');assert(Number.isFinite(r.x)&&Number.isFinite(r.y));await click(r.x,r.y);};
    const point=async(x,y)=>evaluate('(()=>{const p=new DOMPoint('+x+','+(100-y)+').matrixTransform(document.getElementById("tCanvas").getScreenCTM());return{x:p.x,y:p.y}})()');
    const state=()=>evaluate('(()=>{const b=document.getElementById("mtnDrawFinish"),r=b.getBoundingClientRect();return{bar:!document.getElementById("mtnDrawActions").hidden&&r.height>0,label:b.textContent,disabled:b.disabled,zones:RyTerrainUI.state.mountain.zones.length,hint:document.getElementById("mtnDrawHint").textContent}})()');
    async function line(){await button('mtnSplitMode');let s=await state();assert.equal(s.bar,true);assert.equal(s.disabled,true);let p=await point(50,50);await click(p.x,p.y);p=await point(50,0);await click(p.x,p.y);p=await point(50,100);await click(p.x,p.y);return p;}
    await seed();await line();assert.equal((await state()).label,'结束画线并预览');
    await button('mtnDrawFinish');assert.equal((await state()).label,'确认分区并结束');assert.equal((await state()).zones,1);
    const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,'tmp','split-finish-preview.png'),Buffer.from(shot.data,'base64'));
    await button('mtnDrawFinish');assert.equal((await state()).zones,2);assert.equal((await state()).bar,false);console.log('PASS real mouse: visible bar -> preview -> confirm -> exit');
    await seed();const p=await line();await click(p.x+2,p.y+1);let s=await state();assert.equal(s.label,'确认分区并结束');assert.equal(s.zones,1);console.log('PASS real mouse: screen-jitter double click previews without premature save');
    await button('mtnDrawEdit');s=await state();assert.equal(s.label,'结束画线并预览');await button('mtnDrawFinish');await button('mtnDrawFinish');assert.equal((await state()).zones,2);console.log('PASS real mouse: continue editing -> preview -> save');
    console.log('SPLIT DRAWING INTEGRATION PASS');

  } finally { if (ws) ws.close(); edge.kill(); server.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
