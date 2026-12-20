/* v1121 验证：改径结果按钮换柱状对比图图标 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    try{ if(window.RyIcons&&window.RyIcons.iconizeAll) window.RyIcons.iconizeAll(); }catch(e){}
    const btn = document.getElementById('tlCalRecallBtn');
    const svg = btn ? btn.querySelector('svg.ry-ico') : null;
    return {
      exists: !!btn, hasSvg: !!svg,
      svgBody: svg ? svg.innerHTML.slice(0, 140) : null,
      dataIcon: btn ? btn.getAttribute('data-ry-icon') : null,
      label: btn ? btn.textContent.trim() : null,
    };
  });
  console.log(JSON.stringify(info, null, 1));
  const tb = await page.$('.ry-drawing-toolbar');
  if (tb) await tb.screenshot({ path: 'tmp/v1121_toolbar.png', timeout: 30000 });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
