const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 120)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(1200);
  const out = await page.evaluate(() => {
    const nav = document.querySelector('.ry-nav, nav, header') || document.body;
    const links = Array.from(document.querySelectorAll('a,button')).filter(e => e.offsetParent !== null && /智能规划/.test(e.textContent || '')).map(e => ({ tag: e.tagName, text: (e.textContent || '').trim().slice(0, 20), visible: e.offsetParent !== null }));
    const topLabels = Array.from(document.querySelectorAll('.ry-nav a, .ry-nav button, nav a, nav button')).filter(e => e.offsetParent !== null).map(e => (e.textContent || '').trim()).filter(Boolean).slice(0, 20);
    return { smartLinks: links, topLabels, aiPanelHidden: (function () { var p = document.querySelector('.ai-panel'); return p ? getComputedStyle(p).display === 'none' : 'no-panel'; })() };
  });
  console.log(JSON.stringify({ out, errors }, null, 1));
  await page.screenshot({ path: 'tmp/v1131_nav_top.png', clip: { x: 0, y: 0, width: 1600, height: 60 } });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
