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
  const info = await page.evaluate(() => {
    window.ppState.valves = [{ x: 150, y: -110 }];
    window.ppRender();
    const rect = document.getElementById('ppCanvas').getBoundingClientRect();
    const sx = rect.width / document.getElementById('ppCanvas').width;
    const p = window.ppToCanvas(150, -110);
    return { sx: rect.left + p.x * sx, sy: rect.top + p.y * sx };
  });
  console.log(JSON.stringify(info));
  const half = 8;
  for (const [st, f] of [['gate', 'g'], ['ball', 'b'], ['butterfly', 'f'], ['electric', 'e']]) {
    await page.evaluate(s => { window.rySetComponentStyle('valve', s); try { if (window.ppRender) window.ppRender(); } catch (e) {} }, st);
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'tmp/z4_valve_' + f + '.png', clip: { x: info.sx - half, y: info.sy - half, width: half * 2, height: half * 2 } });
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
