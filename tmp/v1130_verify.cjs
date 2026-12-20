const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 120)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  const out = await page.evaluate(() => {
    const tees = document.querySelectorAll('[data-junction-tee]');
    const opacities = Array.from(tees).map(t => getComputedStyle(t).opacity);
    // 画布上阀门与方块位置的红/深蓝像素统计（ppCanvas）
    const cv = document.getElementById('ppCanvas');
    let valveRed = 0;
    try {
      const ctx = cv.getContext('2d');
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) valveRed++;
    } catch (e) {}
    return { teeCount: tees.length, opacities: opacities.slice(0, 6), valveRed };
  });
  console.log(JSON.stringify({ out, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
