import { chromium } from 'playwright';
const root = 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const out = {};

/* ── A. 独立山地页 ── */
const p = await ctx.newPage();
const errs = [], failed = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 200)));
p.on('requestfailed', r => failed.push(r.url().split('/').slice(-2).join('/') + ' :: ' + (r.failure() || {}).errorText));
await p.goto('file:///' + root + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(3000);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(400);
out.terrain = await p.evaluate(() => {
  const g = ['RyMountainBasemap','RyMountainZoneGeometry','RyMountainNetworkDraft','RyMountainFlowDemand','RyMountainNetworkFlow','RyMountainPipeSizing','RyMountainHeadLoss','RyMountainPlanContract','RyMountainPlanAssembly'];
  const mods = {};
  g.forEach(k => { mods[k] = typeof window[k]; });
  const tb = document.querySelector('.t-mountain-tools');
  const btns = tb ? [].slice.call(tb.querySelectorAll('button')).map(b => ({ id: b.id, text: b.textContent.trim(), visible: b.getClientRects().length > 0, disabled: !!b.disabled })) : [];
  const svg = document.querySelector('#terrainStage svg, #tStage svg, svg');
  return { mods, hasToolbar: !!tb, btnCount: btns.length, btns,
    svg: svg ? { w: Math.round(svg.getBoundingClientRect().width), h: Math.round(svg.getBoundingClientRect().height) } : null,
    bodyText: (document.body.innerText || '').slice(0, 200) };
});
out.terrain.errs = errs.slice(0, 8);
out.terrain.failed = failed.slice(0, 8);

/* ── B. 主程序：山地回传接收链 ── */
const errs2 = [], failed2 = [];
const p2 = await ctx.newPage();
p2.on('console', m => { if (m.type() === 'error') errs2.push(m.text().slice(0, 200)); });
p2.on('pageerror', e => errs2.push('pageerror: ' + String(e).slice(0, 200)));
p2.on('requestfailed', r => failed2.push(r.url().split('/').slice(-2).join('/')));
await p2.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p2.waitForTimeout(2600);
await p2.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p2.waitForTimeout(400);
out.main = await p2.evaluate(() => {
  const g = ['RyMountainPlanContract','RyMountainPlanAssembly','RyMountainZoneGeometry','RyMountainBasemap'];
  const mods = {}; g.forEach(k => { mods[k] = typeof window[k]; });
  /* 主程序里接收山地方案的入口：搜公开 API / 桥存储 */
  const bridge = typeof window.RyTerrainBridge !== 'undefined' ? 'RyTerrainBridge' : (typeof window.RyBridgeStore !== 'undefined' ? 'RyBridgeStore' : null);
  const navItems = [].slice.call(document.querySelectorAll('a,button,li')).map(n => (n.textContent || '').trim()).filter(t => /山地|地形|terrain/i.test(t));
  return { mods, bridge, navItems: Array.from(new Set(navItems)).slice(0, 6),
    hasRecv: typeof window.__ryRecvMountainPlan !== 'undefined' };
});
out.main.errs = errs2.slice(0, 8);
out.main.failed = failed2.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await ctx.close(); await B.close();
