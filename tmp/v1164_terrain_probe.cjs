'use strict';
/* v1164 真机探针：分步向导 + 逐区参数 + 自由多边形按钮（Edge headless + CDP，零依赖） */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const WS = globalThis.WebSocket;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9237;
const OUT = 'C:\\Users\\AHS\\runye-irrigation\\tmp\\_v1164_terrain_probe_out.json';
const URL = 'http://127.0.0.1:8768/terrain/index.html';

function httpGet(u) {
  return new Promise((res, rej) => {
    http.get(u, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => res(d)); }).on('error', rej);
  });
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function cdp(wsUrl) {
  const pending = new Map(), events = []; let id = 0;
  return new Promise((resolve, reject) => {
    const ws = new WS(wsUrl);
    ws.addEventListener('error', (e) => reject(e.error || new Error('ws error')));
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data.toString());
      if (msg.id !== undefined && pending.has(msg.id)) {
        const p = pending.get(msg.id); pending.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      } else if (msg.method) events.push(msg);
    });
    ws.addEventListener('open', () => {
      const send = (method, params = {}) => {
        const my = ++id;
        const pr = new Promise((res, rej) => pending.set(my, { resolve: res, reject: rej }));
        ws.send(JSON.stringify({ id: my, method, params }));
        return pr;
      };
      resolve({ ws, events, send, close: () => ws.close() });
    });
  });
}
(async () => {
  const watchdog = setTimeout(() => { console.error('TIMEOUT'); process.exit(2); }, 60000);
  const userDir = 'C:\\tmp\\v1164_cdp_' + Date.now();
  const child = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + userDir], { stdio: 'ignore' });
  let client;
  try {
    for (let i = 0; i < 60; i++) {
      try { await httpGet('http://127.0.0.1:' + PORT + '/json/version'); break; } catch (e) { await sleep(200); }
    }
    const list = JSON.parse(await httpGet('http://127.0.0.1:' + PORT + '/json'));
    const target = list.find((t) => t.type === 'page');
    client = await cdp(target.webSocketDebuggerUrl);
    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await client.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.RY_MEMBERSHIP_PAUSED = true;' });
    await client.send('Page.navigate', { url: URL });
    for (let i = 0; i < 80; i++) {
      const r = (await client.send('Runtime.evaluate', { expression: '!!(window.RyTerrainUI && window.RyTerrainUI.state)', returnByValue: true })).result.value;
      if (r) break;
      await sleep(250);
    }
    const ev = async (expression) => {
      const r = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + JSON.stringify(r.exceptionDetails.exception));
      return r.result.value;
    };
    /* 注入一份最小山地草稿：1 个园区 + 2 个分区，验证逐区参数表 */
    await ev(`(function(){
      var S=window.RyTerrainUI.state;
      S.plots=[{id:'p1',name:'在线地图地块',source:'在线地图',poly:[{x:0,y:0},{x:0,y:100},{x:100,y:100},{x:100,y:0}]}];
      S.mountain={schema:'runye-mountain-plan',version:'0.1',projectId:'p1',plotId:'p1',revision:0,status:'geometry-valid',
        frame:{id:'f',units:'m',sourceCrs:'EPSG:4525',localToSource:[1,0,0,1,0,0],engineeringEligible:true},
        basemap:{kind:'none',sourceId:null,crs:null,calibration:{status:'calibrated',rmsMeters:0,maxMeters:0}},
        site:{boundary:{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]},features:[]},
        drawing:{annotations:[],visibleLayers:[]},
        zones:[{id:'z1',name:'分区1',polygon:{outer:[[0,0],[50,0],[50,100],[0,100]],holes:[]},status:'geometry-valid'},
               {id:'z2',name:'分区2',polygon:{outer:[[50,0],[100,0],[100,100],[50,100]],holes:[]},status:'geometry-valid'}],
        devices:[],network:{nodes:[],segments:[],zoneInlets:[]},
        operation:{groups:[],agronomy:{tapeSpacingM:1,emitterSpacingM:1,emitterFlowLh:1000},zoneParams:{}},
        selectedZoneId:'z1'};
      window.RyTerrainUI.refresh(); return true;
    })()`);
    await sleep(300);
    const initial = await ev(`(function(){
      var nav=document.getElementById('mtnStepNav');
      var cards=Array.prototype.slice.call(document.querySelectorAll('aside.t-side [data-mtn-step]'));
      return {navButtons:nav?nav.querySelectorAll('button').length:0,
        visibleSteps:cards.filter(function(c){return !c.hidden;}).map(function(c){return c.getAttribute('data-mtn-step');}),
        step1On:!!nav.querySelector('button[data-mtn-goto="1"].on')};
    })()`);
    await ev(`document.querySelector('#mtnStepNav button[data-mtn-goto="2"]').click()`);
    await sleep(200);
    const step2 = await ev(`(function(){
      var rows=document.querySelectorAll('#mtnZoneParamList [data-zp-zone]');
      var cards=Array.prototype.slice.call(document.querySelectorAll('aside.t-side [data-mtn-step]'));
      return {rows:rows.length,labels:Array.prototype.map.call(rows,function(r){return r.querySelector('b').textContent;}),
        modes:Array.prototype.map.call(rows,function(r){return r.querySelector('[data-zp-mode]').value;}),
        visibleSteps:cards.filter(function(c){return !c.hidden;}).map(function(c){return c.getAttribute('data-mtn-step');}),
        summary:document.getElementById('mtnZoneParamSummary').textContent};
    })()`);
    /* 把 z2 切成喷灌：unia 验证 mode 联动与逐区流量 */
    await ev(`(function(){
      var row=document.querySelector('[data-zp-zone="z2"]');
      var sel=row.querySelector('[data-zp-mode]');sel.value='sprinkler';sel.dispatchEvent(new Event('change',{bubbles:true}));
      row.querySelector('[data-zp-spacing]').value='10';
      row.querySelector('[data-zp-headflow]').value='2';
      document.getElementById('mtnZoneParamApply').click();return true;
    })()`);
    await sleep(300);
    const applied = await ev(`(function(){
      var S=window.RyTerrainUI.state,op=S.mountain.operation||{};
      return {zoneParams:op.zoneParams,summary:document.getElementById('mtnZoneParamSummary').textContent,
        status:(document.getElementById('mtnStatus')||{}).textContent||''};
    })()`);
    await ev(`document.querySelector('#mtnStepNav button[data-mtn-goto="3"]').click()`);
    await sleep(200);
    const step3 = await ev(`(function(){
      var cards=Array.prototype.slice.call(document.querySelectorAll('aside.t-side [data-mtn-step]'));
      return {visibleSteps:cards.filter(function(c){return !c.hidden;}).map(function(c){return c.getAttribute('data-mtn-step');}),
        summary:document.getElementById('mtnStep3Summary').textContent,
        polygonBtn:!!document.getElementById('mtnPolygonMode')};
    })()`);
    const errors = client.events.filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => String(e.params && e.params.exceptionDetails && e.params.exceptionDetails.text));
    /* 截图：第 2 步 / 第 3 步左栏（两帧 + 丢弃一张，防旧合成帧） */
    const snap = async (file) => {
      await ev(`document.body.getBoundingClientRect(); new Promise(function(r){requestAnimationFrame(function(){requestAnimationFrame(function(){r(1);});});})`);
      await client.send('Page.captureScreenshot', { format: 'png' });
      await sleep(500);
      const shot = await client.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 340, height: 900, scale: 1 } });
      fs.writeFileSync('C:\\Users\\AHS\\runye-irrigation\\tmp\\' + file, Buffer.from(shot.data, 'base64'));
    };
    await ev(`document.querySelector('#mtnStepNav button[data-mtn-goto="2"]').click()`);
    await sleep(200);
    await snap('_v1164_terrain_step2.png');
    await ev(`document.querySelector('#mtnStepNav button[data-mtn-goto="3"]').click()`);
    await sleep(200);
    await snap('_v1164_terrain_step3.png');
    const out = { initial, step2, applied, step3, errors,
      screenshots: ['tmp/_v1164_terrain_step2.png', 'tmp/_v1164_terrain_step3.png'] };
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2), 'utf8');
    console.log(JSON.stringify(out, null, 2));
  } finally {
    if (client) client.close();
    try { child.kill('SIGKILL'); } catch (e) { }
    clearTimeout(watchdog);
  }
})().catch((e) => { console.error(e); process.exit(1); });
