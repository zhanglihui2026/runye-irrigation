const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const t0 = Date.now();
  page.on('dialog', async d => { console.log('[' + (Date.now() - t0) + 'ms] DIALOG: ' + d.message().slice(0, 80)); await d.accept(); });
  page.on('console', m => {
    if ((m.type() === 'error' || m.type() === 'warning') && /tlAutoGenerate|ppAutoRegen|施工图/.test(m.text()))
      console.log('[' + (Date.now() - t0) + 'ms] ' + m.type() + ': ' + m.text().replace(/\n\s*/g, ' | ').slice(0, 150));
  });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  const clearAnn = () => page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await clearAnn();
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await clearAnn();
  await page.evaluate(() => {
    window.__log = [];
    const origShare = window.RunyeBridge.getPartitionSnapshot.bind(window.RunyeBridge);
    window.RunyeBridge.getPartitionSnapshot = function () {
      const s = origShare();
      window.__log.push('share: mains=' + (s.mainPipes || []).length);
      return s;
    };
    const origGen = window.tlAutoGenerate;
    window.tlAutoGenerate = function (a) {
      window.__log.push('tlAutoGenerate opts=' + JSON.stringify(a || {}));
      const r = origGen.apply(this, arguments);
      let dd = -1; try { dd = window.tlDiagramData.mainPipes.length; } catch (e) {}
      window.__log.push('  -> dd=' + dd);
      return r;
    };
    const origRefresh = window.ppRefreshTLAfterCuts;
    window.ppRefreshTLAfterCuts = function (a) {
      window.__log.push('refreshTL(window)');
      return origRefresh.apply(this, arguments);
    };
  });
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
  const v1 = valvePixels[1], v3 = valvePixels[valvePixels.length - 2] || valvePixels[valvePixels.length - 1];
  await page.evaluate(() => { window.__log.push('=== draw start ==='); });
  await clearAnn();
  await page.evaluate(() => { document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  for (const p of [v1, { x: (v1.x + v3.x) / 2, y: (v1.y + v3.y) / 2 }, v3]) {
    await clearAnn();
    await page.mouse.click(cvBox.x + p.x, cvBox.y + p.y);
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => { window.__log.push('=== Enter ==='); });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const log = await page.evaluate(() => window.__log.slice(-40));
  log.forEach(l => console.log(l));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
