import { chromium } from 'playwright';
const base = 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const out = {};
const p = await ctx.newPage();
const errs = [], failed = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
p.on('pageerror', e => errs.push('pageerror: ' + String(e).slice(0, 160)));
p.on('requestfailed', r => failed.push(r.url().replace(base, '')));
await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(2800);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(400);
out.mainBefore = await p.evaluate(() => {
  const navs = [].slice.call(document.querySelectorAll('a,button')).filter(n => /^山地规划$/.test((n.textContent || '').trim()));
  return { navCount: navs.length, navHref: navs[0] ? navs[0].getAttribute('href') : null,
    bridge: typeof window.RyTerrainBridge, assembly: typeof window.RyMountainPlanAssembly };
});
/* 点「山地规划」导航，看是否跳到 terrain 页 */
if (await p.$('a[href*="terrain"], a:has-text("山地规划")')) {
  const nav = await p.$('a:has-text("山地规划")');
  if (nav) { await nav.click(); } else {
    await p.evaluate(() => { const b = [].slice.call(document.querySelectorAll('a,button')).find(n => (n.textContent || '').trim() === '山地规划'); if (b) b.click(); });
  }
  await p.waitForTimeout(2500);
}
out.afterNav = { url: p.url(), title: await p.title(),
  hasMountainTools: await p.evaluate(() => !!document.querySelector('.t-mountain-tools')) };
out.mainErrs = errs.slice(0, 6);
out.mainFailed = failed.slice(0, 6);
console.log(JSON.stringify(out, null, 1));
await ctx.close(); await B.close();
