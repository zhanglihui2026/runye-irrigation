const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  const info = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    // 画布中心点
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const el = document.elementFromPoint(cx, cy);
    const chain = [];
    let n = el;
    while (n && chain.length < 8) {
      chain.push({
        tag: n.tagName,
        id: n.id || '',
        cls: (typeof n.className === 'string' ? n.className : '').slice(0, 60),
        pe: getComputedStyle(n).pointerEvents
      });
      n = n.parentElement;
    }
    // 找出画布区域内的所有 SVG
    const svgs = [...document.querySelectorAll('svg')].map(s => {
      const sr = s.getBoundingClientRect();
      const overlaps = sr.left < r.right && sr.right > r.left && sr.top < r.bottom && sr.bottom > r.top;
      return overlaps ? {
        parent: s.parentElement ? (s.parentElement.id || s.parentElement.tagName + '.' + (typeof s.parentElement.className === 'string' ? s.parentElement.className.slice(0, 40) : '')) : '?',
        w: Math.round(sr.width), h: Math.round(sr.height),
        pe: getComputedStyle(s).pointerEvents,
        firstChild: s.firstElementChild ? s.firstElementChild.tagName : ''
      } : null;
    }).filter(Boolean);
    return { hitChain: chain, overlappingSvgs: svgs, canvasRect: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
