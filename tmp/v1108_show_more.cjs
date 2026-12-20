'use strict';
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const WS = globalThis.WebSocket;

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9335;
const URL = 'https://zhanglihui2026.github.io/runye-irrigation/index.html?full=1&rymock=L2#onlineMapSection';
const OUT_PNG = 'C:\\Users\\AHS\\runye-irrigation\\tmp\\v1109_final_more_expanded.png';
const OUT_TXT = 'C:\\Users\\AHS\\runye-irrigation\\tmp\\v1109_final_more_expanded.txt';
const UD = 'C:\\tmp\\cdp_v1108_show_' + Date.now();

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function cdpClient(url) {
  const pending = new Map();
  let id = 0;
  return new Promise((resolve, reject) => {
    const ws = new WS(url);
    ws.addEventListener('error', (e) => reject(e.error || new Error('ws error')));
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data.toString());
      if (msg.id !== undefined && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
    });
    ws.addEventListener('open', () => {
      const send = (method, params = {}) => {
        const myId = ++id;
        const promise = new Promise((res, rej) => pending.set(myId, { resolve: res, reject: rej }));
        ws.send(JSON.stringify({ id: myId, method, params }));
        return promise;
      };
      resolve({ ws, send, close: () => ws.close() });
    });
  });
}
async function evaluate(client, expression) {
  const r = await client.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: false, userGesture: true
  });
  if (r.exceptionDetails) return { ok: false, error: r.exceptionDetails.text };
  return r.result && r.result.value;
}

(async () => {
  const watchdog = setTimeout(() => {
    fs.writeFileSync(OUT_TXT, 'WATCHDOG_TIMEOUT\n', 'utf8');
    process.exit(2);
  }, 90000);
  let child = null, client = null;
  try {
    fs.mkdirSync('C:\\tmp', { recursive: true });
    child = spawn(EDGE, [
      '--headless=new', '--disable-gpu', '--no-sandbox',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=' + UD
    ], { stdio: 'ignore' });

    let version = null;
    for (let i = 0; i < 60; i++) {
      try { version = await httpGet('http://127.0.0.1:' + PORT + '/json/version'); break; }
      catch (e) { await sleep(200); }
    }
    if (!version) throw new Error('Edge CDP did not start');
    const targets = JSON.parse(await httpGet('http://127.0.0.1:' + PORT + '/json'));
    const page = targets.find((t) => t.type === 'page') || targets[0];
    if (!page) throw new Error('No page target');
    client = await cdpClient(page.webSocketDebuggerUrl);
    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await client.send('Network.enable');
    await client.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
    });
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });
    await client.send('Page.navigate', { url: URL });

    let ready = false;
    for (let i = 0; i < 120; i++) {
      const r = await evaluate(client,
        "document.readyState === 'complete' && !!document.querySelector('.fn-nav .fn-more-btn') && !!document.querySelector('.fn-nav .fn-more-panel') && !!window.RyCore && window.RyCore.ready === true && document.querySelectorAll('[data-ry-plugin-nav]').length > 0");
      if (r === true) { ready = true; break; }
      await sleep(250);
    }
    if (!ready) throw new Error('Page nav not ready');

    const opened = await evaluate(client, `(function(){
      var btn = document.querySelector('.fn-nav .fn-more-btn');
      var panel = document.querySelector('.fn-nav .fn-more-panel');
      if (panel.hidden) btn.click();
      var norm = function(a){ return a.textContent.trim().replace(/\\s*·\\s*(?:锁|同步中)\\s*$/, '').trim(); };
      var core = window.RyCore || {};
      var reg = core.registry || {};
      var statuses = {};
      Object.keys(reg).forEach(function(id){ statuses[id] = reg[id] && reg[id].status; });
      return {
        hidden: panel.hidden,
        tooltip: btn.title,
        items: Array.prototype.map.call(panel.querySelectorAll('.fn-link'), norm),
        title: document.title,
        url: location.href,
        control: core.loader && core.loader.controlStatus ? core.loader.controlStatus() : null,
        registry: statuses,
        pluginNavIds: Array.prototype.map.call(document.querySelectorAll('[data-ry-plugin-nav]'), function(e){ return e.getAttribute('data-ry-plugin-nav'); })
      };
    })()`);

    await sleep(400);
    const shot = await client.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: 1440, height: 300, scale: 1 }
    });
    fs.writeFileSync(OUT_PNG, Buffer.from(shot.data, 'base64'));
    fs.writeFileSync(OUT_TXT, JSON.stringify(opened, null, 2), 'utf8');
    console.log(JSON.stringify(opened, null, 2));
  } catch (e) {
    fs.writeFileSync(OUT_TXT, 'ERROR: ' + String(e && e.stack || e), 'utf8');
    console.error(String(e && e.stack || e));
    process.exitCode = 1;
  } finally {
    clearTimeout(watchdog);
    if (client) { try { client.close(); } catch (e) {} }
    if (child) { try { child.kill('SIGKILL'); } catch (e) {} }
  }
})();
