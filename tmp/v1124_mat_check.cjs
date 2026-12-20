const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  const out = await page.evaluate(() => {
    const res = {};
    const tr0 = document.querySelector('#detailsSection tr[data-key="zoneValve"]');
    res.electricRow = tr0 ? Array.from(tr0.querySelectorAll('td')).map(t => t.textContent.trim()).slice(0, 3) : null;
    // 切到球阀再重渲染
    window.rySetComponentStyle('valve', 'ball');
    try { if (typeof window.render === 'function') window.render(); } catch (e) {}
    const tr1 = document.querySelector('#detailsSection tr[data-key="zoneValve"]');
    res.ballRow = tr1 ? Array.from(tr1.querySelectorAll('td')).map(t => t.textContent.trim()).slice(0, 3) : null;
    return res;
  });
  console.log(JSON.stringify({ out, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
