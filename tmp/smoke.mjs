import { chromium } from 'playwright';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text().slice(0, 160)); });
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
await p.goto('file:///C:/Users/AHS/runye-irrigation/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(3000);
const info = await p.evaluate(() => ({
  badge: (document.getElementById('ryNavVersion') || {}).textContent || null,
  hasDisplayGeom: typeof window.ppGetPipeDisplayGeometry === 'function',
  planCache: (self.registration ? 'sw-api' : 'no-sw')
}));
console.log(JSON.stringify(info));
console.log('errors=' + errs.length);
errs.slice(0, 8).forEach(e => console.log('  ' + e));
await ctx.close(); await B.close();
