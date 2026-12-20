const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('console', m => { const t = m.text(); if (t.startsWith('[DBG]')) console.log(t); });
  page.on('pageerror', e => console.log('[PAGEERROR]', e.message.slice(0, 200)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  /* 注入事件监听：记录到达 canvas 的事件流 */
  await page.evaluate(() => {
    window.__dbg = { md: 0, mu: 0, dbl: 0, targets: [] };
    const cv = document.getElementById('ppCanvas');
    ['mousedown', 'mouseup', 'dblclick'].forEach(ev => {
      cv.addEventListener(ev, () => {
        window.__dbg[ev === 'mousedown' ? 'md' : ev === 'mouseup' ? 'mu' : 'dbl']++;
        window.__dbg.targets.push(ev + ':mode=' + (window.ppGetState ? window.ppGetState().mode : '?'));
      }, true); // capture phase，最先记录
    });
  });

  /* 阀门像素 */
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
  console.log('[DBG] valvePixels=', JSON.stringify(valvePixels));

  const cvBox = await page.locator('#ppCanvas').boundingBox();
  console.log('[DBG] canvas box=', JSON.stringify(cvBox), ' canvas.width attr check below');

  /* 点击前：检查目标点 elementFromPoint */
  const v1 = valvePixels[0], v2 = valvePixels[valvePixels.length - 1];
  const hitInfo = await page.evaluate(({ x, y }) => {
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + x, r.top + y);
    return {
      canvasCssW: r.width, canvasCssH: r.height, canvasAttrW: cv.width, canvasAttrH: cv.height,
      hitTag: el ? el.tagName + '.' + (el.className && el.className.toString().slice(0, 40)) : 'null',
      hitIsCanvas: el === cv
    };
  }, { x: v1.x, y: v1.y });
  console.log('[DBG] elementFromPoint=', JSON.stringify(hitInfo));

  /* 模式切换 */
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    const b = document.getElementById('ppManualMainBtn');
    b.click();
  });
  await page.waitForTimeout(400);
  const modeAfterBtn = await page.evaluate(() => window.ppGetState().mode);
  console.log('[DBG] mode after btn click =', modeAfterBtn);

  /* 手动派发 mousedown/mouseup 到 canvas（绕过可能的事件拦截），并观察 */
  await page.evaluate(({ x, y }) => {
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y, button: 0, buttons: 1 };
    cv.dispatchEvent(new MouseEvent('mousedown', opts));
    cv.dispatchEvent(new MouseEvent('mouseup', opts));
  }, { x: v1.x, y: v1.y });
  await page.waitForTimeout(300);
  const afterPt1 = await page.evaluate(() => {
    const s = window.ppGetState();
    return { mode: s.mode, curLen: s.currentLine ? s.currentLine.length : -1 };
  });
  console.log('[DBG] after dispatched click #1 =', JSON.stringify(afterPt1));

  /* 再落一个点，然后 dblclick 收线 */
  await page.evaluate(({ x, y }) => {
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y, button: 0, buttons: 1 };
    cv.dispatchEvent(new MouseEvent('mousedown', opts));
    cv.dispatchEvent(new MouseEvent('mouseup', opts));
    cv.dispatchEvent(new MouseEvent('dblclick', opts));
  }, { x: (v1.x + v2.x) / 2, y: (v1.y + v2.y) / 2 - 30 });
  await page.waitForTimeout(300);
  const afterDbl = await page.evaluate(() => {
    const s = window.ppGetState();
    const man = s.mainPipes.filter(l => l && l.__manual);
    return { mode: s.mode, curLen: s.currentLine ? s.currentLine.length : -1, manualN: man.length, dbg: window.__dbg };
  });
  console.log('[DBG] after dispatched dblclick =', JSON.stringify(afterDbl));

  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
