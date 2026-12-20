const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('console', m => { const t = m.text(); if (t.startsWith('[DBG]')) console.log(t); });
  page.on('pageerror', e => console.log('[PAGEERROR]', e.message.slice(0, 200)));
  page.on('dialog', async d => { console.log('[DIALOG]', d.type(), (d.message() || '').slice(0, 80)); await d.accept(); });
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
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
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
    return clusters.filter(c => c.n >= 6).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy), n: c.n }));
  });

  const v1 = valvePixels[0], v2 = valvePixels[valvePixels.length - 1];
  const cvBox = await page.locator('#ppCanvas').boundingBox();

  /* 点手绘主管按钮 */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(400);
  const s1 = await page.evaluate(() => {
    const b = document.getElementById('ppManualMainBtn');
    const tl = document.getElementById('tlWsContent');
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + 317, r.top + 393);
    return {
      btnActive: b.classList.contains('active'),
      wsPE: tl ? tl.style.pointerEvents : 'no-tl',
      flag: window.__ryManualMainPassthrough,
      hitNow: el ? el.tagName + (el.id ? '#' + el.id : '') : 'null',
      anyBtnActive: [...document.querySelectorAll('#ppToolbar [data-mode].active')].map(x => x.id || x.getAttribute('data-mode'))
    };
  });
  console.log('[DBG] after button click =', JSON.stringify(s1));

  /* 真实鼠标点击阀门1 */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.mouse.click(cvBox.x + v1.x, cvBox.y + v1.y);
  await page.waitForTimeout(300);
  await page.mouse.click(cvBox.x + (v1.x + v2.x) / 2, cvBox.y + (v1.y + v2.y) / 2 - 30);
  await page.waitForTimeout(300);
  await page.mouse.click(cvBox.x + v2.x, cvBox.y + v2.y);
  await page.waitForTimeout(300);
  /* 双击收线 */
  await page.mouse.dblclick(cvBox.x + v2.x, cvBox.y + v2.y);
  await page.waitForTimeout(600);
  const s2 = await page.evaluate(() => {
    const s = window.ppGetState();
    const man = s.mainPipes.filter(l => l && l.__manual);
    const b = document.getElementById('ppManualMainBtn');
    return { manualN: man.length, total: s.mainPipes.length, btnActive: b.classList.contains('active') };
  });
  console.log('[DBG] after clicks =', JSON.stringify(s2));

  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
