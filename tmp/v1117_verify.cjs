/* v1117 验证：左下「布管方向」橙色提示已取消。注入矩形地块 → 等布管 → 读
   #tlWsOvLengths 覆盖层内容（应无「布管方向」）+ 截图左下角。 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('dialog', async d => { console.log('[dialog]', (d.message() || '').slice(0, 150)); await d.dismiss(); });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  const info = await page.evaluate(() => {
    const box = document.getElementById('tlWsOvLengths');
    return {
      overlayText: box ? box.innerText : null,
      axisHint: String(window.__tlWsAxisHint || ''),
      hasHintInSvg: !!document.querySelector('#tlAxisHintGroup'),
    };
  });
  console.log('overlay:', JSON.stringify(info, null, 1));
  const cv = await page.$('#ppCanvas');
  if (cv) { const s = await cv.screenshot({ path: 'tmp/v1117_after.png', timeout: 30000 }); }
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
