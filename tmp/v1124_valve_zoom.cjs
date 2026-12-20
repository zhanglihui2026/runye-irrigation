const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 4 });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  // 切闸阀后放大主管上一颗阀门（主管蓝线 y≈760/4=190 附近，取一个阀节点）
  await page.evaluate(() => { window.rySetComponentStyle('valve', 'gate'); try { if (window.ppRender) window.ppRender(); } catch (e) {} });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tmp/v1124_valve_gate_zoom.png', clip: { x: 395, y: 255, width: 30, height: 30 } });
  // 切球阀对比
  await page.evaluate(() => { window.rySetComponentStyle('valve', 'ball'); try { if (window.ppRender) window.ppRender(); } catch (e) {} });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tmp/v1124_valve_ball_zoom.png', clip: { x: 395, y: 255, width: 30, height: 30 } });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
