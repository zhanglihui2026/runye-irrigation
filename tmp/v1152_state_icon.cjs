/* v1152 状态图标验证：选阀门/节点后主按钮 glyph 是否切成对应管件图标并高亮 */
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

  const read = () => page.evaluate(() => {
    const b = document.getElementById('tlWsFitMenuBtn');
    const svg = b.querySelector('.ry-ico');
    const cs = getComputedStyle(b);
    return { icon: b.getAttribute('data-ry-icon'), hasSvg: !!svg, path: svg ? svg.innerHTML.slice(0, 40) : null,
      active: b.classList.contains('active'), bg: cs.backgroundColor, title: b.title.slice(0, 24), aria: b.getAttribute('aria-label') };
  });
  console.log('[idle ]', JSON.stringify(await read()));
  const r = await page.evaluate(() => { const q = document.getElementById('tlWsFitMenuBtn').getBoundingClientRect(); return { x: Math.round(q.left), y: Math.round(q.top) }; });

  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200); await page.click('#tlWsFitValve'); await page.waitForTimeout(400);
  console.log('[valve]', JSON.stringify(await read()));
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1152_btn_valve.png', clip: { x: r.x - 40, y: r.y - 26, width: 240, height: 90 } });

  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200); await page.click('#tlWsFitNode'); await page.waitForTimeout(400);
  console.log('[node ]', JSON.stringify(await read()));
  await page.screenshot({ path: 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/v1152_btn_node.png', clip: { x: r.x - 40, y: r.y - 26, width: 240, height: 90 } });

  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200); await page.click('#tlWsFitNode'); await page.waitForTimeout(400);
  console.log('[off  ]', JSON.stringify(await read()));
  await browser.close();
})();
