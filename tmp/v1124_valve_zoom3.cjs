const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 6 });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  const pos = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const hits = [];
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) hits.push([x, y]);
    }
    if (!hits.length) return null;
    const [cx, cy] = hits[Math.floor(hits.length / 2)];
    const rect = cv.getBoundingClientRect();
    const sx = rect.width / cv.width, sy = rect.height / cv.height;
    return { cx: rect.left + cx * sx, cy: rect.top + cy * sy, n: hits.length };
  });
  console.log('valve screen pos:', JSON.stringify(pos));
  if (pos) {
    const half = 9;
    for (const [st, f] of [['gate', 'g'], ['ball', 'b'], ['butterfly', 'f'], ['electric', 'e']]) {
      await page.evaluate(s => { window.rySetComponentStyle('valve', s); try { if (window.ppRender) window.ppRender(); } catch (e) {} }, st);
      await page.waitForTimeout(600);
      await page.screenshot({ path: 'tmp/z_valve_' + f + '.png', clip: { x: pos.cx - half, y: pos.cy - half, width: half * 2, height: half * 2 } });
    }
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
