'use strict';
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const WS = globalThis.WebSocket;

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9337;
const BASE = 'http://127.0.0.1:8765/index.html#onlineMapSection';
const OUT = 'C:\\Users\\AHS\\runye-irrigation\\tmp\\v1109_final_menu_verify_result.txt';
const UD = 'C:\\tmp\\cdp_v1109_final_' + Date.now();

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
  const r = await client.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: false, userGesture: true
  });
  if (r.exceptionDetails) return { ok: false, error: r.exceptionDetails.text };
  return r.result && r.result.value;
}

const probeExpr = `(function(){
  try {
    var reg = (window.RyCore && window.RyCore.registry) || {};
    var norm = function(a){ return a.textContent.trim().replace(/\\s*·\\s*(?:锁|同步中)\\s*$/, '').trim(); };
    var btn = document.querySelector('.fn-nav .fn-more-btn');
    var panel = document.querySelector('.fn-nav .fn-more-panel');
    if (panel.hidden) btn.click();
    return {
      ok: true,
      registryIds: Object.keys(reg),
      pluginNavIds: Array.prototype.map.call(document.querySelectorAll('[data-ry-plugin-nav]'), function(e){ return e.getAttribute('data-ry-plugin-nav'); }),
      coreNavIds: Array.prototype.map.call(document.querySelectorAll('[data-ry-nav-id]'), function(e){ return e.getAttribute('data-ry-nav-id'); }),
      moreItems: panel ? Array.prototype.map.call(panel.querySelectorAll('.fn-link'), norm) : null,
      moreTooltip: btn ? btn.title : null,
      topNavTexts: Array.prototype.map.call(document.querySelectorAll('.fn-nav .fn-link'), norm),
      hasSprinklerPanel: !!document.querySelector('[data-ry-plugin="sprinkler"]')
    };
  } catch (e) { return { ok: false, error: String(e && e.stack || e) }; }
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
    for (let i = 0; i < 120; i++) {
      const r = await evaluate(client,
        "document.readyState === 'complete' && !!window.RyCore && window.RyCore.ready === true && document.querySelectorAll('[data-ry-plugin-nav]').length > 0 && !!document.querySelector('.fn-nav .fn-more-panel')");
      if (r === true) { ready = true; break; }
      await sleep(250);
    }
    const probe = await evaluate(client, probeExpr);
    const exceptions = client.events.filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => {
        const d = e.params && e.params.exceptionDetails || {};
        return (d.text || '') + ' :: ' + ((d.exception && d.exception.description) || '');
      });

    const removed = ['hello-world', 'pipe-optim', 'calib', 'sprinkler'];
    const expectedMore = ['过滤系统', '系统图', '滴灌带查询', '等高线解析'];
    const checks = [];
    const push = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });
    push('页面加载与核心导航就绪', ready && probe && probe.ok, { ready, ok: probe && probe.ok });
    push('默认插件注册表不含四个旁支插件', probe && probe.ok && removed.every((id) => !probe.registryIds.includes(id)),
      { registryIds: probe && probe.registryIds });
    push('顶部导航不再注册四个旁支插件', probe && probe.ok && removed.every((id) => !probe.pluginNavIds.includes(id)),
      { pluginNavIds: probe && probe.pluginNavIds });
    push('顶栏不出现「喷灌成果」文字', probe && probe.ok && !probe.topNavTexts.includes('喷灌成果'),
      { topNavTexts: probe && probe.topNavTexts });
    push('喷灌成果只读面板不再注入', probe && probe.ok && probe.hasSprinklerPanel === false,
      { hasSprinklerPanel: probe && probe.hasSprinklerPanel });
    push('更多面板只保留 4 项', probe && probe.ok && Array.isArray(probe.moreItems) &&
      probe.moreItems.length === expectedMore.length && expectedMore.every((t) => probe.moreItems.indexOf(t) >= 0),
      { moreItems: probe && probe.moreItems });
    push('更多按钮提示不宣传已移除功能', probe && probe.ok &&
      !/管网优化|协议自检|参数标定|喷灌成果/.test(probe.moreTooltip || ''), { moreTooltip: probe && probe.moreTooltip });
    push('核心闭环导航项仍在', probe && probe.ok &&
      ['online-map', 'zone-split'].every((id) => probe.coreNavIds.includes(id)) && probe.pluginNavIds.includes('material-list'),
      { coreNavIds: probe && probe.coreNavIds });
    push('无页面运行期异常', exceptions.length === 0, exceptions.slice(0, 3));

    const lines = [];
    lines.push('URL: ' + BASE);
    lines.push('PROBE: ' + JSON.stringify(probe));
    lines.push('PAGE_EXCEPTIONS: ' + JSON.stringify(exceptions));
    lines.push('');
    checks.forEach((c) => lines.push((c.pass ? 'PASS' : 'FAIL') + ' | ' + c.name + ' | ' + JSON.stringify(c.detail)));
    const failed = checks.filter((c) => !c.pass).length;
    lines.push('');
    lines.push('SUMMARY: pass=' + (checks.length - failed) + ' fail=' + failed);
    fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
    console.log(lines.filter((l) => l.startsWith('PASS') || l.startsWith('FAIL') || l.startsWith('SUMMARY')).join('\n'));
    if (failed) process.exitCode = 1;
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
