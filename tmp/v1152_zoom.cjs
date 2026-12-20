/* v1152 放大截图：配件菜单视觉细查（deviceScaleFactor=2，裁切菜单周边） */
const { chromium } = require('playwright');
const OUT = 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/';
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
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  /* 关掉状态面板，单看菜单本身（同时验证 v1152 portal 后不再被面板遮挡） */
  await page.evaluate(() => { try { window.ppStatusPanel && window.ppStatusPanel.close(); } catch (e) { } });
  await page.click('#tlWsFitMenuBtn');
  await page.waitForTimeout(350);
  await page.screenshot({ path: OUT + 'v1152_menu_zoom.png', clip: { x: 600, y: 20, width: 420, height: 260 } });
  /* 悬停一项看 hover 反馈 */
  await page.hover('#tlWsFitElbow');
  await page.waitForTimeout(250);
  await page.screenshot({ path: OUT + 'v1152_menu_hover.png', clip: { x: 660, y: 40, width: 300, height: 230 } });
  /* 与状态面板同屏：菜单必须压在面板之上 */
  await page.evaluate(() => { try { window.ppStatusPanel && window.ppStatusPanel.open(); } catch (e) { } });
  await page.waitForTimeout(400);
  const stack = await page.evaluate(() => {
    const m = document.getElementById('tlWsFitMenuList').getBoundingClientRect();
    const el2 = document.elementFromPoint(m.left + 40, m.top + 60);
    return { topElementAtMenuPoint: (el2 && (el2.id || el2.className)) + '', isMenu: !!(el2 && el2.closest && el2.closest('.tl-ws-fitmenu')) };
  });
  console.log('[stack]', JSON.stringify(stack));
  await page.screenshot({ path: OUT + 'v1152_menu_over_panel.png', clip: { x: 620, y: 20, width: 460, height: 300 } });
  await browser.close();
})();
