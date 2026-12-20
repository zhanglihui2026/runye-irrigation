const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[PAGEERROR]', e.message.slice(0, 200)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  const info = await page.evaluate(() => {
    const s = window.ppGetState();
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const scale = cv.width && r.width ? cv.width / r.width : 1;
    const valves = (s.valves || []).map((v, i) => {
      const q = window.ppMapToCanvas(v.x, v.y);
      return { i, world: { x: +v.x.toFixed(1), y: +v.y.toFixed(1) }, canvasCss: { x: +(r.left + q.x / scale).toFixed(1), y: +(r.top + q.y / scale).toFixed(1) } };
    });
    return { valves, scale, canvasRect: { l: r.left, t: r.top, w: r.width, h: r.height }, attrW: cv.width };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
