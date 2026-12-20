const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message.slice(0, 120)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  await page.click('#ppManualMainBtn');
  await page.waitForTimeout(300);
  const st1 = await page.evaluate(() => {
    const s = window.ppGetState();
    const btn = document.getElementById('ppManualMainBtn');
    return { btnExists: !!btn, btnActive: btn && btn.classList.contains('active'), modeVisible: !!btn && btn.offsetParent !== null };
  });
  console.log('after click btn:', JSON.stringify(st1));
  // 注意：ppGetState 不含 mode —— 用按钮 active 判断；再点画布中心
  const box = await page.locator('#ppCanvas').boundingBox();
  await page.mouse.click(box.x + 400, box.y + 300);
  await page.waitForTimeout(300);
  // currentLine 不在 ppGetState —— 从画布像素/或再点击后看有没有报错
  const st2 = await page.evaluate(() => {
    const s = window.ppGetState();
    return { mainN: s.mainPipes.length };
  });
  console.log('after 1 click:', JSON.stringify(st2));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
