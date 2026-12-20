const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 3 });
  await page.goto('https://zhanglihui2026.github.io/runye-irrigation/index.html?nocache=' + Date.now(), { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 60000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(800);
  const ver = await page.evaluate(() => {
    const m = document.body.innerHTML.match(/v11\d\d-[a-z-]+/);
    return { pageVer: m ? m[0] : null, styles: window.RY_COMPONENTS ? window.RY_COMPONENTS.valve.styles.map(s => s.id) : null };
  });
  console.log(JSON.stringify(ver));
  if (ver.styles && ver.styles.length >= 5) {
    await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
    await page.click('#ryComponentBtn');
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'tmp/v1126_online_panel.png', clip: { x: 1230, y: 90, width: 130, height: 280 } });
    console.log('ONLINE-PANEL-OK');
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
