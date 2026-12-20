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
  const clusters = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const d = ctx.getImageData(0, 0, W, H).data;
    const red = new Uint8Array(W * H);
    for (let i = 0, p = 0; p < W * H; p++, i += 4) {
      if (d[i] > 170 && d[i + 1] < 140 && d[i + 2] < 140) red[p] = 1;
    }
    // 连通域（4邻接，栈式 flood）
    const seen = new Uint8Array(W * H);
    const out = [];
    for (let p = 0; p < W * H; p++) {
      if (!red[p] || seen[p]) continue;
      let stack = [p], n = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
      seen[p] = 1;
      while (stack.length) {
        const q = stack.pop(); n++;
        const x = q % W, y = (q / W) | 0;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        const nb = [q - 1, q + 1, q - W, q + W];
        for (const t of nb) {
          if (t >= 0 && t < W * H && red[t] && !seen[t] && !(t % W === 0 && q % W === W - 1) && !(t % W === W - 1 && q % W === 0)) { seen[t] = 1; stack.push(t); }
        }
      }
      const w = maxX - minX + 1, h = maxY - minY + 1;
      if (n > 60 && w >= 8 && w <= 22 && h >= 8 && h <= 22 && Math.abs(w - h) <= 4) {
        out.push({ cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, n, w, h });
      }
    }
    return out.slice(0, 6);
  });
  console.log('valve clusters:', JSON.stringify(clusters));
  if (clusters.length) {
    const rect = await page.evaluate(() => { const r = document.getElementById('ppCanvas').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, cw: document.getElementById('ppCanvas').width }; });
    const sx = rect.w / rect.cw;
    const c = clusters[0];
    const px = rect.l + c.cx * sx, py = rect.t + c.cy * sx;
    const half = 8;
    for (const [st, f] of [['gate', 'g'], ['ball', 'b'], ['butterfly', 'f'], ['electric', 'e']]) {
      await page.evaluate(s => { window.rySetComponentStyle('valve', s); try { if (window.ppRender) window.ppRender(); } catch (e) {} }, st);
      await page.waitForTimeout(600);
      await page.screenshot({ path: 'tmp/z2_valve_' + f + '.png', clip: { x: px - half, y: py - half, width: half * 2, height: half * 2 } });
    }
  }
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
