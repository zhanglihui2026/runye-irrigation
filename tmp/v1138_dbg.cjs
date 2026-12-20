const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console:' + m.text().slice(0, 160)); });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.type() + ':' + (d.message() || '').slice(0, 60)); await d.accept(); });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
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
  await page.evaluate(() => { document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  await page.mouse.click(cvBox.x + v1.x, cvBox.y + v1.y);
  await page.waitForTimeout(250);
  await page.mouse.click(cvBox.x + v3.x, cvBox.y + v3.y);
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);

  const r = await page.evaluate(() => {
    const out = {};
    try {
      const share = window.RunyeBridge.getPartitionSnapshot();
      out.shareMains = (share.mainPipes || []).length;
      out.shareSig = share.genCutSig ? share.genCutSig.slice(-40) : null;
    } catch (e) { out.shareErr = e.message; }
    try {
      out.curSig = window.ppCurrentCutSignature ? window.ppCurrentCutSignature().slice(-40) : null;
    } catch (e) { out.sigErr = e.message; }
    try { window.tlAutoGenerate({ scroll: false, stay: true, rethrowError: true }); out.tlGen = 'ok'; }
    catch (e) { out.tlGenErr = e.message; }
    out.ddMains = window.tlDiagramData ? window.tlDiagramData.mainPipes.length : -1;
    out.ddMainsLen = window.tlDiagramData && window.tlDiagramData.mainPipes[0] ? Math.round(Math.hypot(
      window.tlDiagramData.mainPipes[0][0].x - window.tlDiagramData.mainPipes[0].slice(-1)[0].x,
      window.tlDiagramData.mainPipes[0][0].y - window.tlDiagramData.mainPipes[0].slice(-1)[0].y)) : -1;
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  console.log('dialogs:', JSON.stringify(dialogs), 'errors:', JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
