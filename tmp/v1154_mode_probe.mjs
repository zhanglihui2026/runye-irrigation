import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
const logs = [];
p.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 140)); });
await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(3200);
await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {} });
await p.waitForTimeout(400);
const before = await p.evaluate(() => {
  const btn = [].slice.call(document.querySelectorAll('button')).find(b => /工程模式/.test(b.textContent || ''));
  return { hasBtn: !!btn, btnDisabled: btn ? btn.disabled : null, btnText: btn ? btn.textContent.trim() : null,
    modeLine: (document.querySelector('.t-mountain-mode, .t-mode') || {}).textContent || null };
});
await p.evaluate(() => { const b = [].slice.call(document.querySelectorAll('button')).find(x => /工程模式/.test(x.textContent || '')); if (b) b.click(); });
await p.waitForTimeout(1500);
const after = await p.evaluate(() => {
  const banner = document.querySelector('.t-banner, .t-msg, [class*="banner"]');
  const tag = document.querySelector('[class*="mode-tag"], .t-mode');
  const ent = window.RyEntitle ? Object.keys(window.RyEntitle) : null;
  return { bannerText: banner ? banner.textContent.trim().slice(0, 200) : null,
    modeTag: tag ? tag.textContent.trim().slice(0, 80) : null,
    entKeys: ent,
    engBtn: (() => { const b = [].slice.call(document.querySelectorAll('button')).find(x => /工程模式|预览模式/.test(x.textContent || '')); return b ? b.textContent.trim() : null; })() };
});
console.log(JSON.stringify({ before, after, logs: logs.slice(0, 5) }, null, 1));
await ctx.close(); await B.close();
