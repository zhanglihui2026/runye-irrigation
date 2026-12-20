/* v1152 细查：配件主按钮渲染 + 菜单边框/圆角/阴影计算样式 + 相邻按钮位序 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 2 });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { ryJumpToSection('pipePlanSection'); } catch (e) { } });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
    window.measuredArea = 66000; try { ppLoadPolygon(); } catch (e) { }
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); try { tlAutoGenerate({ scroll: false }); } catch (e) { } });
  await page.waitForTimeout(2200);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); try { ppStatusPanel.close(); } catch (e) { } });

  const btn = await page.evaluate(() => {
    const b = document.getElementById('tlWsFitMenuBtn');
    const r = b.getBoundingClientRect();
    const svg = b.querySelector('.ry-ico');
    const cs = getComputedStyle(b);
    const kids = Array.from(b.parentNode.parentNode.querySelectorAll(':scope > button, :scope > span > button'))
      .map(x => { const q = x.getBoundingClientRect(); return { id: x.id, l: Math.round(q.left), w: Math.round(q.width) }; });
    return {
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      text: b.textContent.trim(), hasSvg: !!svg,
      svgBox: svg ? (() => { const s = svg.getBoundingClientRect(); return Math.round(s.width) + 'x' + Math.round(s.height); })() : null,
      fontSize: cs.fontSize, color: cs.color, bg: cs.backgroundColor, border: cs.borderTopColor,
      neighbors: kids
    };
  });
  console.log('[btn]', JSON.stringify(btn));

  await page.click('#tlWsFitMenuBtn');
  await page.waitForTimeout(300);
  const card = await page.evaluate(() => {
    const m = document.getElementById('tlWsFitMenuList');
    const cs = getComputedStyle(m);
    const it = m.querySelector('button');
    const ics = getComputedStyle(it);
    return {
      border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor,
      radius: cs.borderTopLeftRadius, shadow: cs.boxShadow.slice(0, 60),
      bg: cs.backgroundColor, pad: cs.padding, gap: cs.rowGap,
      item: { font: ics.fontSize, family: ics.fontFamily.slice(0, 40), color: ics.color, h: ics.height, align: ics.textAlign, pad: ics.padding, radius: ics.borderTopLeftRadius, border: ics.borderTopWidth + ' ' + ics.borderTopStyle }
    };
  });
  console.log('[card]', JSON.stringify(card, null, 0));

  const r = await page.evaluate(() => { const q = document.getElementById('tlWsFitMenuBtn').getBoundingClientRect(); return { x: Math.round(q.left), y: Math.round(q.top) }; });
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1152_btn_tight.png', clip: { x: r.x - 60, y: r.y - 30, width: 320, height: 260 } });
  await page.hover('#tlWsFitValve');
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1152_hover_tight.png', clip: { x: r.x - 20, y: r.y - 10, width: 240, height: 200 } });
  await browser.close();
})();
