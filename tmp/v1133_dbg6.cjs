const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('console', m => console.log('[CONSOLE]', m.type(), m.text().slice(0, 120)));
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

  /* 注入事件监听 + 查组态 */
  const pre = await page.evaluate(() => {
    window.__ev = [];
    const cv = document.getElementById('ppCanvas');
    ['mousedown', 'mouseup', 'dblclick'].forEach(ev =>
      cv.addEventListener(ev, e => window.__ev.push(ev + '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY) + ' d' + e.detail), true));
    return {
      groupEdit: window.__runyeGroupEdit ? { active: window.__runyeGroupEdit.active, mode: window.__runyeGroupEdit.mode, slots: (window.__runyeGroupEdit.slots || []).length } : null,
      mainN0: window.ppGetState().mainPipes.length
    };
  });
  console.log('[DBG] pre =', JSON.stringify(pre));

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

  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__ev = []; });

  /* 真实点击：阀门1 → 中间 → 阀门2 → dblclick */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.mouse.click(cvBox.x + v1.x, cvBox.y + v1.y);
  await page.waitForTimeout(250);
  const mid = await page.evaluate(() => window.__ev.slice());
  console.log('[DBG] events after click#1 =', JSON.stringify(mid));
  await page.mouse.click(cvBox.x + (v1.x + v2.x) / 2, cvBox.y + (v1.y + v2.y) / 2 - 30);
  await page.waitForTimeout(250);
  await page.mouse.click(cvBox.x + v2.x, cvBox.y + v2.y);
  await page.waitForTimeout(250);
  /* 落点后查画布蓝色线像素（#185FA5 = 24,95,165，currentLine 绘制色） */
  const blue = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 24) < 40 && Math.abs(d[i + 1] - 95) < 40 && Math.abs(d[i + 2] - 165) < 40) n++;
    return n;
  });
  console.log('[DBG] blue currentLine pixels =', blue);
  await page.mouse.dblclick(cvBox.x + v2.x, cvBox.y + v2.y);
  await page.waitForTimeout(600);
  const fin = await page.evaluate(() => {
    const s = window.ppGetState();
    return {
      events: window.__ev.length,
      manualN: s.mainPipes.filter(l => l && l.__manual).length,
      total: s.mainPipes.length,
      ev: window.__ev.slice()
    };
  });
  console.log('[DBG] final =', JSON.stringify(fin, null, 1));

  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
