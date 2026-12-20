const fs = require('fs');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 120)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);

  const r1 = await page.evaluate(() => ({
    styles: window.RY_COMPONENTS.valve.styles.map(s => s.id + ':' + s.name),
    def: window.RY_COMPONENT_STYLE.valve,
    svgElectric: window.ryValveSVG(0, 0)
  }));
  // 打开面板截图（5 行）——先再清一次延迟注入的公告遮罩
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.click('#ryComponentBtn');
  await page.waitForTimeout(500);
  const r2 = await page.evaluate(() => ({ rows: document.querySelectorAll('#ryComponentPanel [data-comp-style]').length }));
  await page.screenshot({ path: 'tmp/v1126_panel.png', clip: { x: 1180, y: 0, width: 420, height: 560 } });
  // 切到通用阀验证旧⊗ + 材料行名/规格
  const r3 = await page.evaluate(() => {
    window.rySetComponentStyle('valve', 'cross');
    try { if (window.render) window.render(); } catch (e) {}
    const tr = document.querySelector('#detailsSection tr[data-key="zoneValve"]');
    return {
      svgCross: window.ryValveSVG(0, 0),
      row: tr ? Array.from(tr.querySelectorAll('td')).map(t => t.textContent.trim()).slice(0, 3) : null
    };
  });
  await page.screenshot({ path: 'tmp/v1126_panel_cross.png', clip: { x: 1180, y: 0, width: 420, height: 560 } });
  // 隔离画布放大四样式（electric=闪电 / cross=⊗）
  const urls = await page.evaluate(() => {
    const out = {};
    for (const st of ['electric', 'cross']) {
      window.rySetComponentStyle('valve', st);
      const cv = document.createElement('canvas');
      cv.width = 160; cv.height = 160;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#eef2f7'; ctx.fillRect(0, 0, 160, 160);
      ctx.scale(8, 8);
      window.ryValveCanvas(ctx, 10, 10);
      out[st] = cv.toDataURL('image/png');
    }
    window.rySetComponentStyle('valve', 'electric');
    return out;
  });
  for (const st of Object.keys(urls)) fs.writeFileSync('tmp/v1126_cvs_' + st + '.png', Buffer.from(urls[st].split(',')[1], 'base64'));
  console.log(JSON.stringify({ r1, r2, r3, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
