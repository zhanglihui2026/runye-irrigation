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
    const result = await evaluate(`(() => {
      const polygon = {outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]};
      const plan = RyMountainPlanAssembly.mountainPlanFromDraft({projectId:'browser-check',revision:0,
        site:{id:'site',boundary:polygon,features:[]},zones:[{id:'a',name:'喷灌区',polygon,status:'geometry-valid',locked:false,valveId:null}],
        devices:[],network:{nodes:[],segments:[],zoneInlets:[]},operation:{groups:[],zoneParams:{a:{mode:'sprinkler',headCount:7,headFlowM3h:0.3,requiredInletPressureM:25}}},
        drawing:{annotations:[],visibleLayers:[]}},'browser-plot');
      const valid=RyMountainPlanContract.validate(plan); if(!valid.ok) throw Error(JSON.stringify(valid.errors));
      RyTerrainUI.loadMountainPlan(plan,'browser-plot');
      document.querySelector('[data-mtn-goto="2"]').click();
      return {count:document.querySelector('[data-zp-count]').value,pressure:document.querySelector('[data-zp-pressure]').value,
        flat:document.getElementById('mtnFlatMode').checked, summary:document.getElementById('mtnZoneParamSummary').textContent};
    })()`);
    assert.equal(result.count, '7'); assert.equal(result.pressure, '25'); assert.equal(result.flat, false);
    console.log(JSON.stringify({ status: 'PASS', result }));
  } finally { if (ws) ws.close(); edge.kill(); server.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
