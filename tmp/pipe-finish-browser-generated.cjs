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
      
      if (file.endsWith(path.join('terrain','index.html'))) bytes = Buffer.from(bytes.toString('utf8').replace(/<script[^>]*src="[^"\n]*(?:runye-nav|cloud-sync|runye-member-ui|core\/bootstrap)\.js[^"\n]*"[^>]*><\/script>/g, ''));
      res.end(bytes);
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
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['*://beacon.cdn.qq.com/*', '*://cdn.jsdelivr.net/*', '*://*.tencentcloudapi.com/*'] });
    await send('Runtime.evaluate', { expression: '1+1' });
    try { await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/terrain/index.html' }); } catch(e) { console.log('navigate acknowledgement: '+e.message); }
    let ready = false;
    for (let i = 0; i < 90; i++) { if (await evaluate('!!(window.RyTerrainUI && window.RyMountainFlowDemand && window.RyMountainPipeSizing)')) { ready = true; break; } await pause(500); }
    assert(ready, 'terrain page ready');

    await evaluate(
      '(' + function () {
        const s = RyTerrainUI.state;
        s.plots = [{id:'finish-plot',name:'finish test',poly:[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}]}];
        s.mountain.site={id:'site',boundary:{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]},features:[]};
        s.mountain.network={nodes:[],segments:[],zoneInlets:[]};
        s.mountain.zones=[]; RyTerrainUI.refresh(); return true;
      }.toString() + ')()');
    const click = async (x,y) => {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
    };
    const center = async id => evaluate('(() => {const r=document.getElementById('+JSON.stringify(id)+').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    for (const [kind,id] of [['trunk','mtnTrunkMode'],['main','mtnMainMode'],['branch','mtnBranchMode']]) {
      const b=await center(id); await click(b.x,b.y);
      const before=await evaluate('(() => {const b=document.getElementById("mtnDrawFinish");const r=b.getBoundingClientRect();return {visible:!document.getElementById("mtnDrawActions").hidden && r.height>0,disabled:b.disabled}})()');
      assert.equal(before.visible,true);assert.equal(before.disabled,true);
      const points=await evaluate('(() => {const s=document.querySelector("#tCanvas"); const m=s.getScreenCTM();return [[20,30],[70,30]].map(([x,y])=>{const p=new DOMPoint(x,100-y).matrixTransform(m);return {x:p.x,y:p.y}})})()');
      await click(points[0].x,points[0].y);await click(points[1].x,points[1].y);
      assert.equal(await evaluate('document.getElementById("mtnDrawFinish").disabled'),false);
      const f=await center('mtnDrawFinish');await click(f.x,f.y);
      assert.equal(await evaluate('RyTerrainUI.state.mountain.network.segments.some(s=>s.kind==='+JSON.stringify(kind)+')'),true);
      console.log('PASS '+kind+' visible finish button and real mouse save');
    }
    console.log('PIPE FINISH BROWSER PASS');

  } finally { if (ws) ws.close(); edge.kill(); server.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
