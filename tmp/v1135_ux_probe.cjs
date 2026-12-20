const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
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
  const v1 = valvePixels[1], v3 = valvePixels[3];

  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  const tips = await page.evaluate(() => { const t = document.getElementById('tip'); return t && !t.hidden ? t.textContent.slice(0, 80) : (t ? t.textContent.slice(0, 80) : 'no-tip'); });

  /* ① 吸附高亮：光标移到阀门1 附近 */
  await page.mouse.move(cvBox.x + v1.x, cvBox.y + v1.y, { steps: 3 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1135_snap_highlight.png', clip: { x: cvBox.x + 100, y: cvBox.y + 100, width: 800, height: 500 } });

  /* ② 橡皮筋：落一点在阀门1 → 光标移向阀门3 */
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(200);
  await page.mouse.move(cvBox.x + (v1.x + v3.x) / 2, cvBox.y + (v1.y + v3.y) / 2 - 40, { steps: 5 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1135_rubber.png', clip: { x: cvBox.x + 100, y: cvBox.y + 100, width: 800, height: 500 } });

  /* ③ 状态核对：hoverSnap 命中 + 蓝像素（虚线+高亮） */
  const st = await page.evaluate(() => {
    const d = document.getElementById('ppCanvas').getContext('2d').getImageData(0, 0, 1281, 841).data;
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 24) < 40 && Math.abs(d[i + 1] - 95) < 40 && Math.abs(d[i + 2] - 165) < 40) blue++;
    return { hoverSnapSet: !!window.ppGetState, bluePixels: blue };
  });
  console.log(JSON.stringify({ valvePixels: valvePixels.length, tip: tips, st, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
