const fs = require('fs');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 6 });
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

  // ① 隔离画布 8 倍缩放直调 ryValveCanvas（二级画布/地图同款函数）
  const dataUrls = await page.evaluate(() => {
    const out = {};
    for (const st of ['electric', 'ball', 'gate', 'butterfly']) {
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
  for (const st of Object.keys(dataUrls)) {
    fs.writeFileSync('tmp/v1124_cvs_' + st + '.png', Buffer.from(dataUrls[st].split(',')[1], 'base64'));
  }

  // ② 三级简图 SVG：注入 tlDiagramData → computeThreeLevel → render → 找 g[data-tlvalve]
  const tl = await page.evaluate(() => {
    try {
      window.readCurrentPlanningZoneAreas = function () { return [1000]; };
      window.tlIsPipeHidden = function () { return false; };
      window.tlFrontVisibleRatio = function () { return 1; };
      window.tlDiagramData = {
        world: 'meter',
        frontPipe: [[{ x: 0, y: 0 }, { x: 0, y: 0 }]],
        mainPipes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]],
        branchPipes: [[{ x: 100, y: 0 }, { x: 100, y: 20 }]],
        valves: [], poly: [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 20 }, { x: 0, y: 20 }]],
        zones: null, partitions: null, partitionPlan: null, combinedN: 1, segTrunk: null
      };
      window.tlManualGroups = [];
      if (window.computeThreeLevel) window.computeThreeLevel({ allowUnmatchedGeometry: true });
      if (window.render) window.render();
      const gs = document.querySelectorAll('g[data-tlvalve]');
      const first = gs[0];
      if (!first) return { n: 0 };
      const r = first.getBoundingClientRect();
      return { n: gs.length, x: r.left, y: r.top, w: r.width, h: r.height, svg: first.innerHTML.slice(0, 200) };
    } catch (e) { return { err: String(e).slice(0, 150) }; }
  });
  console.log('tlvalve:', JSON.stringify(tl));
  if (tl.n) {
    const half = Math.max(tl.w, tl.h) * 1.5 + 4;
    for (const [st, f] of [['gate', 'g'], ['ball', 'b']]) {
      await page.evaluate(s => { window.rySetComponentStyle('valve', s); try { if (window.render) window.render(); } catch (e) {} }, st);
      await page.waitForTimeout(500);
      await page.screenshot({ path: 'tmp/v1124_tl_' + f + '.png', clip: { x: tl.x - half, y: tl.y - half, width: half * 2, height: half * 2 } });
    }
    await page.evaluate(() => { window.rySetComponentStyle('valve', 'electric'); });
  }
  console.log('errors:', JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
