import { chromium } from 'playwright';
const base = 'https://zhanglihui2026.github.io/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const out = {};
const p = await ctx.newPage();
const errs = [], failed = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 160)));
p.on('requestfailed', r => failed.push(r.url().replace(base, '')));
p.on('response', r => { if (r.status() >= 400) failed.push('HTTP' + r.status() + ' ' + r.url().replace(base, '')); });
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(3500);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(500);
out.terrain = await p.evaluate(() => {
  const mods = {};
  ['RyMountainBasemap','RyMountainZoneGeometry','RyMountainNetworkDraft','RyMountainFlowDemand','RyMountainNetworkFlow','RyMountainPipeSizing','RyMountainHeadLoss','RyMountainPlanContract','RyMountainPlanAssembly','RyTerrainBridge','RyMeasuredAreaBridgeStore'].forEach(k => mods[k] = typeof window[k]);
  const tb = document.querySelector('.t-mountain-tools');
  const btns = tb ? [].slice.call(tb.querySelectorAll('button')) : [];
  const svg = document.querySelector('svg');
  return { title: document.title, mods,
    btns: btns.length, btnsVisible: btns.filter(b => b.getClientRects().length > 0).length,
    svgSize: svg ? [Math.round(svg.getBoundingClientRect().width), Math.round(svg.getBoundingClientRect().height)] : null,
    modeText: (document.querySelector('.t-mountain-mode-tag, .t-mode-tag, [data-mode-tag]') || {}).textContent || null };
});
out.terrainErrs = errs.slice(0, 6); out.terrainFailed = failed.slice(0, 6);

/* 主程序在线：山地导航 + 模块 */
const errs2 = []; const failed2 = [];
const p2 = await ctx.newPage();
p2.on('console', m => { if (m.type() === 'error') errs2.push(m.text().slice(0, 160)); });
p2.on('pageerror', e => errs2.push('pageerror: ' + String(e).slice(0, 160)));
p2.on('response', r => { if (r.status() >= 400) failed2.push('HTTP' + r.status() + ' ' + r.url().replace(base, '')); });
await p2.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p2.waitForTimeout(3000);
await p2.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
out.main = await p2.evaluate(() => {
  const nav = [].slice.call(document.querySelectorAll('a')).filter(a => (a.textContent || '').trim() === '山地规划');
  return { navHref: nav[0] ? nav[0].getAttribute('href') : null,
    contract: typeof window.RyMountainPlanContract, assembly: typeof window.RyMountainPlanAssembly,
    zoneGeom: typeof window.RyMountainZoneGeometry, basemap: typeof window.RyMountainBasemap };
});
out.mainErrs = errs2.slice(0, 6); out.mainFailed = failed2.slice(0, 6);
console.log(JSON.stringify(out, null, 1));
await ctx.close(); await B.close();
