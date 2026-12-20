/* v1123 验证：三个面板标题样式统一 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(800);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { try { if (window.tlCalRecall) window.tlCalRecall.open(); } catch (e) {} try { if (window.ppStatusPanel) window.ppStatusPanel.open(); } catch (e) {} });
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    function titleStyle(sel) {
      const t = document.querySelector(sel);
      if (!t) return null;
      const cs = getComputedStyle(t);
      return { text: t.textContent, size: cs.fontSize, weight: cs.fontWeight, color: cs.color };
    }
    return {
      param: titleStyle('#ppParamFloat .ry-float-title'),
      recall: titleStyle('#tlCalRecallPanel b'),
      status: titleStyle('#ppStatusPanel b'),
    };
  });
  console.log(JSON.stringify(info, null, 1));
  await page.screenshot({ path: 'tmp/v1123_titles.png', clip: { x: 0, y: 60, width: 1600, height: 500 } });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
