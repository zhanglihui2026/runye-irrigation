'use strict';
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const WS = globalThis.WebSocket;

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9333;
const BASE = 'http://127.0.0.1:8765/index.html#onlineMapSection';
const OUT = 'C:\\Users\\AHS\\runye-irrigation\\tmp\\v1107_browser_verify_result.txt';
const UD = 'C:\\tmp\\cdp_v1107_' + Date.now();

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    }).on('error', reject);
  });
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function cdpClient(url) {
  const pending = new Map();
  const events = [];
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
      } else if (msg.method) events.push(msg);
    });
    ws.addEventListener('open', () => {
      const send = (method, params = {}) => {
        const myId = ++id;
        const promise = new Promise((res, rej) => pending.set(myId, { resolve: res, reject: rej }));
        ws.send(JSON.stringify({ id: myId, method, params }));
        return promise;
      };
      resolve({ ws, events, send, close: () => ws.close() });
    });
  });
}

async function evaluate(client, expression) {
  const resp = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: false,
    userGesture: true
  });
  if (resp.exceptionDetails) {
    return { ok: false, error: resp.exceptionDetails.text + ' :: ' +
      (resp.exceptionDetails.exception && resp.exceptionDetails.exception.description || '') };
  }
  return resp.result && resp.result.value;
}

const signatureGateExpr = `(function(){
  try {
    var dd = {
      world: 'meter',
      frontPipe: [[{x:0,y:0},{x:1,y:0}]],
      mainPipes: [[{x:0,y:0},{x:100,y:0}]],
      branchPipes: [[{x:100,y:0},{x:100,y:20}]],
      valves: [],
      poly: [[{x:0,y:0},{x:100,y:0},{x:100,y:20},{x:0,y:20}]],
      combinedN: 1
    };
    window.tlDiagramData = dd;
    var geo = JSON.stringify([dd.frontPipe, dd.mainPipes, dd.branchPipes, dd.valves, dd.poly]);
    var sig = window.tlHydraulicInputSignature();
    var net = {
      plotId: 'P1', needsReplan: false,
      diagramGeometrySig: geo,
      hydraulicSignature: sig,
      publishedNodes: { version: 2, geometrySig: geo, items: [] },
      routeGeometry: { version: 2, geometrySig: geo, mains: dd.mainPipes, branches: dd.branchPipes, valves: [], nodes: [] }
    };
    var snapshot = net;
    var ctx = {
      currentPlotId: function(){ return 'P1'; },
      getNetworkSnapshot: function(){ return snapshot; },
      toLL: function(p){ return { lat: p.lat, lng: p.lng }; },
      getWaterSource: function(){ return [30, 120]; },
      getTrunkLines: function(){ return []; },
      isMapActive: function(){ return false; },
      tip: function(m){ window.__lastTip = m; }
    };
    window.RyMapFlowDemo.init(ctx);
    var before = window.RyMapFlowDemo.whyNot();
    var el = document.getElementById('tl_emitterFlow');
    var oldVal = el ? el.value : null;
    if (el) el.value = String((Number(el.value) || 2) + 1);
    var after = window.RyMapFlowDemo.whyNot();
    if (el && oldVal !== null) el.value = oldVal;
    snapshot = Object.assign({}, net, { hydraulicSignature: null });
    var legacy = window.RyMapFlowDemo.whyNot();
    snapshot = net;
    return {
      ok: true,
      inputFound: !!el,
      sigLen: String(sig).length,
      beforeGate: before.gate,
      beforeHint: before.hint,
      afterGate: after.gate,
      afterHint: after.hint,
      legacyGate: legacy.gate,
      legacyHint: legacy.hint
    };
  } catch (e) {
    return { ok: false, error: String(e && e.stack || e) };
  }
})()`;

const materialExpr = `(function(){
  try {
    window.readCurrentPlanningZoneAreas = function(){ return [1000]; };
    window.tlIsPipeHidden = function(){ return false; };
    window.tlFrontVisibleRatio = function(){ return 1; };
    var src = document.getElementById('planSrcDist');
    var oldSrc = src ? src.value : null;
    if (src) src.value = '120';
    var dd = {
      world: 'meter',
      frontPipe: [[{x:0,y:0},{x:0,y:0}]],
      mainPipes: [[{x:0,y:0},{x:100,y:0}]],
      branchPipes: [[{x:100,y:0},{x:100,y:20}]],
      valves: [],
      poly: [[{x:0,y:0},{x:100,y:0},{x:100,y:20},{x:0,y:20}]],
      zones: null, partitions: null, partitionPlan: null,
      combinedN: 1, segTrunk: null
    };
    window.tlDiagramData = dd;
    window.tlManualGroups = [];
    var rr = window.computeThreeLevel ? window.computeThreeLevel({ allowUnmatchedGeometry: true }) : null;
    if (window.render) window.render();
    var f = document.querySelector('#detailsSection tr[data-key="frontPipe"]');
    var j = document.querySelector('#detailsSection tr[data-key="tapeJoint"]');
    var out = {
      ok: true,
      srcValue: src ? src.value : null,
      frontLenUsed: rr ? rr.frontLenUsed : null,
      frontQty: f ? Number(f.getAttribute('data-qty')) : null,
      jointQty: j ? Number(j.getAttribute('data-qty')) : null,
      rowKeys: Array.prototype.map.call(
        document.querySelectorAll('#detailsSection tbody tr[data-key]'),
        function (tr) { return tr.getAttribute('data-key') + '=' + tr.getAttribute('data-qty'); }
      ).slice(0, 20),
      renderExists: typeof window.render === 'function',
      computeExists: typeof window.computeThreeLevel === 'function'
    };
    if (src && oldSrc !== null) src.value = oldSrc;
    return out;
  } catch (e) {
    return { ok: false, error: String(e && e.stack || e) };
  }
})()`;

