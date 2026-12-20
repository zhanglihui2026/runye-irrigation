const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[PAGEERROR]', e.message.slice(0, 160)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  const valvePixels = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const pts = [];
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) pts.push([x, y]);
    }
    const clusters = [];
    pts.forEach(p => {
      let hit = null;
      for (const c of clusters) if (Math.hypot(c.cx - p[0], c.cy - p[1]) < 14) { hit = c; break; }
      if (hit) { hit.n++; hit.cx = (hit.cx * (hit.n - 1) + p[0]) / hit.n; hit.cy = (hit.cy * (hit.n - 1) + p[1]) / hit.n; }
      else clusters.push({ cx: p[0], cy: p[1], n: 1 });
    });
    return clusters.filter(c => c.n >= 6).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy) }));
  });
  const cvBox = await page.locator('#ppCanvas').boundingBox();
  const v1 = valvePixels[1];

  /* 事件监听 */
  await page.evaluate(() => {
    window.__mm = 0;
    document.getElementById('ppCanvas').addEventListener('mousemove', () => { window.__mm++; }, true);
  });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);

  /* 光标精确对准阀门1 簇中心 */
  await page.mouse.move(cvBox.x + v1.x, cvBox.y + v1.y, { steps: 3 });
  await page.waitForTimeout(400);

  const diag = await page.evaluate(({ vx, vy }) => {
    const cv = document.getElementById('ppCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let white = 0, blue = 0;
    for (let y = Math.max(0, vy - 24); y < Math.min(cv.height, vy + 24); y++) {
      for (let x = Math.max(0, vx - 24); x < Math.min(cv.width, vx + 24); x++) {
        const i = (y * cv.width + x) * 4;
        if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) white++;
        if (Math.abs(d[i] - 24) < 45 && Math.abs(d[i + 1] - 95) < 45 && Math.abs(d[i + 2] - 165) < 45) blue++;
      }
    }
    return { mousemoveCount: window.__mm, whiteNearValve: white, blueNearValve: blue };
  }, { vx: v1.x, vy: v1.y });
  console.log(JSON.stringify({ v1, diag }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
