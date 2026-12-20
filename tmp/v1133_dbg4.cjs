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
    const ws = document.getElementById('tlWsCanvas');
    const host = document.getElementById('ryDrawingHost');
    function st(el) {
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
        zIndex: cs.zIndex, position: cs.position,
        rect: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        parentCls: el.parentElement ? (el.parentElement.id || el.parentElement.className.toString().slice(0, 50)) : ''
      };
    }
    // canvas 与 host 的 DOM 顺序（谁在后谁盖上）
    const ppBody = document.querySelector('.pp-body');
    const childIds = ppBody ? [...ppBody.children].map(c => c.id || c.className.toString().slice(0, 40)) : [];
    return {
      ppCanvas: st(cv), tlWsCanvas: st(ws), ryDrawingHost: st(host),
      ppBodyChildren: childIds,
      tlWsVisibleNow: ws ? ws.offsetParent !== null : null
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