(async () => {
  const watchdog = setTimeout(() => {
    fs.writeFileSync(OUT, 'WATCHDOG_TIMEOUT\n', 'utf8');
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
    await client.send('Page.navigate', { url: BASE });

    let ready = false;
    for (let i = 0; i < 100; i++) {
      const r = await evaluate(client,
        "document.readyState === 'complete' && typeof window.RyMapFlowDemo !== 'undefined' && typeof window.tlHydraulicInputSignature === 'function'");
      if (r === true) { ready = true; break; }
      await sleep(200);
    }

    const readyProbe = await evaluate(client, `(function(){
      return {
        readyState: document.readyState,
        url: location.href,
        title: document.title,
        hasDemo: typeof window.RyMapFlowDemo !== 'undefined',
        hasSig: typeof window.tlHydraulicInputSignature === 'function',
        hasRender: typeof window.render === 'function',
        hasCompute: typeof window.computeThreeLevel === 'function',
        bodyLen: document.body ? document.body.innerHTML.length : 0
      };
    })()`);
    const sig = await evaluate(client, signatureGateExpr);
    const mat = await evaluate(client, materialExpr);
    const exceptions = client.events.filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => {
        const d = e.params && e.params.exceptionDetails || {};
        return (d.text || '') + ' :: ' + ((d.exception && d.exception.description) || '');
      });

    const checks = [];
    const push = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });
    push('页面加载与模块就绪', ready, { ready });
    push('水力签名测试执行成功', sig && sig.ok, sig);
    push('参数变化后动画被拦截', sig && sig.ok && sig.afterGate === 'collect' && /灌溉参数已变化/.test(sig.afterHint || ''),
      { gate: sig && sig.afterGate, hint: sig && sig.afterHint });
    push('旧快照缺签名被拦截', sig && sig.ok && sig.legacyGate === 'collect' && /缺少水力参数版本/.test(sig.legacyHint || ''),
      { gate: sig && sig.legacyGate, hint: sig && sig.legacyHint });
    push('材料测试执行成功', mat && mat.ok, mat);
    push('水源距离>0 总管材料非零且同源', mat && mat.ok && mat.frontQty > 0 &&
      Math.abs(mat.frontQty - Math.round((mat.frontLenUsed || 0) * 1.1 * 10) / 10) < 0.2,
      { frontLenUsed: mat && mat.frontLenUsed, frontQty: mat && mat.frontQty });
    push('滴灌带接头按实测长度折算', mat && mat.ok && mat.jointQty > 0,
      { jointQty: mat && mat.jointQty });

    const lines = [];
    lines.push('URL: ' + BASE);
    lines.push('READY: ' + ready);
    lines.push('READY_PROBE: ' + JSON.stringify(readyProbe));
    lines.push('SIGNATURE: ' + JSON.stringify(sig));
    lines.push('MATERIAL: ' + JSON.stringify(mat));
    lines.push('PAGE_EXCEPTIONS: ' + JSON.stringify(exceptions));
    lines.push('');
    checks.forEach((c) => lines.push((c.pass ? 'PASS' : 'FAIL') + ' | ' + c.name + ' | ' + JSON.stringify(c.detail)));
    const failed = checks.filter((c) => !c.pass).length;
    lines.push('');
    lines.push('SUMMARY: pass=' + (checks.length - failed) + ' fail=' + failed);
    fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
    console.log(lines.filter((l) => l.startsWith('PASS') || l.startsWith('FAIL') || l.startsWith('SUMMARY')).join('\n'));
  } catch (e) {
    fs.writeFileSync(OUT, 'ERROR: ' + String(e && e.stack || e), 'utf8');
    console.error(String(e && e.stack || e));
    process.exitCode = 1;
  } finally {
    clearTimeout(watchdog);
    if (client) { try { client.close(); } catch (e) {} }
    if (child) { try { child.kill('SIGKILL'); } catch (e) {} }
  }
})();
